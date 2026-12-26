<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId } from 'vue';
import { useMessages } from '../../i18n';

const msg = useMessages();

interface FloatingNote {
  id: number;
  dx: number;
}

const props = withDefaults(
  defineProps<{
    size?: 'lg' | 'sm';
    progress?: number | null;
    label?: string;
    interactive?: boolean;
  }>(),
  {
    size: 'lg',
    progress: null,
    label: '',
    interactive: false,
  }
);

const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
const staffFadeId = `om-staff-fade-${uid}`;
const staffClipId = `om-staff-clip-${uid}`;

const isJumping = ref(false);
const floatingNotes = ref<FloatingNote[]>([]);
let jumpTimer: number | null = null;
const noteTimers = new Set<number>();
let noteSeq = 0;

const clampedProgress = computed<number | null>(() => {
  if (typeof props.progress !== 'number' || Number.isNaN(props.progress)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(props.progress)));
});

const svgWidthClass = computed(() =>
  props.size === 'sm' ? 'w-[168px]' : 'w-[240px]'
);

const barWidthClass = computed(() =>
  props.size === 'sm' ? 'w-[72px]' : 'w-[96px]'
);

function handleRunnerTap(): void {
  if (!props.interactive) return;

  if (jumpTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(jumpTimer);
    jumpTimer = null;
  }

  // Trigger jump state (re-trigger cleanly on rapid taps)
  isJumping.value = false;
  if (typeof window !== 'undefined') {
    requestAnimationFrame(() => {
      isJumping.value = true;
    });
    jumpTimer = window.setTimeout(() => {
      isJumping.value = false;
      jumpTimer = null;
    }, 360);
  } else {
    isJumping.value = true;
  }

  noteSeq += 1;
  const noteId = noteSeq;
  const dx = ((noteSeq % 3) - 1) * 9;
  floatingNotes.value = [...floatingNotes.value.slice(-4), { id: noteId, dx }];

  if (typeof window !== 'undefined') {
    const timer = window.setTimeout(() => {
      noteTimers.delete(timer);
      floatingNotes.value = floatingNotes.value.filter((n) => n.id !== noteId);
    }, 700);
    noteTimers.add(timer);
  }
}

onBeforeUnmount(() => {
  if (jumpTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(jumpTimer);
    jumpTimer = null;
  }
  if (typeof window !== 'undefined') {
    for (const timer of noteTimers) {
      window.clearTimeout(timer);
    }
  }
  noteTimers.clear();
});
</script>

