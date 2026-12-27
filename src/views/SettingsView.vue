<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  AlertTriangle,
  ChevronDown,
  Download,
  Upload,
  Sparkles,
  Trash2,
  Bluetooth,
  Usb,
  Volume2,
  Radio,
  Pencil,
  ShieldCheck,
  ExternalLink,
} from 'lucide-vue-next';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import ThemeModeSwitch from '../components/ui/ThemeModeSwitch.vue';
import ToggleSwitch from '../components/ui/ToggleSwitch.vue';
import { useDialogA11y } from '../composables/useDialogA11y';
import { APP_CONFIG, resolvePublicDocUrl } from '../config/app';
import { downloadBlobSafely } from '../engine/export/download';
import { useMessages } from '../i18n';
import { useLibraryStore } from '../stores/library';
import { useDeviceStore } from '../stores/device';
import { useUiStore } from '../stores/ui';
import type { OrangeMusicExportBundle } from '../storage/repository';

const route = useRoute();
const msg = useMessages();
const libraryStore = useLibraryStore();
const deviceStore = useDeviceStore();
const uiStore = useUiStore();

const importFileRef = ref<HTMLInputElement | null>(null);
const backupSectionRef = ref<HTMLElement | null>(null);
const supportSectionRef = ref<HTMLElement | null>(null);
const clearCancelBtnRef = ref<HTMLButtonElement | null>(null);
const clearConfirmDialogRef = ref<HTMLElement | null>(null);
const showBackupAccordion = ref(false);
const showSupportAccordion = ref(false);
const showClearConfirmDialog = ref(false);

useDialogA11y(
  () => showClearConfirmDialog.value,
  clearConfirmDialogRef,
  () => {
    showClearConfirmDialog.value = false;
  }
);

const clearConfirmTitleId = 'settings-clear-confirm-title';
const clearConfirmDescId = 'settings-clear-confirm-desc';

const dailyGoalPresets = [10, 20, 30, 45];

const pedalActionOptions = computed(() => [
  { value: 'restart', label: msg.settings.pedalActionRestart },
  { value: 'next-page', label: msg.settings.pedalActionNextPage },
]);

const avatarInitial = computed(() => {
  const name = libraryStore.settings.userName.trim();
  return name ? name.slice(0, 1).toUpperCase() : 'O';
});

const octaveLabel = computed(() => {
  const shift = libraryStore.settings.keyboardOctaveShift;
  if (shift === 0) return msg.settings.octaveDefaultC4;
  return `${shift > 0 ? '+' : ''}${shift} ${msg.settings.octaveUnit}`;
});

const deviceCapabilities = computed(() => [
  {
    title: msg.settings.capBleTitle,
    icon: Bluetooth,
    statusLabel: deviceStore.isWebBleSupported ? msg.settings.capBleOk : msg.settings.capBleNeedChrome,
    statusOk: deviceStore.isWebBleSupported,
    desc: msg.settings.capBleDesc,
  },
  {
    title: msg.settings.capUsbTitle,
    icon: Usb,
    statusLabel: deviceStore.isWebMidiApiSupported ? msg.settings.capUsbOk : msg.settings.capUsbDesktop,
    statusOk: deviceStore.isWebMidiApiSupported,
    desc: msg.settings.capUsbDesc,
  },
  {
    title: msg.settings.capAudioTitle,
    icon: Volume2,
    statusLabel: msg.settings.capAudioOk,
    statusOk: true,
    desc: msg.settings.capAudioDesc,
  },
  {
    title: msg.settings.capDemoTitle,
    icon: Radio,
    statusLabel: msg.settings.capDemoOk,
    statusOk: true,
    desc: msg.settings.capDemoDesc,
  },
]);

function syncSettingsToDevice(): void {
  deviceStore.applyShortcutSettings({
    enablePedalDoubleTap: libraryStore.settings.enablePedalDoubleTap,
    pedalDoubleTapAction: libraryStore.settings.pedalDoubleTapAction,
    enableLowKeyShortcuts: libraryStore.settings.enableLowKeyShortcuts,
  });
  deviceStore.setOctaveShift(libraryStore.settings.keyboardOctaveShift, { persist: false });
  deviceStore.setMasterVolume(libraryStore.settings.masterVolume);
}

