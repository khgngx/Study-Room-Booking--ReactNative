-- Phase 2: Supabase Storage buckets and RLS policies for avatars and room images

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('room-images', 'room-images', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read access for avatar and room thumbnails
DROP POLICY IF EXISTS storage_avatars_select ON storage.objects;
CREATE POLICY storage_avatars_select
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS storage_room_images_select ON storage.objects;
CREATE POLICY storage_room_images_select
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'room-images');

-- Avatars: each active user may upload/update/delete only inside "<auth.uid()>/..."
DROP POLICY IF EXISTS storage_avatars_insert ON storage.objects;
CREATE POLICY storage_avatars_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND public.current_user_is_active()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS storage_avatars_update ON storage.objects;
CREATE POLICY storage_avatars_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND public.current_user_is_active()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS storage_avatars_delete ON storage.objects;
CREATE POLICY storage_avatars_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND public.current_user_is_active()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Room images: only active facility managers may upload/update/delete
DROP POLICY IF EXISTS storage_room_images_insert ON storage.objects;
CREATE POLICY storage_room_images_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'room-images'
    AND public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  );

DROP POLICY IF EXISTS storage_room_images_update ON storage.objects;
CREATE POLICY storage_room_images_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'room-images'
    AND public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  );

DROP POLICY IF EXISTS storage_room_images_delete ON storage.objects;
CREATE POLICY storage_room_images_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'room-images'
    AND public.current_user_role() = 'facility_manager'
    AND public.current_user_is_active()
  );
