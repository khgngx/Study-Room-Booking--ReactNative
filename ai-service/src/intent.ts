import type { TextClassificationPipeline, ZeroShotClassificationPipeline } from '@huggingface/transformers';

export const INTENTS = ['book_room', 'find_room', 'cancel_booking', 'view_bookings', 'other'] as const;
export type Intent = (typeof INTENTS)[number];

/**
 * Natural-language hypotheses scored by the NLI model. English hypotheses beat Vietnamese ones on
 * mDeBERTa-xnli for Vietnamese input (10/12 vs 9/12 on the probe set; see README "Model choice").
 */
const HYPOTHESIS: Record<Intent, string> = {
  book_room: 'booking a room',
  find_room: 'searching for an available room',
  cancel_booking: 'cancelling a booking',
  view_bookings: 'viewing my bookings',
  other: 'small talk',
};
const HYPOTHESIS_TEMPLATE = 'This request is about {}.';
const INTENT_BY_HYPOTHESIS = new Map(INTENTS.map((intent) => [HYPOTHESIS[intent], intent]));

export interface IntentPrediction {
  intent: Intent;
  confidence: number;
  scores: Record<Intent, number>;
}

export async function classifyIntent(
  classifier: ZeroShotClassificationPipeline,
  text: string,
): Promise<IntentPrediction> {
  const output = await classifier(text, INTENTS.map((intent) => HYPOTHESIS[intent]), {
    hypothesis_template: HYPOTHESIS_TEMPLATE,
  });
  const result = Array.isArray(output) ? output[0] : output;
  const scores = Object.fromEntries(INTENTS.map((intent) => [intent, 0])) as Record<Intent, number>;
  result.labels.forEach((label: string, index: number) => {
    const intent = INTENT_BY_HYPOTHESIS.get(label);
    if (intent) scores[intent] = round(result.scores[index]);
  });
  const best = INTENT_BY_HYPOTHESIS.get(result.labels[0]) ?? 'other';
  return { intent: best, confidence: scores[best], scores };
}

const round = (value: number) => Math.round(value * 1000) / 1000;

const isIntent = (label: string): label is Intent => (INTENTS as readonly string[]).includes(label);

/** Scores every intent with the fine-tuned classifier (softmax over its five labels). */
export async function classifyIntentFineTuned(classifier: TextClassificationPipeline, text: string): Promise<IntentPrediction> {
  const output = (await classifier(text, { top_k: null })) as { label: string; score: number }[];
  const scores = Object.fromEntries(INTENTS.map((intent) => [intent, 0])) as Record<Intent, number>;
  for (const { label, score } of output) {
    if (!isIntent(label)) throw new Error(`Fine-tuned model returned unknown label "${label}"; retrain with the current INTENTS.`);
    scores[label] = round(score);
  }
  const best = INTENTS.reduce((a, b) => (scores[b] > scores[a] ? b : a));
  return { intent: best, confidence: scores[best], scores };
}
