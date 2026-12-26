import { extractMusicXmlFromMxlBuffer } from './musicxml-parser';

export interface MxlWorkerRequest {
  id: number;
  buffer: ArrayBuffer;
}

export type MxlWorkerResponse =
  | { id: number; ok: true; xml: string }
  | { id: number; ok: false; error: string };

self.addEventListener('message', async (event: MessageEvent<MxlWorkerRequest>) => {
  const { id, buffer } = event.data;
  try {
    const xml = await extractMusicXmlFromMxlBuffer(buffer);
    const res: MxlWorkerResponse = { id, ok: true, xml };
    self.postMessage(res);
  } catch (err) {
    const res: MxlWorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'MXL 解压失败',
    };
    self.postMessage(res);
  }
});
