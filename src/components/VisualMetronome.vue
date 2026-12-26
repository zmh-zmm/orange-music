<script setup lang="ts">
import { computed } from 'vue';
import type { PlayMode } from '../engine/types';
import { useMessages } from '../i18n';

interface Props {
  mode: PlayMode;
  beatsPerBar: number;
  currentBeatInBar: number;
  beatPulseSeq: number;
  isAccentBeat: boolean;
  isSessionActive: boolean;
  isCountingIn: boolean;
  countInNumber: number;
  bpm: number;
  audioClickEnabled: boolean;
}

const props = defineProps<Props>();
const msg = useMessages();

const dots = computed(() =>
  Array.from({ length: Math.max(1, props.beatsPerBar) }, (_, i) => i + 1)
);
</script>

<template>
  <div class="w-full">
    <!-- 紧凑拍点视觉脉冲条（适配 430px 手机壳，>= 11px 高对比） -->
    <div
      class="piano-card flex items-center justify-between gap-2 px-3 py-2 text-xs"
      :style="{
        color: 'var(--text-body)',
      }"
    >
      <div class="flex items-center gap-2">
        <div class="flex items-center gap-1.5">
          <span
            v-for="beat in dots"
            :key="beat"
            class="w-2.5 h-2.5 rounded-full transition-transform duration-100"
            :class="[
              isSessionActive && currentBeatInBar === beat
                ? beat === 1
                  ? 'bg-[#C2410C] scale-125 shadow-[0_0_8px_rgba(194,65,12,0.75)]'
                  : 'bg-amber-500 scale-115'
                : 'bg-stone-300 dark:bg-zinc-700',
            ]"
          />
        </div>
        <span class="font-semibold tabular-nums text-[var(--text-main)]">
          {{ bpm }} <span class="text-[11px] font-medium text-[var(--text-muted)]">BPM</span>
        </span>
      </div>

      <span
        v-if="mode === 'assessment'"
        class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FEF3C7] text-[#92400E] dark:bg-amber-500/20 dark:text-amber-300"
      >
        {{ msg.practice.metronomePureVisual }}
      </span>
      <span
        v-else
        class="text-[11px] font-medium text-[var(--text-muted)]"
      >
        {{ audioClickEnabled ? msg.practice.metronomeAudioVisual : msg.practice.metronomeVisualMuted }}
      </span>
    </div>

    <!-- 测评开弹前 4 拍纯视觉预备倒数浮层（居中于手机壳/大谱架内） -->
    <Teleport defer to="#phone-overlay-host">
      <div
        v-if="isCountingIn && countInNumber > 0"
        class="pointer-events-none absolute inset-0 z-50 flex items-center justify-center px-6"
      >
        <div
          class="flex flex-col items-center justify-center px-8 py-6 rounded-3xl bg-[#1C1917]/90 dark:bg-[#141518]/92 border border-[#FF6B2C]/45 shadow-2xl backdrop-blur-md text-center"
        >
          <div class="text-[11px] font-semibold tracking-widest uppercase text-[#FF8A57] mb-1.5">
            {{ msg.practice.countInHeader }}
          </div>
          <div
            :key="beatPulseSeq"
            class="text-6xl font-bold tabular-nums text-white leading-none"
          >
            {{ countInNumber }}
          </div>
          <div class="mt-2.5 text-[11px] text-zinc-300">
            {{ msg.practice.countInFooter }}
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
