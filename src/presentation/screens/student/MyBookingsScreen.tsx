import { FlashList } from '@shopify/flash-list';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { BOOKING_STATUS_LABEL, formatLocation } from '../../components/labels';
import { EmptyState, Screen, screenStyles } from '../../components/Layout';
import { QRPassModal } from '../../components/QRPassModal';
import { PillBadge } from '../../components/StatusBadge';
import { bookingToIcs } from '../../../domain/exportIcs';
import { dateFromKey, formatDateKey, formatRange } from '../../../domain/time';
import type { Booking } from '../../../domain/types';
import { useNow } from '../../hooks/useNow';
import { useCanAct } from '../../hooks/usePresence';
import { confirmDestructive, showMessage } from '../../../services/dialog';
import { exportIcsFile } from '../../../services/exportFile';
import { useBookingStore } from '../../store/useBookingStore';
import { useRoomStore } from '../../store/useRoomStore';
import { selectPendingBookingIds, useSyncStore } from '../../store/useSyncStore';
import { themed } from '../../theme/themed';
import { colors, radius, spacing } from '../../theme/tokens';

type Tab = 'upcoming' | 'history';
const TABS: { key: Tab; label: string }[] = [
  { key: 'upcoming', label: 'Sắp tới' },
  { key: 'history', label: 'Lịch sử' },
];

export function MyBookingsScreen() {
  const userId = useBookingStore((state) => state.session?.userId);
  const bookings = useBookingStore((state) => state.bookings);
  const cancelBooking = useBookingStore((state) => state.cancelBooking);
  const rooms = useRoomStore((state) => state.rooms);
  const mutations = useSyncStore((state) => state.mutations);
  const pendingBookingIds = useMemo(() => new Set(selectPendingBookingIds(mutations)), [mutations]);
  const now = useNow();
  const canAct = useCanAct();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [pass, setPass] = useState<Booking | null>(null);

  const { upcoming, history } = useMemo(() => {
    const mine = bookings.filter((booking) => booking.userId === userId);
    const isUpcoming = (booking: Booking) =>
      (booking.status === 'confirmed' || booking.status === 'checked_in') &&
      dateFromKey(booking.dateKey, booking.endMinutes).getTime() > now.getTime();
    const byStart = (a: Booking, b: Booking) =>
      a.dateKey.localeCompare(b.dateKey) || a.startMinutes - b.startMinutes;
    return {
      upcoming: mine.filter(isUpcoming).sort(byStart),
      history: mine.filter((booking) => !isUpcoming(booking)).sort((a, b) => byStart(b, a)),
    };
  }, [bookings, userId, now]);

  const confirmCancel = (booking: Booking) => {
    confirmDestructive({
      title: 'Huỷ đặt phòng?',
      message: 'Khung giờ sẽ được mở lại cho người khác.',
      confirmLabel: 'Huỷ đặt phòng',
      cancelLabel: 'Giữ lại',
      onConfirm: () => {
        void cancelBooking(booking.id).catch(() => {
          showMessage('Không thực hiện được', 'Không kết nối được máy chủ. Vui lòng thử lại.');
        });
      },
    });
  };

  const addToCalendar = async (booking: Booking) => {
    try {
      const room = rooms.find((candidate) => candidate.id === booking.roomId);
      const ics = bookingToIcs(booking, room);
      const outcome = await exportIcsFile(`vku-${room?.code ?? booking.code}-${booking.dateKey}.ics`, ics);
      if (outcome === 'unavailable') {
        showMessage('Không thể xuất lịch', 'Thiết bị không hỗ trợ chia sẻ tệp lịch.');
      }
    } catch {
      showMessage('Không thể xuất lịch', 'Không thể hoàn tất thao tác. Vui lòng thử lại.');
    }
  };

  return (
    <Screen title="Lịch của tôi">
      <View style={styles.tabs}>
        {TABS.map(({ key, label }) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
            onPress={() => setTab(key)}
            style={[styles.tab, tab === key && styles.tabActive]}
          >
            <AppText variant="titleMd" color={tab === key ? 'ink' : 'muted'}>
              {label}
            </AppText>
          </Pressable>
        ))}
      </View>
      <FlashList
        data={tab === 'upcoming' ? upcoming : history}
        keyExtractor={(booking) => booking.id}
        extraData={{ tab, canAct, rooms, mutations }}
        contentContainerStyle={[screenStyles.content, styles.list]}
        ItemSeparatorComponent={BookingSeparator}
        ListEmptyComponent={
          <EmptyState
            icon="calendar-outline"
            title={tab === 'upcoming' ? 'Chưa có lượt đặt nào' : 'Chưa có lịch sử'}
            message={tab === 'upcoming' ? 'Vào mục Phòng để chọn phòng và khung giờ.' : 'Các lượt đặt đã qua sẽ hiện ở đây.'}
          />
        }
        renderItem={({ item }) => {
          const room = rooms.find((candidate) => candidate.id === item.roomId);
          return (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <AppText variant="displaySm" numberOfLines={2} style={styles.cardTitle}>
                  {room ? `${room.code} · ${room.name}` : 'Phòng đã bị xoá'}
                </AppText>
                <View style={styles.badges}>
                  {pendingBookingIds.has(item.id) ? <PillBadge label="Chờ đồng bộ" /> : null}
                  <PillBadge label={BOOKING_STATUS_LABEL[item.status]} />
                </View>
              </View>
              <AppText color="body">
                {formatDateKey(item.dateKey)} · {formatRange(item.startMinutes, item.endMinutes)}
              </AppText>
              {room ? (
                <AppText variant="bodySm" color="muted">
                  {formatLocation(room)}
                </AppText>
              ) : null}
              {item.groupMembers && item.groupMembers.length > 0 ? (
                <AppText variant="captionSm" color="muted">
                  Nhóm: {item.groupMembers.join(', ')}
                </AppText>
              ) : null}
              {tab === 'upcoming' ? (
                <View style={styles.actions}>
                  <Button label="Xem mã QR" variant="secondary" onPress={() => setPass(item)} style={styles.grow} />
                  <Button label="Xuất .ics" variant="tertiary" onPress={() => void addToCalendar(item)} />
                  {item.status === 'confirmed' ? (
                    <Button label="Huỷ" variant="tertiary" onPress={() => confirmCancel(item)} disabled={!canAct} />
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        }}
      />
      <QRPassModal
        booking={pass}
        room={rooms.find((candidate) => candidate.id === pass?.roomId)}
        onClose={() => setPass(null)}
      />
    </Screen>
  );
}

function BookingSeparator() {
  return <View style={styles.separator} />;
}

const styles = themed(() => ({
  tabs: {
    flexDirection: 'row',
    gap: spacing.lg,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  tab: { paddingVertical: spacing.md, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.ink },
  list: { paddingTop: spacing.lg },
  separator: { height: spacing.base },
  card: {
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.canvas,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  badges: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  cardTitle: { flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginTop: spacing.md },
  grow: { flex: 1 },
}));
