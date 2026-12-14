import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import type { AssistantStep, RoomSuggestion } from '../../../application/useCases';
import type { AssistantIntent, BookingSlots, VoiceClip } from '../../../domain/assistant/types';
import { formatDateKey, formatMinutes, formatRange } from '../../../domain/time';
import type { Booking, Policy } from '../../../domain/types';
import { captureError } from '../../../services/monitoring';
import { AppText } from '../../components/AppText';
import { bookingFailureMessage } from '../../components/bookingMessages';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { EQUIPMENT_LABEL, formatLocation, ROOM_TYPE_LABEL } from '../../components/labels';
import { RoomCodePlate } from '../../components/RoomCodePlate';
import { TextField } from '../../components/TextField';
import { useVoiceRecorder } from '../../hooks/useVoiceRecorder';
import { translate } from '../../i18n';
import type { ExploreStackParams } from '../../navigation/types';
import { useAssistantStore, type AssistantResult } from '../../store/useAssistantStore';
import { useBookingStore } from '../../store/useBookingStore';
import { usePolicyStore } from '../../store/usePolicyStore';
import { useRoomStore } from '../../store/useRoomStore';
import { themed } from '../../theme/themed';
import { colors, MIN_TOUCH_TARGET, radius, spacing } from '../../theme/tokens';

const EXAMPLES = [
  'Đặt phòng 6 người chiều mai từ 2 giờ đến 4 giờ, có máy chiếu',
  'Tìm chỗ yên tĩnh để tự học tối nay',
  'Huỷ lịch đặt ngày mai',
];

const INTENT_LABEL: Record<AssistantIntent, string> = {
  book_room: 'Đặt phòng',
  find_room: 'Tìm phòng',
  cancel_booking: 'Huỷ lịch',
  view_bookings: 'Xem lịch đã đặt',
  other: 'Chưa rõ yêu cầu',
};

const STEP_LABEL: Record<AssistantStep['name'], { model: string; rules: string }> = {
  transcribe: { model: 'Giọng nói → chữ (Whisper)', rules: 'Giọng nói → chữ' },
  slots: { model: 'Trích thông tin', rules: 'Trích thông tin (luật)' },
  intent: { model: 'Ý định (mô hình)', rules: 'Ý định (luật)' },
  ranking: { model: 'Xếp hạng phòng (MiniLM)', rules: 'Xếp hạng phòng (từ khoá)' },
};

const FAILURE_TEXT: Record<Exclude<AssistantResult, { ok: true }>['reason'], string> = {
  empty: 'Hãy nhập hoặc nói một yêu cầu.',
  forbidden: 'Chỉ tài khoản sinh viên mới dùng được trợ lý đặt phòng.',
  voice_unavailable: 'Nhận giọng nói cần máy chủ AI. Hãy gõ yêu cầu thay vì nói.',
  transcription_failed: 'Không nhận được giọng nói. Hãy thử nói lại hoặc gõ yêu cầu.',
  no_speech: 'Không nghe thấy tiếng nói. Hãy kiểm tra micro rồi nói lại.',
};

type Pending = { kind: 'book'; suggestion: RoomSuggestion } | { kind: 'cancel'; booking: Booking };
type Outcome = { tone: 'success' | 'error'; message: string };

function unavailableReason(availability: RoomSuggestion['availability'], policy: Policy): string {
  if (availability === 'no_free_slot') return translate('Hết khung giờ trống');
  if (availability === 'available') return translate('Còn trống');
  return translate(bookingFailureMessage(availability, policy));
}

const pct = (value: number) => `${Math.round(value * 100)}%`;