<template>
  <div
    data-testid="staff-runner-loader"
    :data-size="size"
    :data-jumping="isJumping ? 'true' : 'false'"
    role="status"
    aria-live="polite"
    :aria-label="label || msg.common.loadingLabel"
    class="staff-runner-root inline-flex flex-col items-center justify-center select-none"
  >
    <!-- Hand-drawn Staff Runway + Articulated Dual-Joint Running Stick Figure -->
    <div
      class="relative flex items-center justify-center"
      :class="[svgWidthClass, interactive ? 'cursor-pointer' : 'pointer-events-none']"
      :role="interactive ? 'button' : undefined"
      :tabindex="interactive ? 0 : undefined"
      data-testid="staff-runner-stage"
      @click.stop="handleRunnerTap"
      @keydown.enter.prevent.stop="handleRunnerTap"
      @keydown.space.prevent.stop="handleRunnerTap"
    >
      <!-- Floating warm-orange ♪ notes spawned when tapping the runner -->
      <span
        v-for="note in floatingNotes"
        :key="note.id"
        data-testid="runner-jump-note"
        aria-hidden="true"
        class="runner-pop-note pointer-events-none absolute top-[12%] left-1/2 font-serif text-[20px] font-bold"
        :style="{
          marginLeft: `${note.dx}px`,
          color: 'var(--runner-accent)',
        }"
      >
        ♪
      </span>

      <svg
        viewBox="0 0 240 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        class="w-full h-auto overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <!-- Soft edge fade for the 5 staff lines (userSpaceOnUse required for 0-height horizontal <line>s) -->
          <linearGradient :id="staffFadeId" gradientUnits="userSpaceOnUse" x1="8" y1="0" x2="232" y2="0">
            <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
            <stop offset="14%" stop-color="currentColor" stop-opacity="1" />
            <stop offset="86%" stop-color="currentColor" stop-opacity="1" />
            <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
          </linearGradient>

          <!-- Clip scrolling notes cleanly inside the visible staff runway -->
          <clipPath :id="staffClipId">
            <rect x="26" y="42" width="188" height="68" />
          </clipPath>
        </defs>

        <!-- 5-line Musical Staff Runway (middle line at y = 84) -->
        <g class="staff-lines" :stroke="`url(#${staffFadeId})`" stroke-width="1.15" stroke-linecap="round">
          <line x1="8" y1="68" x2="232" y2="68" />
          <line x1="8" y1="76" x2="232" y2="76" />
          <line x1="8" y1="84" x2="232" y2="84" />
          <line x1="8" y1="92" x2="232" y2="92" />
          <line x1="8" y1="100" x2="232" y2="100" />
        </g>

        <!-- Minimalist Hand-Drawn Treble Clef Silhouette on Left -->
        <path
          d="M 28.5 103 C 24 103 22 99 24.5 96.5 C 26.8 94.5 29.8 96.2 29.4 99 C 29 101.6 25.5 101.8 25.2 98.5 L 28.6 62.5 C 29 58 32.8 57.5 33.4 61.5 C 34 66 28.2 71.5 24 76.2 C 19.6 81.2 19.5 88.2 24.6 91.2 C 29.5 94 35 90.4 34.4 85 C 33.8 80.5 28.6 78.6 25.5 81.8 C 23.4 84 24.2 87.2 26.8 88"
          class="staff-clef"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <!-- Seamlessly Scrolling Barlines & Hand-Drawn Eighth / Sixteenth Notes -->
        <g :clip-path="`url(#${staffClipId})`">
          <g class="staff-scroll-track">
            <!-- Segment 1 (width 160) -->
            <g transform="translate(28, 0)">
              <line x1="34" y1="68" x2="34" y2="100" class="staff-barline" stroke="currentColor" stroke-width="1" />
              <g transform="translate(56, 75)">
                <g class="staff-note-bob">
                  <ellipse cx="0" cy="0" rx="3.4" ry="2.4" transform="rotate(-18)" fill="var(--runner-accent)" opacity="0.88" />
                  <path d="M 3 -0.5 L 3 -14 C 6.2 -12.2 8.2 -9.6 7.4 -6.8" stroke="var(--runner-accent)" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
                </g>
              </g>
              <g transform="translate(96, 83)">
                <g class="staff-note-bob-alt">
                  <ellipse cx="0" cy="0" rx="3.2" ry="2.2" transform="rotate(-18)" fill="currentColor" opacity="0.46" />
                  <ellipse cx="13" cy="-4" rx="3.2" ry="2.2" transform="rotate(-18)" fill="currentColor" opacity="0.46" />
                  <path d="M 2.8 -0.4 L 2.8 -14 L 15.8 -17.5 L 15.8 -4.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" opacity="0.52" />
                  <line x1="2.8" y1="-10.5" x2="15.8" y2="-14" stroke="currentColor" stroke-width="1.2" opacity="0.45" />
                </g>
              </g>
              <line x1="128" y1="68" x2="128" y2="100" class="staff-barline" stroke="currentColor" stroke-width="1" />
              <g transform="translate(148, 70)">
                <g class="staff-note-bob">
                  <ellipse cx="0" cy="0" rx="3.2" ry="2.2" transform="rotate(-18)" fill="var(--runner-accent)" opacity="0.72" />
                  <path d="M 2.8 -0.5 L 2.8 -13 C 5.5 -11.5 7.2 -9.2 6.5 -6.8" stroke="var(--runner-accent)" stroke-width="1.4" stroke-linecap="round" />
                </g>
              </g>
            </g>

            <!-- Segment 2 (identical, offset +160 for seamless infinite loop) -->
            <g transform="translate(188, 0)">
              <line x1="34" y1="68" x2="34" y2="100" class="staff-barline" stroke="currentColor" stroke-width="1" />
              <g transform="translate(56, 75)">
                <g class="staff-note-bob">
                  <ellipse cx="0" cy="0" rx="3.4" ry="2.4" transform="rotate(-18)" fill="var(--runner-accent)" opacity="0.88" />
                  <path d="M 3 -0.5 L 3 -14 C 6.2 -12.2 8.2 -9.6 7.4 -6.8" stroke="var(--runner-accent)" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
                </g>
              </g>
              <g transform="translate(96, 83)">
                <g class="staff-note-bob-alt">
                  <ellipse cx="0" cy="0" rx="3.2" ry="2.2" transform="rotate(-18)" fill="currentColor" opacity="0.46" />
                  <ellipse cx="13" cy="-4" rx="3.2" ry="2.2" transform="rotate(-18)" fill="currentColor" opacity="0.46" />
                  <path d="M 2.8 -0.4 L 2.8 -14 L 15.8 -17.5 L 15.8 -4.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" opacity="0.52" />
                  <line x1="2.8" y1="-10.5" x2="15.8" y2="-14" stroke="currentColor" stroke-width="1.2" opacity="0.45" />
                </g>
              </g>
              <line x1="128" y1="68" x2="128" y2="100" class="staff-barline" stroke="currentColor" stroke-width="1" />
              <g transform="translate(148, 70)">
                <g class="staff-note-bob">
                  <ellipse cx="0" cy="0" rx="3.2" ry="2.2" transform="rotate(-18)" fill="var(--runner-accent)" opacity="0.72" />
                  <path d="M 2.8 -0.5 L 2.8 -13 C 5.5 -11.5 7.2 -9.2 6.5 -6.8" stroke="var(--runner-accent)" stroke-width="1.4" stroke-linecap="round" />
                </g>
              </g>
            </g>
          </g>
        </g>

        <!-- Soft Footstep Shadow on the Middle Staff Line (y = 84) -->
        <ellipse
          cx="120"
          cy="86"
          rx="11"
          ry="2.5"
          class="runner-ground-shadow"
          :class="{ 'is-jumping': isJumping }"
          fill="var(--runner-glow)"
        />

        <!-- Articulated Dual-Joint Running Stick Figure (origin (0,0) aligned to middle staff line y = 84) -->
        <g transform="translate(120, 84)">
          <g class="runner-jump-wrap" :class="{ 'is-jumping': isJumping }">
            <g class="runner-body-bob">
              <!-- 1. Far Arm (Back Arm, shoulder at (4, -39), 50% phase offset -> swings forward with near leg) -->
              <g transform="translate(4, -39)" opacity="0.58">
                <g class="runner-shoulder runner-phase-back">
                  <path
                    d="M 0 0 L 0 9"
                    stroke="var(--runner-ink)"
                    stroke-width="2.2"
                    stroke-linecap="round"
                  />
                  <g transform="translate(0, 9)">
                    <g class="runner-elbow runner-phase-back">
                      <path
                        d="M 0 0 L 0 8.5"
                        stroke="var(--runner-ink)"
                        stroke-width="2.1"
                        stroke-linecap="round"
                      />
                    </g>
                  </g>
                </g>
              </g>

              <!-- 2. Far Leg (Back Leg, hip at (0, -22), identical geometry, 50% phase offset) -->
              <g transform="translate(0, -22)" opacity="0.58">
                <g class="runner-hip runner-phase-back">
                  <path
                    d="M 0 0 L 0 11.5"
                    stroke="var(--runner-ink)"
                    stroke-width="2.35"
                    stroke-linecap="round"
                  />
                  <g transform="translate(0, 11.5)">
                    <g class="runner-knee runner-phase-back">
                      <path
                        d="M 0 0 L 0 11.5 L 3 11.5"
                        stroke="var(--runner-ink)"
                        stroke-width="2.35"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </g>
                  </g>
                </g>
              </g>

              <!-- 3. Torso (shoulder (4, -39) to hip (0, -22), ~13° natural forward lean) -->
              <path
                d="M 4 -39 Q 2 -30 0 -22"
                stroke="var(--runner-ink)"
                stroke-width="2.55"
                stroke-linecap="round"
                stroke-linejoin="round"
              />

              <!-- 4. Near Leg (Front Leg, hip at (0, -22), thigh 11.5 + nested knee + calf 11.5 + toe 3) -->
              <g transform="translate(0, -22)">
                <g class="runner-hip runner-phase-front">
                  <path
                    d="M 0 0 L 0 11.5"
                    stroke="var(--runner-ink)"
                    stroke-width="2.45"
                    stroke-linecap="round"
                  />
                  <g transform="translate(0, 11.5)">
                    <g class="runner-knee runner-phase-front">
                      <path
                        d="M 0 0 L 0 11.5 L 3 11.5"
                        stroke="var(--runner-ink)"
                        stroke-width="2.45"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </g>
                  </g>
                </g>
              </g>

              <!-- 5. Near Arm (Front Arm, shoulder at (4, -39), upper arm 9 + nested elbow + forearm 8.5) -->
              <g transform="translate(4, -39)">
                <g class="runner-shoulder runner-phase-front">
                  <path
                    d="M 0 0 L 0 9"
                    stroke="var(--runner-ink)"
                    stroke-width="2.3"
                    stroke-linecap="round"
                  />
                  <g transform="translate(0, 9)">
                    <g class="runner-elbow runner-phase-front">
                      <path
                        d="M 0 0 L 0 8.5"
                        stroke="var(--runner-ink)"
                        stroke-width="2.2"
                        stroke-linecap="round"
                      />
                    </g>
                  </g>
                </g>
              </g>

              <!-- 6. Clean Hand-Drawn Head (r = 6.8, subtle warm shadow offset, soft canvas fill, zero clutter) -->
              <circle
                cx="8"
                cy="-47"
                r="6.6"
                fill="var(--runner-glow)"
                opacity="0.13"
              />
              <circle
                cx="6.5"
                cy="-48.5"
                r="6.8"
                stroke="var(--runner-ink)"
                stroke-width="2.45"
                stroke-linecap="round"
                fill="var(--runner-head-fill)"
              />

              <!-- 7. Signature Flowing Terracotta Orange Scarf (anchored at neck (3.5, -40)) -->
              <g data-testid="runner-scarf" transform="translate(3.5, -40)">
                <path
                  class="runner-scarf-tail-top"
                  d="M 0 0 C -7 -2.2 -13 2.4 -21.5 -1"
                  stroke="var(--runner-accent)"
                  stroke-width="3.2"
                  stroke-linecap="round"
                />
                <path
                  class="runner-scarf-tail-bottom"
                  d="M -0.5 1.4 C -6 4.2 -11.8 2.2 -18 5.2"
                  stroke="var(--runner-accent-alt)"
                  stroke-width="2.4"
                  stroke-linecap="round"
                />
                <path
                  d="M -2.2 0.4 Q 1.6 2.6 4.9 -0.3"
                  stroke="var(--runner-accent)"
                  stroke-width="3.6"
                  stroke-linecap="round"
                />
              </g>
            </g>
          </g>
        </g>
      </svg>
    </div>

    <!-- Reference-style Ultra-Thin Progress Bar -->
    <div
      data-testid="staff-runner-progress-track"
      class="staff-progress-track relative h-[3px] rounded-full overflow-hidden mt-2"
      :class="barWidthClass"
    >
      <div
        v-if="clampedProgress !== null"
        data-testid="staff-runner-progress-fill"
        class="h-full rounded-full transition-[width] duration-200 ease-out"
        :style="{
          width: `${clampedProgress}%`,
          backgroundColor: 'var(--runner-accent)',
        }"
      />
      <div
        v-else
        data-testid="staff-runner-progress-fill"
        class="staff-progress-indeterminate h-full w-[44%] rounded-full"
        :style="{ backgroundColor: 'var(--runner-accent)' }"
      />
    </div>

    <!-- Optional Subtle Caption (used in Practice ScoreViewer; omitted in minimalist Splash) -->
    <p
      v-if="label"
      class="mt-2.5 text-[12px] font-medium tracking-wide text-[var(--text-muted)] text-center"
    >
      {{ label }}
    </p>
  </div>
