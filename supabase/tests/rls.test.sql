-- Transaction-safe RLS & overlap constraint verification script.
-- Run in Supabase SQL Editor or via psql; everything rolls back at the end.

BEGIN;

-- Create 3 test auth users (trigger provisions public.profiles as 'student').
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'rls-student@vku.udn.vn', '{"name":"RLS Student","student_id":"23IT999"}'),
  ('22222222-2222-2222-2222-222222222222', 'rls-staff@vku.udn.vn', '{"name":"RLS Staff"}'),
  ('33333333-3333-3333-3333-333333333333', 'rls-manager@vku.udn.vn', '{"name":"RLS Manager"}');

UPDATE public.profiles SET role = 'lab_staff', assigned_buildings = ARRAY['A', 'B']
WHERE id = '22222222-2222-2222-2222-222222222222';

UPDATE public.profiles SET role = 'facility_manager'
WHERE id = '33333333-3333-3333-3333-333333333333';

INSERT INTO public.rooms (id, code, name, type, building, floor, capacity, equipment, image_url)
VALUES
  ('rls-room-a', 'A-999', 'RLS Room A', 'study', 'A', 1, 4, ARRAY['whiteboard'], 'https://example.com/a.jpg'),
  ('rls-room-c', 'C-999', 'RLS Room C', 'study', 'C', 1, 4, ARRAY['whiteboard'], 'https://example.com/c.jpg');

-- 1. Student can create a booking for themselves, and a second overlapping booking is blocked by 23P01.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

INSERT INTO public.bookings (id, code, room_id, user_id, date_key, start_minutes, end_minutes, start_at, end_at, status)
VALUES (
  'rls-booking-1', 'RLS001', 'rls-room-a', '11111111-1111-1111-1111-111111111111',
  '2026-12-20', 450, 570, '2026-12-20T07:30:00+07:00', '2026-12-20T09:30:00+07:00', 'confirmed'
);

DO $$
BEGIN
  BEGIN
    INSERT INTO public.bookings (id, code, room_id, user_id, date_key, start_minutes, end_minutes, start_at, end_at, status)
    VALUES (
      'rls-booking-overlap', 'RLS002', 'rls-room-a', '11111111-1111-1111-1111-111111111111',
      '2026-12-20', 510, 630, '2026-12-20T08:30:00+07:00', '2026-12-20T10:30:00+07:00', 'confirmed'
    );
    RAISE EXCEPTION 'Expected exclusion_violation (23P01) for overlapping booking';
  EXCEPTION WHEN exclusion_violation THEN
    -- Expected
  END;
END;
$$;

-- 2. Student cannot insert a room (RLS denied).
DO $$
BEGIN
  BEGIN
    INSERT INTO public.rooms (id, code, name, type, building, floor, capacity, equipment, image_url)
    VALUES ('rls-denied-room', 'A-998', 'Denied', 'study', 'A', 1, 4, '{}'::text[], 'https://example.com/x.jpg');
    RAISE EXCEPTION 'Expected RLS denial when student inserts room';
  EXCEPTION WHEN insufficient_privilege THEN
    -- Expected
  END;
END;
$$;

-- 3. Student cannot escalate own role (trigger denied).
DO $$
BEGIN
  BEGIN
    UPDATE public.profiles SET role = 'facility_manager' WHERE id = '11111111-1111-1111-1111-111111111111';
    RAISE EXCEPTION 'Expected privilege error when student escalates own role';
  EXCEPTION WHEN insufficient_privilege THEN
    -- Expected
  END;
END;
$$;

-- 4. Lab staff (buildings A, B) can toggle maintenance in A, cannot toggle C, and cannot edit room name in A.
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

UPDATE public.rooms SET under_maintenance = true, maintenance_note = 'Check AC' WHERE id = 'rls-room-a';

DO $$
DECLARE
  affected integer;
BEGIN
  UPDATE public.rooms SET under_maintenance = true WHERE id = 'rls-room-c';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'Lab staff must not be able to update rooms outside assigned_buildings';
  END IF;

  BEGIN
    UPDATE public.rooms SET name = 'Tampered Name' WHERE id = 'rls-room-a';
    RAISE EXCEPTION 'Expected privilege error when lab_staff edits room name';
  EXCEPTION WHEN insufficient_privilege THEN
    -- Expected
  END;
END;
$$;

-- 5. Facility manager can update policy and edit rooms in any building.
SELECT set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);

UPDATE public.rooms SET name = 'Updated Room C' WHERE id = 'rls-room-c';
INSERT INTO public.policy (id, opening_windows, slot_minutes, max_bookings_per_day, reminder_minutes)
VALUES (1, '[{"start":"07:30","end":"11:30"}]'::jsonb, 120, 4, 15)
ON CONFLICT (id) DO UPDATE SET max_bookings_per_day = 5;

RESET ROLE;
ROLLBACK;
