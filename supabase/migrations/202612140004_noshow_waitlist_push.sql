-- Phase 5: Auto No-Show job, Waitlist, and Expo Push Tokens

-- ---------------------------------------------------------------------------
-- waitlist (students waiting for an already-booked slot)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.waitlist (
  id text PRIMARY KEY DEFAULT ('waitlist-' || gen_random_uuid()::text),
  room_id text NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  date_key text NOT NULL CHECK (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  start_minutes integer NOT NULL CHECK (start_minutes >= 0 AND start_minutes < 1440),
  end_minutes integer NOT NULL CHECK (end_minutes > start_minutes AND end_minutes <= 1440),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'notified', 'fulfilled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz,
  CONSTRAINT waitlist_valid_time_range CHECK (end_at > start_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS waitlist_unique_active_idx
  ON public.waitlist (room_id, user_id, date_key, start_minutes, end_minutes)
  WHERE status = 'waiting';

CREATE INDEX IF NOT EXISTS waitlist_slot_lookup_idx
  ON public.waitlist (room_id, date_key, status);

-- ---------------------------------------------------------------------------
-- push_tokens (Expo Push tokens per user device)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform text NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON public.push_tokens (user_id);

-- ---------------------------------------------------------------------------
-- Server-side auto no-show function (marks overdue confirmed bookings after grace_minutes
-- and promotes matching waitlist entries to 'notified')
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_overdue_bookings_no_show(grace_minutes integer DEFAULT 15)
RETURNS TABLE (
  booking_id text,
  room_id text,
  room_code text,
  date_key text,
  start_minutes integer,
  end_minutes integer,
  notified_user_ids uuid[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH overdue AS (
    UPDATE public.bookings b
    SET status = 'no_show'
    WHERE b.status = 'confirmed'
      AND b.start_at + make_interval(mins => grace_minutes) <= now()
    RETURNING b.id, b.room_id, b.date_key, b.start_minutes, b.end_minutes, b.start_at, b.end_at
  ),
  promoted_waitlist AS (
    UPDATE public.waitlist w
    SET status = 'notified', notified_at = now()
    FROM overdue o
    WHERE w.status = 'waiting'
      AND w.room_id = o.room_id
      AND w.date_key = o.date_key
      AND tstzrange(w.start_at, w.end_at, '[)') && tstzrange(o.start_at, o.end_at, '[)')
    RETURNING o.id AS booking_id, w.user_id
  )
  SELECT
    o.id AS booking_id,
    o.room_id,
    r.code AS room_code,
    o.date_key,
    o.start_minutes,
    o.end_minutes,
    COALESCE(array_agg(DISTINCT pw.user_id) FILTER (WHERE pw.user_id IS NOT NULL), '{}'::uuid[]) AS notified_user_ids
  FROM overdue o
  JOIN public.rooms r ON r.id = o.room_id
  LEFT JOIN promoted_waitlist pw ON pw.booking_id = o.id
  GROUP BY o.id, o.room_id, r.code, o.date_key, o.start_minutes, o.end_minutes;
END;
$$;

-- Optional pg_cron schedule (every 5 minutes) when pg_cron extension is enabled.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('vku-auto-noshow')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'vku-auto-noshow');

    PERFORM cron.schedule(
      'vku-auto-noshow',
      '*/5 * * * *',
      'SELECT public.mark_overdue_bookings_no_show(15);'
    );
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- RLS & minimal SQL privileges
-- ---------------------------------------------------------------------------
ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.waitlist, public.push_tokens FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.waitlist TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_tokens TO authenticated;

DROP POLICY IF EXISTS waitlist_select ON public.waitlist;
CREATE POLICY waitlist_select
  ON public.waitlist
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.current_user_role() IN ('lab_staff', 'facility_manager')
  );

DROP POLICY IF EXISTS waitlist_insert_student ON public.waitlist;
CREATE POLICY waitlist_insert_student
  ON public.waitlist
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'student'
    AND public.current_user_is_active()
    AND user_id = auth.uid()
    AND status = 'waiting'
  );

DROP POLICY IF EXISTS waitlist_cancel_own ON public.waitlist;
CREATE POLICY waitlist_cancel_own
  ON public.waitlist
  FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.current_user_is_active()
    AND status = 'waiting'
  )
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'cancelled'
  );

DROP POLICY IF EXISTS push_tokens_own_all ON public.push_tokens;
CREATE POLICY push_tokens_own_all
  ON public.push_tokens
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Add waitlist to Realtime publication
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'waitlist'
    )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.waitlist;
  END IF;
END;
$$;
