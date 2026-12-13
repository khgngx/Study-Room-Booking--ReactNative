-- Seed default policy and 20 VKU rooms matching src/data/seed.ts.
-- Run after applying migrations in supabase/migrations/.

INSERT INTO public.policy (id, opening_windows, slot_minutes, max_bookings_per_day, reminder_minutes)
VALUES (
  1,
  '[{"start":"07:30","end":"11:30"},{"start":"13:00","end":"21:00"}]'::jsonb,
  120,
  4,
  15
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.rooms (
  id, code, name, type, building, floor, capacity, equipment, description, image_url, under_maintenance, maintenance_note
)
VALUES
  ('room-1',  'A-101', 'Phòng học nhóm 1', 'study', 'A', 1, 4, ARRAY['whiteboard','ac'], 'Bàn chung 4 chỗ, bảng trắng treo tường. Hợp nhóm nhỏ ôn bài hoặc chia việc đồ án.', 'https://picsum.photos/seed/vku-A-101/800/800', false, NULL),
  ('room-2',  'A-102', 'Phòng học nhóm 2', 'study', 'A', 1, 6, ARRAY['whiteboard'], 'Bàn dài 6 chỗ và bảng trắng lớn, hợp thảo luận và giải bài tập nhóm. Phòng không có điều hoà.', 'https://picsum.photos/seed/vku-A-102/800/800', false, NULL),
  ('room-3',  'A-203', 'Phòng học nhóm 3', 'study', 'A', 2, 8, ARRAY['projector','whiteboard','ac'], 'Bàn chữ U 8 chỗ, có máy chiếu và bảng trắng để tập thuyết trình trước buổi báo cáo.', 'https://picsum.photos/seed/vku-A-203/800/800', false, NULL),
  ('room-4',  'A-305', 'Phòng hội thảo A', 'seminar', 'A', 3, 12, ARRAY['projector','ac'], 'Phòng hội thảo 12 chỗ với máy chiếu và màn chiếu lớn. Dành cho seminar, bảo vệ thử và họp câu lạc bộ.', 'https://picsum.photos/seed/vku-A-305/800/800', false, NULL),
  ('room-5',  'A-401', 'Lab Lập trình ứng dụng', 'lab', 'A', 4, 20, ARRAY['projector','high_spec_pc','ac'], 'Lab 20 máy cấu hình cao cài sẵn Android Studio và VS Code, có máy chiếu cho buổi hướng dẫn.', 'https://picsum.photos/seed/vku-A-401/800/800', false, NULL),
  ('room-6',  'B-101', 'Phòng tự học đôi 1', 'study', 'B', 1, 2, ARRAY['whiteboard'], 'Phòng nhỏ 2 chỗ, bảng trắng mini. Hợp học đôi hoặc phỏng vấn thử.', 'https://picsum.photos/seed/vku-B-101/800/800', false, NULL),
  ('room-7',  'B-104', 'Phòng học nhóm 4', 'study', 'B', 1, 4, ARRAY['whiteboard','ac'], 'Bàn tròn 4 chỗ, bảng trắng, điều hoà. Yên tĩnh vì nằm cuối hành lang tầng 1.', 'https://picsum.photos/seed/vku-B-104/800/800', false, NULL),
  ('room-8',  'B-202', 'Phòng hội thảo B', 'seminar', 'B', 2, 10, ARRAY['projector','whiteboard'], 'Phòng hội thảo 10 chỗ có máy chiếu và bảng trắng. Hợp báo cáo tiến độ và sinh hoạt chuyên đề.', 'https://picsum.photos/seed/vku-B-202/800/800', false, NULL),
  ('room-9',  'B-301', 'Lab IoT và hệ thống nhúng', 'lab', 'B', 3, 20, ARRAY['high_spec_pc','ac'], 'Lab 20 chỗ với máy trạm và bàn thực hành cho mạch, cảm biến, vi điều khiển. Nhóm tự mang kit.', 'https://picsum.photos/seed/vku-B-301/800/800', false, NULL),
  ('room-10', 'B-302', 'Lab Mac và iOS', 'lab', 'B', 3, 16, ARRAY['projector','high_spec_pc','ac'], 'Lab 16 máy Mac cài Xcode để build và chạy thử ứng dụng iOS, có máy chiếu.', 'https://picsum.photos/seed/vku-B-302/800/800', false, NULL),
  ('room-11', 'C-101', 'Phòng học nhóm 5', 'study', 'C', 1, 6, ARRAY['whiteboard','ac'], 'Bàn chung 6 chỗ, bảng trắng, điều hoà. Gần sảnh toà C nên dễ hẹn nhóm.', 'https://picsum.photos/seed/vku-C-101/800/800', false, NULL),
  ('room-12', 'C-102', 'Phòng học nhóm 6', 'study', 'C', 1, 8, ARRAY['projector','whiteboard'], 'Phòng 8 chỗ có máy chiếu và bảng trắng, hợp tập thuyết trình. Phòng không có điều hoà.', 'https://picsum.photos/seed/vku-C-102/800/800', false, NULL),
  ('room-13', 'C-204', 'Phòng hội thảo C', 'seminar', 'C', 2, 12, ARRAY['projector','whiteboard','ac'], 'Phòng hội thảo 12 chỗ đủ máy chiếu, bảng trắng và điều hoà cho workshop hoặc bảo vệ thử.', 'https://picsum.photos/seed/vku-C-204/800/800', false, NULL),
  ('room-14', 'C-301', 'Lab Mạng máy tính', 'lab', 'C', 3, 18, ARRAY['high_spec_pc','ac'], 'Lab 18 máy kèm switch và router thực hành để cấu hình, đo kiểm mạng.', 'https://picsum.photos/seed/vku-C-301/800/800', false, NULL),
  ('room-15', 'C-402', 'Phòng tự học yên tĩnh', 'study', 'C', 4, 4, ARRAY['whiteboard'], 'Phòng 4 chỗ dành cho tự học yên tĩnh: không thảo luận lớn tiếng, không họp nhóm.', 'https://picsum.photos/seed/vku-C-402/800/800', true, 'Đang sửa điều hoà'),
  ('room-16', 'V-101', 'Phòng học nhóm 7', 'study', 'V', 1, 6, ARRAY['whiteboard','ac'], 'Bàn chung 6 chỗ, bảng trắng, điều hoà. Ngay tầng 1 toà V, tiện ghé giữa hai tiết học.', 'https://picsum.photos/seed/vku-V-101/800/800', false, NULL),
  ('room-17', 'V-202', 'Phòng hội thảo V', 'seminar', 'V', 2, 10, ARRAY['projector','whiteboard','ac'], 'Phòng hội thảo 10 chỗ có máy chiếu, bảng trắng và điều hoà. Hợp họp đồ án với giảng viên hướng dẫn.', 'https://picsum.photos/seed/vku-V-202/800/800', false, NULL),
  ('room-18', 'V-301', 'Lab Trí tuệ nhân tạo', 'lab', 'V', 3, 20, ARRAY['projector','high_spec_pc','ac'], 'Lab 20 máy có GPU để huấn luyện và chạy thử mô hình, kèm máy chiếu cho buổi seminar.', 'https://picsum.photos/seed/vku-V-301/800/800', false, NULL),
  ('room-19', 'V-302', 'Lab Đồ hoạ và đa phương tiện', 'lab', 'V', 3, 14, ARRAY['high_spec_pc','ac'], 'Lab 14 máy màn hình lớn, cài sẵn phần mềm thiết kế và dựng phim.', 'https://picsum.photos/seed/vku-V-302/800/800', false, NULL),
  ('room-20', 'V-405', 'Phòng tự học đôi 2', 'study', 'V', 4, 2, ARRAY['whiteboard'], 'Phòng nhỏ 2 chỗ ở tầng 4, bảng trắng mini. Hợp học đôi hoặc gọi video.', 'https://picsum.photos/seed/vku-V-405/800/800', false, NULL)
ON CONFLICT (id) DO NOTHING;

-- After creating demo accounts via Supabase Auth Dashboard (sv@vku.udn.vn, staff@vku.udn.vn, manager@vku.udn.vn),
-- promote staff & manager roles with:
--   UPDATE public.profiles SET role = 'lab_staff', assigned_buildings = ARRAY['A','B'] WHERE email = 'staff@vku.udn.vn';
--   UPDATE public.profiles SET role = 'facility_manager', assigned_buildings = '{}'::text[] WHERE email = 'manager@vku.udn.vn';
