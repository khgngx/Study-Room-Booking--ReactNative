-- Phase 2: Row Level Security (RLS) policies mirroring src/domain/permissions.ts
-- Roles:
--   student          -> booking.create, booking.cancelOwn
--   lab_staff        -> checkin.verify, booking.viewShift, room.setMaintenance (assigned_buildings only)
--   facility_manager -> all staff permissions + booking.viewAllAreas, room.crud, user.manage, stats.view, policy.edit
-- Presence:
--   inactive users are read-only (except updating their own presence back to online/busy).

-- ---------------------------------------------------------------------------
-- SECURITY DEFINER helpers (prevent recursive RLS evaluation on profiles)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_presence()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(presence, 'online') FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT presence <> 'inactive' FROM public.profiles WHERE id = auth.uid()), false);
$$;

CREATE OR REPLACE FUNCTION public.current_user_assigned_buildings()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT assigned_buildings FROM public.profiles WHERE id = auth.uid()), '{}'::text[]);
$$;

-- ---------------------------------------------------------------------------
-- Column-level guard triggers (defense in depth alongside RLS policies)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_role text;
  actor_active boolean;
BEGIN
  -- Allow superuser/service_role migrations & administrative scripts.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  actor_role := public.current_user_role();
  actor_active := public.current_user_is_active();

  -- Email is managed by Supabase Auth, not mutated directly in profiles.
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Cannot modify profile email directly' USING ERRCODE = '42501';
  END IF;

  IF OLD.id = auth.uid() THEN
    -- Users may never escalate or change their own role / assigned_buildings.
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.assigned_buildings IS DISTINCT FROM OLD.assigned_buildings THEN
      RAISE EXCEPTION 'Cannot change own role or assigned buildings' USING ERRCODE = '42501';
    END IF;

    -- Inactive users can only toggle their presence back; all other self-edits are blocked.
    IF NOT actor_active AND (
      NEW.name IS DISTINCT FROM OLD.name
      OR NEW.student_id IS DISTINCT FROM OLD.student_id
      OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url
    ) THEN
      RAISE EXCEPTION 'Inactive users may only update presence' USING ERRCODE = '42501';
    END IF;
  ELSE
    -- Only active facility managers may manage other accounts' roles / assigned buildings.
    IF actor_role <> 'facility_manager' OR NOT actor_active THEN
      RAISE EXCEPTION 'Forbidden profile update' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_guard_update ON public.profiles;
CREATE TRIGGER profiles_guard_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_update();

CREATE OR REPLACE FUNCTION public.guard_room_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  actor_role := public.current_user_role();

  IF actor_role = 'lab_staff' THEN
    -- Lab staff may only switch maintenance fields, never edit room metadata.
    IF NEW.code IS DISTINCT FROM OLD.code
      OR NEW.name IS DISTINCT FROM OLD.name
      OR NEW.type IS DISTINCT FROM OLD.type
      OR NEW.building IS DISTINCT FROM OLD.building
      OR NEW.floor IS DISTINCT FROM OLD.floor
      OR NEW.capacity IS DISTINCT FROM OLD.capacity
      OR NEW.equipment IS DISTINCT FROM OLD.equipment
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.image_url IS DISTINCT FROM OLD.image_url
    THEN
      RAISE EXCEPTION 'Lab staff can only update room maintenance fields' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rooms_guard_update ON public.rooms;
CREATE TRIGGER rooms_guard_update
  BEFORE UPDATE ON public.rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_room_update();

CREATE OR REPLACE FUNCTION public.guard_booking_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.room_id IS DISTINCT FROM OLD.room_id
    OR NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.code IS DISTINCT FROM OLD.code
    OR NEW.date_key IS DISTINCT FROM OLD.date_key
    OR NEW.start_minutes IS DISTINCT FROM OLD.start_minutes
    OR NEW.end_minutes IS DISTINCT FROM OLD.end_minutes
    OR NEW.start_at IS DISTINCT FROM OLD.start_at
    OR NEW.end_at IS DISTINCT FROM OLD.end_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Immutable booking fields cannot be modified' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS bookings_guard_update ON public.bookings;
