import { foldVietnamese } from './slotExtractor';
import type { AssistantIntent, BookingSlots, IntentPrediction } from './types';

interface IntentRule {
  intent: AssistantIntent;
  confidence: number;
  /** Tested against the folded (accent-free, lower-case) text. */
  pattern: RegExp;
}

// Order matters: "huỷ lịch đã đặt" is a cancellation even though it says "đặt".
const RULES: IntentRule[] = [
  { intent: 'cancel_booking', confidence: 0.9, pattern: /\b(huy|cancel|xoa lich|bo lich|khong dat nua|khong can phong)\b/ },
  {
    intent: 'view_bookings',
    confidence: 0.85,
    pattern: /\b(lich cua (toi|minh|em|tao)|da dat|xem lich|lich dat|my (bookings?|schedule)|what did i book)\b/,
  },
  { intent: 'book_room', confidence: 0.75, pattern: /\b(dat|book|giu|reserve|muon phong|can phong|lay phong)\b/ },
  {
    intent: 'find_room',
    confidence: 0.7,
    pattern: /\b(tim|con phong|phong nao|goi y|find|search|available|free room|any room|is there)\b/,
  },
];

/** Keyword baseline. Also the whole intent model when the AI service is unreachable. */
export function classifyIntentByRules(text: string, slots: BookingSlots): IntentPrediction & { matched: boolean } {
  const folded = foldVietnamese(text);
  // "trống" (free) folds to "trong" (in), so it is only trusted with its accent.
  const rule = RULES.find(({ pattern }) => pattern.test(folded)) ?? (/trống/.test(text.toLowerCase()) ? RULES[3] : undefined);
  if (rule) return { intent: rule.intent, confidence: rule.confidence, matched: true };
  // No keyword, but the text names a time or a room attribute: most likely a terse booking request.
  const saysWhen = slots.dateKey !== undefined || slots.startMinutes !== undefined;
  const saysWhat = slots.partySize !== undefined || slots.equipment.length > 0 || slots.roomType !== undefined;
  if (saysWhen || saysWhat) return { intent: saysWhen ? 'book_room' : 'find_room', confidence: 0.5, matched: false };
  return { intent: 'other', confidence: 0.4, matched: false };
}

/** Below this the zero-shot model is close to guessing among five labels (chance is 0.2). */
export const MODEL_CONFIDENCE_FLOOR = 0.45;
/** Only a near-certain model answer may overrule a keyword match. */
export const MODEL_OVERRIDE_CONFIDENCE = 0.9;

/**
 * Hybrid decision between the zero-shot model and the keyword rules. On ml/intent-testset.tsv a
 * matched keyword was right far more often than the model (which mixes up book/find/view on short
 * commands), so a keyword wins unless the model is near-certain. The model's job is the sentences
 * no keyword covers ("chỗ nào ngồi học được"), where the rules can only guess.
 * See ml/intent-eval.md for the numbers behind both thresholds.
 */
export function combineIntent(
  model: IntentPrediction | undefined,
  rules: IntentPrediction & { matched: boolean },
): { prediction: IntentPrediction; source: 'model' | 'rules' } {
  if (!model) return { prediction: rules, source: 'rules' };
  if (rules.matched) {
    // Agreement keeps the model's calibrated confidence rather than the rule's fixed one.
    const modelWins = model.intent === rules.intent || model.confidence >= MODEL_OVERRIDE_CONFIDENCE;
    return modelWins ? { prediction: model, source: 'model' } : { prediction: rules, source: 'rules' };
  }
  return model.confidence >= MODEL_CONFIDENCE_FLOOR ? { prediction: model, source: 'model' } : { prediction: rules, source: 'rules' };
}
