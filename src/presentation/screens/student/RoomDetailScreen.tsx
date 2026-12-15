import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { CalendarButton, DateNavigator } from '../../components/DateNavigator';
import { TextField } from '../../components/TextField';
import { PresencePill } from '../../components/PresencePill';
import { CustomTimeSheet } from '../../components/CustomTimeSheet';
import { DaySchedule, scheduleOffset, type ScheduleBooking } from '../../components/DaySchedule';
import { Hatch } from '../../components/Hatch';
import { EQUIPMENT_ICON, EQUIPMENT_LABEL, formatLocation, givenName, ROOM_TYPE_LABEL } from '../../components/labels';
import { bookingFailureMessage as failureMessage, formatOpeningHours, type BookingFailure } from '../../components/bookingMessages';
import { Divider, EmptyState, ReadOnlyBanner } from '../../components/Layout';
import { QRPassModal } from '../../components/QRPassModal';
import { ROOM_TONE_DOT } from '../../components/RoomCard';
import { RoomCodePlate } from '../../components/RoomCodePlate';
import { getRoomDayStatus } from '../../components/roomDayStatus';
import { PillBadge } from '../../components/StatusBadge';
import {
  countRemainingBookings,
  BOOKING_HORIZON_DAYS,
  getSlotAvailability,
  isActive,
  MIN_BOOKING_MINUTES,
  overlaps,
  sameRange,
  validateBookingRange,
  type MinuteRange,
  type SlotAvailability,
} from '../../../domain/conflict';
import { normalizeGroupMembers } from '../../../domain/recurrence';
import { toggleSelection } from '../../../domain/selection';
import { generateSlots } from '../../../domain/slots';
import { dateFromKey, formatDateKey, formatDuration, formatMinutes, formatRange, minutesOfDay, nextDateKeys } from '../../../domain/time';
import { getDayRange, getDaySegments, getScheduleStart, subtractRanges } from '../../../domain/timeline';
import type { Booking } from '../../../domain/types';
import { useNow } from '../../hooks/useNow';
import { useCanAct } from '../../hooks/usePresence';
import type { ExploreStackParams } from '../../navigation/types';
import { confirmDestructive, showMessage } from '../../../services/dialog';
import { pickImage, resolveImage } from '../../../services/images';
import { useAccountStore } from '../../store/useAccountStore';
import { useBookingStore } from '../../store/useBookingStore';
import { useMaintenanceReportStore } from '../../store/useMaintenanceReportStore';
import { usePolicyStore } from '../../store/usePolicyStore';
import { useRoomStore } from '../../store/useRoomStore';
import { useWaitlistStore } from '../../store/useWaitlistStore';
import { themed } from '../../theme/themed';
import { colors, radius, spacing } from '../../theme/tokens';

type IconName = keyof typeof Ionicons.glyphMap;


/** Custom times default to the next five-minute mark, so "now" is never offered as a start. */
const NEXT_START_STEP = 5;