function handleMasterVolumeInput(e: Event): void {
  const val = Number((e.target as HTMLInputElement).value);
  if (!Number.isFinite(val)) return;
  libraryStore.settings.masterVolume = val;
  deviceStore.setMasterVolume(val);
}

async function saveProfileField(
  patch: Partial<typeof libraryStore.settings>,
  toastText?: string
): Promise<void> {
  await libraryStore.updateSettings(patch);
  syncSettingsToDevice();
  if (toastText) {
    uiStore.showToast(toastText, 'success', 1600);
  }
}

function stepOctave(delta: number): void {
  const next = Math.max(-2, Math.min(2, libraryStore.settings.keyboardOctaveShift + delta));
  if (next === libraryStore.settings.keyboardOctaveShift) return;
  const label =
    next === 0
      ? msg.settings.octaveDefaultC4
      : `${next > 0 ? '+' : ''}${next} ${msg.settings.octaveUnit}`;
  void saveProfileField({ keyboardOctaveShift: next }, `${msg.settings.octaveSetToastPrefix} ${label}`);
}

async function applySettingsRouteQuery(): Promise<void> {
  if (route.query.expand === 'backup') {
    showBackupAccordion.value = true;
    await nextTick();
    backupSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } else if (route.query.expand === 'support') {
    showSupportAccordion.value = true;
    await nextTick();
    supportSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function handleDialogKeydown(e: KeyboardEvent): void {
  if (showClearConfirmDialog.value && e.key === 'Escape') {
    closeClearConfirm();
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleDialogKeydown);
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    uiStore.setOfflineReady(true);
  }
  void applySettingsRouteQuery();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleDialogKeydown);
});

watch(
  () => route.query.expand,
  () => {
    void applySettingsRouteQuery();
  }
);

