const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smootherstep = (x: number) => {
  const t = clamp01(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export interface ThemeSweepState {
  /** Normalized horizontal travel in percent (-26..126 or reversed). */
  beamX: number;
  echoX: number;
  beamOpacity: number;
  echoOpacity: number;
  flareOpacity: number;
}

/** Pure easing curve for the full-screen optical phase-shift sweep. */
export function themeSweepState(progress: number, toDark: boolean): ThemeSweepState {
  const p = clamp01(progress);
  const lead = smootherstep(p);
  const echoLead = smootherstep((p - 0.075) / 0.925);
  const start = toDark ? -26 : 126;
  const end = toDark ? 126 : -26;
  const fade = Math.max(0, smootherstep(p / 0.14) * (1 - smootherstep((p - 0.78) / 0.22)));
  const echoFade = Math.max(0, smootherstep((p - 0.06) / 0.16) * (1 - smootherstep((p - 0.80) / 0.20)));
  const flare = Math.sin(Math.PI * p);
  return {
    beamX: start + (end - start) * lead,
    echoX: start + (end - start) * echoLead,
    beamOpacity: 0.94 * fade,
    echoOpacity: 0.58 * echoFade,
    flareOpacity: 0.24 * flare * flare,
  };
}

export interface ThemeSweepController {
  trigger(toDark: boolean, duration?: number, immediate?: boolean): void;
  update(dt: number): boolean;
  clear(): void;
  dispose(): void;
  readonly active: boolean;
}

/** GPU-composited dual-edge prism sweep driven by the active terminal frame clock. */
export function createThemeSweep(host: HTMLElement): ThemeSweepController {
  const veil = document.createElement('div');
  veil.className = 'theme-veil';
  veil.setAttribute('aria-hidden', 'true');
  veil.hidden = true;

  const flare = document.createElement('div');
  flare.className = 'theme-flare';
  const beam = document.createElement('div');
  beam.className = 'theme-beam';
  const echo = document.createElement('div');
  echo.className = 'theme-echo';
  veil.append(flare, beam, echo);
  host.append(veil);

  let active = false;
  let toDark = false;
  let elapsed = 0;
  let duration = 0.94;

  const apply = (progress: number) => {
    const s = themeSweepState(progress, toDark);
    const width = host.clientWidth / 100;
    beam.style.transform = `translate3d(${(s.beamX * width).toFixed(2)}px, -50%, 0) translateX(-50%) rotate(16deg)`;
    beam.style.opacity = s.beamOpacity.toFixed(3);
    echo.style.transform = `translate3d(${(s.echoX * width).toFixed(2)}px, -50%, 0) translateX(-50%) rotate(16deg)`;
    echo.style.opacity = s.echoOpacity.toFixed(3);
    flare.style.opacity = s.flareOpacity.toFixed(3);
  };

  const clear = () => {
    active = false;
    elapsed = 0;
    veil.hidden = true;
    beam.style.opacity = '0';
    echo.style.opacity = '0';
    flare.style.opacity = '0';
    host.classList.remove('theme-shifting');
  };

  const trigger = (nextDark: boolean, nextDuration = 0.94, immediate = false) => {
    if (immediate) {
      clear();
      return;
    }
    toDark = nextDark;
    duration = Math.max(0.25, nextDuration);
    elapsed = 0;
    active = true;
    veil.dataset.dir = toDark ? 'to-night' : 'to-day';
    veil.hidden = false;
    host.classList.add('theme-shifting');
    apply(0);
  };

  const update = (dt: number) => {
    if (!active) return false;
    elapsed = Math.min(duration, elapsed + Math.max(0, Math.min(dt, 0.05)));
    if (elapsed >= duration) {
      clear();
      return false;
    }
    apply(elapsed / duration);
    return true;
  };

  const dispose = () => {
    clear();
    veil.remove();
  };

  return {
    trigger,
    update,
    clear,
    dispose,
    get active() { return active; },
  };
}
