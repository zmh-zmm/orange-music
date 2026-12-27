<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  Activity,
  AudioLines,
  AudioWaveform,
  Bluetooth,
  ChevronRight,
  Ear,
  Globe,
  HardDriveDownload,
  Maximize2,
  Mic,
  Music2,
  Settings,
  Upload,
  X,
} from 'lucide-vue-next';
import { formatDateKey } from '../../utils/date';
import { formatActiveStudioSummary, useLocale, useMessages, type LocaleCode } from '../../i18n';
import { engineRuntime, useDeviceStore } from '../../stores/device';
import { useInstrumentStore } from '../../stores/instrument';
import { useLibraryStore } from '../../stores/library';
import { useUiStore } from '../../stores/ui';
import { useDialogA11y } from '../../composables/useDialogA11y';
import BrandMark from '../ui/BrandMark.vue';
import type { MemoryPresetId } from '../../config/audio';
import {
  computeDrawerSwipeMove,
  shouldCloseDrawerOnTouchEnd,
} from './drawer-gesture';

const router = useRouter();
const route = useRoute();
const msg = useMessages();
const { locale, setLocale } = useLocale();
const uiStore = useUiStore();
const deviceStore = useDeviceStore();
const libraryStore = useLibraryStore();
const instrumentStore = useInstrumentStore();

const touchStartX = ref<number | null>(null);
const touchStartY = ref<number | null>(null);
const isSwipingDrawer = ref(false);
const swipeDragX = ref(0);
const drawerPanelRef = ref<HTMLElement | null>(null);
const langZhBtnRef = ref<HTMLButtonElement | null>(null);
const langEnBtnRef = ref<HTMLButtonElement | null>(null);

function resetSwipeState(): void {
  isSwipingDrawer.value = false;
  swipeDragX.value = 0;
  touchStartX.value = null;
  touchStartY.value = null;
}

function closeDrawer(): void {
  resetSwipeState();
  uiStore.setSideDrawerOpen(false);
}

const drawerOpenRef = toRef(uiStore, 'sideDrawerOpen');
useDialogA11y(() => drawerOpenRef.value, drawerPanelRef, closeDrawer);

function onTouchStart(e: TouchEvent): void {
  if (e.touches.length !== 1) return;
  touchStartX.value = e.touches[0].clientX;
  touchStartY.value = e.touches[0].clientY;
  isSwipingDrawer.value = false;
  swipeDragX.value = 0;
}

function onTouchMove(e: TouchEvent): void {
  if (touchStartX.value === null || touchStartY.value === null || e.touches.length !== 1) return;
  const dx = e.touches[0].clientX - touchStartX.value;
  const dy = e.touches[0].clientY - touchStartY.value;
  const next = computeDrawerSwipeMove(dx, dy, isSwipingDrawer.value);
  isSwipingDrawer.value = next.isSwiping;
  swipeDragX.value = next.dragX;
}

function onTouchEnd(e: TouchEvent): void {
  if (touchStartX.value === null || touchStartY.value === null) return;
  const endX = e.changedTouches[0]?.clientX ?? touchStartX.value;
  const endY = e.changedTouches[0]?.clientY ?? touchStartY.value;
  const dx = endX - touchStartX.value;
  const dy = endY - touchStartY.value;
  if (shouldCloseDrawerOnTouchEnd(dx, dy, isSwipingDrawer.value)) {
    closeDrawer();
    return;
  }
  resetSwipeState();
}

watch(
  () => route.fullPath,
  () => {
    if (uiStore.sideDrawerOpen) {
      closeDrawer();
    }
  }
);

watch(
  () => uiStore.isWebStudioLayout,
  (isStudio) => {
    if (isStudio && uiStore.sideDrawerOpen) {
      closeDrawer();
    }
  }
);

const todayMinutes = computed(() => {
  const todayKey = formatDateKey(Date.now());
  return libraryStore.activityByDay.find((d) => d.dateKey === todayKey)?.minutes ?? 0;
});

const activeStudioSummary = computed(() =>
  formatActiveStudioSummary(
    instrumentStore.routing,
    instrumentStore.reverbPreset,
    instrumentStore.reverbWet,
    msg
  )
);

interface QuickScoreCard {
  id: string;
  title: string;
  badge: string;
  curriculumId?: string;
}

