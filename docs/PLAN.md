# Kế hoạch nâng cấp lên capstone

Cập nhật: 13/12/2026. Thứ tự: việc cần thiết và làm nhanh trước, AI/NLP sau cùng.

Ký hiệu cỡ việc: **S** (dưới 1 ngày), **M** (2–4 ngày), **L** (1–2 tuần). Đây là ước lượng cho một người, cần chỉnh theo thực tế.

## Tổng quan

| Phase | Nội dung | Tiêu chí | Cỡ | Phụ thuộc |
|---|---|---|---|---|
| 0 | Việc nhanh: CI, dark mode, FlashList | 4 | S | Không |
| 1 | Clean Architecture | 1 | L | 0 |
| 2 | Supabase: schema, auth, phân quyền, realtime | 3 | L | 1 |
| 3 | Offline-first và đồng bộ | 3 | L | 2 |
| 4 | Material 3 và hiệu năng | 4 | M–L | 1 |
| 5 | No-show tự động, waitlist, push | 3 | M | 2 |
| 6 | AI và NLP | 2 | L | 2 |
| 7 | Mở rộng (tuỳ chọn) | — | — | 3, 5 |

Quy tắc cho mọi phase:

- Mỗi nhóm việc là một nhánh và một PR nhỏ.
- Trước khi xong: `npm run typecheck`, `npm run lint`, `npm test`, và thử bản web (`npx expo export -p web`).
- Thêm thư viện bằng `npx expo install`, và đọc docs đúng phiên bản Expo (xem `AGENTS.md`).

---

## Phase 0: Việc nhanh

- [x] **(S) CI bằng GitHub Actions**: tạo `.github/workflows/ci.yml` chạy typecheck, lint, test cho mỗi PR.
  - Xong khi: PR hiện trạng thái xanh/đỏ.
- [x] **(S) Dark mode theo hệ thống**: `app.json` đang để `"userInterfaceStyle": "light"`, nên trên máy thật lựa chọn "system" có thể luôn ra light. Đổi sang `"automatic"`.
  - Cần kiểm tra docs: Android có thể cần thêm `expo-system-ui`.
  - Xong khi: đổi theme của điện thoại thì app đổi theo (thử trên bản build, không chỉ web).
- [x] **(S) Thêm `.env` vào `.gitignore`**: hiện chỉ bỏ qua `.env*.local`. Làm trước khi có key Supabase.
- [x] **(S) FlashList** thay `FlatList` ở `RoomListScreen`, `MyBookingsScreen`, `ManageRoomsScreen`, `UsersScreen`, `ShiftBookingsScreen`.
  - Xong khi: test pass, cuộn đúng trên web và điện thoại.
- [ ] **(S) Đo hiệu năng ban đầu**: ghi lại fps khi cuộn danh sách phòng (Perf Monitor) để so sánh về sau.

## Phase 1: Clean Architecture (Milestone 1)

Đích đến:

```
src/
  domain/         entities, rules, interface repository
  application/    use case
  data/           repository implementation, seed, mapper
  presentation/   screens, components, navigation, Zustand (UI state)
  di/             nối interface với implementation
```

- [x] **(S)** Định nghĩa interface `BookingRepository`, `RoomRepository`, `UserRepository`, `PolicyRepository`, `ReminderService` trong `domain/`.
- [x] **(M)** Chuyển logic trong `store/useBookingStore.ts` sang use case: `CreateBooking`, `CancelBooking`, `CheckIn`, `MarkNoShow`, `ChangePresence`.
- [x] **(M)** Cài repository chạy trên AsyncStorage (hành vi giữ nguyên). Store không còn gọi nhau và không gọi thẳng `services/`.
  - Giữ tương thích dữ liệu đã lưu (key `vku-bookings`).
- [x] **(S)** Unit test cho từng use case với repository giả.
- [x] **(M)** Di chuyển thư mục UI vào `presentation/`. Làm thành PR riêng, chỉ đổi đường dẫn.
- [x] **(S)** Cập nhật mục Architecture trong `README.md`.

Xong khi: test cũ pass, `domain/` và `application/` không import React, Expo hay Zustand.

## Phase 2: Backend Supabase (Milestone 2)

- [x] **(S)** Tạo project Supabase, lưu URL và anon key trong `.env.local`. Không bao giờ đưa `service_role` key vào app.
- [x] **(M)** Schema và migration: `profiles`, `rooms`, `bookings`, `policy`.
- [x] **(S)** Chống đặt trùng ngay trong DB (cần extension `btree_gist`):
  ```sql
  EXCLUDE USING gist (room_id WITH =, tstzrange(start_at, end_at) WITH &&)
    WHERE (status IN ('confirmed', 'checked_in'))
  ```
- [x] **(M)** Supabase Auth thay mật khẩu plain-text. Ba vai trò: student, lab_staff, facility_manager.
- [x] **(M)** RLS cho từng bảng, theo đúng rule trong `domain/permissions.ts`. Có test cho trường hợp bị từ chối.
- [x] **(M)** Repository Supabase thay implementation local trong `di/`.
- [x] **(S)** Realtime: slot cập nhật giữa hai máy.
- [x] **(S)** Ảnh phòng và avatar lên Supabase Storage.