async function handleExportJson(): Promise<void> {
  const bundle = await libraryStore.exportBackup();
  const json = JSON.stringify(bundle, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  downloadBlobSafely(blob, `${APP_CONFIG.id}-backup-${new Date().toISOString().slice(0, 10)}.json`);
  uiStore.showToast(msg.settings.exportedToast, 'success');
}

async function handleImportJson(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  if (file.size > 10 * 1024 * 1024) {
    uiStore.showToast(msg.settings.importBackupTooLargeWarn, 'warning');
    return;
  }

  try {
    const raw = await file.text();
    const parsed = JSON.parse(raw) as OrangeMusicExportBundle;
    await libraryStore.importBackup(parsed, 'merge');
    syncSettingsToDevice();
    uiStore.showToast(msg.settings.importedToast, 'success');
  } catch (err) {
    console.warn('[SettingsView] Import backup failed:', err);
    uiStore.showToast(msg.settings.importErrorFallback, 'error');
  }
}

async function handleSeedDemo(): Promise<void> {
  await libraryStore.seedDemoData();
  uiStore.showToast(msg.settings.seededToast, 'success');
}

async function handleClearDemo(): Promise<void> {
  await libraryStore.clearDemoData();
  uiStore.showToast(msg.common.clearDemoToast, 'success');
}

async function handleApplyPwaUpdate(): Promise<void> {
  await uiStore.applyPwaUpdate();
}

async function openClearConfirm(): Promise<void> {
  showClearConfirmDialog.value = true;
  await nextTick();
  clearCancelBtnRef.value?.focus({ preventScroll: true });
}

function closeClearConfirm(): void {
  showClearConfirmDialog.value = false;
}

async function confirmClearAll(): Promise<void> {
  await libraryStore.clearAllData();
  syncSettingsToDevice();
  showClearConfirmDialog.value = false;
  uiStore.showToast(msg.settings.clearedToast, 'info');
}
</script>

<template>
  <div class="w-full md:w-[94%] lg:w-[84%] xl:w-[78%] 2xl:w-[74%] max-w-[1640px] mx-auto px-3.5 md:px-5 lg:px-6 xl:px-8 py-3.5 md:py-4 lg:py-5 space-y-4">
    <!-- 无框页面标题 -->
    <div class="px-1">
      <h1 class="text-[18px] md:font-display md:text-[1.5rem] lg:text-[1.625rem] font-bold tracking-tight text-[var(--text-main)]">
        {{ msg.settings.pageTitle }}
      </h1>
      <p class="text-xs md:text-[0.9rem] text-[var(--text-body)] mt-0.5">
        {{ msg.settings.pageSubtitle }}
      </p>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5 lg:gap-5 md:items-start">
      <div class="space-y-4">

    <!-- 1. 个人档案卡（input 16px 防 iOS 聚焦放大） -->
    <section class="piano-card p-4 lg:p-5 space-y-4">
      <div class="flex items-center gap-3">
        <div
          class="w-12 h-12 rounded-2xl flex items-center justify-center text-white text-lg font-bold shrink-0 shadow-sm"
          style="
            background: linear-gradient(
              135deg,
              var(--brand-grad-from) 0%,
              var(--brand-grad-to) 100%
            );
          "
        >
          {{ avatarInitial }}
        </div>

        <div class="flex-1 min-w-0">
          <div class="text-xs lg:text-[14px] font-medium text-[var(--text-muted)] mb-1">
            {{ msg.settings.nicknameLabel }}
          </div>
          <div
            class="flex items-center gap-2 h-10 rounded-xl px-3 border focus-within:ring-2 focus-within:ring-[var(--brand-focus)] transition-shadow"
            :style="{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-strong)',
            }"
          >
            <input
              type="text"
              :value="libraryStore.settings.userName"
              :aria-label="msg.settings.nicknameLabel"
              :placeholder="msg.settings.nicknamePlaceholder"
              class="flex-1 min-w-0 bg-transparent text-[16px] md:text-[0.95rem] font-medium focus:outline-none focus-visible:outline-none text-[var(--text-main)]"
              @change="
                saveProfileField(
                  {
                    userName:
                      ($event.target as HTMLInputElement).value.trim() || msg.settings.nicknameDefault,
                  },
                  msg.settings.nicknameSavedToast
                )
              "
            />
            <Pencil class="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)] pointer-events-none" />
          </div>
        </div>
      </div>

      <!-- 每日目标时长预设胶囊 + 16px 自定义输入 -->
      <div class="space-y-2">
        <div class="flex items-center justify-between text-xs lg:text-[14px]">
          <span class="font-medium text-[var(--text-muted)]">{{ msg.settings.dailyGoalLabel }}</span>
          <span class="font-semibold tabular-nums text-[var(--text-main)]">
            {{ libraryStore.settings.dailyGoalMinutes }} {{ msg.settings.dailyGoalUnitSuffix }}
          </span>
        </div>

        <div class="space-y-2">
          <div class="grid grid-cols-4 gap-1.5 lg:gap-2">
            <button
              v-for="mins in dailyGoalPresets"
              :key="mins"
              type="button"
              class="h-9 lg:h-10 rounded-xl text-xs lg:text-[14px] font-semibold tabular-nums press-feedback"
              :style="
                libraryStore.settings.dailyGoalMinutes === mins
                  ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                  : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
              "
              @click="
                saveProfileField(
                  { dailyGoalMinutes: mins },
                  `${msg.settings.dailyGoalPresetToastPrefix} ${mins} ${msg.common.minUnit}`
                )
              "
            >
              {{ mins }} {{ msg.common.minShort }}
            </button>
          </div>

          <div
            data-testid="settings-custom-goal-row"
            class="h-10 rounded-xl px-3 flex items-center justify-between gap-2 border focus-within:ring-2 focus-within:ring-[var(--brand-focus)] transition-shadow"
            :style="{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-strong)',
            }"
          >
            <span class="text-xs lg:text-[13.5px] font-medium text-[var(--text-muted)] shrink-0">
              {{ msg.settings.dailyGoalCustomLabel }}
            </span>
            <div class="inline-flex items-center gap-1.5 shrink-0">
              <input
                type="number"
                min="5"
                max="180"
                inputmode="numeric"
                :value="libraryStore.settings.dailyGoalMinutes"
                :aria-label="msg.settings.dailyGoalAria"
                class="no-spinner w-12 rounded-lg py-0.5 text-center text-[16px] md:text-[0.95rem] font-semibold tabular-nums focus:outline-none focus-visible:outline-none text-[var(--text-main)]"
                :style="{ backgroundColor: 'var(--bg-subtle)' }"
                :title="msg.settings.dailyGoalAria"
                @change="
                  saveProfileField(
                    {
                      dailyGoalMinutes: Math.max(
                        5,
                        Math.min(180, Number(($event.target as HTMLInputElement).value) || 20)
                      ),
                    },
                    msg.settings.dailyGoalUpdatedToast
                  )
                "
              />
              <span class="text-xs lg:text-[13.5px] font-medium text-[var(--text-muted)] shrink-0">{{ msg.common.minShort }}</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 2. 外观三图标胶囊卡片（语言切换已迁至左侧抽屉/桌面顶栏） -->
    <ThemeModeSwitch />

    <!-- 3. 本地离线备份（左栏独立卡片，平衡双栏高度） -->
    <section
      id="backup-section"
      ref="backupSectionRef"
      class="piano-card overflow-hidden"
    >
      <div
        v-if="uiStore.pwaUpdateAvailable"
        class="px-4 pt-3.5 lg:px-5 lg:pt-4"
      >
        <button
          type="button"
          data-testid="settings-pwa-update-btn"
          class="w-full min-h-[42px] px-4 rounded-xl text-xs lg:text-[14px] font-semibold flex items-center justify-center gap-2 press-feedback focus-ring"
          :style="{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }"
          @click="handleApplyPwaUpdate"
        >
          <Sparkles class="w-4 h-4 shrink-0" />
          <span>{{ msg.common.pwaUpdateNowBtn }}</span>
        </button>
      </div>

      <button
        type="button"
        class="w-full px-4 py-3.5 lg:px-5 lg:py-4 flex items-center justify-between gap-2 text-left press-feedback"
        @click="showBackupAccordion = !showBackupAccordion"
      >
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[14px] lg:text-[16px] font-semibold text-[var(--text-main)]">{{ msg.settings.backupTitle }}</span>
            <span
              v-if="uiStore.offlineReady"
              data-testid="settings-offline-ready-badge"
              class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold"
              :style="{
                backgroundColor: 'var(--color-correct-bg)',
                color: 'var(--color-correct)',
              }"
            >
              {{ msg.settings.offlineReadyBadge }}
            </span>
          </div>
          <div class="text-xs lg:text-[13.5px] text-[var(--text-body)] mt-0.5">
            {{ msg.settings.backupDesc }}
          </div>
        </div>
        <ChevronDown
          class="w-4 h-4 text-[var(--text-muted)] transition-transform duration-200 shrink-0"
          :class="showBackupAccordion ? 'rotate-180' : 'rotate-0'"
        />
      </button>

      <div
        v-show="showBackupAccordion"
        class="px-4 pb-4 pt-3 lg:px-5 lg:pb-5 border-t space-y-3"
        :style="{ borderColor: 'var(--border-card)' }"
      >
        <p class="text-xs lg:text-[13.5px] text-[var(--text-body)] leading-relaxed">
          {{ msg.settings.backupNotice }}
        </p>

        <input
          ref="importFileRef"
          type="file"
          accept=".json,application/json"
          class="hidden"
          @change="handleImportJson"
        />

        <div class="grid grid-cols-2 gap-2 lg:gap-2.5">
          <button
            type="button"
            class="h-9 lg:h-10 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            @click="handleExportJson"
          >
            <Download class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.settings.exportBtn }}</span>
          </button>

          <button
            type="button"
            class="h-9 lg:h-10 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            @click="importFileRef?.click()"
          >
            <Upload class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.settings.importBtn }}</span>
          </button>

          <button
            type="button"
            class="h-9 lg:h-10 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
            @click="handleSeedDemo"
          >
            <Sparkles class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.settings.seedDemoBtn }}</span>
          </button>

          <button
            v-if="libraryStore.hasAnyDemoData"
            type="button"
            data-testid="settings-clear-demo-btn"
            class="col-span-2 h-9 lg:h-10 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
            @click="handleClearDemo"
          >
            <Trash2 class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.common.clearDemoBtn }}</span>
          </button>

          <button
            type="button"
            data-testid="settings-clear-all-btn"
            class="h-9 lg:h-10 rounded-xl text-xs lg:text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 press-feedback"
            :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
            @click="openClearConfirm"
          >
            <Trash2 class="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>{{ msg.settings.clearAllBtn }}</span>
          </button>
        </div>
      </div>
    </section>
      </div>

      <div class="space-y-4">

    <!-- 4. 演奏与外设偏好卡（使用步进器替代原生 select） -->
    <section class="piano-card p-4 lg:p-5 space-y-3.5 lg:space-y-4">
      <h2 class="text-[15px] lg:text-[17px] font-semibold text-[var(--text-main)]">
        {{ msg.settings.synthSettingsTitle }}
      </h2>

      <div class="space-y-1.5">
        <div class="flex items-center justify-between text-xs lg:text-[14px]">
          <span class="font-medium text-[var(--text-body)]">{{ msg.settings.volumeLabel }}</span>
          <span class="font-semibold tabular-nums text-[var(--text-main)]">
            {{ Math.round(libraryStore.settings.masterVolume * 100) }}%
          </span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          :value="libraryStore.settings.masterVolume"
          :aria-label="msg.settings.volumeLabel"
          class="w-full studio-slider"
          :style="{
            background: `linear-gradient(90deg, var(--brand-primary) ${Math.round(libraryStore.settings.masterVolume * 100)}%, var(--bg-subtle) ${Math.round(libraryStore.settings.masterVolume * 100)}%)`,
          }"
          @input="handleMasterVolumeInput"
          @change="
            saveProfileField({
              masterVolume: Number(($event.target as HTMLInputElement).value),
            })
          "
        />
      </div>

      <div
        class="flex items-center justify-between gap-3 pt-3 border-t"
        :style="{ borderColor: 'var(--border-card)' }"
      >
        <div class="min-w-0">
          <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">{{ msg.settings.octaveTitle }}</div>
          <div class="text-xs lg:text-[13.5px] text-[var(--text-body)]">{{ msg.settings.octaveDesc }}</div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="settings-octave-down-btn"
            class="w-10 h-10 lg:w-9 lg:h-9 rounded-xl text-sm lg:text-base font-bold press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            :aria-label="msg.instrument.octaveDownAria"
            @click="stepOctave(-1)"
          >
            -
          </button>
          <span class="w-16 lg:w-20 text-center text-xs lg:text-[14px] font-semibold tabular-nums text-[var(--text-main)]">
            {{ octaveLabel }}
          </span>
          <button
            type="button"
            data-testid="settings-octave-up-btn"
            class="w-10 h-10 lg:w-9 lg:h-9 rounded-xl text-sm lg:text-base font-bold press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
            :aria-label="msg.instrument.octaveUpAria"
            @click="stepOctave(1)"
          >
            +
          </button>
        </div>
      </div>

      <div
        class="space-y-2.5 pt-3 border-t"
        :style="{ borderColor: 'var(--border-card)' }"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">{{ msg.settings.pedalTitle }}</div>
            <div class="text-xs lg:text-[13.5px] text-[var(--text-body)]">
              {{ msg.settings.pedalDesc }}
            </div>
          </div>
          <ToggleSwitch
            :model-value="libraryStore.settings.enablePedalDoubleTap"
            @update:model-value="
              saveProfileField(
                { enablePedalDoubleTap: $event },
                $event ? msg.settings.pedalToggledOn : msg.settings.pedalToggledOff
              )
            "
          />
        </div>

        <SegmentedControl
          v-if="libraryStore.settings.enablePedalDoubleTap"
          size="sm"
          :model-value="libraryStore.settings.pedalDoubleTapAction"
          :options="pedalActionOptions"
          @update:model-value="
            saveProfileField(
              { pedalDoubleTapAction: $event as 'restart' | 'next-page' },
              msg.settings.pedalActionChanged
            )
          "
        />
      </div>

      <div
        class="flex items-center justify-between gap-3 pt-3 border-t"
        :style="{ borderColor: 'var(--border-card)' }"
      >
        <div class="min-w-0">
          <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
            {{ msg.settings.lowKeyTitle }}
          </div>
          <div class="text-xs lg:text-[13.5px] text-[var(--text-body)]">
            {{ msg.settings.lowKeyDesc }}
          </div>
        </div>
        <ToggleSwitch
          :model-value="libraryStore.settings.enableLowKeyShortcuts"
          @update:model-value="
            saveProfileField(
              { enableLowKeyShortcuts: $event },
              $event ? msg.settings.lowKeyToggledOn : msg.settings.lowKeyToggledOff
            )
          "
        />
      </div>
    </section>

    <!-- 5. 设备连接支持说明独立卡片（右栏） -->
    <section
      id="support-section"
      ref="supportSectionRef"
      class="piano-card overflow-hidden"
    >
      <button
        type="button"
        class="w-full px-4 py-3.5 lg:px-5 lg:py-4 flex items-center justify-between gap-2 text-left press-feedback"
        @click="showSupportAccordion = !showSupportAccordion"
      >
        <div>
          <div class="text-[14px] lg:text-[16px] font-semibold text-[var(--text-main)]">{{ msg.settings.supportTitle }}</div>
          <div class="text-xs lg:text-[13.5px] text-[var(--text-body)] mt-0.5">
            {{ msg.settings.supportDesc }}
          </div>
        </div>
        <ChevronDown
          class="w-4 h-4 text-[var(--text-muted)] transition-transform duration-200 shrink-0"
          :class="showSupportAccordion ? 'rotate-180' : 'rotate-0'"
        />
      </button>

      <div
        v-show="showSupportAccordion"
        class="px-4 pb-3 lg:px-5 lg:pb-4 border-t divide-y"
        :style="{ borderColor: 'var(--border-card)' }"
      >
        <div
          v-for="cap in deviceCapabilities"
          :key="cap.title"
          class="py-3 lg:py-3.5 space-y-1"
          :style="{ borderColor: 'var(--border-card)' }"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <component
                :is="cap.icon"
                class="w-4 h-4 shrink-0"
                :style="{ color: 'var(--brand-ink)' }"
              />
              <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)] truncate">
                {{ cap.title }}
              </span>
            </div>

            <span
              class="text-[11px] lg:text-[13px] font-semibold px-2.5 lg:px-3 py-0.5 lg:py-1 rounded-full shrink-0"
              :style="
                cap.statusOk
                  ? { backgroundColor: 'var(--color-correct-bg)', color: 'var(--color-correct)' }
                  : { backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }
              "
            >
              {{ cap.statusLabel }}
            </span>
          </div>

          <p class="text-xs lg:text-[13.5px] text-[var(--text-body)] leading-snug pl-6">
            {{ cap.desc }}
          </p>
        </div>
      </div>
    </section>

    <!-- 6. 关于与开源合规（右栏） -->
    <section
      id="compliance-section"
      data-testid="settings-compliance-card"
      class="piano-card p-4 lg:p-5 space-y-3"
    >
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-start gap-2.5 min-w-0">
          <ShieldCheck
            class="w-4 h-4 lg:w-5 lg:h-5 shrink-0 mt-0.5"
            :style="{ color: 'var(--brand-ink)' }"
          />
          <div class="min-w-0">
            <div class="text-[14px] lg:text-[16px] font-semibold text-[var(--text-main)]">
              {{ msg.settings.complianceTitle }}
            </div>
            <div class="text-xs lg:text-[13.5px] text-[var(--text-body)] mt-0.5">
              {{ msg.settings.complianceDesc }}
            </div>
          </div>
        </div>
        <span
          class="text-[11px] lg:text-[12.5px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 tabular-nums"
          :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
        >
          {{ APP_CONFIG.version }} · {{ msg.settings.complianceLicenseBadge }}
        </span>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
        <a
          :href="resolvePublicDocUrl('/LICENSE.txt')"
          target="_blank"
          rel="noopener noreferrer"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13.5px] font-medium flex items-center justify-between gap-2 press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
        >
          <span class="truncate">{{ msg.settings.complianceLicenseLink }}</span>
          <ExternalLink class="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
        </a>
        <a
          :href="resolvePublicDocUrl('/THIRD_PARTY_NOTICES.txt')"
          target="_blank"
          rel="noopener noreferrer"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13.5px] font-medium flex items-center justify-between gap-2 press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
        >
          <span class="truncate">{{ msg.settings.complianceNoticesLink }}</span>
          <ExternalLink class="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
        </a>
        <a
          :href="resolvePublicDocUrl('/CREDITS.md')"
          target="_blank"
          rel="noopener noreferrer"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13.5px] font-medium flex items-center justify-between gap-2 press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
        >
          <span class="truncate">{{ msg.settings.complianceCreditsLink }}</span>
          <ExternalLink class="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
        </a>
        <a
          :href="APP_CONFIG.repoUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13.5px] font-medium flex items-center justify-between gap-2 press-feedback"
          :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
        >
          <span class="truncate">{{ msg.settings.complianceRepoLink }}</span>
          <ExternalLink class="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
        </a>
      </div>
    </section>
      </div>
    </div>

    <footer class="pt-1 pb-2 text-center text-[11px] lg:text-[13.5px] font-medium text-[var(--text-muted)] tabular-nums">
      {{ APP_CONFIG.name }} · {{ APP_CONFIG.subtitle }} {{ APP_CONFIG.version }}
    </footer>

    <!-- 清空全部本地数据二次确认无障碍弹窗 (role="alertdialog") -->
    <Transition name="confirm-dialog">
      <div
        v-if="showClearConfirmDialog"
        data-testid="settings-clear-dialog"
        role="alertdialog"
        aria-modal="true"
        :aria-labelledby="clearConfirmTitleId"
        :aria-describedby="clearConfirmDescId"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 overlay-scrim"
        @click.self="closeClearConfirm"
      >
        <div
          ref="clearConfirmDialogRef"
          tabindex="-1"
          class="confirm-dialog-panel w-full max-w-[420px] rounded-[24px] p-5 lg:p-6 shadow-2xl border space-y-4 focus:outline-none"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-card)',
            color: 'var(--text-main)',
          }"
        >
          <div class="flex items-start gap-3">
            <span
              class="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
              :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
            >
              <AlertTriangle class="w-5 h-5" />
            </span>
            <div class="min-w-0 flex-1 space-y-1">
              <h2
                :id="clearConfirmTitleId"
                class="text-[16px] lg:text-[18px] font-bold text-[var(--text-main)] leading-snug"
              >
                {{ msg.settings.clearConfirmTitle }}
              </h2>
              <p
                :id="clearConfirmDescId"
                class="text-xs lg:text-[13.5px] text-[var(--text-body)] leading-relaxed"
              >
                {{ msg.settings.clearConfirmDesc }}
              </p>
            </div>
          </div>

          <ul
            class="rounded-2xl px-4 py-3 space-y-1.5 text-xs lg:text-[13.5px] text-[var(--text-body)] list-disc list-inside"
            :style="{ backgroundColor: 'var(--bg-subtle)' }"
          >
            <li v-for="scopeItem in msg.settings.clearConfirmScopeList" :key="scopeItem">
              {{ scopeItem }}
            </li>
          </ul>

          <div class="flex items-center gap-2.5 pt-1">
            <button
              ref="clearCancelBtnRef"
              type="button"
              data-testid="settings-clear-cancel-btn"
              class="flex-1 min-h-[42px] px-4 rounded-xl text-[13px] lg:text-[14px] font-semibold press-feedback focus-ring"
              :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }"
              @click="closeClearConfirm"
            >
              {{ msg.settings.clearConfirmCancelBtn }}
            </button>

            <button
              type="button"
              data-testid="settings-clear-confirm-btn"
              class="flex-1 min-h-[42px] px-4 rounded-xl text-[13px] lg:text-[14px] font-bold text-white press-feedback focus-ring"
              :style="{ backgroundColor: '#B91C1C', color: '#FFFFFF' }"
              @click="confirmClearAll"
            >
              {{ msg.settings.clearConfirmActionBtn }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.confirm-dialog-enter-active {
  transition: opacity 200ms ease;
}
.confirm-dialog-leave-active {
  transition: opacity var(--ease-exit);
}
.confirm-dialog-enter-from,
.confirm-dialog-leave-to {
  opacity: 0;
}
.confirm-dialog-enter-active .confirm-dialog-panel {
  transition:
    transform 200ms var(--ease-spring),
    opacity 160ms ease;
}
.confirm-dialog-leave-active .confirm-dialog-panel {
  transition:
    transform 150ms var(--ease-exit),
    opacity 140ms ease;
}
.confirm-dialog-enter-from .confirm-dialog-panel {
  transform: scale(0.96) translateY(8px);
  opacity: 0;
}
.confirm-dialog-leave-to .confirm-dialog-panel {
  transform: scale(0.98);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .confirm-dialog-enter-from .confirm-dialog-panel,
  .confirm-dialog-leave-to .confirm-dialog-panel {
    transform: none;
  }
}
</style>
