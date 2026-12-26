import { reactive, ref } from 'vue';
import { APP_CONFIG } from '../config/app';
import type { ReverbPresetId } from '../config/audio';
import type { InstrumentRoutingConfig } from '../engine/types';
import { zhCNMessages } from './zh-CN';
import { enUSMessages } from './en-US';
import type { LocaleCode, LocaleMessages } from './types';

export type { LocaleCode, LocaleMessages };
export { zhCNMessages, enUSMessages };

const LOCALE_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}locale`;

function readStoredLocale(): LocaleCode {
  try {
    if (typeof localStorage === 'undefined') return 'zh-CN';
    const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
    return raw === 'en-US' ? 'en-US' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

function deepCloneDict(dict: LocaleMessages): LocaleMessages {
  return JSON.parse(JSON.stringify(dict)) as LocaleMessages;
}

function assignNestedDict(
  target: Record<string, unknown>,
  source: Record<string, unknown>
): void {
  for (const key of Object.keys(source)) {
    const val = source[key];
    if (Array.isArray(val)) {
      target[key] = [...val];
    } else if (val && typeof val === 'object') {
      if (!target[key] || typeof target[key] !== 'object') {
        target[key] = {};
      }
      assignNestedDict(
        target[key] as Record<string, unknown>,
        val as Record<string, unknown>
      );
    } else {
      target[key] = val;
    }
  }
}

export const currentLocale = ref<LocaleCode>(readStoredLocale());

const reactiveMessages = reactive<LocaleMessages>(
  deepCloneDict(currentLocale.value === 'en-US' ? enUSMessages : zhCNMessages)
);

function syncDocumentMeta(code: LocaleCode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = code;
  document.title =
    code === 'en-US' ? enUSMessages.common.appTitle : zhCNMessages.common.appTitle;
}

syncDocumentMeta(currentLocale.value);

export function setLocale(code: LocaleCode): void {
  if (currentLocale.value === code) return;
  currentLocale.value = code;
  const source = code === 'en-US' ? enUSMessages : zhCNMessages;
  assignNestedDict(
    reactiveMessages as unknown as Record<string, unknown>,
    source as unknown as Record<string, unknown>
  );
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCALE_STORAGE_KEY, code);
    }
  } catch {
    // ignore storage quota or privacy restrictions
  }
  syncDocumentMeta(code);
}

export function toggleLocale(): LocaleCode {
  const next: LocaleCode = currentLocale.value === 'zh-CN' ? 'en-US' : 'zh-CN';
  setLocale(next);
  return next;
}

export function useLocale() {
  return {
    locale: currentLocale,
    setLocale,
    toggleLocale,
  };
}

/**
 * 返回始终随语言实时响应的词典对象（所有模板与 computed 均自动刷新）
 */
export function useMessages(): LocaleMessages {
  return reactiveMessages;
}

/**
 * 统一格式化全局「当前琴房配置」文本（主音色 + 可选 Layer 副音色 / Split 左手音色 + 空间混响与 Wet%）
 * 供抽屉、乐器台、练琴台顶栏及参数抽屉 100% 同步展示。
 */
export function formatActiveStudioSummary(
  routing: InstrumentRoutingConfig,
  reverbPreset: ReverbPresetId,
  reverbWet: number,
  messages: LocaleMessages
): string {
  const primary = messages.instrument.timbreNames[routing.primaryInstrument];
  const hasLayer =
    routing.layerEnabled &&
    routing.layerMix > 0.01 &&
    routing.layerInstrument !== routing.primaryInstrument;
  const rightVoice = hasLayer
    ? `${primary} + ${messages.instrument.timbreNames[routing.layerInstrument]}`
    : primary;
  const voicePart = routing.splitEnabled
    ? `${messages.instrument.splitShortLeft}: ${messages.instrument.timbreNames[routing.leftInstrument]} | ${messages.instrument.splitShortRight}: ${rightVoice}`
    : rightVoice;
  const spacePart = messages.instrument.reverbPresets[reverbPreset];
  const wetPct = Math.round(reverbWet * 100);
  return `${voicePart} · ${spacePart} ${wetPct}%`;
}

/**
 * 工具函数：收集嵌套词典中所有扁平路径键，供单元测试校验中英词典 100% 一致性
 */
export function collectLocaleKeys(obj: unknown, prefix = ''): string[] {
  if (!obj || typeof obj !== 'object') return [];
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (Array.isArray(v)) {
      keys.push(path);
    } else if (v && typeof v === 'object') {
      keys.push(...collectLocaleKeys(v, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}
