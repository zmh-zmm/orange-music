/**
 * iOS Safari / WebKit 移动端音频全链路同步解锁器（纯 TS，零框架依赖）
 * 解决四大真机痛点：
 * 1. 不仅检查 `suspended`，而是只要 `ctx.state !== 'running'`（覆盖 iOS 特有的 `'interrupted'`）即同步 `resume()` 并播放 1-sample 静音缓冲区唤醒解码管线；
 * 2. iOS 17+ 通过 `navigator.audioSession.type = 'playback'` 突破响铃静音开关；
 * 3. 低版本 iOS 通过 `<audio playsinline>` 播放极短静音 WAV 数据流切换系统音频通道；
 * 4. 监听 `visibilitychange` 与 `AudioContext.statechange`，后台切回前台自动标记并唤醒；
 * 5. 严守安全红线：仅负责唤醒系统音频硬件会话，绝不篡改业务侧 `muted` / `masterGain` 硬锁。
 */

export const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';

export interface NavigatorWithAudioSession {
  audioSession?: {
    type?: string;
  };
}

export function ensureAudioSessionPlayback(
  nav: NavigatorWithAudioSession | undefined = typeof navigator !== 'undefined'
    ? (navigator as unknown as NavigatorWithAudioSession)
    : undefined
): boolean {
  try {
    if (!nav || !nav.audioSession) return false;
    if (nav.audioSession.type !== 'playback') {
      nav.audioSession.type = 'playback';
    }
    return true;
  } catch {
    return false;
  }
}

export class MobileAudioUnlocker {
  private htmlAudioEl: HTMLAudioElement | null = null;
  private htmlAudioArmed = false;
  private needsResume = true;
  private trackedContexts = new WeakSet<AudioContext>();
  private stateChangeHandlers = new WeakMap<AudioContext, () => void>();
  private activeResolvers = new Set<() => AudioContext | null>();

  markNeedsResume(): void {
    this.needsResume = true;
    this.htmlAudioArmed = false;
  }

  hasPendingResume(): boolean {
    return this.needsResume;
  }

  private bindContextStateMonitor(ctx: AudioContext): void {
    if (this.trackedContexts.has(ctx)) return;
    this.trackedContexts.add(ctx);

    const onStateChange = () => {
      if (ctx.state !== 'running') {
        this.needsResume = true;
      } else {
        this.needsResume = false;
      }
    };

    this.stateChangeHandlers.set(ctx, onStateChange);
    if (typeof ctx.addEventListener === 'function') {
      try {
        ctx.addEventListener('statechange', onStateChange);
        return;
      } catch {
        // fallback to onstatechange property below
      }
    }
    try {
      const prev = ctx.onstatechange;
      ctx.onstatechange = (ev: Event) => {
        if (typeof prev === 'function') {
          prev.call(ctx, ev);
        }
        onStateChange();
      };
    } catch {
      // ignore read-only mock contexts
    }
  }

