// Supabase Edge Function: sends Expo Push alerts to waitlisted students or assigned building staff.
// Deploy with: supabase functions deploy send-push

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const EXPO_PUSH_BATCH_SIZE = 100;
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const VALID_BUILDINGS = new Set(['A', 'B', 'C', 'V']);

interface WaitlistPayload {
  kind: 'waitlist_slot_open';
  roomId: string;
  roomCode: string;
  dateKey: string;
  startMinutes: number;
  endMinutes: number;
}

interface StaffBuildingPayload {
  kind: 'staff_building_alert';
  building: 'A' | 'B' | 'C' | 'V';
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

type PushRequest = WaitlistPayload | StaffBuildingPayload;

function formatMinutes(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function isWaitlistPayload(value: Record<string, unknown>): value is WaitlistPayload {
  return (
    value.kind === 'waitlist_slot_open' &&
    typeof value.roomId === 'string' &&
    typeof value.roomCode === 'string' &&
    typeof value.dateKey === 'string' &&
    typeof value.startMinutes === 'number' &&
    typeof value.endMinutes === 'number' &&
    value.endMinutes > value.startMinutes
  );
}

function isStaffBuildingPayload(value: Record<string, unknown>): value is StaffBuildingPayload {
  return (
    value.kind === 'staff_building_alert' &&
    typeof value.building === 'string' &&
    VALID_BUILDINGS.has(value.building) &&
    typeof value.title === 'string' &&
    typeof value.body === 'string'
  );
}

Deno.serve(async (req) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase server env vars' }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Request body must be valid JSON' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    return new Response(JSON.stringify({ error: 'Request body must be a JSON object' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const candidate = rawBody as Record<string, unknown>;
  if (!isWaitlistPayload(candidate) && !isStaffBuildingPayload(candidate)) {
    return new Response(JSON.stringify({ error: 'Invalid push payload' }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  const payload: PushRequest = candidate;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  let targetUserIds: string[] = [];
  let title = '';
  let body = '';
  let data: Record<string, unknown> = {};

  if (payload.kind === 'waitlist_slot_open') {
    const { data: waiting, error: waitlistError } = await supabase
      .from('waitlist')
      .select('id, user_id')
      .eq('room_id', payload.roomId)
      .eq('date_key', payload.dateKey)
      .eq('status', 'waiting')
      .lt('start_minutes', payload.endMinutes)
      .gt('end_minutes', payload.startMinutes);

    if (waitlistError) {
      return new Response(JSON.stringify({ error: waitlistError.message }), {
        status: 500,
        headers: JSON_HEADERS,
      });
    }

    const ids = (waiting ?? []).map((row) => row.id);
    if (ids.length > 0) {
      const { error: updateError } = await supabase
        .from('waitlist')
        .update({ status: 'notified', notified_at: new Date().toISOString() })
        .in('id', ids);
      if (updateError) {
        return new Response(JSON.stringify({ error: updateError.message }), {
          status: 500,
          headers: JSON_HEADERS,
        });
      }
    }

    const candidateUserIds = Array.from(new Set((waiting ?? []).map((row) => row.user_id)));
    if (candidateUserIds.length > 0) {
      const { data: onlineUsers, error: profileError } = await supabase
        .from('profiles')
        .select('id')
        .in('id', candidateUserIds)
        .eq('presence', 'online');
      if (profileError) {
        return new Response(JSON.stringify({ error: profileError.message }), {
          status: 500,
          headers: JSON_HEADERS,
        });
      }
      targetUserIds = (onlineUsers ?? []).map((row) => row.id);
    }

    title = `Phòng ${payload.roomCode} vừa trống chỗ`;
    body = `Khung giờ ${formatMinutes(payload.startMinutes)}–${formatMinutes(payload.endMinutes)} ngày ${payload.dateKey} đã mở lại.`;
    data = { roomId: payload.roomId, dateKey: payload.dateKey };
  } else {
    const { data: staff, error: staffError } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', 'lab_staff')
      .eq('presence', 'online')
      .contains('assigned_buildings', [payload.building]);

    if (staffError) {
      return new Response(JSON.stringify({ error: staffError.message }), {
        status: 500,
        headers: JSON_HEADERS,
      });
    }

    targetUserIds = (staff ?? []).map((row) => row.id);
    title = payload.title;
    body = payload.body;
    data = payload.data ?? { building: payload.building };
  }

  if (targetUserIds.length === 0) {
    return new Response(JSON.stringify({ ok: true, sent: 0, failed: 0 }), {
      headers: JSON_HEADERS,
    });
  }

  const { data: tokenRows, error: tokenError } = await supabase
    .from('push_tokens')
    .select('token')
    .in('user_id', targetUserIds);

  if (tokenError) {
    return new Response(JSON.stringify({ error: tokenError.message }), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }

  const messages = (tokenRows ?? []).map((row) => ({
    to: row.token,
    sound: 'default',
    title,
    body,
    data,
  }));

  let sent = 0;
  let failed = 0;
  for (let i = 0; i < messages.length; i += EXPO_PUSH_BATCH_SIZE) {
    const batch = messages.slice(i, i + EXPO_PUSH_BATCH_SIZE);
    const pushRes = await fetch(EXPO_PUSH_ENDPOINT, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(batch),
    });
    if (pushRes.ok) sent += batch.length;
    else failed += batch.length;
  }

  return new Response(JSON.stringify({ ok: failed === 0, sent, failed }), {
    status: failed > 0 && sent === 0 ? 502 : 200,
    headers: JSON_HEADERS,
  });
});
