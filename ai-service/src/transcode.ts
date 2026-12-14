import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AudioFormatError, WHISPER_SAMPLE_RATE } from './audio.ts';

/** ffmpeg is absent (local dev without it); the caller answers 415 and asks for WAV instead. */
export class TranscoderUnavailableError extends Error {}

const TRANSCODE_TIMEOUT_MS = 20_000;

/**
 * Decodes compressed audio (Android records AAC in MP4) to 16 kHz mono float32 with ffmpeg. The clip
 * goes through a temp file, not stdin: Android writes the MP4 index (moov) after the audio, and ffmpeg
 * cannot seek back to it in a pipe. Arguments are passed as an array, never through a shell.
 */
export async function transcodeToPcm(audio: Uint8Array, ffmpegPath: string): Promise<Float32Array> {
  const folder = await mkdtemp(join(tmpdir(), 'voice-'));
  const input = join(folder, 'clip');
  try {
    await writeFile(input, audio);
    const output = await runFfmpeg(ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-nostdin',
      '-i', input,
      '-f', 'f32le', '-ac', '1', '-ar', String(WHISPER_SAMPLE_RATE),
      'pipe:1',
    ]);
    if (output.byteLength < 4) throw new AudioFormatError('The audio contains no decodable sound.');
    // Copy into an aligned buffer: Buffer slices from the pool may start at an odd offset.
    const aligned = new Uint8Array(output.byteLength - (output.byteLength % 4));
    aligned.set(output.subarray(0, aligned.byteLength));
    return new Float32Array(aligned.buffer);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function runFfmpeg(ffmpegPath: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout: Buffer[] = [];
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), TRANSCODE_TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT' ? new TranscoderUnavailableError(`ffmpeg not found at "${ffmpegPath}"`) : error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) return resolve(Buffer.concat(stdout));
      // ffmpeg's message names the container problem; keep it short, it may reach the client.
      const reason = signal ? `timed out after ${TRANSCODE_TIMEOUT_MS} ms` : stderr.trim().split('\n').pop() || `exit code ${code}`;
      reject(new AudioFormatError(`Could not decode the audio: ${reason}`));
    });
  });
}
