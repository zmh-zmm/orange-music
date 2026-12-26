import { parseMidiArrayBuffer } from './midi-parser';
import type { ParsedScore } from '../types';

export interface MidiWorkerRequest {
  id: number;
  buffer: ArrayBuffer;
  titleOverride?: string;
  scoreId?: string;
}

export type MidiWorkerResponse =
  | { id: number; ok: true; score: ParsedScore }
  | { id: number; ok: false; error: string };

self.addEventListener('message', (event: MessageEvent<MidiWorkerRequest>) => {
  const { id, buffer, titleOverride, scoreId } = event.data;
  try {
    const score = parseMidiArrayBuffer(buffer, {
      id: scoreId,
      titleOverride,
    });
    const res: MidiWorkerResponse = { id, ok: true, score };
    self.postMessage(res);
  } catch (err) {
    const res: MidiWorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'MIDI 解析失败',
    };
    self.postMessage(res);
  }
});
