import { useCallback, useEffect, useRef, useState } from 'react';

import { encodeWav } from '../../data/ai/wav';
import type { VoiceClip } from '../../domain/assistant/types';
import type { RecorderStatus, VoiceRecorder } from './useVoiceRecorder';

const TARGET_SAMPLE_RATE = 16_000;
/** A voice command is a sentence; stopping here bounds upload size and Whisper latency. */
const MAX_RECORDING_MS = 15_000;

const isSupported = () =>
  typeof window !== 'undefined' &&
  typeof window.MediaRecorder !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  typeof navigator.mediaDevices?.getUserMedia === 'function' &&
  typeof window.OfflineAudioContext !== 'undefined';

/**
 * Browsers record compressed audio (webm/opus, mp4/aac); the AI service accepts WAV only, so the
 * clip is decoded and resampled to 16 kHz mono here with Web Audio, then wrapped as 16-bit PCM.
 */
async function toWavClip(blob: Blob): Promise<VoiceClip | null> {
  const encoded = await blob.arrayBuffer();
  if (encoded.byteLength === 0) return null;
  const decoder = new AudioContext();
  try {
    const decoded = await decoder.decodeAudioData(encoded);
    const frameCount = Math.ceil(decoded.duration * TARGET_SAMPLE_RATE);
    if (frameCount === 0) return null;
    // An offline context with one channel at 16 kHz does the down-mix and resampling in one pass.
    const offline = new OfflineAudioContext(1, frameCount, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return { bytes: encodeWav(rendered.getChannelData(0), TARGET_SAMPLE_RATE), mimeType: 'audio/wav' };
  } finally {
    void decoder.close();
  }
}

export function useVoiceRecorder(): VoiceRecorder {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stoppedRef = useRef<Promise<Blob> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const releaseMicrophone = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    recorderRef.current = null;
  }, []);

  useEffect(() => releaseMicrophone, [releaseMicrophone]);

  const start = useCallback(async () => {
    if (!isSupported() || recorderRef.current) return;
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch (cause) {
      const denied = cause instanceof DOMException && (cause.name === 'NotAllowedError' || cause.name === 'SecurityError');
      setError(denied ? 'Trình duyệt chưa cho phép dùng micro. Hãy bật quyền micro cho trang này.' : 'Không mở được micro trên thiết bị này.');
      return;
    }
    const recorder = new MediaRecorder(stream);
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    stoppedRef.current = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunksRef.current, { type: recorder.mimeType }));
    });
    recorderRef.current = recorder;
    recorder.start();
    setStatus('recording');
    timerRef.current = setTimeout(() => {
      if (recorder.state === 'recording') recorder.stop();
    }, MAX_RECORDING_MS);
  }, []);

  const stop = useCallback(async (): Promise<VoiceClip | null> => {
    const recorder = recorderRef.current;
    const stopped = stoppedRef.current;
    if (!recorder || !stopped) return null;
    if (recorder.state === 'recording') recorder.stop();
    setStatus('processing');
    try {
      const blob = await stopped;
      return await toWavClip(blob);
    } catch {
      setError('Không đọc được đoạn ghi âm. Hãy thử nói lại.');
      return null;
    } finally {
      releaseMicrophone();
      stoppedRef.current = null;
      setStatus('idle');
    }
  }, [releaseMicrophone]);

  const dismissError = useCallback(() => setError(null), []);

  return { supported: isSupported(), status, error, start, stop, dismissError };
}
