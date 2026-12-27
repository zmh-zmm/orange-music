<script setup lang="ts">
import { Bluetooth, Usb, Radio, Keyboard, CheckCircle2, AlertTriangle } from 'lucide-vue-next';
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

      <!-- 4. 电脑键盘映射 -->
      <div
        class="rounded-2xl p-3.5 lg:p-4 flex items-center justify-between gap-3 border"
        :style="{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-card)' }"
      >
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
    </div>
  </BottomSheet>
</template>
