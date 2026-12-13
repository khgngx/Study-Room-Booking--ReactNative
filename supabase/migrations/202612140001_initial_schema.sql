-- Phase 2: Initial schema for VKU Study Room Booking
-- Tables: profiles, rooms, bookings (with btree_gist double-booking exclusion), policy

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Helper trigger function for updated_at timestamps
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'student'
    CHECK (role IN ('student', 'lab_staff', 'facility_manager')),
  presence text NOT NULL DEFAULT 'online'
    CHECK (presence IN ('online', 'busy', 'inactive')),
  student_id text,
  avatar_url text,
  assigned_buildings text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (assigned_buildings <@ ARRAY['A', 'B', 'C', 'V']::text[]),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS profiles_set_updated_at ON public.profiles;
CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Automatically provision a student profile whenever a user signs up via Supabase Auth.
-- Role is intentionally hardcoded to 'student' so clients cannot self-escalate via signup metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  derived_name text;
  derived_student_id text;
BEGIN
  derived_name := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'name', '')), '');
  IF derived_name IS NULL THEN
    derived_name := split_part(COALESCE(NEW.email, 'student@vku.udn.vn'), '@', 1);
  END IF;

  derived_student_id := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'student_id', '')), '');

  INSERT INTO public.profiles (id, name, email, role, presence, student_id)
  VALUES (
    NEW.id,
    derived_name,
    lower(trim(NEW.email)),
    'student',
    'online',
    derived_student_id
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ---------------------------------------------------------------------------
-- rooms
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rooms (
  id text PRIMARY KEY DEFAULT ('room-' || gen_random_uuid()::text),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('study', 'lab', 'seminar')),
  building text NOT NULL CHECK (building IN ('A', 'B', 'C', 'V')),
  floor integer NOT NULL CHECK (floor >= 0),
  capacity integer NOT NULL CHECK (capacity > 0),
  equipment text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (equipment <@ ARRAY['projector', 'whiteboard', 'high_spec_pc', 'ac']::text[]),
  description text,
  image_url text NOT NULL,
  under_maintenance boolean NOT NULL DEFAULT false,
  maintenance_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rooms_building_floor_idx ON public.rooms (building, floor, code);

DROP TRIGGER IF EXISTS rooms_set_updated_at ON public.rooms;
CREATE TRIGGER rooms_set_updated_at
  BEFORE UPDATE ON public.rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- bookings (with DB-level overlap protection via btree_gist EXCLUDE constraint)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bookings (
  id text PRIMARY KEY DEFAULT ('booking-' || gen_random_uuid()::text),
  code text NOT NULL UNIQUE,
  room_id text NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  date_key text NOT NULL CHECK (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  start_minutes integer NOT NULL CHECK (start_minutes >= 0 AND start_minutes < 1440),
  end_minutes integer NOT NULL CHECK (end_minutes > start_minutes AND end_minutes <= 1440),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'checked_in', 'cancelled', 'no_show')),
  created_at timestamptz NOT NULL DEFAULT now(),
  checked_in_at timestamptz,
  CONSTRAINT bookings_valid_time_range CHECK (end_at > start_at),
  CONSTRAINT bookings_no_overlap
    EXCLUDE USING gist (
      room_id WITH =,
      tstzrange(start_at, end_at, '[)') WITH &&
    )
    WHERE (status IN ('confirmed', 'checked_in'))
);

CREATE INDEX IF NOT EXISTS bookings_room_date_idx ON public.bookings (room_id, date_key);
CREATE INDEX IF NOT EXISTS bookings_user_date_idx ON public.bookings (user_id, date_key);
CREATE INDEX IF NOT EXISTS bookings_date_status_idx ON public.bookings (date_key, status);

-- ---------------------------------------------------------------------------
-- policy (singleton row id = 1)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.policy (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  opening_windows jsonb NOT NULL,
  slot_minutes integer NOT NULL CHECK (slot_minutes > 0),
  max_bookings_per_day integer NOT NULL CHECK (max_bookings_per_day > 0),
  reminder_minutes integer NOT NULL CHECK (reminder_minutes >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS policy_set_updated_at ON public.policy;
CREATE TRIGGER policy_set_updated_at
  BEFORE UPDATE ON public.policy
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Supabase Realtime publication
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY['bookings', 'rooms', 'policy', 'profiles'] LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END;
$$;
