/** Whisper expects mono float samples at 16 kHz. */
export const WHISPER_SAMPLE_RATE = 16_000;

export class AudioFormatError extends Error {}

interface WavFormat {
  audioFormat: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
}

const PCM = 1;
const IEEE_FLOAT = 3;
const EXTENSIBLE = 0xfffe;

/**
 * Decodes a RIFF/WAVE file (16-bit PCM or 32-bit float, any channel count and rate) into mono
 * Float32 samples at 16 kHz. WAV is the one container the app can produce on every platform without
 * native codecs, and parsing it here keeps the service free of an ffmpeg dependency.
 */
export function decodeWav(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 12 || readTag(view, 0) !== 'RIFF' || readTag(view, 8) !== 'WAVE') {
    throw new AudioFormatError('Audio must be a RIFF/WAVE file (audio/wav).');
  }

  let format: WavFormat | undefined;
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const chunkId = readTag(view, offset);
    const declaredSize = view.getUint32(offset + 4, true);
    const body = offset + 8;
    const remaining = view.byteLength - body;
    // Browsers that stream WAV write 0 or 0xFFFFFFFF as the data size; read to the end in that case.
    const size =
      chunkId === 'data' && (declaredSize === 0 || declaredSize === 0xffffffff)
        ? remaining
        : Math.min(declaredSize, remaining);

    if (chunkId === 'fmt ') {
      if (size < 16) throw new AudioFormatError('WAV fmt chunk is truncated.');
      format = {
        audioFormat: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bitsPerSample: view.getUint16(body + 14, true),
      };
      if (format.audioFormat === EXTENSIBLE && size >= 26) {
        format.audioFormat = view.getUint16(body + 24, true);
      }
    } else if (chunkId === 'data') {
      if (!format) throw new AudioFormatError('WAV data chunk appears before its fmt chunk.');
      return resampleLinear(toMono(view, body, size, format), format.sampleRate, WHISPER_SAMPLE_RATE);
    }
    // Chunks are word aligned: an odd-sized chunk is followed by one pad byte.
    offset = body + declaredSize + (declaredSize % 2);
  }
  throw new AudioFormatError('WAV file has no data chunk.');
}

function readTag(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function toMono(view: DataView, start: number, size: number, format: WavFormat): Float32Array {
  const { audioFormat, channels, bitsPerSample } = format;
  if (channels < 1) throw new AudioFormatError('WAV file declares zero channels.');
  const readSample = sampleReader(audioFormat, bitsPerSample);
  const bytesPerSample = bitsPerSample / 8;
  const frameCount = Math.floor(size / (bytesPerSample * channels));
  const mono = new Float32Array(frameCount);
  for (let frame = 0; frame < frameCount; frame++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) {
      sum += readSample(view, start + (frame * channels + channel) * bytesPerSample);
    }
    mono[frame] = sum / channels;
  }
  return mono;
}

function sampleReader(audioFormat: number, bitsPerSample: number): (view: DataView, at: number) => number {
  if (audioFormat === PCM && bitsPerSample === 16) return (view, at) => view.getInt16(at, true) / 32768;
  if (audioFormat === IEEE_FLOAT && bitsPerSample === 32) return (view, at) => view.getFloat32(at, true);
  throw new AudioFormatError(
    `Unsupported WAV encoding (format ${audioFormat}, ${bitsPerSample}-bit); use 16-bit PCM or 32-bit float.`,
  );
}

/** Linear interpolation is enough for speech going to a 16 kHz model; it is not a hi-fi resampler. */
export function resampleLinear(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate <= 0) throw new AudioFormatError(`Invalid sample rate ${fromRate}.`);
  if (fromRate === toRate || samples.length === 0) return samples;
  const outputLength = Math.max(1, Math.round((samples.length * toRate) / fromRate));
  const output = new Float32Array(outputLength);
  const step = fromRate / toRate;
  for (let index = 0; index < outputLength; index++) {
    const position = index * step;
    const left = Math.floor(position);
    const right = Math.min(left + 1, samples.length - 1);
    const weight = position - left;
    output[index] = samples[Math.min(left, samples.length - 1)] * (1 - weight) + samples[right] * weight;
  }
  return output;
}

const FRAME_SECONDS = 0.03;

/**
 * RMS of the loudest 30 ms frame. A whole-clip average would let a short command drown in the
 * silence around it; the loudest frame tells "someone spoke" apart from a muted microphone.
 */
export function loudestFrameRms(samples: Float32Array, sampleRate = WHISPER_SAMPLE_RATE): number {
  const frameLength = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  let loudest = 0;
  for (let start = 0; start < samples.length; start += frameLength) {
    const end = Math.min(start + frameLength, samples.length);
    let sumOfSquares = 0;
    for (let index = start; index < end; index++) sumOfSquares += samples[index] * samples[index];
    loudest = Math.max(loudest, Math.sqrt(sumOfSquares / (end - start)));
  }
  return loudest;
}
