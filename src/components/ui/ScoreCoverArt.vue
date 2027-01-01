<script setup lang="ts">
import { computed } from 'vue';
import { Heart } from 'lucide-vue-next';
import {
  generateProceduralCoverMeta,
  levelToRoman,
  type RomanDifficulty,
} from '../../engine/score/cover-generator';

interface Props {
  scoreId?: string;
  title?: string;
  coverUrl?: string;
  coverAccent?: string;
  opusCode?: string;
  difficultyLevel?: number;
  sourceKind?: 'builtin' | 'curriculum' | 'custom';
  keyFifths?: number;
  bpm?: number;
  measures?: number;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isFavorite?: boolean;
  showFavoriteBadge?: boolean;
  cleanGallery?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  scoreId: 'custom-score',
  title: 'Score',
  sourceKind: 'builtin',
  size: 'md',
  isFavorite: false,
  showFavoriteBadge: true,
  cleanGallery: false,
});

const proceduralMeta = computed(() => {
  if (props.coverUrl) return null;
  return generateProceduralCoverMeta({
    id: props.scoreId,
    title: props.title,
    keyFifths: props.keyFifths,
    bpm: props.bpm,
    measures: props.measures,
  });
});

const romanBadge = computed<RomanDifficulty | null>(() => {
  if (props.sourceKind === 'custom' && !props.difficultyLevel) {
    return null;
  }
  return levelToRoman(props.difficultyLevel);
});

const displayOpus = computed(
  () => props.opusCode || proceduralMeta.value?.opusBadge || 'OPUS'
);

const romanPillClass = computed(() => {
  const r = romanBadge.value;
  if (r === 'I') {
    return 'bg-[#14532D]/88 text-[#DCFCE7] ring-1 ring-white/15';
  }
  if (r === 'II') {
    return 'bg-[#365314]/88 text-[#FEF9C3] ring-1 ring-white/15';
  }
  if (r === 'III') {
    return 'bg-[#78350F]/88 text-[#FFEDD5] ring-1 ring-white/15';
  }
  if (r === 'IV') {
    return 'bg-[#9A3412]/90 text-[#FFEDD5] ring-1 ring-white/20';
  }
  return 'bg-[#111216]/90 text-[#FDE68A] ring-1 ring-[#D97706]/65';
});

const radiusClass = computed(() => {
  if (props.cleanGallery) return 'rounded-[6px]';
  if (props.size === 'xs') return 'rounded-[12px]';
  if (props.size === 'sm') return 'rounded-[15px]';
  if (props.size === 'lg') return 'rounded-[22px]';
  return 'rounded-[16px]';
});
</script>

