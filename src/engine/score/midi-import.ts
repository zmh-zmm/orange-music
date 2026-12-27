import type { ParsedScore } from '../types';
import { parseMidiArrayBuffer } from './midi-parser';
import { MAX_IMPORT_FILE_BYTES } from '../../config/import-limits';
import type { MidiWorkerResponse } from './midi-parser.worker';

export interface ParseMidiFileOptions {
  scoreId?: string;
  titleOverride?: string;
  timeoutMs?: number;
}

let workerSeq = 0;

function stripMidiExt(fileName: string): string {
  return fileName.replace(/\.(mid|midi)$/i, '').trim() || 'MIDI Piano Piece';
}

/**
 * 异步后台解析 `.mid` / `.midi` 文件：
 * - 浏览器支持 Web Worker 时优先在 Vite 原生模块 Worker 中零拷贝转移 ArrayBuffer 解析
 * - 在 Vitest / 无 Worker 环境下自动无痛降级为主线程同步解析
 */
export async function parseMidiFileAsync(
  file: File,
  options: ParseMidiFileOptions = {}
): Promise<ParsedScore> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('MIDI 文件体积超出 10 MB 上限。');
  }
  const buffer = await file.arrayBuffer();
  const titleOverride = options.titleOverride ?? stripMidiExt(file.name);
  const scoreId = options.scoreId;

  if (typeof Worker === 'undefined') {
    return parseMidiArrayBuffer(buffer, { id: scoreId, titleOverride });
  }

  return await new Promise<ParsedScore>((resolve, reject) => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./midi-parser.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      // Worker 构造受限环境自动降级主线程解析
      try {
        resolve(parseMidiArrayBuffer(buffer, { id: scoreId, titleOverride }));
      } catch (err) {
        reject(err);
      }
      return;
    }

    const reqId = ++workerSeq;
    const timeoutMs = options.timeoutMs ?? 15000;
    let settled = false;

    const cleanup = () => {
      if (timer !== null) {
        globalThis.clearTimeout(timer);
      }
      worker?.terminate();
      worker = null;
    };

    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('MIDI 解析超时，请检查文件体积或格式。'));
    }, timeoutMs);

    worker.onmessage = (event: MessageEvent<MidiWorkerResponse>) => {
      const data = event.data;
      if (!data || data.id !== reqId || settled) return;
      settled = true;
      cleanup();
      if (data.ok) {
        resolve(data.score);
      } else {
        reject(new Error(data.error));
      }
    };

    worker.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      void file
        .arrayBuffer()
        .then((freshBuf) =>
          resolve(parseMidiArrayBuffer(freshBuf, { id: scoreId, titleOverride }))
        )
        .catch((err) => reject(err));
    };

    try {
      worker.postMessage(
        { id: reqId, buffer, titleOverride, scoreId },
        [buffer]
      );
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    }
  });
}