const recentQuickScores = computed<QuickScoreCard[]>(() => {
  const picks: QuickScoreCard[] = [];
  const seen = new Set<string>();

  for (const rpt of libraryStore.reports) {
    if (seen.has(rpt.scoreId)) continue;
    seen.add(rpt.scoreId);
    const stageMatch = libraryStore.curriculumLevels.find((c) => c.id === (rpt.curriculumItemId ?? rpt.scoreId));
    picks.push({
      id: rpt.scoreId,
      title: libraryStore.resolveLocalizedScoreTitle(rpt.scoreId, rpt.scoreTitle, locale.value),
      badge: stageMatch ? `Lv.${stageMatch.levelNumber}` : `${rpt.targetBpm} BPM`,
      curriculumId: rpt.curriculumItemId,
    });
    if (picks.length >= 3) return picks;
  }

  for (const item of libraryStore.allScores) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    picks.push({
      id: item.id,
      title: libraryStore.resolveLocalizedScoreTitle(item.id, item.title, locale.value),
      badge:
        locale.value === 'en-US'
          ? item.difficultyLabelEn || item.difficultyLabel
          : item.difficultyLabel,
    });
    if (picks.length >= 3) return picks;
  }

  for (const stage of libraryStore.curriculumLevels) {
    if (seen.has(stage.id)) continue;
    seen.add(stage.id);
    picks.push({
      id: stage.id,
      title: libraryStore.resolveLocalizedScoreTitle(stage.id, stage.title, locale.value),
      badge: `Lv.${stage.levelNumber}`,
      curriculumId: stage.id,
    });
    if (picks.length >= 3) break;
  }

  return picks;
});

function navigateAndClose(to: string | { path: string; query?: Record<string, string> }): void {
  const targetPath = typeof to === 'string' ? to.split('?')[0] : to.path;
  uiStore.setRouteTransitionMode(targetPath !== route.path ? 'page-turn' : 'tab-fade');
  closeDrawer();
  void router.push(to);
}

function openConnectModal(): void {
  closeDrawer();
  deviceStore.showConnectModal = true;
}

function openMusicStandDirect(): void {
  uiStore.setRouteTransitionMode(route.path !== '/practice' ? 'page-turn' : 'tab-fade');
  closeDrawer();
  uiStore.setMusicStandExpanded(true);
  if (route.path !== '/practice') {
    void router.push('/practice');
  }
}

function openLibraryImport(): void {
  uiStore.setRouteTransitionMode(route.path !== '/' ? 'page-turn' : 'tab-fade');
  closeDrawer();
  void router.push({ path: '/', query: { tab: 'repertoire', import: '1' } });
}

function launchRecentScore(item: QuickScoreCard): void {
  libraryStore.selectedScoreId = item.id;
  uiStore.setRouteTransitionMode(route.path !== '/practice' ? 'page-turn' : 'tab-fade');
  closeDrawer();
  void router.push({
    path: '/practice',
    query: item.curriculumId
      ? { scoreId: item.id, curriculumId: item.curriculumId }
      : { scoreId: item.id },
  });
}

function switchDrawerLocale(nextLocale: LocaleCode): void {
  if (locale.value === nextLocale) return;
  setLocale(nextLocale);
  uiStore.showToast(msg.common.langSwitchedToast, 'info', 1600);
}

function toggleDrawerLocaleFocus(nextLocale: LocaleCode): void {
  switchDrawerLocale(nextLocale);
  if (nextLocale === 'zh-CN') {
    langZhBtnRef.value?.focus();
  } else {
    langEnBtnRef.value?.focus();
  }
}

function handleDrawerPresetClick(id: MemoryPresetId): void {
  const isSilent = engineRuntime.instrument.isMuted();
  instrumentStore.applyPreset(id, !isSilent);
  const text = isSilent
    ? `${msg.practice.presetSwitchedSilentToast} (${id})`
    : `${msg.instrument.presetAppliedToast} ${id}`;
  uiStore.showToast(text, 'info', 1500);
}

const quickTools = computed(() => [
  {
    key: 'recorder',
    label: msg.drawer.toolRecorder,
    icon: Mic,
    onClick: () => navigateAndClose({ path: '/instrument', query: { focus: 'recorder' } }),
  },
  {
    key: 'ear-training',
    label: msg.drawer.toolEarTraining,
    icon: Ear,
    onClick: () => navigateAndClose('/ear-training'),
  },
  {
    key: 'backup',
    label: msg.drawer.toolBackup,
    icon: HardDriveDownload,
    onClick: () => navigateAndClose({ path: '/settings', query: { expand: 'backup' } }),
  },
  {
    key: 'diagnostics',
    label: msg.drawer.toolDiagnostics,
    icon: Activity,
    onClick: () => navigateAndClose({ path: '/settings', query: { expand: 'support' } }),
  },
]);
</script>