CREATE TRIGGER bookings_guard_update
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_booking_update();

-- ---------------------------------------------------------------------------
-- Enable RLS & minimal SQL privileges for authenticated role
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profiles, public.rooms, public.bookings, public.policy FROM anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rooms TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bookings TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.policy TO authenticated;
GRANT EXECUTE ON FUNCTION
  public.current_user_role(),
  public.current_user_presence(),
  public.current_user_is_active(),
  public.current_user_assigned_buildings()
TO authenticated;

-- ---------------------------------------------------------------------------
-- profiles policies
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.current_user_role() IN ('lab_staff', 'facility_manager')
  );

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_update_manager ON public.profiles;
CREATE POLICY profiles_update_manager
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
    AND id <> auth.uid()
  )
  WITH CHECK (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
    AND id <> auth.uid()
  );

-- ---------------------------------------------------------------------------
-- rooms policies
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS rooms_select ON public.rooms;
CREATE POLICY rooms_select
  ON public.rooms
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS rooms_insert_manager ON public.rooms;
CREATE POLICY rooms_insert_manager
  ON public.rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  );

DROP POLICY IF EXISTS rooms_update_manager ON public.rooms;
CREATE POLICY rooms_update_manager
  ON public.rooms
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  )
  WITH CHECK (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  );

DROP POLICY IF EXISTS rooms_update_staff_maintenance ON public.rooms;
CREATE POLICY rooms_update_staff_maintenance
  ON public.rooms
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_role() = 'lab_staff'
    AND public.current_user_is_active()
    AND building = ANY(public.current_user_assigned_buildings())
  )
  WITH CHECK (
    public.current_user_role() = 'lab_staff'
    AND public.current_user_is_active()
    AND building = ANY(public.current_user_assigned_buildings())
  );

DROP POLICY IF EXISTS rooms_delete_manager ON public.rooms;
CREATE POLICY rooms_delete_manager
  ON public.rooms
  FOR DELETE
  TO authenticated
  USING (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  );

-- ---------------------------------------------------------------------------
-- bookings policies
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS bookings_select ON public.bookings;
CREATE POLICY bookings_select
  ON public.bookings
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS bookings_insert_student ON public.bookings;
CREATE POLICY bookings_insert_student
  ON public.bookings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'student'
    AND public.current_user_is_active()
    AND user_id = auth.uid()
    AND status = 'confirmed'
    AND EXISTS (
      SELECT 1
      FROM public.rooms r
      WHERE r.id = room_id
        AND r.under_maintenance = false
    )
  );

DROP POLICY IF EXISTS bookings_cancel_own_student ON public.bookings;
CREATE POLICY bookings_cancel_own_student
  ON public.bookings
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_role() = 'student'
    AND public.current_user_is_active()
    AND user_id = auth.uid()
    AND status = 'confirmed'
  )
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'cancelled'
  );

DROP POLICY IF EXISTS bookings_update_staff ON public.bookings;
CREATE POLICY bookings_update_staff
  ON public.bookings
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_role() = 'lab_staff'
    AND public.current_user_is_active()
    AND status = 'confirmed'
    AND EXISTS (
      SELECT 1
      FROM public.rooms r
      WHERE r.id = room_id
        AND r.building = ANY(public.current_user_assigned_buildings())
    )
  )
  WITH CHECK (
    status IN ('checked_in', 'no_show')
  );

DROP POLICY IF EXISTS bookings_update_manager ON public.bookings;
CREATE POLICY bookings_update_manager
  ON public.bookings
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  )
  WITH CHECK (
    status IN ('checked_in', 'no_show', 'cancelled')
  );

-- ---------------------------------------------------------------------------
-- policy table policies
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS policy_select ON public.policy;
CREATE POLICY policy_select
  ON public.policy
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS policy_insert_manager ON public.policy;
CREATE POLICY policy_insert_manager
  ON public.policy
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  );

DROP POLICY IF EXISTS policy_update_manager ON public.policy;
CREATE POLICY policy_update_manager
  ON public.policy
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  )
  WITH CHECK (
    public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  );
