import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import type { VoiceClip } from '../../domain/assistant/types';

export type RecorderStatus = 'idle' | 'recording' | 'processing';

export interface VoiceRecorder {
  /** False where no recorder is available; the screen then hides the microphone. */
  supported: boolean;
  status: RecorderStatus;
  error: string | null;
  start: () => Promise<void>;
  /** Stops and returns the clip, or null when nothing usable was recorded. */
  stop: () => Promise<VoiceClip | null>;
  /** Clears a shown error, e.g. once the user has moved on to a typed request. */
  dismissError: () => void;
}

/** A voice command is a sentence; stopping here bounds upload size and Whisper latency. */
const MAX_RECORDING_MS = 15_000;

/**
 * 16 kHz mono, what Whisper consumes. iOS records uncompressed WAV the service reads directly;
 * Android cannot write WAV, so it records AAC in MP4 and the service decodes it with ffmpeg.
 */
const RECORDING_OPTIONS: RecordingOptions = {
  extension: '.wav',
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 64_000,
  android: { extension: '.m4a', outputFormat: 'mpeg4', audioEncoder: 'aac', sampleRate: 16_000 },
  ios: {
    extension: '.wav',
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.HIGH,
    sampleRate: 16_000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {},
};

const MIME_TYPE: VoiceClip['mimeType'] = Platform.OS === 'ios' ? 'audio/wav' : 'audio/mp4';

/** iOS and Android: records with expo-audio (bundled in Expo Go). The web build uses useVoiceRecorder.web.ts. */
export function useVoiceRecorder(): VoiceRecorder {
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);
  useEffect(() => clearTimer, [clearTimer]);

  const start = useCallback(async () => {
    setError(null);
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setError('Ứng dụng chưa được phép dùng micro. Hãy bật quyền micro trong Cài đặt.');
      return;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch {
      setError('Không mở được micro trên thiết bị này.');
      return;
    }
    setStatus('recording');
    // Past the limit the recording simply stops; the user still taps the button to send it.
    timerRef.current = setTimeout(() => {
      recorder.stop().catch(() => setError('Không dừng được ghi âm. Hãy thử lại.'));
    }, MAX_RECORDING_MS);
  }, [recorder]);

  const stop = useCallback(async (): Promise<VoiceClip | null> => {
    clearTimer();
    setStatus('processing');
    try {
      // The 15 s limit may already have stopped it; the file is still there to send.
      if (recorder.isRecording) await recorder.stop();
      const uri = recorder.uri;
      if (!uri) return null;
      const file = new File(uri);
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Recordings are cache files; the clip now lives in memory, so the file is not kept.
      file.delete();
      return bytes.byteLength > 0 ? { bytes, mimeType: MIME_TYPE } : null;
    } catch {
      setError('Không đọc được đoạn ghi âm. Hãy thử nói lại.');
      return null;
    } finally {
      void setAudioModeAsync({ allowsRecording: false });
      setStatus('idle');
    }
  }, [recorder, clearTimer]);

  const dismissError = useCallback(() => setError(null), []);

  return { supported: true, status, error, start, stop, dismissError };
}
