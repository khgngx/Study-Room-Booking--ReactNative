# Supabase Backend Setup (Phase 2)

## 1. Create a Supabase Project

1. Create a new project at [supabase.com](https://supabase.com).
2. Copy `.env.example` to `.env.local` in the repository root and fill in:
   ```env
   EXPO_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
   ```
   > Never place `service_role` in `.env.local` or any `EXPO_PUBLIC_*` variable.

## 2. Apply Migrations & Seed

Run the SQL files in order in the Supabase SQL Editor (or with `supabase db push`):

1. `supabase/migrations/202612140001_initial_schema.sql` — tables, `btree_gist` overlap exclusion constraint, `handle_new_user` trigger, Realtime publication.
2. `supabase/migrations/202612140002_rls_policies.sql` — Row Level Security policies and column-level guard triggers mirroring `src/domain/permissions.ts`.
3. `supabase/migrations/202612140003_storage_buckets.sql` — `avatars` and `room-images` Storage buckets and policies.
4. `supabase/migrations/202612140004_noshow_waitlist_push.sql` — `waitlist`, `push_tokens`, `mark_overdue_bookings_no_show()` (15-min auto no-show), and optional `pg_cron` schedule.
5. `supabase/migrations/202612140005_extensions.sql` — group booking members, weekly recurrence series, `maintenance_reports` table + RLS, and `issue-photos` Storage bucket.
6. `supabase/seed.sql` — default policy and 20 VKU rooms.

## 5. Deploy Edge Functions (Phase 5 — Auto No-Show & Expo Push)

```bash
supabase functions deploy auto-noshow
supabase functions deploy send-push
```

## 3. Verify RLS & Double-Booking Exclusion

Run `supabase/tests/rls.test.sql` in the SQL Editor (wraps everything in `BEGIN; ... ROLLBACK;` so it leaves no test data behind).

## 4. Create Demo Accounts (Optional)

In **Authentication → Users**, create users (for example `sv@vku.udn.vn`, `staff@vku.udn.vn`, `manager@vku.udn.vn`), then promote the staff and manager roles in SQL Editor:

```sql
UPDATE public.profiles
SET role = 'lab_staff', assigned_buildings = ARRAY['A', 'B']
WHERE email = 'staff@vku.udn.vn';

UPDATE public.profiles
SET role = 'facility_manager', assigned_buildings = '{}'::text[]
WHERE email = 'manager@vku.udn.vn';
```
