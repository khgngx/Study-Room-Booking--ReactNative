-- Phase 7 Extensions: Group bookings, Weekly recurring bookings, Maintenance issue reports with photos

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS group_members text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS recurrence_group_id text;

CREATE TABLE IF NOT EXISTS public.maintenance_reports (
  id text PRIMARY KEY DEFAULT ('report-' || gen_random_uuid()::text),
  room_id text NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  description text NOT NULL CHECK (char_length(trim(description)) >= 3),
  photo_url text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS maintenance_reports_room_status_idx
  ON public.maintenance_reports (room_id, status);

ALTER TABLE public.maintenance_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.maintenance_reports FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.maintenance_reports TO authenticated;

DROP POLICY IF EXISTS maintenance_reports_select ON public.maintenance_reports;
CREATE POLICY maintenance_reports_select
  ON public.maintenance_reports
  FOR SELECT
  TO authenticated
  USING (
    reporter_id = auth.uid()
    OR public.current_user_role() IN ('lab_staff', 'facility_manager')
  );

DROP POLICY IF EXISTS maintenance_reports_insert ON public.maintenance_reports;
CREATE POLICY maintenance_reports_insert
  ON public.maintenance_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND public.current_user_is_active()
    AND status = 'open'
  );

DROP POLICY IF EXISTS maintenance_reports_resolve_operator ON public.maintenance_reports;
CREATE POLICY maintenance_reports_resolve_operator
  ON public.maintenance_reports
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_is_active()
    AND (
      public.current_user_role() = 'facility_manager'
      OR (
        public.current_user_role() = 'lab_staff'
        AND EXISTS (
          SELECT 1
          FROM public.rooms r
          WHERE r.id = room_id
            AND r.building = ANY(public.current_user_assigned_buildings())
        )
      )
    )
  )
  WITH CHECK (status IN ('open', 'resolved'));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('issue-photos', 'issue-photos', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS storage_issue_photos_select ON storage.objects;
CREATE POLICY storage_issue_photos_select
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'issue-photos');

DROP POLICY IF EXISTS storage_issue_photos_insert ON storage.objects;
CREATE POLICY storage_issue_photos_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'issue-photos'
    AND public.current_user_is_active()
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'maintenance_reports'
    )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.maintenance_reports;
  END IF;
END;
$$;