Xong khi: đặt phòng trên máy A thì máy B khoá slot đó, và hai yêu cầu trùng nhau chỉ có một cái thành công.

## Phase 3: Offline-first (Milestone 2)

- [x] **(S)** Thử `expo-sqlite` trên bản web trước. Nếu không ổn, dùng implementation riêng cho web.
- [x] **(M)** SQLite làm nguồn dữ liệu chính trên điện thoại.
- [x] **(M)** Bảng `outbox` ghi thao tác (tạo, huỷ, check-in), mỗi thao tác có id để gửi lại không bị lặp.
- [x] **(M)** Use case `SyncOutbox`, chạy khi NetInfo báo có mạng, có retry với backoff.
- [x] **(S)** UI hiện "Chờ đồng bộ" và thông báo khi server từ chối vì trùng lịch.
- [x] **(S)** Test: offline rồi online, gửi lại hai lần, bị trùng.

Xong khi: bật chế độ máy bay vẫn xem và đặt được, có mạng lại thì đồng bộ đúng.

## Phase 4: Material 3 và hiệu năng

- [x] **(S) Quyết định trước**: chuyển hẳn sang React Native Paper, hay giữ component hiện có và map `theme/tokens.ts` sang color role của M3. Cách thứ hai tốn ít công hơn.
- [x] **(S)** Cập nhật `DESIGN.md` và `AGENTS.md` (hiện quy định thiết kế Airbnb là chuẩn).
- [x] **(M–L)** Đổi token và component, cả light và dark.
- [x] **(S)** Accessibility: nhãn cho nút, vùng chạm tối thiểu 48dp, độ tương phản.
- [x] **(M)** Animation bằng Reanimated ở chỗ cần thiết.
- [ ] **(S)** Đo lại fps, so với số ở Phase 0, đưa vào báo cáo.

Nên làm trước Phase 5 để màn hình mới theo đúng chuẩn ngay từ đầu.

## Phase 5: Chức năng nghiệp vụ (Milestone 3)

- [x] **(S)** Development build (`expo-dev-client`, EAS). Push từ server không chạy đầy đủ trên Expo Go.
- [x] **(M)** Job trên server tự đánh dấu no-show sau 15 phút và giải phóng slot.
- [x] **(M)** Waitlist cho slot đã kín.
- [x] **(M)** Expo Push: báo cho người trong waitlist và cho staff của tòa.
- [x] **(S)** Maestro E2E cho luồng đặt phòng và check-in; Sentry ghi crash.

## Phase 6: AI và NLP (Milestone 3–4)

- [ ] **(S)** Chốt hướng NLP với giảng viên. Đề xuất: NLU intent + slot (PhoBERT).
- [x] **(L)** Dataset 1.000–2.000 câu, tập test viết tay riêng.
  - 1.700 câu sinh tự động (`ml/intent-train.tsv`), 104 câu test viết tay (`ml/intent-testset.tsv`).
- [x] **(M)** Baseline rule-based, fine-tune PhoBERT, so sánh và phân tích lỗi (thư mục `ml/`).
  - PhoBERT bị khoá (gated) trên Hugging Face nên fine-tune XLM-R thay thế: rule 76,9%, zero-shot 73,1%, fine-tune 92,3%, kết hợp 94,2% (`ml/README.md`). Slot vẫn trích bằng rule.
- [ ] **(M)** API model trên Hugging Face Spaces; app gọi qua interface `IntentParser`.
  - Đã có service (`ai-service/`) và Docker image chạy được; app gọi qua port `AiService`. Chưa deploy lên Spaces.
- [x] **(M)** Nhập lệnh bằng chữ, điền sẵn form, người dùng xác nhận, gọi `CreateBooking`.
- [x] **(M)** Nhận giọng nói (`expo-speech-recognition`), có phương án thay thế trên web.
  - Dùng `expo-audio` (native) và MediaRecorder (web), chuyển chữ bằng Whisper trên service. Chưa thử với micro thật và máy thật.
- [ ] **(M)** Streaming LLM làm trợ lý hội thoại, qua Edge Function (tuỳ chọn nếu NLU và giọng nói đã đạt tiêu chí 2).

**Rủi ro thời gian:** AI là tiêu chí bắt buộc và việc làm dataset tốn nhiều ngày. Dù code để sau, nên gom câu mẫu từ sớm, và kiểm tra hạn nộp môn NLP.

## Phase 7: Mở rộng (tuỳ chọn)

- [x] Đặt phòng theo nhóm.
- [x] Báo hỏng kèm ảnh.
- [x] Đặt lặp lại hàng tuần, xuất `.ics`.
- [ ] OCR thẻ sinh viên.

---

## Báo cáo milestone

| Báo cáo | Nội dung chính |
|---|---|
| 1 | Phase 0, 1: kiến trúc, CI, số đo hiệu năng ban đầu |
| 2 | Phase 2, 3: backend, offline, đồng bộ |
| 3 | Phase 4, 5 và phần dữ liệu, baseline của Phase 6 |
| 4 | Phase 6 hoàn chỉnh, đánh giá, demo |
