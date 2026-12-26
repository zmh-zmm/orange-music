import { describe, expect, it } from 'vitest';
import { parseBleMidiPacket } from '../src/engine/midi/ble-midi';

describe('BLE-MIDI 数据包拆包解析器 (ble-midi.ts)', () => {
  it('能够正确解析标准单音符 NoteOn 与 NoteOff 数据包', () => {
    // Header=0x80 (tsHigh=0), ts1=0x8A (10ms), 0x90 60 100 (C4 on), ts2=0xBE (62ms), 0x80 60 0 (C4 off)
    const packet = new Uint8Array([0x80, 0x8a, 0x90, 60, 100, 0xbe, 0x80, 60, 0]);
    const result = parseBleMidiPacket(packet, 1000);

    expect(result.noteEvents).toHaveLength(2);
    expect(result.noteEvents[0]).toMatchObject({
      type: 'noteOn',
      midi: 60,
      velocity: 100,
      source: 'ble',
      timestampMs: 1000,
    });
    expect(result.noteEvents[1]).toMatchObject({
      type: 'noteOff',
      midi: 60,
      velocity: 0,
      source: 'ble',
      timestampMs: 1052, // 1000 + (62 - 10)
    });
  });

  it('能够将 NoteOn (0x9n) 且 velocity=0 规范化转换为 noteOff', () => {
    const packet = new Uint8Array([0x80, 0x80, 0x92, 64, 0]);
    const result = parseBleMidiPacket(packet, 500);

    expect(result.noteEvents).toHaveLength(1);
    expect(result.noteEvents[0]).toMatchObject({
      type: 'noteOff',
      midi: 64,
      velocity: 0,
      channel: 2,
    });
  });

  it('能够正确解析带时间戳的 Running Status 和弦多音包', () => {
    // 同包中第一个音带 0x90 状态，第二个与第三个音复用 Running Status (一个带时间戳，一个紧随)
    const packet = new Uint8Array([
      0x81,       // Header: tsHigh = 1
      0x90,       // tsLow = 16 -> ts = (1<<7)|16 = 144ms
      0x90, 60, 96,
      0x95,       // tsLow = 21 -> ts = 149ms
      64, 92,     // Running status data bytes
      67, 88,     // Running status sharing same timestamp
    ]);
    const result = parseBleMidiPacket(packet, 2000);

    expect(result.noteEvents).toHaveLength(3);
    expect(result.noteEvents.map((e) => e.midi)).toEqual([60, 64, 67]);
    expect(result.noteEvents.map((e) => e.velocity)).toEqual([96, 92, 88]);
    expect(result.noteEvents[0].timestampMs).toBe(2000);
    expect(result.noteEvents[1].timestampMs).toBe(2005);
    expect(result.noteEvents[2].timestampMs).toBe(2005);
  });

  it('能够处理包内 7-bit 时间戳低位回绕并进位到高位 tsHigh', () => {
    // ts1: tsHigh=0, tsLow=120 -> 120ms; ts2: tsLow=10 (<120, wrap!) -> tsHigh=1, ts=138ms (delta=18ms)
    const packet = new Uint8Array([
      0x80,
      0xf8, // 120 | 0x80
      0x90, 60, 90,
      0x8a, // 10 | 0x80
      0x80, 60, 0,
    ]);
    const result = parseBleMidiPacket(packet, 100);

    expect(result.noteEvents).toHaveLength(2);
    expect(result.noteEvents[1].timestampMs - result.noteEvents[0].timestampMs).toBe(18);
  });

  it('能够正确解析 CC64 延音踏板消息并跳过 SysEx 块', () => {
    // 先一段 SysEx，再 CC64 踩下与抬起
    const packet = new Uint8Array([
      0x80,
      0x80, 0xf0, 0x7e, 0x7f, 0x06, 0x01, 0x85, 0xf7,
      0x90, 0xb0, 64, 127,
      0xa0, 0xb0, 64, 0,
    ]);
    const result = parseBleMidiPacket(packet, 0);

    expect(result.controlEvents).toHaveLength(2);
    expect(result.controlEvents[0]).toMatchObject({ controller: 64, value: 127 });
    expect(result.controlEvents[1]).toMatchObject({ controller: 64, value: 0 });
  });

  it('对过短或非法 Header 的数据包安全返回空结果', () => {
    expect(parseBleMidiPacket(new Uint8Array([0x80, 0x80])).noteEvents).toHaveLength(0);
    expect(parseBleMidiPacket(new Uint8Array([0x00, 0x80, 0x90, 60, 80])).noteEvents).toHaveLength(0);
  });
});
