import type { RankDocument } from './rank.ts';

export class RequestError extends Error {}

const MAX_TEXT_LENGTH = 500;
const MAX_DOCUMENTS = 200;
const MAX_DOCUMENT_LENGTH = 1_000;
const LANGUAGES = new Map([
  ['vi', 'vietnamese'],
  ['en', 'english'],
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') throw new RequestError(`"${field}" must be a string.`);
  const text = value.trim();
  if (text.length === 0) throw new RequestError(`"${field}" must not be empty.`);
  if (text.length > maxLength) throw new RequestError(`"${field}" is longer than ${maxLength} characters.`);
  return text;
}

export function parseIntentRequest(body: unknown): { text: string } {
  if (!isRecord(body)) throw new RequestError('Body must be a JSON object: { "text": string }.');
  return { text: requireText(body.text, 'text', MAX_TEXT_LENGTH) };
}

export function parseRankRequest(body: unknown): { query: string; documents: RankDocument[] } {
  if (!isRecord(body)) throw new RequestError('Body must be a JSON object: { "query": string, "documents": [...] }.');
  const query = requireText(body.query, 'query', MAX_TEXT_LENGTH);
  if (!Array.isArray(body.documents)) throw new RequestError('"documents" must be an array of { id, text }.');
  if (body.documents.length > MAX_DOCUMENTS) throw new RequestError(`At most ${MAX_DOCUMENTS} documents per request.`);
  const documents = body.documents.map((doc, index): RankDocument => {
    if (!isRecord(doc)) throw new RequestError(`documents[${index}] must be an object.`);
    return {
      id: requireText(doc.id, `documents[${index}].id`, 100),
      text: requireText(doc.text, `documents[${index}].text`, MAX_DOCUMENT_LENGTH),
    };
  });
  return { query, documents };
}

/** "vi" (default), "en", or "auto" to let Whisper detect the language. Returns Whisper's language name. */
export function parseTranscribeLanguage(raw: string | null): string | undefined {
  if (raw === null || raw === '') return LANGUAGES.get('vi');
  if (raw === 'auto') return undefined;
  const language = LANGUAGES.get(raw);
  if (!language) throw new RequestError(`Unsupported language "${raw}"; use vi, en or auto.`);
  return language;
}
