// Supabase Edge Function: sends Expo Push alerts to waitlisted students or assigned building staff.
// Deploy with: supabase functions deploy send-push

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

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

Deno.serve(async (req) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase server env vars' }), { status: 500 });
  }

  const payload = (await req.json()) as PushRequest;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  let targetUserIds: string[] = [];
  let title = '';
  let body = '';
  let data: Record<string, unknown> = {};

  if (payload.kind === 'waitlist_slot_open') {
    const { data: waiting } = await supabase
      .from('waitlist')
      .select('id, user_id')
      .eq('room_id', payload.roomId)
      .eq('date_key', payload.dateKey)
      .eq('status', 'waiting')
      .lt('start_minutes', payload.endMinutes)
      .gt('end_minutes', payload.startMinutes);

    const ids = (waiting ?? []).map((row) => row.id);
    if (ids.length > 0) {
      await supabase
        .from('waitlist')
        .update({ status: 'notified', notified_at: new Date().toISOString() })
        .in('id', ids);
    }

    targetUserIds = Array.from(new Set((waiting ?? []).map((row) => row.user_id)));
    title = `Phòng ${payload.roomCode} vừa trống chỗ`;
    body = `Khung giờ ${formatMinutes(payload.startMinutes)}–${formatMinutes(payload.endMinutes)} ngày ${payload.dateKey} đã mở lại.`;
    data = { roomId: payload.roomId, dateKey: payload.dateKey };
  } else if (payload.kind === 'staff_building_alert') {
    const { data: staff } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', 'lab_staff')
      .eq('presence', 'online')
      .contains('assigned_buildings', [payload.building]);

    targetUserIds = (staff ?? []).map((row) => row.id);
    title = payload.title;
    body = payload.body;
    data = payload.data ?? { building: payload.building };
  }

  if (targetUserIds.length === 0) {
    return new Response(JSON.stringify({ ok: true, sent: 0 }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { data: tokenRows } = await supabase
    .from('push_tokens')
    .select('token')
    .in('user_id', targetUserIds);

  const messages = (tokenRows ?? []).map((row) => ({
    to: row.token,
    sound: 'default',
    title,
    body,
    data,
  }));

  if (messages.length > 0) {
    await fetch(EXPO_PUSH_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
  }

  return new Response(JSON.stringify({ ok: true, sent: messages.length }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
