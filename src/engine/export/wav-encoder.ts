/**
 * 纯 TypeScript 立体声 16-bit PCM WAV 编码器（零 DOM / Vue 依赖）
 * - 生成标准 44 字节 RIFF/WAVE 头 + 交错 16-bit signed little-endian PCM 数据
 * - 内置温和防削波软限幅（峰值 <= 0.96），彻底避免和弦叠加出现数字爆音或整型溢出
 */

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i) & 0x7f);
  }
}

function softLimitSample(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  const abs = Math.abs(sample);
  if (abs <= 0.85) return sample;
  // 0.85 以上进入平滑双曲正切软限幅，渐近上限约 0.96
  const excess = (abs - 0.85) / 0.11;
  const shaped = 0.85 + 0.11 * Math.tanh(excess);
  return sample < 0 ? -shaped : shaped;
}

export function encodePcmToWav(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number
): Uint8Array {
  const safeRate = Math.max(8000, Math.round(Number.isFinite(sampleRate) ? sampleRate : 44100));
  const frameCount = Math.min(left.length, right.length);
  const numChannels = 2;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample; // 4
  const byteRate = safeRate * blockAlign;
  const dataSize = frameCount * blockAlign;
  const headerSize = 44;

  const buffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(buffer);

  // 1. RIFF chunk descriptor
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');

  // 2. fmt sub-chunk
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM sub-chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, safeRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // 3. data sub-chunk
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // 4. First pass: peak check for gentle safety normalization if overall signal exceeds 0.96
  let rawPeak = 0;
  for (let i = 0; i < frameCount; i++) {
    const l = Math.abs(left[i]);
    const r = Math.abs(right[i]);
    if (l > rawPeak) rawPeak = l;
    if (r > rawPeak) rawPeak = r;
  }
  const preScale = rawPeak > 1.25 ? 1.25 / rawPeak : 1;

  // 5. Write interleaved 16-bit signed LE PCM samples
  let offset = headerSize;
  for (let i = 0; i < frameCount; i++) {
    const lVal = softLimitSample(left[i] * preScale);
    const rVal = softLimitSample(right[i] * preScale);

    const lInt = Math.max(-32768, Math.min(32767, Math.round(lVal * 32767)));
    const rInt = Math.max(-32768, Math.min(32767, Math.round(rVal * 32767)));

    view.setInt16(offset, lInt, true);
    view.setInt16(offset + 2, rInt, true);
    offset += 4;
  }

  return new Uint8Array(buffer);
}
