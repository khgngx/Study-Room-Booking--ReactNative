// Supabase Edge Function: marks overdue bookings (>15m past start without check-in) as no_show,
// releases slots, and notifies waitlisted students via Expo Push API.
// Deploy with: supabase functions deploy auto-noshow

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const EXPO_PUSH_BATCH_SIZE = 100;
const JSON_HEADERS = { 'Content-Type': 'application/json' };

interface FreedBookingRow {
  booking_id: string;
  room_id: string;
  room_code: string;
  date_key: string;
  start_minutes: number;
  end_minutes: number;
  notified_user_ids: string[];
}

function formatMinutes(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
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

  let graceMinutes = 15;
  try {
    const body = await req.json();
    if (
      typeof body?.graceMinutes === 'number' &&
      Number.isInteger(body.graceMinutes) &&
      body.graceMinutes >= 1 &&
      body.graceMinutes <= 1440
    ) {
      graceMinutes = body.graceMinutes;
    }
  } catch {
    // Empty body is fine for scheduled triggers.
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const { data, error } = await supabase.rpc('mark_overdue_bookings_no_show', {
    grace_minutes: graceMinutes,
  });

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: JSON_HEADERS });
  }

  const freed = (data ?? []) as FreedBookingRow[];
  const userIds = Array.from(new Set(freed.flatMap((row) => row.notified_user_ids ?? [])));

  let pushed = 0;
  let pushErrors = 0;
  if (userIds.length > 0) {
    // Respect user presence: only online users receive push alerts.
    const { data: onlineProfiles, error: profileError } = await supabase
      .from('profiles')
      .select('id')
      .in('id', userIds)
      .eq('presence', 'online');

    if (profileError) {
      return new Response(JSON.stringify({ error: profileError.message }), {
        status: 500,
        headers: JSON_HEADERS,
      });
    }

    const onlineUserIds = (onlineProfiles ?? []).map((row) => row.id);
    if (onlineUserIds.length > 0) {
      const { data: tokenRows, error: tokenError } = await supabase
        .from('push_tokens')
        .select('user_id, token')
        .in('user_id', onlineUserIds);

      if (tokenError) {
        return new Response(JSON.stringify({ error: tokenError.message }), {
          status: 500,
          headers: JSON_HEADERS,
        });
      }

      const tokensByUser = new Map<string, string[]>();
      for (const row of tokenRows ?? []) {
        const list = tokensByUser.get(row.user_id) ?? [];
        list.push(row.token);
        tokensByUser.set(row.user_id, list);
      }

      const messages = freed.flatMap((slot) =>
        (slot.notified_user_ids ?? []).flatMap((uid) =>
          (tokensByUser.get(uid) ?? []).map((to) => ({
            to,
            sound: 'default',
            title: `Phòng ${slot.room_code} vừa trống chỗ`,
            body: `Khung giờ ${formatMinutes(slot.start_minutes)}–${formatMinutes(slot.end_minutes)} ngày ${slot.date_key} đã mở lại do khách trước vắng mặt.`,
            data: { roomId: slot.room_id, dateKey: slot.date_key },
          })),
        ),
      );

      for (let i = 0; i < messages.length; i += EXPO_PUSH_BATCH_SIZE) {
        const batch = messages.slice(i, i + EXPO_PUSH_BATCH_SIZE);
        const pushRes = await fetch(EXPO_PUSH_ENDPOINT, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify(batch),
        });
        if (pushRes.ok) {
          pushed += batch.length;
        } else {
          pushErrors += batch.length;
        }
      }
    }
  }

  return new Response(
    JSON.stringify({ ok: true, markedNoShow: freed.length, pushSent: pushed, pushErrors }),
    { headers: JSON_HEADERS },
  );
});
