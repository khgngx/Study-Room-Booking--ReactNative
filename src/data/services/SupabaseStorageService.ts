import type { SupabaseClient } from '@supabase/supabase-js';

import { toDomainError } from '../supabase/errors';

export type StorageImageKind = 'avatar' | 'room' | 'issue';

const BUCKET_BY_KIND: Record<StorageImageKind, string> = {
  avatar: 'avatars',
  room: 'room-images',
  issue: 'issue-photos',
};

const PUBLIC_OBJECT_PATTERN = /\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/;

function inferContentTypeAndExt(uri: string, responseContentType: string | null): { contentType: string; ext: string } {
  const mime = (responseContentType ?? '').split(';')[0].trim().toLowerCase();
  if (mime === 'image/png' || uri.startsWith('data:image/png') || uri.toLowerCase().endsWith('.png')) {
    return { contentType: 'image/png', ext: 'png' };
  }
  if (mime === 'image/webp' || uri.startsWith('data:image/webp') || uri.toLowerCase().endsWith('.webp')) {
    return { contentType: 'image/webp', ext: 'webp' };
  }
  return { contentType: 'image/jpeg', ext: 'jpg' };
}

export function parseSupabaseStorageUrl(url: string | undefined): { bucket: string; path: string } | null {
  if (!url) return null;
  const match = PUBLIC_OBJECT_PATTERN.exec(url);
  if (!match) return null;
  try {
    return {
      bucket: decodeURIComponent(match[1]),
      path: decodeURIComponent(match[2].split('?')[0]),
    };
  } catch {
    return null;
  }
}

export class SupabaseStorageService {
  constructor(private readonly client: SupabaseClient) {}

  async uploadImage(input: {
    kind: StorageImageKind;
    uri: string;
    ownerId?: string;
  }): Promise<string> {
    const response = await fetch(input.uri);
    if (response.ok === false) {
      throw new Error(`Failed to read image (HTTP ${response.status})`);
    }
    const bytes = await response.arrayBuffer();
    const { contentType, ext } = inferContentTypeAndExt(input.uri, response.headers.get('content-type'));

    const bucket = BUCKET_BY_KIND[input.kind];
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const path =
      input.kind === 'avatar'
        ? `${input.ownerId ?? 'anonymous'}/${stamp}.${ext}`
        : input.kind === 'issue'
          ? `issues/${input.ownerId ?? 'anonymous'}/${stamp}.${ext}`
          : `rooms/${stamp}.${ext}`;

    const { error } = await this.client.storage.from(bucket).upload(path, bytes, {
      contentType,
      upsert: false,
    });
    if (error) throw toDomainError(error);

    const { data } = this.client.storage.from(bucket).getPublicUrl(path);
    return data.publicUrl;
  }

  async deleteImageByUrl(url: string | undefined): Promise<void> {
    const parsed = parseSupabaseStorageUrl(url);
    if (!parsed) return;
    const { error } = await this.client.storage.from(parsed.bucket).remove([parsed.path]);
    if (error) throw toDomainError(error);
  }
}