</template>

<style scoped>
.staff-runner-root {
  color: var(--runner-staff, rgba(28, 25, 23, 0.26));
}

.staff-clef {
  opacity: 0.78;
}

.staff-barline {
  opacity: 0.56;
}

.staff-progress-track {
  background-color: var(--runner-track, rgba(28, 25, 23, 0.1));
}

/* Seamless horizontal staff scroll matched to stride push-off speed (1.45s per 160px) */
.staff-scroll-track {
  animation: om-staff-scroll 1.45s linear infinite;
  will-change: transform;
}

/* Subtle note bounce */
.staff-note-bob {
  animation: om-note-bob 0.84s ease-in-out infinite;
}
.staff-note-bob-alt {
  animation: om-note-bob 0.84s ease-in-out 0.42s infinite;
}

/* Center-of-mass bounce: half of 0.56s stride = 0.28s per step (dip on contact, lift on flight) */
.runner-body-bob {
  animation: om-runner-bob 0.28s linear infinite;
  will-change: transform;
}

.runner-ground-shadow {
  transform-box: fill-box;
  transform-origin: center;
  animation: om-shadow-pulse 0.28s linear infinite;
}
.runner-ground-shadow.is-jumping {
  opacity: 0.08;
  transform: scaleX(0.55);
  transition: transform 180ms ease-out, opacity 180ms ease-out;
}

