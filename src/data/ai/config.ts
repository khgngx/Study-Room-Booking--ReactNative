/**
 * Base URL of the AI service (ai-service/, deployable as a Hugging Face Docker Space). Unset means
 * the assistant runs on its rule baseline only. Static dot-access so Metro inlines it at build time.
 */
export function getAiServiceUrl(raw: string | undefined = process.env.EXPO_PUBLIC_AI_SERVICE_URL): string | null {
  const url = raw?.trim().replace(/\/+$/, '') ?? '';
  if (!url) return null;
  if (!/^https?:\/\//.test(url)) {
    throw new Error(`EXPO_PUBLIC_AI_SERVICE_URL must start with http:// or https://, got "${url}"`);
  }
  return url;
}