<template>
  <Teleport defer to="#phone-overlay-host">
    <Transition name="drawer-slide">
      <div
        v-if="uiStore.sideDrawerOpen"
        class="pointer-events-auto absolute inset-0 z-50 flex justify-start overlay-scrim"
        @click.self="closeDrawer"
      >
        <aside
          ref="drawerPanelRef"
          role="dialog"
          aria-modal="true"
          :aria-label="msg.drawer.openMenuAria"
          tabindex="-1"
          class="drawer-panel relative h-full w-[82%] max-w-[354px] flex flex-col rounded-r-[28px] shadow-2xl border-r overflow-hidden focus:outline-none"
          :style="{
            backgroundColor: 'var(--bg-shell)',
            borderColor: 'var(--border-card)',
            color: 'var(--text-main)',
            paddingTop: 'env(safe-area-inset-top, 0px)',
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            transform: isSwipingDrawer && swipeDragX < 0 ? `translateX(${swipeDragX}px)` : undefined,
          }"
          @touchstart.passive="onTouchStart"
          @touchmove.passive="onTouchMove"
          @touchend.passive="onTouchEnd"
          @touchcancel.passive="resetSwipeState"
        >
          <!-- 1. 抽屉顶部状态栏：用户昵称 + 练习简况 + ⚙设置 -->
          <div
            class="px-3.5 pt-3.5 pb-3 flex items-center justify-between gap-2 border-b shrink-0"
            :style="{ borderColor: 'var(--border-card)' }"
          >
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              <BrandMark size="md" />
              <div class="min-w-0 flex-1">
                <div class="text-[13px] font-bold text-[var(--text-main)] truncate">
                  {{ libraryStore.displayUserName }}
                </div>
                <div class="text-[11px] font-medium text-[var(--text-muted)] truncate tabular-nums">
                  {{ msg.drawer.streakTodayPrefix }} {{ libraryStore.consecutiveDays }}{{ msg.drawer.daySuffix }}·{{ msg.drawer.todayLabel }}{{ todayMinutes }}{{ msg.common.minShort }}
                </div>
              </div>
            </div>

            <div class="flex items-center gap-1 shrink-0">
              <button
                type="button"
                class="h-9 px-2.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1 press-feedback"
                :style="{ backgroundColor: 'var(--bg-card)', color: 'var(--text-body)', boxShadow: 'var(--shadow-card)' }"
                @click="navigateAndClose('/settings')"
              >
                <Settings class="w-3.5 h-3.5" :style="{ color: 'var(--brand-ink)' }" />
                <span>{{ msg.drawer.settingsBtn }}</span>
              </button>
              <button
                type="button"
                class="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-muted)] press-feedback"
                :style="{ backgroundColor: 'var(--bg-subtle)' }"
                :aria-label="msg.drawer.closeMenuAria"
                @click="closeDrawer"
              >
                <X class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- 抽屉主体独立滚动区域 -->
          <div class="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 py-3.5 space-y-3.5">
            <!-- 2. 顶部 4 格快捷金刚区 -->
            <section class="piano-card p-2.5 grid grid-cols-4 gap-1.5">
              <button
                type="button"
                class="relative min-h-[60px] rounded-2xl px-1 py-2 flex flex-col items-center justify-center gap-1.5 press-feedback hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                @click="openConnectModal"
              >
                <span
                  class="relative w-9 h-9 rounded-2xl flex items-center justify-center"
                  :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                >
                  <Bluetooth class="w-4 h-4" />
                  <span
                    v-if="deviceStore.hasAnyPianoConnected"
                    class="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-card)]"
                  />
                </span>
                <span class="text-[12px] font-semibold text-[var(--text-body)] truncate max-w-full">
                  {{ msg.drawer.quickConnect }}
                </span>
              </button>

              <button
                type="button"
                class="min-h-[60px] rounded-2xl px-1 py-2 flex flex-col items-center justify-center gap-1.5 press-feedback hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                @click="openLibraryImport"
              >
                <span
                  class="w-9 h-9 rounded-2xl flex items-center justify-center"
                  :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--brand-ink)' }"
                >
                  <Upload class="w-4 h-4" />
                </span>
                <span class="text-[12px] font-semibold text-[var(--text-body)] truncate max-w-full">
                  {{ msg.drawer.quickImport }}
                </span>
              </button>

              <button
                type="button"
                class="relative min-h-[60px] rounded-2xl px-1 py-2 flex flex-col items-center justify-center gap-1.5 press-feedback hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                @click="navigateAndClose('/recordings')"
              >
                <span
                  class="relative w-9 h-9 rounded-2xl flex items-center justify-center"
                  :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--brand-ink)' }"
                >
                  <AudioLines class="w-4 h-4" />
                  <span
                    v-if="libraryStore.recordings.length > 0"
                    class="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold text-white flex items-center justify-center tabular-nums"
                    :style="{ backgroundColor: 'var(--brand-primary)' }"
                  >
                    {{ libraryStore.recordings.length }}
                  </span>
                </span>
                <span class="text-[12px] font-semibold text-[var(--text-body)] truncate max-w-full">
                  {{ msg.drawer.quickRecordings }}
                </span>
              </button>

              <button
                type="button"
                class="min-h-[60px] rounded-2xl px-1 py-2 flex flex-col items-center justify-center gap-1.5 press-feedback hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                @click="openMusicStandDirect"
              >
                <span
                  class="w-9 h-9 rounded-2xl flex items-center justify-center"
                  :style="{ backgroundColor: 'var(--bg-subtle)', color: 'var(--brand-ink)' }"
                >
                  <Maximize2 class="w-4 h-4" />
                </span>
                <span class="text-[12px] font-semibold text-[var(--text-body)] truncate max-w-full">
                  {{ msg.drawer.quickStand }}
                </span>
              </button>
            </section>

            <!-- 3. 「当前琴房配置」实时联动卡 -->
            <section class="piano-card p-3.5 space-y-2.5">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-main)]">
                    <AudioWaveform class="w-3.5 h-3.5 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
                    <span class="truncate">{{ msg.drawer.studioCardTitle }}</span>
                  </div>
                  <div class="text-[11px] font-medium leading-snug text-[var(--text-muted)] mt-0.5 tabular-nums">
                    {{ activeStudioSummary }}
                  </div>
                </div>

                <button
                  type="button"
                  class="min-h-[36px] px-2.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-0.5 shrink-0 press-feedback"
                  :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                  @click="navigateAndClose('/instrument')"
                >
                  <span>{{ msg.drawer.studioTuneBtn }}</span>
                  <ChevronRight class="w-3.5 h-3.5" />
                </button>
              </div>

              <div class="grid grid-cols-4 gap-1.5">
                <button
                  v-for="preset in instrumentStore.presets"
                  :key="preset.id"
                  type="button"
                  class="h-9 rounded-xl text-[12px] font-bold tabular-nums transition-colors press-feedback"
                  :style="
                    instrumentStore.activePresetId === preset.id
                      ? { backgroundColor: 'var(--brand-primary)', color: '#FFFFFF' }
                      : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-main)' }
                  "
                  @click="handleDrawerPresetClick(preset.id)"
                >
                  {{ preset.id }}
                </button>
              </div>
            </section>

            <!-- 4. 「最近常练」横排快捷区 -->
            <section class="space-y-2">
              <div class="px-1 text-xs font-semibold text-[var(--text-muted)]">
                {{ msg.drawer.recentTitle }}
              </div>
              <div class="grid grid-cols-3 gap-2">
                <button
                  v-for="item in recentQuickScores"
                  :key="item.id"
                  type="button"
                  class="piano-card p-2 text-left flex flex-col justify-between gap-2 min-h-[78px] press-feedback"
                  @click="launchRecentScore(item)"
                >
                  <div class="flex items-center justify-between gap-1">
                    <span
                      class="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
                      :style="{ backgroundColor: 'var(--brand-soft)', color: 'var(--brand-ink)' }"
                    >
                      <Music2 class="w-3 h-3" />
                    </span>
                    <span class="text-[11px] font-semibold tracking-tight text-[var(--brand-ink)] truncate tabular-nums">
                      {{ item.badge }}
                    </span>
                  </div>
                  <div class="text-[11px] font-semibold text-[var(--text-main)] leading-tight line-clamp-2">
                    {{ item.title }}
                  </div>
                </button>
              </div>
            </section>

            <!-- 5. 「实用工具」2×2 均衡格区块（双轨录音 / 听音练耳 / 离线备份 / 连接诊断） -->
            <section class="piano-card p-3 space-y-2.5">
              <div class="px-0.5 text-xs font-semibold text-[var(--text-main)]">
                {{ msg.drawer.toolsTitle }}
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button
                  v-for="tool in quickTools"
                  :key="tool.key"
                  type="button"
                  :data-testid="`drawer-tool-${tool.key}`"
                  class="min-h-[56px] rounded-2xl px-2.5 py-2 flex items-center justify-center gap-2 press-feedback"
                  :style="{ backgroundColor: 'var(--bg-subtle)' }"
                  @click="tool.onClick()"
                >
                  <component
                    :is="tool.icon"
                    class="w-4 h-4 shrink-0"
                    :style="{ color: 'var(--brand-ink)' }"
                  />
                  <span class="text-[12px] font-semibold text-[var(--text-main)] truncate">
                    {{ tool.label }}
                  </span>
                </button>
              </div>
            </section>
          </div>

          <!-- 6. 抽屉极简页脚栏：语言 Globe + 中文 | EN 紧凑弹簧双态切换 -->
          <footer
            class="shrink-0 px-3.5 py-2.5 border-t flex items-center justify-between gap-2"
            :style="{
              borderColor: 'var(--border-card)',
              backgroundColor: 'var(--bg-shell)',
            }"
          >
            <div class="flex items-center gap-2 min-w-0">
              <Globe class="w-4 h-4 shrink-0" :style="{ color: 'var(--brand-ink)' }" />
              <span class="text-xs font-semibold text-[var(--text-body)] truncate">
                {{ msg.drawer.languageLabel }}
              </span>
            </div>

            <div
              role="radiogroup"
              :aria-label="msg.drawer.languageLabel"
              class="relative grid grid-cols-2 p-0.5 rounded-full w-[112px] h-8 shrink-0 select-none"
              :style="{
                backgroundColor: 'var(--bg-subtle)',
                boxShadow: 'inset 0 1px 2px rgba(28, 25, 23, 0.08)',
              }"
            >
              <div
                aria-hidden="true"
                class="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-full transition-transform duration-300"
                :style="{
                  width: 'calc((100% - 4px) / 2)',
                  transform: locale === 'en-US' ? 'translateX(100%)' : 'translateX(0%)',
                  transitionTimingFunction: 'var(--ease-spring)',
                  backgroundColor: 'var(--segment-thumb)',
                  boxShadow: 'var(--segment-thumb-shadow)',
                }"
              />
              <button
                ref="langZhBtnRef"
                type="button"
                role="radio"
                :aria-checked="locale === 'zh-CN'"
                :tabindex="locale === 'zh-CN' ? 0 : -1"
                class="relative z-10 text-[12px] font-bold rounded-full transition-colors press-feedback focus-ring"
                :style="{ color: locale === 'zh-CN' ? 'var(--brand-ink)' : 'var(--text-muted)' }"
                @click="switchDrawerLocale('zh-CN')"
                @keydown.left.prevent="toggleDrawerLocaleFocus('en-US')"
                @keydown.right.prevent="toggleDrawerLocaleFocus('en-US')"
                @keydown.up.prevent="toggleDrawerLocaleFocus('en-US')"
                @keydown.down.prevent="toggleDrawerLocaleFocus('en-US')"
              >
                {{ msg.drawer.langZhShort }}
              </button>
              <button
                ref="langEnBtnRef"
                type="button"
                role="radio"
                :aria-checked="locale === 'en-US'"
                :tabindex="locale === 'en-US' ? 0 : -1"
                class="relative z-10 text-[12px] font-bold rounded-full transition-colors press-feedback focus-ring"
                :style="{ color: locale === 'en-US' ? 'var(--brand-ink)' : 'var(--text-muted)' }"
                @click="switchDrawerLocale('en-US')"
                @keydown.left.prevent="toggleDrawerLocaleFocus('zh-CN')"
                @keydown.right.prevent="toggleDrawerLocaleFocus('zh-CN')"
                @keydown.up.prevent="toggleDrawerLocaleFocus('zh-CN')"
                @keydown.down.prevent="toggleDrawerLocaleFocus('zh-CN')"
              >
                {{ msg.drawer.langEnShort }}
              </button>
            </div>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drawer-slide-enter-active {
  transition: opacity 240ms ease;
}
.drawer-slide-leave-active {
  transition: opacity var(--ease-exit);
  pointer-events: none;
}

.drawer-slide-enter-from,
.drawer-slide-leave-to {
  opacity: 0;
}

.drawer-slide-enter-active .drawer-panel {
  transition: transform var(--spring-glide);
}
.drawer-slide-leave-active .drawer-panel {
  transition: transform var(--ease-exit);
}

.drawer-slide-enter-from .drawer-panel,
.drawer-slide-leave-to .drawer-panel {
  transform: translateX(-104%);
}
</style>
