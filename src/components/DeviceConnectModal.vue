<script setup lang="ts">
import { ref } from 'vue';
import { Bluetooth, Usb, Radio, Keyboard, CheckCircle2, AlertTriangle, AudioLines } from 'lucide-vue-next';
import BottomSheet from './ui/BottomSheet.vue';
import ToggleSwitch from './ui/ToggleSwitch.vue';
import { useDeviceStore } from '../stores/device';
import { useUiStore } from '../stores/ui';
import { useMessages } from '../i18n';

const deviceStore = useDeviceStore();
const uiStore = useUiStore();
const msg = useMessages();

function handleToggleMock(enabled: boolean): void {
  deviceStore.toggleMockBle(enabled);
  uiStore.showToast(
    enabled ? msg.devices.mockConnectedToast : msg.devices.mockDisconnectedToast,
    enabled ? 'success' : 'info',
    1800
  );
}

const midiOutScanned = ref(false);

async function handleScanMidiOut(): Promise<void> {
  await deviceStore.scanMidiOutputs();
  midiOutScanned.value = true;
}

function handleSelectMidiOut(portId: string): void {
  const normalized = portId || null;
  const ok = deviceStore.selectMidiOutput(normalized);
  if (normalized && ok) {
    uiStore.showToast(msg.devices.midiOut.connectedToast, 'success', 1800);
  } else if (!normalized) {
    uiStore.showToast(msg.devices.midiOut.disconnectedToast, 'info', 1600);
  }
}

function handleDisconnectMidiOut(): void {
  deviceStore.disconnectMidiOutput();
  uiStore.showToast(msg.devices.midiOut.disconnectedToast, 'info', 1800);
}

const MINI_LH_WHITES = [
  { key: '1', note: 'C' },
  { key: '2', note: 'D' },
  { key: '3', note: 'E' },
  { key: '4', note: 'F' },
  { key: '5', note: 'G' },
  { key: '6', note: 'A' },
  { key: '7', note: 'B' },
] as const;

const MINI_LH_BLACKS = [
  { key: '8', note: 'C#', afterWhite: 1 },
  { key: '9', note: 'F#', afterWhite: 4 },
  { key: '0', note: 'G#', afterWhite: 5 },
] as const;

const MINI_RH_WHITES = [
  { key: 'A', note: 'C' },
  { key: 'S', note: 'D' },
  { key: 'D', note: 'E' },
  { key: 'F', note: 'F' },
  { key: 'G', note: 'G' },
  { key: 'H', note: 'A' },
  { key: 'J', note: 'B' },
  { key: 'K', note: 'C' },
  { key: 'L', note: 'D' },
  { key: ';', note: 'E' },
  { key: "'", note: 'F' },
] as const;

const MINI_RH_BLACKS = [
  { key: 'W', note: 'C#', afterWhite: 1 },
  { key: 'E', note: 'D#', afterWhite: 2 },
  { key: 'T', note: 'F#', afterWhite: 4 },
  { key: 'Y', note: 'G#', afterWhite: 5 },
  { key: 'U', note: 'A#', afterWhite: 6 },
  { key: 'O', note: 'C#', afterWhite: 8 },
  { key: 'P', note: 'D#', afterWhite: 9 },
] as const;
</script>