function describeSlots(slots: BookingSlots): string[] {
  const parts: string[] = [];
  if (slots.dateKey) parts.push(formatDateKey(slots.dateKey));
  if (slots.startMinutes !== undefined) {
    parts.push(slots.endMinutes !== undefined ? formatRange(slots.startMinutes, slots.endMinutes) : `từ ${formatMinutes(slots.startMinutes)}`);
  }
  if (slots.durationMinutes !== undefined) parts.push(`${slots.durationMinutes} phút`);
  if (slots.partySize !== undefined) parts.push(`${slots.partySize} người`);
  if (slots.roomCode) parts.push(`Phòng ${slots.roomCode}`);
  else if (slots.building) parts.push(`Toà ${slots.building}`);
  if (slots.roomType) parts.push(ROOM_TYPE_LABEL[slots.roomType]);
  parts.push(...slots.equipment.map((item) => EQUIPMENT_LABEL[item]));
  return parts;
}

export function AssistantScreen({ navigation }: NativeStackScreenProps<ExploreStackParams, 'Assistant'>) {
  const run = useAssistantStore((state) => state.run);
  const userId = useBookingStore((state) => state.session?.userId ?? null);
  const hasModels = useAssistantStore((state) => state.hasModels);
  const createBooking = useBookingStore((state) => state.createBooking);
  const cancelBooking = useBookingStore((state) => state.cancelBooking);
  const policy = usePolicyStore((state) => state.policy);
  const rooms = useRoomStore((state) => state.rooms);
  const recorder = useVoiceRecorder();

  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AssistantResult | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const analyse = async (input: { text: string } | { voice: VoiceClip }) => {
    setBusy(true);
    setPending(null);
    setOutcome(null);
    recorder.dismissError();
    try {
      const next = await run({ userId, ...input });
      setResult(next);
      if (next.ok && 'voice' in input) setText(next.text);
    } catch (error) {
      captureError(error, { feature: 'assistant', action: 'analyse' });
      setResult(null);
      setOutcome({ tone: 'error', message: 'Không thể hoàn tất thao tác. Vui lòng thử lại.' });
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = async () => {
    if (recorder.status === 'recording') {
      const clip = await recorder.stop();
      if (clip) await analyse({ voice: clip });
    } else {
      await recorder.start();
    }
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.kind === 'book') {
        const { suggestion } = pending;
        if (!suggestion.slot) return;
        const booked = await createBooking({ roomId: suggestion.room.id, dateKey: suggestion.dateKey, slot: suggestion.slot });
        setOutcome(
          booked.ok
            ? { tone: 'success', message: `Đã đặt ${suggestion.room.code}, ${formatRange(suggestion.slot.startMinutes, suggestion.slot.endMinutes)} ${formatDateKey(suggestion.dateKey)}. Mã: ${booked.booking.code}` }
            : { tone: 'error', message: bookingFailureMessage(booked.reason, policy) },
        );
      } else {
        await cancelBooking(pending.booking.id);
        setOutcome({ tone: 'success', message: 'Đã huỷ lịch. Khung giờ được mở lại cho người khác.' });
      }
      setResult(null);
    } catch (error) {
      captureError(error, { feature: 'assistant', action: pending.kind });
      setOutcome({ tone: 'error', message: 'Không thể hoàn tất thao tác. Vui lòng thử lại.' });
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  const recording = recorder.status === 'recording';
  const roomCode = (roomId: string) => rooms.find((room) => room.id === roomId)?.code ?? roomId;

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.modeRow}>
        <Ionicons name={hasModels ? 'sparkles' : 'cloud-offline-outline'} size={16} color={colors.onSurfaceVariant} />
        <AppText variant="captionSm" color="muted" style={styles.flex}>
          {hasModels ? 'Dùng mô hình AI: Whisper (giọng nói), bộ phân loại ý định, MiniLM (xếp hạng phòng).' : 'Chế độ ngoại tuyến: hiểu yêu cầu bằng luật, chưa nhận giọng nói.'}
        </AppText>
      </View>

      <TextField
        label="Bạn cần gì?"
        value={text}
        onChangeText={setText}
        placeholder="Ví dụ: đặt phòng 4 người sáng mai 9h"
        returnKeyType="send"
        onSubmitEditing={() => void analyse({ text })}
      />

      <View style={styles.actions}>
        <Button label={busy ? 'Đang phân tích…' : 'Phân tích'} onPress={() => void analyse({ text })} disabled={busy || recording || text.trim().length === 0} style={styles.flex} />
        {recorder.supported && hasModels ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate(recording ? 'Dừng ghi âm và gửi' : 'Nói yêu cầu')}
            accessibilityState={{ busy: recorder.status === 'processing', disabled: busy }}
            disabled={busy || recorder.status === 'processing'}
            onPress={() => void toggleMic()}
            style={[styles.mic, recording && styles.micActive]}
          >
            <Ionicons name={recording ? 'stop' : 'mic'} size={22} color={recording ? colors.onError : colors.onPrimaryContainer} />
          </Pressable>
        ) : null}
      </View>
      {recording ? (
        <AppText variant="captionSm" color="error" accessibilityLiveRegion="polite">
          Đang nghe… bấm nút vuông để gửi (tối đa 15 giây).
        </AppText>
      ) : null}
      {recorder.error ? (
        <AppText variant="captionSm" color="error">
          {recorder.error}
        </AppText>
      ) : null}

      {!result && !busy ? (
        <View style={styles.examples}>
          <AppText variant="caption" color="muted">
            Thử nhanh
          </AppText>
          {EXAMPLES.map((example) => (
            <Chip
              key={example}
              label={example}
              selected={false}
              onPress={() => {
                setText(example);
                void analyse({ text: example });
              }}
            />
          ))}
        </View>
      ) : null}

      {busy ? <ActivityIndicator color={colors.primary} style={styles.spinner} accessibilityLabel={translate('Đang phân tích…')} /> : null}

      {outcome ? (
        <View style={[styles.banner, outcome.tone === 'success' ? styles.bannerSuccess : styles.bannerError]} accessibilityLiveRegion="polite">
          <AppText variant="bodySm">{outcome.message}</AppText>
        </View>
      ) : null}

      {result && !result.ok ? (
        <View style={[styles.banner, styles.bannerError]}>
          <AppText variant="bodySm">{FAILURE_TEXT[result.reason]}</AppText>
        </View>
      ) : null}

      {result?.ok ? (
        <View style={styles.result}>
          <View style={styles.card}>
            <AppText variant="caption" color="muted">
              Mình hiểu là
            </AppText>
            <AppText variant="titleMd">
              {translate(INTENT_LABEL[result.intent.intent])} · {pct(result.intent.confidence)}
            </AppText>
            {describeSlots(result.slots).length > 0 ? (
              <View style={styles.slotRow}>
                {describeSlots(result.slots).map((part) => (
                  <View key={part} style={styles.slotPill}>
                    <AppText variant="captionSm">{part}</AppText>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={styles.trace}>
              {result.steps.map((step) => (
                <AppText key={step.name} variant="captionSm" color="muted">
                  {translate(STEP_LABEL[step.name][step.source])} · {step.ms} ms{step.fallbackReason ? ` · ${translate('dự phòng')}: ${step.fallbackReason}` : ''}
                </AppText>
              ))}
            </View>
          </View>

          {result.intent.intent === 'other' ? (
            <AppText variant="bodySm" color="muted">
              Mình chưa hiểu yêu cầu này. Hãy nói rõ ngày, giờ, số người hoặc thiết bị cần dùng.
            </AppText>
          ) : null}

          {(result.intent.intent === 'book_room' || result.intent.intent === 'find_room') && result.suggestions.length === 0 ? (
            <AppText variant="bodySm" color="muted">
              Không có phòng nào đáp ứng đủ yêu cầu. Thử bớt số người hoặc thiết bị.
            </AppText>
          ) : null}

          {result.suggestions.map((suggestion) => {
            const available = suggestion.availability === 'available' && suggestion.slot !== null;
            const confirming = pending?.kind === 'book' && pending.suggestion.room.id === suggestion.room.id;
            return (
              <View key={suggestion.room.id} style={styles.card}>
                <View style={styles.suggestionHeader}>
                  <RoomCodePlate code={suggestion.room.code} />
                  <View style={styles.flex}>
                    <AppText variant="titleSm">{suggestion.room.name}</AppText>
                    <AppText variant="captionSm" color="muted">
                      {formatLocation(suggestion.room)} · {suggestion.room.capacity} chỗ
                    </AppText>
                  </View>
                  <AppText variant="badge" color="muted" accessibilityLabel={`${translate('Độ phù hợp')} ${pct(suggestion.score)}`}>
                    {pct(suggestion.score)}
                  </AppText>
                </View>
                <AppText variant="bodySm" color={available ? 'successInk' : 'error'}>
                  {suggestion.slot
                    ? `${formatDateKey(suggestion.dateKey)}, ${formatRange(suggestion.slot.startMinutes, suggestion.slot.endMinutes)}`
                    : formatDateKey(suggestion.dateKey)}
                  {available
                    ? ` · ${translate('Còn trống')}`
                    : ` · ${unavailableReason(suggestion.availability, policy)}`}
                </AppText>
                {confirming ? (
                  <View style={styles.actions}>
                    <Button label="Xác nhận đặt" onPress={() => void confirm()} disabled={busy} style={styles.flex} />
                    <Button label="Huỷ" variant="secondary" onPress={() => setPending(null)} disabled={busy} />
                  </View>
                ) : (
                  <View style={styles.actions}>
                    {available ? <Button label="Đặt phòng này" onPress={() => setPending({ kind: 'book', suggestion })} style={styles.flex} /> : null}
                    <Button
                      label="Xem phòng"
                      variant="secondary"
                      onPress={() => navigation.navigate('RoomDetail', { roomId: suggestion.room.id, dateKey: suggestion.dateKey })}
                    />
                  </View>
                )}
              </View>
            );
          })}

          {(result.intent.intent === 'cancel_booking' || result.intent.intent === 'view_bookings') && result.bookings.length === 0 ? (
            <AppText variant="bodySm" color="muted">
              Không có lịch đặt sắp tới nào khớp yêu cầu.
            </AppText>
          ) : null}

          {result.bookings.map((booking) => {
            const confirming = pending?.kind === 'cancel' && pending.booking.id === booking.id;
            return (
              <View key={booking.id} style={styles.card}>
                <AppText variant="titleSm">
                  {roomCode(booking.roomId)} · {formatDateKey(booking.dateKey)}, {formatRange(booking.startMinutes, booking.endMinutes)}
                </AppText>
                {result.intent.intent === 'cancel_booking' ? (
                  confirming ? (
                    <View style={styles.actions}>
                      <Button label="Xác nhận huỷ" onPress={() => void confirm()} disabled={busy} style={styles.flex} />
                      <Button label="Giữ lại" variant="secondary" onPress={() => setPending(null)} disabled={busy} />
                    </View>
                  ) : (
                    <Button label="Huỷ lịch này" variant="secondary" onPress={() => setPending({ kind: 'cancel', booking })} />
                  )
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = themed(() => ({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  flex: { flex: 1 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  mic: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.primaryContainer,
  },
  micActive: { backgroundColor: colors.error },
  examples: { gap: spacing.sm, alignItems: 'flex-start' },
  spinner: { marginTop: spacing.md },
  banner: { padding: spacing.md, borderRadius: radius.md },
  bannerSuccess: { backgroundColor: colors.successSoft },
  bannerError: { backgroundColor: colors.errorContainer },
  result: { gap: spacing.md },
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLowest,
  },
  slotRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  slotPill: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.full, backgroundColor: colors.secondaryContainer },
  trace: { gap: spacing.xxs, paddingTop: spacing.xs },
  suggestionHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
}));