/* Interactive jump */
.runner-jump-wrap {
  will-change: transform;
}
.runner-jump-wrap.is-jumping {
  animation: om-runner-jump 360ms cubic-bezier(0.22, 1, 0.36, 1) 1;
}

/* Articulated dual-joint skeleton (all joints pivot strictly at local (0,0) in view-box coordinates) */
.runner-hip {
  transform-box: view-box;
  transform-origin: 0px 0px;
  animation: om-hip 0.56s linear infinite;
}
.runner-knee {
  transform-box: view-box;
  transform-origin: 0px 0px;
  animation: om-knee 0.56s linear infinite;
}
.runner-shoulder {
  transform-box: view-box;
  transform-origin: 0px 0px;
  animation: om-shoulder 0.56s linear infinite;
}
.runner-elbow {
  transform-box: view-box;
  transform-origin: 0px 0px;
  animation: om-elbow 0.56s linear infinite;
}

/* Exact 50% stride phase offset (-0.28s) for far limbs */
.runner-phase-front {
  animation-delay: 0s;
}
.runner-phase-back {
  animation-delay: -0.28s;
}

/* Flowing terracotta scarf wave synced to 0.56s stride */
.runner-scarf-tail-top {
  transform-box: view-box;
  transform-origin: 0px 0px;
  animation: om-scarf-top 0.56s ease-in-out infinite;
}
.runner-scarf-tail-bottom {
  transform-box: view-box;
  transform-origin: -0.5px 1.4px;
  animation: om-scarf-bottom 0.56s ease-in-out -0.12s infinite;
}