<template>
  <BottomSheet
    v-model="deviceStore.showConnectModal"
    :title="msg.devices.connectTitle"
    :subtitle="msg.devices.connectSubtitle"
  >
    <div class="space-y-3">
      <!-- 1. 一键模拟蓝牙演示琴（完全不透明实底，杜绝透字） -->
      <div
        class="rounded-2xl p-3.5 lg:p-4 flex items-center justify-between gap-3 transition-colors border"
        :style="
          deviceStore.mockBleConnected
            ? { backgroundColor: 'var(--brand-soft)', borderColor: 'transparent' }
            : { backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }
        "
      >
        <div class="flex items-start gap-2.5 lg:gap-3 min-w-0">
          <div
            class="w-9 h-9 lg:w-10 lg:h-10 rounded-xl flex items-center justify-center shrink-0"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--brand-ink)' }"
          >
            <Radio class="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
          </div>
          <div class="min-w-0">
            <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
              {{ msg.devices.mockTitle }}
            </div>
            <p class="text-xs lg:text-[13.5px] leading-relaxed text-[var(--text-muted)] mt-0.5">
              {{ msg.devices.mockDesc }}
            </p>
          </div>
        </div>

        <ToggleSwitch
          :model-value="deviceStore.mockBleConnected"
          :aria-label="msg.devices.mockTitle"
          @update:model-value="handleToggleMock"
        />
      </div>

      <!-- 2. 真实蓝牙无线 BLE-MIDI -->
      <div
        class="rounded-2xl p-3.5 lg:p-4 space-y-2.5 border"
        :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
      >
        <div class="flex items-start justify-between gap-2.5 lg:gap-3">
          <div class="flex items-start gap-2.5 lg:gap-3 min-w-0">
            <div
              class="w-9 h-9 lg:w-10 lg:h-10 rounded-xl bg-[#E0F2FE] dark:bg-[#1B2B3A] text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0"
            >
              <Bluetooth class="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5 lg:gap-2">
                <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                  {{ msg.devices.bleTitle }}
                </span>
                <span
                  v-if="deviceStore.bleConnected"
                  class="inline-flex items-center gap-1 text-[11px] lg:text-[13px] font-semibold px-2 lg:px-2.5 py-0.5 rounded-full"
                  :style="{
                    backgroundColor: 'var(--color-correct-bg)',
                    color: 'var(--color-correct)',
                  }"
                >
                  <CheckCircle2 class="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                  {{ deviceStore.bleDeviceName }}
                </span>
              </div>
              <p class="text-xs lg:text-[13.5px] leading-relaxed text-[var(--text-muted)] mt-0.5">
                {{ msg.devices.bleDesc }}
              </p>
            </div>
          </div>

          <button
            v-if="!deviceStore.bleConnected"
            type="button"
            :disabled="!deviceStore.isWebBleSupported || deviceStore.bleConnecting"
            class="h-8 px-3 lg:h-10 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold shrink-0 disabled:opacity-40 press-feedback"
            :style="{ backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }"
            @click="deviceStore.connectBle()"
          >
            {{ deviceStore.bleConnecting ? msg.devices.bleScanning : msg.devices.blePair }}
          </button>
          <button
            v-else
            type="button"
            class="h-8 px-3 lg:h-10 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold shrink-0 press-feedback"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }"
            @click="deviceStore.disconnectBle()"
          >
            {{ msg.devices.disconnect }}
          </button>
        </div>

        <div
          v-if="!deviceStore.isWebBleSupported"
          class="flex items-start gap-2 rounded-xl px-3 py-2 text-xs lg:text-[13.5px]"
          :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
        >
          <AlertTriangle class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0 mt-0.5" />
          <span>{{ msg.devices.bleUnsupportedWarning }}</span>
        </div>

        <div
          v-if="deviceStore.bleError"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13.5px]"
          :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
        >
          {{ deviceStore.bleError }}
        </div>
      </div>

      <!-- 3. 有线 USB MIDI -->
      <div
        class="rounded-2xl p-3.5 lg:p-4 space-y-2 border"
        :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
      >
        <div class="flex items-start justify-between gap-2.5 lg:gap-3">
          <div class="flex items-start gap-2.5 lg:gap-3 min-w-0">
            <div
              class="w-9 h-9 lg:w-10 lg:h-10 rounded-xl bg-[#E0E7FF] dark:bg-[#202338] text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0"
            >
              <Usb class="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5 lg:gap-2">
                <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                  {{ msg.devices.usbTitle }}
                </span>
                <span
                  v-if="deviceStore.usbConnected"
                  class="inline-flex items-center gap-1 text-[11px] lg:text-[13px] font-semibold px-2 lg:px-2.5 py-0.5 rounded-full"
                  :style="{
                    backgroundColor: 'var(--color-correct-bg)',
                    color: 'var(--color-correct)',
                  }"
                >
                  <CheckCircle2 class="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                  {{ deviceStore.usbDeviceNames[0] }}
                </span>
              </div>
              <p class="text-xs lg:text-[13.5px] leading-relaxed text-[var(--text-muted)] mt-0.5">
                {{ msg.devices.usbDesc }}
              </p>
            </div>
          </div>

          <button
            v-if="!deviceStore.usbConnected"
            type="button"
            :disabled="!deviceStore.isWebMidiApiSupported"
            class="h-8 px-3 lg:h-10 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold shrink-0 disabled:opacity-40 press-feedback"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }"
            @click="deviceStore.connectUsb()"
          >
            {{ msg.devices.usbDetect }}
          </button>
          <button
            v-else
            type="button"
            class="h-8 px-3 lg:h-10 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold shrink-0 press-feedback"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }"
            @click="deviceStore.disconnectUsb()"
          >
            {{ msg.devices.disconnect }}
          </button>
        </div>

        <div
          v-if="deviceStore.usbError"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13.5px]"
          :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
        >
          {{ deviceStore.usbError }}
        </div>
      </div>

      <!-- 4. 电脑键盘映射（附可视化双排迷你键位对照图） -->
      <div
        class="rounded-2xl p-3.5 lg:p-4 space-y-3 border"
        :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-start gap-2.5 lg:gap-3 min-w-0">
            <div
              class="w-9 h-9 lg:w-10 lg:h-10 rounded-xl flex items-center justify-center shrink-0"
              :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-body)' }"
            >
              <Keyboard class="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
            </div>
            <div class="min-w-0">
              <div class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">{{ msg.devices.keyboardTitle }}</div>
              <p class="text-xs lg:text-[13.5px] leading-relaxed text-[var(--text-muted)] mt-0.5">
                {{ msg.devices.keyboardDesc }}
              </p>
            </div>
          </div>

          <ToggleSwitch
            :model-value="deviceStore.keyboardEnabled"
            :aria-label="msg.devices.keyboardTitle"
            @update:model-value="deviceStore.setKeyboardEnabled($event)"
          />
        </div>

        <div
          data-testid="keyboard-visual-map"
          class="rounded-xl p-2.5 border space-y-2.5 select-none"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--rule-editorial, var(--border-card))',
          }"
        >
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <!-- 左侧低音数字行 1–7 + 8 9 0 -->
            <div class="sm:col-span-5 space-y-1">
              <div class="flex items-center justify-between text-[11px] font-semibold text-[#1D4ED8] dark:text-[#7DD3FC]">
                <span>{{ msg.devices.keyboardMapLhLabel }}</span>
                <span class="tabular-nums opacity-80">[ / ]</span>
              </div>
              <div
                class="relative h-14 rounded-lg border overflow-hidden flex bg-[#ECE6DA] dark:bg-[#16171C]"
                :style="{ borderColor: 'var(--rule-editorial, var(--border-card))' }"
              >
                <div
                  v-for="item in MINI_LH_WHITES"
                  :key="`lh-w-${item.key}`"
                  class="flex-1 h-full border-r border-black/10 last:border-r-0 bg-gradient-to-b from-[#FAF7F2] to-[#EFE8DB] flex flex-col justify-end items-center pb-1 text-[#1C1917]"
                >
                  <span class="text-[10.5px] font-bold leading-none">{{ item.key }}</span>
                  <span class="text-[8.5px] text-stone-500 leading-none mt-0.5">{{ item.note }}</span>
                </div>
                <div
                  v-for="bk in MINI_LH_BLACKS"
                  :key="`lh-b-${bk.key}`"
                  class="absolute top-0 h-[56%] z-10 rounded-b-[3px] bg-[#1C1917] border border-black flex flex-col justify-end items-center pb-1 text-amber-200 shadow-xs"
                  :style="{
                    left: `${((bk.afterWhite - 0.34) / MINI_LH_WHITES.length) * 100}%`,
                    width: `${(0.68 / MINI_LH_WHITES.length) * 100}%`,
                  }"
                >
                  <span class="text-[9px] font-bold leading-none">{{ bk.key }}</span>
                </div>
              </div>
            </div>

            <!-- 右侧主旋律 A–' + W E T Y U O P -->
            <div class="sm:col-span-7 space-y-1">
              <div class="text-[11px] font-semibold text-[#C2410C] dark:text-[#FDBA74]">
                {{ msg.devices.keyboardMapRhLabel }}
              </div>
              <div
                class="relative h-14 rounded-lg border overflow-hidden flex bg-[#ECE6DA] dark:bg-[#16171C]"
                :style="{ borderColor: 'var(--rule-editorial, var(--border-card))' }"
              >
                <div
                  v-for="item in MINI_RH_WHITES"
                  :key="`rh-w-${item.key}`"
                  class="flex-1 h-full border-r border-black/10 last:border-r-0 bg-gradient-to-b from-[#FAF7F2] to-[#EFE8DB] flex flex-col justify-end items-center pb-1 text-[#1C1917]"
                >
                  <span class="text-[10.5px] font-bold leading-none">{{ item.key }}</span>
                  <span class="text-[8.5px] text-stone-500 leading-none mt-0.5">{{ item.note }}</span>
                </div>
                <div
                  v-for="bk in MINI_RH_BLACKS"
                  :key="`rh-b-${bk.key}`"
                  class="absolute top-0 h-[56%] z-10 rounded-b-[3px] bg-[#1C1917] border border-black flex flex-col justify-end items-center pb-1 text-amber-200 shadow-xs"
                  :style="{
                    left: `${((bk.afterWhite - 0.34) / MINI_RH_WHITES.length) * 100}%`,
                    width: `${(0.68 / MINI_RH_WHITES.length) * 100}%`,
                  }"
                >
                  <span class="text-[9px] font-bold leading-none">{{ bk.key }}</span>
                </div>
              </div>
            </div>
          </div>

          <div class="text-[11px] font-medium text-[var(--text-muted)] text-center pt-0.5 border-t" :style="{ borderColor: 'var(--rule-editorial, var(--border-card))' }">
            {{ msg.devices.keyboardMapOctaveCtrl }}
          </div>
        </div>
      </div>

      <!-- 5. 外接音源输出（Web MIDI Output / 真 VST 或电钢直通） -->
      <div
        data-testid="midi-output-card"
        class="rounded-2xl p-3.5 lg:p-4 space-y-2.5 border"
        :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
      >
        <div class="flex items-start justify-between gap-2.5 lg:gap-3">
          <div class="flex items-start gap-2.5 lg:gap-3 min-w-0">
            <div
              class="w-9 h-9 lg:w-10 lg:h-10 rounded-xl flex items-center justify-center shrink-0"
              :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
            >
              <AudioLines class="w-4 h-4 lg:w-[18px] lg:h-[18px]" />
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5 lg:gap-2">
                <span class="text-[13px] lg:text-[15px] font-semibold text-[var(--text-main)]">
                  {{ msg.devices.midiOut.title }}
                </span>
                <span
                  v-if="deviceStore.isMidiOutputActive && deviceStore.selectedMidiOutputName"
                  class="inline-flex items-center gap-1 text-[11px] lg:text-[13px] font-semibold px-2 lg:px-2.5 py-0.5 rounded-full"
                  :style="{
                    backgroundColor: 'var(--color-correct-bg)',
                    color: 'var(--color-correct)',
                  }"
                >
                  <CheckCircle2 class="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                  {{ deviceStore.selectedMidiOutputName }}
                </span>
              </div>
              <p class="text-xs lg:text-[13.5px] leading-relaxed text-[var(--text-muted)] mt-0.5">
                {{ msg.devices.midiOut.desc }}
              </p>
            </div>
          </div>

          <button
            v-if="!deviceStore.isMidiOutputActive"
            type="button"
            data-testid="midi-output-scan-btn"
            :disabled="!deviceStore.isWebMidiOutSupported || deviceStore.midiOutputScanning"
            class="h-8 px-3 lg:h-10 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold shrink-0 disabled:opacity-40 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }"
            @click="handleScanMidiOut"
          >
            {{
              deviceStore.midiOutputScanning
                ? msg.devices.midiOut.scanningBtn
                : msg.devices.midiOut.scanBtn
            }}
          </button>
          <button
            v-else
            type="button"
            data-testid="midi-output-disconnect-btn"
            class="h-8 px-3 lg:h-10 lg:px-4 rounded-xl text-xs lg:text-[14px] font-semibold shrink-0 press-feedback focus-ring"
            :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }"
            @click="handleDisconnectMidiOut"
          >
            {{ msg.devices.midiOut.disconnectBtn }}
          </button>
        </div>

        <div
          v-if="!deviceStore.isWebMidiOutSupported"
          class="flex items-start gap-2 rounded-xl px-3 py-2 text-xs lg:text-[13.5px]"
          :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
        >
          <AlertTriangle class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0 mt-0.5" />
          <span>{{ msg.devices.midiOut.unsupportedWarning }}</span>
        </div>

        <template v-else-if="deviceStore.midiOutputPorts.length > 0">
          <div class="space-y-1">
            <label
              for="midi-output-port-select"
              class="block text-[11.5px] lg:text-[12.5px] font-medium text-[var(--text-body)]"
            >
              {{ msg.devices.midiOut.selectLabel }}
            </label>
            <select
              id="midi-output-port-select"
              data-testid="midi-output-select"
              :aria-label="msg.devices.midiOut.selectLabel"
              :value="deviceStore.selectedMidiOutputId ?? ''"
              class="w-full h-9 lg:h-10 rounded-xl px-2.5 text-xs lg:text-[13.5px] font-medium border focus-ring"
              :style="{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-main)',
              }"
              @change="handleSelectMidiOut(($event.target as HTMLSelectElement).value)"
            >
              <option value="">{{ msg.devices.midiOut.selectNone }}</option>
              <option
                v-for="port in deviceStore.midiOutputPorts"
                :key="port.id"
                :value="port.id"
              >
                {{ port.name }}
              </option>
            </select>
          </div>

          <div class="flex items-center justify-between gap-3 pt-1">
            <div class="min-w-0">
              <div class="text-xs lg:text-[13.5px] font-medium text-[var(--text-main)]">
                {{ msg.devices.midiOut.muteLocalLabel }}
              </div>
              <p class="text-[11px] lg:text-[12px] text-[var(--text-muted)]">
                {{ msg.devices.midiOut.muteLocalDesc }}
              </p>
            </div>
            <ToggleSwitch
              data-testid="midi-output-mute-local-toggle"
              :model-value="deviceStore.muteLocalWhenMidiOut"
              :aria-label="msg.devices.midiOut.muteLocalLabel"
              @update:model-value="deviceStore.setMuteLocalWhenMidiOut($event)"
            />
          </div>
        </template>
        <p
          v-else-if="midiOutScanned && !deviceStore.midiOutputError"
          data-testid="midi-output-empty-hint"
          class="text-xs lg:text-[13px] text-[var(--text-muted)]"
        >
          {{ msg.devices.midiOut.noPortsHint }}
        </p>

        <div
          v-if="deviceStore.hasMidiLoopbackWarning"
          data-testid="midi-output-loopback-warning"
          class="flex items-start gap-2 rounded-xl px-3 py-2 text-xs lg:text-[13px]"
          :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
        >
          <AlertTriangle class="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0 mt-0.5" />
          <span>{{ msg.devices.midiOut.loopbackWarning }}</span>
        </div>

        <div
          v-if="deviceStore.midiOutputError"
          class="rounded-xl px-3 py-2 text-xs lg:text-[13.5px]"
          :style="{ backgroundColor: 'var(--color-wrong-bg)', color: 'var(--color-wrong)' }"
        >
          {{ deviceStore.midiOutputError }}
        </div>

        <p class="text-[11px] lg:text-[12px] leading-relaxed text-[var(--text-muted)]">
          {{ msg.devices.midiOut.vstHint }}
        </p>
      </div>
    </div>
  </BottomSheet>
</template>