<template>
  <div
    class="relative aspect-square overflow-hidden select-none shrink-0 bg-[#1B1D24]"
    :class="[radiusClass, cleanGallery ? 'border border-[var(--rule-editorial)]' : '']"
    :style="{
      boxShadow: cleanGallery
        ? 'none'
        : size === 'lg'
          ? 'inset 0 0 0 1px rgba(255,255,255,0.18), 0 18px 36px -10px rgba(14,16,21,0.46)'
          : 'inset 0 0 0 1px rgba(255,255,255,0.14), 0 8px 18px -6px rgba(28,25,23,0.22)',
    }"
  >
    <!-- A. 本地离线 CC0 名画封面（统一暖润胶片色彩微调与轻暗角，营造同厂牌黑胶唱片墙感） -->
    <template v-if="coverUrl">
      <img
        :src="coverUrl"
        :alt="title"
        loading="eager"
        decoding="async"
        draggable="false"
        class="w-full h-full object-cover select-none transition-transform duration-500 group-hover:scale-[1.04]"
        :class="cleanGallery ? '' : 'contrast-[1.03] saturate-[0.94] brightness-[0.95]'"
      />
      <div
        v-if="!cleanGallery"
        class="pointer-events-none absolute inset-0"
        style="
          background:
            radial-gradient(circle at 50% 35%, transparent 48%, rgba(12, 13, 18, 0.34) 100%),
            linear-gradient(180deg, rgba(16, 17, 22, 0.24) 0%, transparent 32%, rgba(12, 13, 18, 0.44) 100%);
        "
      />
    </template>

    <!-- B. 自导入乐谱确定性声纹几何唱片封套 -->
    <template v-else-if="proceduralMeta">
      <div
        class="w-full h-full relative"
        :style="{
          background: `linear-gradient(145deg, ${proceduralMeta.bgFrom} 0%, ${proceduralMeta.bgTo} 100%)`,
        }"
      >
        <div
          class="absolute -top-6 -right-6 w-28 h-28 rounded-full blur-2xl opacity-45"
          :style="{ backgroundColor: proceduralMeta.accentHex }"
        />
        <svg
          viewBox="0 0 200 200"
          class="w-full h-full"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <circle
            cx="100"
            cy="100"
            r="68"
            fill="none"
            stroke="rgba(255,244,230,0.07)"
            stroke-width="1"
          />
          <circle
            cx="100"
            cy="100"
            r="42"
            fill="none"
            stroke="rgba(255,244,230,0.05)"
            stroke-width="1"
          />
          <path
            v-for="(curve, cIdx) in proceduralMeta.curves"
            :key="cIdx"
            :d="curve.pathData"
            fill="none"
            :stroke="proceduralMeta.accentHex"
            :stroke-opacity="curve.opacity"
            stroke-width="2.4"
            stroke-linecap="round"
          />
        </svg>
      </div>
    </template>

    <!-- 极细黑胶唱片内边缘高光 -->
    <div
      v-if="!cleanGallery"
      class="pointer-events-none absolute inset-0"
      :class="radiusClass"
      style="box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14)"
    />

    <!-- 左上角极细编目印记（暖橙点 + 等宽作品编号，xs 缩略图隐藏保持干净，1024px 严格防溢出） -->
    <div
      v-if="size !== 'xs' && !cleanGallery"
      class="pointer-events-none absolute inline-flex items-center min-w-0 rounded-full bg-black/48 backdrop-blur-sm font-mono font-medium tracking-wider text-white/95 uppercase"
      :class="[
        size === 'lg'
          ? 'top-3 left-3 gap-1.5 px-2.5 py-1 text-[11.5px] max-w-[calc(100%-24px)]'
          : 'top-2 left-2 gap-1 px-1.5 py-0.5 text-[11px]',
        size !== 'lg' && showFavoriteBadge && isFavorite
          ? 'max-w-[calc(100%-44px)]'
          : size !== 'lg'
            ? 'max-w-[calc(100%-16px)]'
            : '',
      ]"
    >
      <span
        class="rounded-full bg-[#FB923C] shrink-0"
        :class="size === 'lg' ? 'w-2 h-2' : 'w-1.5 h-1.5'"
      />
      <span class="min-w-0 truncate">{{ displayOpus }}</span>
    </div>

    <!-- 右上角收藏微星标 -->
    <div
      v-if="showFavoriteBadge && isFavorite && size !== 'xs' && size !== 'lg' && !cleanGallery"
      class="pointer-events-none absolute top-2 right-2 w-6 h-6 rounded-full bg-black/48 backdrop-blur-sm flex items-center justify-center text-[#FB7185]"
    >
      <Heart class="w-3 h-3 fill-current" />
    </div>

    <!-- 右下角古典罗马数字难度微章 (I–V) -->
    <div
      v-if="romanBadge && size !== 'xs' && !cleanGallery"
      class="pointer-events-none absolute max-w-[calc(100%-16px)] rounded-full font-serif font-bold tracking-widest backdrop-blur-sm leading-none"
      :class="[
        romanPillClass,
        size === 'lg'
          ? 'bottom-3 right-3 px-3 py-1 text-[13px]'
          : 'bottom-2 right-2 px-2 py-0.5 text-[11px]',
      ]"
    >
      {{ romanBadge }}
    </div>

    <!-- 可选插槽（例如 DetailSheet 中央悬浮试听键） -->
    <slot />
  </div>
</template>