/* Floating ♪ note on interactive tap */
.runner-pop-note {
  animation: om-pop-note 680ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

/* Indeterminate thin progress shimmer */
.staff-progress-indeterminate {
  animation: om-bar-indeterminate 1.25s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
  will-change: transform;
}

@keyframes om-staff-scroll {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(-160px, 0, 0);
  }
}

@keyframes om-note-bob {
  0%,
  100% {
    transform: translateY(0px);
  }
  50% {
    transform: translateY(-2.4px);
  }
}

/* Stance dip at 0%/20%, aerial flight lift at 65% */
@keyframes om-runner-bob {
  0% {
    transform: translate3d(0, 1.5px, 0);
  }
  20% {
    transform: translate3d(0, 1.5px, 0);
  }
  65% {
    transform: translate3d(0, -4.5px, 0);
  }
  100% {
    transform: translate3d(0, 1.5px, 0);
  }
}

@keyframes om-shadow-pulse {
  0%,
  20% {
    transform: scaleX(1.06);
    opacity: 0.24;
  }
  65% {
    transform: scaleX(0.74);
    opacity: 0.11;
  }
  100% {
    transform: scaleX(1.06);
    opacity: 0.24;
  }
}

@keyframes om-runner-jump {
  0% {
    transform: translate3d(0, 0, 0);
  }
  42% {
    transform: translate3d(0, -20px, 0) rotate(-6deg);
  }
  100% {
    transform: translate3d(0, 0, 0);
  }
}

/* Hip: negative = forward lift, positive = backward push-off */
@keyframes om-hip {
  0% {
    transform: rotate(-34deg);
    animation-timing-function: ease-in-out;
  }
  25% {
    transform: rotate(12deg);
    animation-timing-function: ease-in-out;
  }
  50% {
    transform: rotate(42deg);
    animation-timing-function: ease-in-out;
  }
  75% {
    transform: rotate(-46deg);
    animation-timing-function: ease-in-out;
  }
  100% {
    transform: rotate(-34deg);
  }
}

