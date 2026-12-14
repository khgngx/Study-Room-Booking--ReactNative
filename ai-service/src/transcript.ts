/** A phrase repeated this many times in a row is a decoding loop, not something a person said. */
const MIN_LOOP_REPEATS = 3;
const MAX_PHRASE_WORDS = 8;

const normalize = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Whisper can get stuck repeating one phrase ("một mục tiêu, một mục tiêu, …") on noise or near
 * silence. Collapses any run of 3+ consecutive copies of a 1–8 word phrase into a single copy,
 * comparing words case- and punctuation-insensitively; ordinary text passes through unchanged.
 */
export function collapseRepeatedPhrases(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  const keys = words.map(normalize);
  const kept: string[] = [];
  let index = 0;
  while (index < words.length) {
    const loop = findLoop(keys, index);
    if (loop) {
      kept.push(...words.slice(index, index + loop.size));
      index += loop.size * loop.repeats;
    } else {
      kept.push(words[index]);
      index++;
    }
  }
  // A collapsed loop keeps the separator that followed its first copy ("một mục tiêu,").
  return kept.join(' ').replace(/[\s,;]+$/u, '');
}

/** The shortest phrase starting at `start` that repeats back to back at least MIN_LOOP_REPEATS times. */
function findLoop(keys: string[], start: number): { size: number; repeats: number } | null {
  for (let size = 1; size <= MAX_PHRASE_WORDS && start + size * MIN_LOOP_REPEATS <= keys.length; size++) {
    let repeats = 1;
    while (sameWords(keys, start, start + repeats * size, size)) repeats++;
    if (repeats >= MIN_LOOP_REPEATS) return { size, repeats };
  }
  return null;
}

function sameWords(keys: string[], first: number, second: number, size: number): boolean {
  if (second + size > keys.length) return false;
  for (let offset = 0; offset < size; offset++) {
    const key = keys[first + offset];
    if (!key || key !== keys[second + offset]) return false;
  }
  return true;
}