  unlockHtmlSilentAudio(): boolean {
    if (typeof document === 'undefined' && typeof Audio === 'undefined') return false;
    if (this.htmlAudioArmed && !this.needsResume) return true;

    try {
      if (!this.htmlAudioEl) {
        if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
          const el = document.createElement('audio') as HTMLAudioElement & {
            playsInline?: boolean;
          };
          el.setAttribute('playsinline', '');
          el.setAttribute('webkit-playsinline', '');
          el.playsInline = true;
          el.preload = 'auto';
          el.src = SILENT_WAV_DATA_URI;
          this.htmlAudioEl = el;
        } else if (typeof Audio !== 'undefined') {
          const el = new Audio(SILENT_WAV_DATA_URI) as HTMLAudioElement & {
            playsInline?: boolean;
          };
          el.setAttribute('playsinline', '');
          el.setAttribute('webkit-playsinline', '');
          el.playsInline = true;
          el.preload = 'auto';
          this.htmlAudioEl = el;
        }
      }

      if (!this.htmlAudioEl) return false;
      // 保持非 muted，因为样本本身是全 0 静音帧；某些 iOS 版本 muted=true 不会切入 Playback 通道
      this.htmlAudioEl.muted = false;
      this.htmlAudioEl.currentTime = 0;
      const playResult = this.htmlAudioEl.play?.();
      this.htmlAudioArmed = true;
      if (playResult && typeof playResult.then === 'function') {
        void playResult.catch(() => {
          this.htmlAudioArmed = false;
        });
      }
      return true;
    } catch {
      this.htmlAudioArmed = false;
      return false;
    }
  }

  /**
   * 在用户手势的同步调用栈内直接唤醒目标 AudioContext
   */
  wakeAudioContextSync(ctx: AudioContext | null): boolean {
    if (!ctx) return false;
    this.bindContextStateMonitor(ctx);

    const state = ctx.state;
    const shouldWake = state !== 'running' || this.needsResume;
    if (!shouldWake) return true;

    try {
      if (state !== 'running' && typeof ctx.resume === 'function') {
        const res = ctx.resume();
        if (res && typeof res.catch === 'function') {
          void res.catch(() => {
            this.needsResume = true;
          });
        }
      }
    } catch {
      this.needsResume = true;
    }

    // 同步播放 1-sample 静音缓冲区，激活 iOS WebKit 底层音频解码管线
    try {
      if (
        typeof ctx.createBuffer === 'function' &&
        typeof ctx.createBufferSource === 'function' &&
        ctx.destination
      ) {
        const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch {
      // ignore if context closed or mock lacks nodes
    }

    if (ctx.state === 'running') {
      this.needsResume = false;
      return true;
    }
    return false;
  }

  /**
   * 同步执行全部 iOS 音频破冰流程（无 await / 无 setTimeout）
   */
  unlockSync(ctxOrResolver?: AudioContext | null | (() => AudioContext | null)): boolean {
    ensureAudioSessionPlayback();
    this.unlockHtmlSilentAudio();

    let ctx: AudioContext | null = null;
    if (typeof ctxOrResolver === 'function') {
      // 仅临时调用传入回调，严禁把匿名闭包永久写入 activeResolvers 造成高频击键内存泄漏
      ctx = ctxOrResolver();
    } else if (ctxOrResolver) {
      ctx = ctxOrResolver;
    }

    if (ctx) {
      return this.wakeAudioContextSync(ctx);
    }

    let anyRunning = false;
    for (const resolver of this.activeResolvers) {
      const resolved = resolver();
      if (resolved && this.wakeAudioContextSync(resolved)) {
        anyRunning = true;
      }
    }
    return anyRunning;
  }

  registerContextResolver(resolver: () => AudioContext | null): () => void {
    this.activeResolvers.add(resolver);
    return () => {
      this.activeResolvers.delete(resolver);
    };
  }

  getResolverCount(): number {
    return this.activeResolvers.size;
  }
}

export const sharedMobileAudioUnlocker = new MobileAudioUnlocker();

/**
 * 在应用根部安装全局手势捕获解锁与前后台切换重唤醒监听（幂等返回卸载函数）
 */
export function installGlobalAudioUnlock(
  onGestureUnlock: () => void
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const handleUserGesture = () => {
    try {
      onGestureUnlock();
    } catch {
      // ignore unlock errors
    }
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      sharedMobileAudioUnlocker.markNeedsResume();
      return;
    }
    if (document.visibilityState === 'visible') {
      sharedMobileAudioUnlocker.markNeedsResume();
      try {
        onGestureUnlock();
      } catch {
        // iOS may defer full resume until next touch, already marked needsResume
      }
    }
  };

  const captureOpts: AddEventListenerOptions = { capture: true, passive: true };
  window.addEventListener('touchstart', handleUserGesture, captureOpts);
  window.addEventListener('pointerdown', handleUserGesture, captureOpts);
  window.addEventListener('click', handleUserGesture, captureOpts);
  window.addEventListener('keydown', handleUserGesture, captureOpts);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    window.removeEventListener('touchstart', handleUserGesture, captureOpts);
    window.removeEventListener('pointerdown', handleUserGesture, captureOpts);
    window.removeEventListener('click', handleUserGesture, captureOpts);
    window.removeEventListener('keydown', handleUserGesture, captureOpts);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}