/* Knee: human knee bends strictly backward (positive degrees >= 14deg) */
@keyframes om-knee {
  0% {
    transform: rotate(18deg);
    animation-timing-function: ease-in-out;
  }
  25% {
    transform: rotate(14deg);
    animation-timing-function: ease-in-out;
  }
  50% {
    transform: rotate(52deg);
    animation-timing-function: ease-in-out;
  }
  75% {
    transform: rotate(88deg);
    animation-timing-function: ease-in-out;
  }
  100% {
    transform: rotate(18deg);
  }
}

/* Shoulder: strictly counter-phase to ipsilateral hip */
@keyframes om-shoulder {
  0% {
    transform: rotate(40deg);
    animation-timing-function: ease-in-out;
  }
  25% {
    transform: rotate(0deg);
    animation-timing-function: ease-in-out;
  }
  50% {
    transform: rotate(-38deg);
    animation-timing-function: ease-in-out;
  }
  75% {
    transform: rotate(6deg);
    animation-timing-function: ease-in-out;
  }
  100% {
    transform: rotate(40deg);
  }
}

/* Elbow: human elbow bends strictly forward (negative degrees -60deg..-82deg) */
@keyframes om-elbow {
  0% {
    transform: rotate(-60deg);
    animation-timing-function: ease-in-out;
  }
  25% {
    transform: rotate(-78deg);
    animation-timing-function: ease-in-out;
  }
  50% {
    transform: rotate(-82deg);
    animation-timing-function: ease-in-out;
  }
  75% {
    transform: rotate(-64deg);
    animation-timing-function: ease-in-out;
  }
  100% {
    transform: rotate(-60deg);
  }
}

@keyframes om-scarf-top {
  0%,
  100% {
    transform: rotate(-4deg) scaleX(1);
  }
  50% {
    transform: rotate(9deg) scaleX(0.92);
  }
}

@keyframes om-scarf-bottom {
  0%,
  100% {
    transform: rotate(6deg) scaleX(0.95);
  }
  50% {
    transform: rotate(-7deg) scaleX(1.04);
  }
}

@keyframes om-pop-note {
  0% {
    opacity: 0;
    transform: translate3d(-50%, 6px, 0) scale(0.75);
  }
  22% {
    opacity: 1;
    transform: translate3d(-50%, -8px, 0) scale(1.1);
  }
  100% {
    opacity: 0;
    transform: translate3d(-50%, -34px, 0) scale(0.92);
  }
}

@keyframes om-bar-indeterminate {
  0% {
    transform: translate3d(-100%, 0, 0);
  }
  50% {
    transform: translate3d(135%, 0, 0);
  }
  100% {
    transform: translate3d(-100%, 0, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .staff-scroll-track,
  .staff-note-bob,
  .staff-note-bob-alt,
  .runner-body-bob,
  .runner-ground-shadow,
  .runner-jump-wrap,
  .runner-hip,
  .runner-knee,
  .runner-shoulder,
  .runner-elbow,
  .runner-scarf-tail-top,
  .runner-scarf-tail-bottom,
  .staff-progress-indeterminate {
    animation: none !important;
  }

  /* Clean static standing/gentle-stride pose when reduced motion is enabled */
  .runner-hip.runner-phase-front {
    transform: rotate(-10deg);
  }
  .runner-knee.runner-phase-front {
    transform: rotate(12deg);
  }
  .runner-hip.runner-phase-back {
    transform: rotate(10deg);
  }
  .runner-knee.runner-phase-back {
    transform: rotate(10deg);
  }
  .runner-shoulder.runner-phase-front {
    transform: rotate(14deg);
  }
  .runner-elbow.runner-phase-front {
    transform: rotate(-36deg);
  }
  .runner-shoulder.runner-phase-back {
    transform: rotate(-14deg);
  }
  .runner-elbow.runner-phase-back {
    transform: rotate(-36deg);
  }

  .staff-progress-indeterminate {
    width: 60%;
    transform: translate3d(33%, 0, 0);
  }
}
</style>
