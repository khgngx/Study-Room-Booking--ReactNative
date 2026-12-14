/**
 * Compares intent strategies on the hand-written test set in ml/intent-testset.tsv: the app's keyword
 * baseline, zero-shot mDeBERTa, the fine-tuned classifier (when models/intent-classifier exists), and
 * the hybrid the app ships (rules combined with whichever model the service serves).
 * Writes ml/intent-eval.md. Usage: npm run eval (the model loads in-process; no server needed).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { loadConfig } from './config.ts';
import { classifyIntent, classifyIntentFineTuned, INTENTS, type Intent, type IntentPrediction } from './intent.ts';
import { ModelRegistry } from './models.ts';

// The app imports its own modules without extensions (Metro style); resolve those to .ts here.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.includes('/src/domain/')) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const root = new URL('../../', import.meta.url);
/** The slice of the app's domain/assistant module this script uses (it is typechecked in the app). */
interface AppAssistant {
  extractBookingSlots(text: string, now: Date): unknown;
  classifyIntentByRules(text: string, slots: unknown): { intent: Intent; confidence: number; matched: boolean };
  combineIntent(
    model: { intent: Intent; confidence: number },
    rules: { intent: Intent; confidence: number; matched: boolean },
  ): { prediction: { intent: Intent; confidence: number } };
}
const app = (await import(pathToFileURL(fileURLToPath(new URL('src/domain/assistant/index.ts', root))).href)) as AppAssistant;

const rows = readFileSync(new URL('ml/intent-testset.tsv', root), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => {
    const [text, gold] = line.split('\t');
    return { text, gold: gold as Intent };
  });

const config = loadConfig();
const models = new ModelRegistry(config);
const zeroShot = await models.intentClassifier();
const fineTuned = config.intentBackend === 'finetuned' ? await models.fineTunedIntentClassifier() : null;
const now = new Date(2026, 11, 14, 8, 0);

type Strategy = 'rules' | 'zero-shot' | 'fine-tuned' | 'hybrid';
const strategies: Strategy[] = fineTuned ? ['rules', 'zero-shot', 'fine-tuned', 'hybrid'] : ['rules', 'zero-shot', 'hybrid'];
const predictions: Record<Strategy, Intent[]> = { rules: [], 'zero-shot': [], 'fine-tuned': [], hybrid: [] };
const latencyMs: Record<'zero-shot' | 'fine-tuned', number> = { 'zero-shot': 0, 'fine-tuned': 0 };
const errors: string[] = [];

async function timed(key: keyof typeof latencyMs, run: () => Promise<IntentPrediction>): Promise<IntentPrediction> {
  const started = performance.now();
  const result = await run();
  latencyMs[key] += performance.now() - started;
  return result;
}

for (const { text, gold } of rows) {
  const rules = app.classifyIntentByRules(text, app.extractBookingSlots(text, now));
  const zero = await timed('zero-shot', () => classifyIntent(zeroShot, text));
  const tuned = fineTuned ? await timed('fine-tuned', () => classifyIntentFineTuned(fineTuned, text)) : null;
  // The hybrid uses whatever model the service would serve, exactly like the app.
  const served = tuned ?? zero;
  const hybrid = app.combineIntent(served, rules).prediction;
  predictions.rules.push(rules.intent);
  predictions['zero-shot'].push(zero.intent);
  if (tuned) predictions['fine-tuned'].push(tuned.intent);
  predictions.hybrid.push(hybrid.intent);
  if (hybrid.intent !== gold) errors.push(`| ${text} | ${gold} | ${rules.intent} | ${served.intent} (${served.confidence}) | ${hybrid.intent} |`);
}

function macroF1(predicted: Intent[]): number {
  const f1s = INTENTS.map((intent) => {
    const tp = predicted.filter((p, i) => p === intent && rows[i].gold === intent).length;
    const fp = predicted.filter((p, i) => p === intent && rows[i].gold !== intent).length;
    const fn = predicted.filter((p, i) => p !== intent && rows[i].gold === intent).length;
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
    return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  });
  return f1s.reduce((sum, value) => sum + value, 0) / f1s.length;
}

const accuracy = (predicted: Intent[]) => predicted.filter((p, i) => p === rows[i].gold).length / rows.length;
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

const report = [
  '# Intent evaluation',
  '',
  `Test set: \`ml/intent-testset.tsv\`, ${rows.length} hand-written sentences (Vietnamese and English), 5 intents.`,
  `Zero-shot: \`${config.intentModel}\` (q8). Fine-tuned: ${fineTuned ? `\`models/${config.fineTunedIntentModel}\` (q8, see intent-finetune-eval.md)` : 'not installed'}.`,
  `Hybrid = app rules combined with the ${fineTuned ? 'fine-tuned' : 'zero-shot'} model (the one the service serves).`,
  '',
  '| Strategy | Accuracy | Macro F1 | Mean latency (CPU) |',
  '|---|---|---|---|',
  ...strategies.map((s) => {
    // The hybrid costs one call to the served model; the rules add well under a millisecond.
    const key = s === 'hybrid' ? (fineTuned ? 'fine-tuned' : 'zero-shot') : s;
    const latency = key === 'rules' ? '< 1 ms' : `${Math.round(latencyMs[key] / rows.length)} ms`;
    return `| ${s} | ${pct(accuracy(predictions[s]))} | ${pct(macroF1(predictions[s]))} | ${latency} |`;
  }),
  '',
  '## Hybrid errors',
  '',
  errors.length === 0 ? 'None.' : '| Text | Gold | Rules | Model | Hybrid |\n|---|---|---|---|---|\n' + errors.join('\n'),
  '',
].join('\n');

writeFileSync(new URL('ml/intent-eval.md', root), report);
console.log(report);