export function RoomDetailScreen({ navigation, route }: NativeStackScreenProps<ExploreStackParams, 'RoomDetail'>) {
  const insets = useSafeAreaInsets();
  const room = useRoomStore((state) => state.rooms.find((candidate) => candidate.id === route.params.roomId));
  const bookings = useBookingStore((state) => state.bookings);
  const userId = useBookingStore((state) => state.session?.userId);
  const createBooking = useBookingStore((state) => state.createBooking);
  const createRecurringBooking = useBookingStore((state) => state.createRecurringBooking);
  const cancelBooking = useBookingStore((state) => state.cancelBooking);
  const submitReport = useMaintenanceReportStore((state) => state.submitReport);
  const users = useAccountStore((state) => state.users);
  const policy = usePolicyStore((state) => state.policy);
  const waitlistEntries = useWaitlistStore((state) => state.entries);
  const joinWaitlist = useWaitlistStore((state) => state.joinWaitlist);
  const leaveWaitlist = useWaitlistStore((state) => state.leaveWaitlist);
  const now = useNow();
  const canAct = useCanAct();

  const dateKeys = useMemo(() => nextDateKeys(now, BOOKING_HORIZON_DAYS + 1), [now]);
  const [pickedDate, setPickedDate] = useState(route.params.dateKey ?? dateKeys[0]);
  // If the app stays open past midnight the picked day can fall off the strip.
  const dateKey = dateKeys.includes(pickedDate) ? pickedDate : dateKeys[0];
  const isToday = dateKey === dateKeys[0];
  const [selections, setSelections] = useState<MinuteRange[]>([]);
  // `replaces` is the custom time being re-edited, so saving swaps it instead of adding another.
  const [customizing, setCustomizing] = useState<{ range: MinuteRange; replaces: MinuteRange | null } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pass, setPass] = useState<Booking | null>(null);
  const [repeatWeeks, setRepeatWeeks] = useState<1 | 2>(1);
  const [groupInput, setGroupInput] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [reportPhoto, setReportPhoto] = useState<string | undefined>();
  const [sendingReport, setSendingReport] = useState(false);
  const [waitlistBusyKey, setWaitlistBusyKey] = useState<string | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  // Where the schedule sits inside the scroll content: its section, then its place in that section.
  const scheduleTop = useRef({ section: 0, schedule: 0 });

  const roomName = room?.name ?? '';
  const changeDate = useCallback((next: string) => {
    setPickedDate(next);
    setSelections([]);
  }, []);
  // The calendar joins the presence pill in the stack header, as it does on the tab roots.
  useLayoutEffect(
    () =>
      navigation.setOptions({
        title: roomName,
        headerRight: () => (
          <View style={styles.headerActions}>
            <CalendarButton dateKeys={dateKeys} selected={dateKey} onSelect={changeDate} />
            <PresencePill />
          </View>
        ),
      }),
    [navigation, roomName, dateKeys, dateKey, changeDate],
  );

  const nowMinutes = isToday ? minutesOfDay(now) : null;
  const slots = useMemo(() => generateSlots(policy), [policy]);
  const dayRange = useMemo(() => getDayRange(policy), [policy]);
  const availability = useMemo(() => {
    const map: Record<string, SlotAvailability> = {};
    if (!room || !userId) return map;
    for (const slot of slots) {
      map[slot.id] = getSlotAvailability({ room, dateKey, slot, bookings, userId, policy, now });
    }
    return map;
  }, [room, userId, slots, dateKey, bookings, policy, now]);
  const held = useMemo(
    () =>
      bookings
        .filter((booking) => booking.roomId === room?.id && booking.dateKey === dateKey && isActive(booking))
        .map((booking): ScheduleBooking => {
          const holder = users.find((user) => user.id === booking.userId);
          const mine = booking.userId === userId;
          return {
            id: booking.id,
            startMinutes: booking.startMinutes,
            endMinutes: booking.endMinutes,
            mine,
            holder: holder ? givenName(holder.name) : undefined,
            // Same rule as Lịch của tôi: only a booking not yet checked in or over can be given up.
            cancellable: mine && canAct && booking.status === 'confirmed' && dateFromKey(booking.dateKey, booking.endMinutes) > now,
          };
        }),
    [bookings, room?.id, dateKey, users, userId, canAct, now],
  );

  const bookedSlotsByOthers = useMemo(
    () => slots.filter((slot) => availability[slot.id] === 'booked'),
    [slots, availability],
  );
  const activeWaitlistBySlot = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of waitlistEntries) {
      if (entry.status === 'waiting' && entry.userId === userId && entry.roomId === room?.id && entry.dateKey === dateKey) {
        map.set(`${entry.startMinutes}-${entry.endMinutes}`, entry.id);
      }
    }
    return map;
  }, [waitlistEntries, userId, room?.id, dateKey]);

  const toggleWaitlist = async (slot: MinuteRange) => {
    if (!room || !userId) return;
    const key = `${slot.startMinutes}-${slot.endMinutes}`;
    if (waitlistBusyKey === key) return;
    setWaitlistBusyKey(key);
    try {
      const existingId = activeWaitlistBySlot.get(key);
      if (existingId) {
        await leaveWaitlist({ userId, entryId: existingId });
        return;
      }
      const result = await joinWaitlist({ userId, roomId: room.id, dateKey, slot });
      if (result.ok) {
        showMessage('Đã vào hàng chờ', 'Ứng dụng sẽ báo ngay khi khung giờ này trống.');
      }
    } catch {
      showMessage('Không thực hiện được', 'Không kết nối được máy chủ. Vui lòng thử lại.');
    } finally {
      setWaitlistBusyKey(null);
    }
  };

  if (!room) {
    return <EmptyState icon="alert-circle-outline" title="Không tìm thấy phòng" message="Phòng này có thể đã bị xoá." />;
  }

  const status = getRoomDayStatus({ room, bookings, dateKey, isToday, policy, slots, now });
  const scheduleStart = getScheduleStart(dayRange, nowMinutes);
  const hidesPast = slots.some((slot) => slot.startMinutes < scheduleStart);

  /** The same checks the store runs, so the screen never offers a time that would be refused. */
  const rejectionOf = (range: MinuteRange): BookingFailure | null => {
    if (!userId) return 'forbidden';
    const shape = validateBookingRange(range, policy);
    if (shape) return shape;
    const state = getSlotAvailability({ room, dateKey, slot: range, bookings, userId, policy, now });
    return state === 'available' ? null : state;
  };

  const remaining = userId ? countRemainingBookings({ dateKey, bookings, userId, policy }) : 0;
  // A time picked earlier may have been taken or expired since.
  const activeSelections = selections
    .filter((picked) => rejectionOf(picked) === null)
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .slice(0, remaining);
  const selectedMinutes = activeSelections.reduce((total, picked) => total + picked.endMinutes - picked.startMinutes, 0);
  const limitMessage = `Mỗi ngày bạn được đặt tối đa ${policy.maxBookingsPerDay} ca. Bỏ bớt một ca đang chọn để chọn ca khác.`;
  const isWholeSlot = (range: MinuteRange) => slots.some((slot) => sameRange(slot, range));
  const withoutRange = (range: MinuteRange | null) => activeSelections.filter((picked) => !range || !sameRange(picked, range));

  // What is still bookable inside slots that a booking or a custom time only partly covers.
  const carved = [...held, ...activeSelections.filter((picked) => !isWholeSlot(picked))];
  const gaps = slots
    .filter((slot) => carved.some((taken) => overlaps(taken, slot)))
    .flatMap((slot) => subtractRanges(slot, carved))
    .map((gap) => ({ ...gap, startMinutes: Math.max(gap.startMinutes, nowMinutes ?? 0) }))
    .filter((gap) => gap.endMinutes - gap.startMinutes >= MIN_BOOKING_MINUTES);

  const toggleRange = (range: MinuteRange) => {
    const outcome = toggleSelection(activeSelections, range, remaining);
    if (outcome.ok) setSelections(outcome.selections);
    else showMessage('Đã chọn đủ số ca', limitMessage);
  };

  /** Why a typed time cannot join the selection, or null when it can. */
  const customTimeProblem = (range: MinuteRange): string | null => {
    const reason = rejectionOf(range);
    if (reason) return failureMessage(reason, policy);
    const others = withoutRange(customizing?.replaces ?? null);
    if (others.some((picked) => overlaps(picked, range))) return 'Khoảng giờ này trùng với một ca bạn đang chọn.';
    return others.length >= remaining ? limitMessage : null;
  };

  const openCustomizer = (pressed: MinuteRange) => {
    // Holding a block a custom time sits in re-opens that time rather than starting a new one.
    const editing = activeSelections.find((picked) => !isWholeSlot(picked) && overlaps(picked, pressed));
    if (editing) {
      setCustomizing({ range: editing, replaces: editing });
      return;
    }
    const earliest = nowMinutes === null ? pressed.startMinutes : Math.ceil((nowMinutes + 1) / NEXT_START_STEP) * NEXT_START_STEP;
    const startMinutes = Math.min(Math.max(pressed.startMinutes, earliest), pressed.endMinutes);
    setCustomizing({ range: { startMinutes, endMinutes: pressed.endMinutes }, replaces: null });
  };

  const applyCustomTime = (range: MinuteRange) => {
    setSelections([...withoutRange(customizing?.replaces ?? null), range]);
    setCustomizing(null);
    // The chosen time is often far from the block that was held, so bring it into view.
    const visible = { startMinutes: scheduleStart, endMinutes: dayRange.endMinutes };
    const y = scheduleTop.current.section + scheduleTop.current.schedule + scheduleOffset(visible, range.startMinutes) - spacing.xl;
    scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: true });
  };

  const confirmCancel = (bookingId: string) => {
    const booking = bookings.find((candidate) => candidate.id === bookingId);
    if (!booking) return;
    confirmDestructive({
      title: 'Huỷ ca đã đặt?',
      message: `${formatRange(booking.startMinutes, booking.endMinutes)}, ${formatDateKey(booking.dateKey)}. Khung giờ sẽ được mở lại cho người khác.`,
      confirmLabel: 'Huỷ ca',
      cancelLabel: 'Giữ lại',
      onConfirm: () => {
        void cancelBooking(booking.id).catch(() => {
          showMessage('Không thực hiện được', 'Không kết nối được máy chủ. Vui lòng thử lại.');
        });
      },
    });
  };

  const book = async () => {
    if (submitting || activeSelections.length === 0) return;
    setSubmitting(true);
    const booked: Booking[] = [];
    const failures: string[] = [];
    const groupMembers = normalizeGroupMembers(groupInput);
    try {
      // One at a time: each booking is checked against the ones just made.
      for (const slot of activeSelections) {
        if (repeatWeeks > 1) {
          const series = await createRecurringBooking({
            roomId: room.id,
            startDateKey: dateKey,
            slot,
            weeks: repeatWeeks,
            groupMembers,
          });
          booked.push(...series.created);
          for (const skip of series.skipped) {
            failures.push(`${formatDateKey(skip.dateKey)} ${formatRange(slot.startMinutes, slot.endMinutes)}: ${failureMessage(skip.reason, policy)}`);
          }
        } else {
          const result = await createBooking({ roomId: room.id, dateKey, slot, groupMembers });
          if (result.ok) booked.push(result.booking);
          else failures.push(`${formatRange(slot.startMinutes, slot.endMinutes)}: ${failureMessage(result.reason, policy)}`);
        }
      }
    } catch {
      failures.push('Không kết nối được máy chủ. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
    if (booked.length > 0 || failures.length === 0) {
      setSelections([]);
      setGroupInput('');
      setRepeatWeeks(1);
    }
    if (failures.length > 0) {
      const title = booked.length > 0 ? `Đã đặt ${booked.length} ca` : 'Chưa đặt được phòng';
      showMessage(title, failures.join('\n'));
    } else if (booked.length === 1) {
      setPass(booked[0]);
    } else if (booked.length > 1) {
      showMessage(`Đã đặt ${booked.length} ca`, 'Mỗi ca có một mã QR riêng. Mở tab Lịch của tôi để lấy mã khi check-in.');
    }
  };

  const attachReportPhoto = async () => {
    try {
      const uri = await pickImage('issue');
      if (uri) setReportPhoto(uri);
    } catch {
      showMessage('Chưa đổi được ảnh', 'Không đọc được ảnh vừa chọn. Vui lòng thử ảnh khác.');
    }
  };

  const sendReport = async () => {
    if (!room || sendingReport) return;
    setSendingReport(true);
    try {
      const result = await submitReport({
        userId: userId ?? null,
        roomId: room.id,
        description: reportText,
        photoUrl: reportPhoto,
      });
      if (!result.ok) {
        const message =
          result.reason === 'invalid_description'
            ? 'Vui lòng mô tả sự cố ít nhất 3 ký tự.'
            : result.reason === 'inactive'
              ? failureMessage('inactive', policy)
              : result.reason === 'room_not_found'
                ? 'Phòng này có thể đã bị xoá.'
                : 'Không thể hoàn tất thao tác. Vui lòng thử lại.';
        showMessage('Chưa gửi được báo hỏng', message);
        return;
      }
      setReportOpen(false);
      setReportText('');
      setReportPhoto(undefined);
      showMessage('Đã gửi báo hỏng', 'Nhân viên phụ trách toà nhà sẽ kiểm tra phòng sớm.');
    } catch {
      showMessage('Chưa gửi được báo hỏng', 'Không kết nối được máy chủ. Vui lòng thử lại.');
    } finally {
      setSendingReport(false);
    }
  };

  return (
    <View style={styles.screen}>
      <DateNavigator
        dateKeys={dateKeys}
        selected={dateKey}
        onSelect={changeDate}
      />
      <Divider />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll}>
        <View style={styles.section}>
          <View style={styles.hero}>
            <Image source={resolveImage(room.imageUrl)} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityLabel={`Ảnh phòng ${room.code}`} />
            <PillBadge floating label={status.label} dotColor={colors[ROOM_TONE_DOT[status.tone]]} style={styles.heroBadge} />
            <View style={styles.heroPlate}>
              <RoomCodePlate code={room.code} size="lg" />
            </View>
          </View>
          <View style={styles.heading}>
            <AppText variant="microLabel" color="accentInk">
              {ROOM_TYPE_LABEL[room.type].toUpperCase()}
            </AppText>
            <AppText variant="displayLg" accessibilityRole="header">
              {room.name}
            </AppText>
          </View>
          <View style={styles.facts}>
            <Fact icon="location-outline" label={formatLocation(room)} />
            <Fact icon="people-outline" label={`${room.capacity} chỗ`} />
            {room.equipment.map((item) => (
              <Fact key={item} icon={EQUIPMENT_ICON[item]} label={EQUIPMENT_LABEL[item]} />
            ))}
          </View>
          {room.description ? <AppText color="body">{room.description}</AppText> : null}
          <Button
            label="Báo hỏng thiết bị"
            variant="secondary"
            disabled={!canAct}
            onPress={() => setReportOpen(true)}
          />
        </View>

        {room.underMaintenance ? (
          <EmptyState icon="construct-outline" title="Phòng đang bảo trì" message="Chưa nhận đặt phòng cho đến khi bảo trì xong. Bạn thử chọn phòng khác nhé." />
        ) : slots.length === 0 ? (
          <EmptyState icon="time-outline" title="Chưa mở khung giờ" message="Phòng chưa có khung giờ nào để đặt." />
        ) : (
          <View style={styles.section} onLayout={(event) => (scheduleTop.current.section = event.nativeEvent.layout.y)}>
            <View style={styles.sectionHeader}>
              <AppText variant="displaySm" accessibilityRole="header" style={styles.grow}>
                Chọn khung giờ
              </AppText>
              <View style={styles.quota}>
                <AppText variant="caption" color="successInk">
                  Còn {remaining - activeSelections.length}/{policy.maxBookingsPerDay} ca
                </AppText>
              </View>
            </View>
            <View style={styles.tip}>
              <Ionicons name="bulb-outline" size={18} color={colors.accentInk} />
              <AppText variant="captionSm" color="body" style={styles.grow}>
                Chạm một khung để chọn, chạm lần nữa để bỏ. {Platform.OS === 'web' ? 'Nhấn giữ hoặc chuột phải' : 'Nhấn giữ'} để tự chỉnh giờ bắt đầu và kết thúc. Chạm vào ca của bạn để huỷ.
              </AppText>
            </View>
            <View style={styles.legend}>
              <Legend label="Trống" swatch={styles.swatchFree} />
              <Legend label="Đang chọn" swatch={styles.swatchSelected} />
              <Legend label="Của bạn" swatch={styles.swatchMine} />
              <Legend label="Đã đặt" swatch={styles.swatchBooked} />
              <Legend label="Ngoài giờ" swatch={styles.swatchClosed} hatched />
            </View>
            {hidesPast ? (
              <AppText variant="captionSm" color="muted">
                Đã ẩn các khung trước {formatMinutes(scheduleStart)} vì đã qua.
              </AppText>
            ) : null}
            <View onLayout={(event) => (scheduleTop.current.schedule = event.nativeEvent.layout.y)}>
              <DaySchedule
                range={{ startMinutes: scheduleStart, endMinutes: dayRange.endMinutes }}
                slots={slots}
                availability={availability}
                bookings={held}
                gaps={gaps}
                closed={getDaySegments(room, bookings, dateKey, policy).closed}
                selections={activeSelections}
                nowMinutes={nowMinutes}
                onSelect={toggleRange}
                onCustomize={openCustomizer}
                onCancelBooking={confirmCancel}
              />
            </View>
            <AppText variant="captionSm" color="muted">
              Mỗi ngày bạn được đặt tối đa {policy.maxBookingsPerDay} ca, mỗi ca không quá {formatDuration(policy.slotMinutes)}.
            </AppText>
            <View style={styles.waitlistBox}>
              <AppText variant="titleSm" accessibilityRole="header">
                Tuỳ chọn nhóm & lặp hàng tuần
              </AppText>
              <View style={styles.repeatRow}>
                <Chip label="Một lần" selected={repeatWeeks === 1} onPress={() => setRepeatWeeks(1)} />
                <Chip label="Lặp 2 tuần" selected={repeatWeeks === 2} onPress={() => setRepeatWeeks(2)} />
              </View>
              <TextField
                label="Thành viên nhóm (tuỳ chọn)"
                value={groupInput}
                onChangeText={setGroupInput}
                placeholder="23IT002, 23IT003"
              />
            </View>
            {bookedSlotsByOthers.length > 0 ? (
              <View style={styles.waitlistBox}>
                <AppText variant="titleSm" accessibilityRole="header">
                  Hàng chờ khung giờ đã kín
                </AppText>
                <AppText variant="captionSm" color="muted">
                  Đăng ký nhận thông báo nếu người đặt trước huỷ hoặc vắng mặt sau 15 phút.
                </AppText>
                {bookedSlotsByOthers.map((slot) => {
                  const waitingId = activeWaitlistBySlot.get(`${slot.startMinutes}-${slot.endMinutes}`);
                  return (
                    <View key={slot.id} style={styles.waitlistRow}>
                      <AppText variant="bodySm" style={styles.grow}>
                        {formatRange(slot.startMinutes, slot.endMinutes)}
                      </AppText>
                      <Button
                        label={waitingId ? 'Rời hàng chờ' : 'Vào hàng chờ'}
                        variant={waitingId ? 'tertiary' : 'secondary'}
                        disabled={!canAct || waitlistBusyKey === `${slot.startMinutes}-${slot.endMinutes}`}
                        onPress={() => void toggleWaitlist(slot)}
                      />
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>

      {canAct ? null : <ReadOnlyBanner />}
      <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.base }]}>
        {activeSelections.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.picks}>
            {activeSelections.map((picked) => (
              <Pressable
                key={picked.startMinutes}
                accessibilityRole="button"
                accessibilityLabel={`Bỏ chọn ${formatRange(picked.startMinutes, picked.endMinutes)}`}
                onPress={() => setSelections(withoutRange(picked))}
                style={styles.pick}
              >
                <AppText variant="caption" color="primaryActive">
                  {formatRange(picked.startMinutes, picked.endMinutes)}
                </AppText>
                <Ionicons name="close" size={14} color={colors.primaryActive} />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <View style={styles.barRow}>
          <View style={styles.barText}>
            <AppText variant="titleMd" numberOfLines={1}>
              {activeSelections.length > 0 ? `${activeSelections.length} ca · ${formatDuration(selectedMinutes)}` : 'Chưa chọn khung giờ'}
            </AppText>
            <AppText variant="bodySm" color="muted" numberOfLines={1}>
              {formatDateKey(dateKey)}
            </AppText>
          </View>
          <Button
            label={submitting ? 'Đang đặt…' : activeSelections.length > 1 ? `Đặt ${activeSelections.length} ca` : 'Đặt phòng'}
            onPress={() => void book()}
            disabled={activeSelections.length === 0 || submitting || !canAct}
          />
        </View>
      </View>

      <CustomTimeSheet
        initial={customizing?.range ?? null}
        rules={`Giờ mở cửa ${formatOpeningHours(policy)}. Mỗi ca tối đa ${formatDuration(policy.slotMinutes)}.`}
        validate={customTimeProblem}
        onConfirm={applyCustomTime}
        onClose={() => setCustomizing(null)}
      />
      <QRPassModal booking={pass} room={room} onClose={() => setPass(null)} />
      <Modal visible={reportOpen} transparent animationType="slide" onRequestClose={() => setReportOpen(false)}>
        <Pressable accessibilityLabel="Đóng" style={styles.reportScrim} onPress={() => setReportOpen(false)} />
        <View style={[styles.reportSheet, { paddingBottom: insets.bottom + spacing.lg }]}>
          <AppText variant="displaySm" accessibilityRole="header">
            Báo hỏng thiết bị
          </AppText>
          <TextField
            label="Mô tả sự cố"
            value={reportText}
            onChangeText={setReportText}
            placeholder="Máy chiếu không lên, điều hoà yếu…"
            multiline
          />
          <View style={styles.repeatRow}>
            <Button label={reportPhoto ? 'Đổi ảnh sự cố' : 'Đính kèm ảnh'} variant="secondary" onPress={() => void attachReportPhoto()} style={styles.grow} />
            <Button label="Gửi báo hỏng" disabled={sendingReport} onPress={() => void sendReport()} style={styles.grow} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Fact({ icon, label }: { icon: IconName; label: string }) {
  return (
    <View style={styles.fact}>
      <Ionicons name={icon} size={16} color={colors.ink} />
      <AppText variant="caption">{label}</AppText>
    </View>
  );
}

function Legend({ label, swatch, hatched = false }: { label: string; swatch: object; hatched?: boolean }) {
  return (
    <View style={styles.item}>
      <View style={[styles.swatch, swatch]}>{hatched ? <Hatch /> : null}</View>
      <AppText variant="captionSm" color="muted">
        {label}
      </AppText>
    </View>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  scroll: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  section: { paddingTop: spacing.lg, gap: spacing.md },
  grow: { flex: 1 },
  hero: { height: 184, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceStrong },
  heroBadge: { position: 'absolute', top: spacing.md, left: spacing.md, maxWidth: '80%' },
  heroPlate: { position: 'absolute', left: spacing.md, bottom: spacing.md },
  heading: { gap: spacing.xs },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + spacing.xxs,
    paddingVertical: spacing.xs + spacing.xxs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceSoft,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  quota: { paddingVertical: spacing.xs, paddingHorizontal: spacing.md, borderRadius: radius.full, backgroundColor: colors.successSoft },
  tip: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.accentSoft },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.base, rowGap: spacing.sm },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + spacing.xxs },
  swatch: { width: 16, height: 16, borderRadius: radius.xs, borderWidth: 1, borderColor: 'transparent', overflow: 'hidden' },
  swatchFree: { borderColor: colors.success, backgroundColor: colors.successSoft },
  swatchSelected: { backgroundColor: colors.primaryActive },
  swatchMine: { backgroundColor: colors.successInk },
  swatchBooked: { backgroundColor: colors.surfaceStrong, borderColor: colors.hairline },
  swatchClosed: { backgroundColor: colors.surfaceSoft },
  bar: {
    gap: spacing.md,
    paddingTop: spacing.base,
    paddingHorizontal: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    backgroundColor: colors.canvas,
  },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.base },
  barText: { flex: 1 },
  picks: { gap: spacing.sm },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  waitlistBox: {
    gap: spacing.sm,
    padding: spacing.base,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLow,
  },
  waitlistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  repeatRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  reportScrim: { flex: 1, backgroundColor: colors.scrim },
  reportSheet: {
    gap: spacing.base,
    padding: spacing.lg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.surfaceContainerLow,
  },
}));
