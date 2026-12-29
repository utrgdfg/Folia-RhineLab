export type ThemeCell = { row: number; lane: number };
const key = (cell: ThemeCell) => `${cell.lane}:${cell.row}`;
const ease = (t: number) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const BG_DURATION = 0.82;
const CARD_DURATION = 0.54;
const MAX_DELAY = 0.42;
const SETTLE_DURATION = 1.1;

/** A material wave with a frozen origin, ripple pulse, and interruptible per-card starting colour. */
export class ThemeWave {
  target = 0;
  private start = -10;
  private origin: ThemeCell = { row: 12, lane: 2 };
  private from = new Map<string, number>();
  private latest = new Map<string, number>();
  private backgroundFrom = 0;
  get startBackground() { return this.backgroundFrom; }
  set(dark: boolean, time: number, origin: ThemeCell, immediate = false) {
    const target = dark ? 1 : 0;
    if (target === this.target && !immediate) return;
    this.backgroundFrom = immediate ? target : this.background(time);
    this.from = immediate ? new Map() : new Map(this.latest);
    this.target = target;
    this.start = immediate ? time - 10 : time;
    this.origin = { ...origin };
  }
  active(time: number) { return time - this.start <= SETTLE_DURATION; }
  progress(time: number) {
    return time - this.start > SETTLE_DURATION ? 1 : ease((time - this.start) / BG_DURATION);
  }
  background(time: number) {
    return this.backgroundFrom + (this.target - this.backgroundFrom) * ease((time - this.start) / BG_DURATION);
  }
  pulse(time: number) {
    if (time - this.start > SETTLE_DURATION) return 0;
    const p = ease((time - this.start) / BG_DURATION);
    return 4 * p * (1 - p) * Math.abs(this.target - this.backgroundFrom);
  }
  beginFrame() { if (this.latest.size) this.latest.clear(); }
  private delay(cell: ThemeCell) {
    return Math.min(MAX_DELAY, Math.abs(cell.row - this.origin.row) * 0.026 + Math.abs(cell.lane - this.origin.lane) * 0.088);
  }
  sample(cell: ThemeCell, time: number) {
    // Fast path once theme transition has settled (>1.15s): avoid 500+ string keys & Map ops per frame.
    if (time - this.start > SETTLE_DURATION) return this.target;
    const from = this.from.get(key(cell)) ?? this.backgroundFrom;
    const value = from + (this.target - from) * ease((time - this.start - this.delay(cell)) / CARD_DURATION);
    this.latest.set(key(cell), value);
    return value;
  }
  ripple(cell: ThemeCell, time: number) {
    if (time - this.start > SETTLE_DURATION) return 0;
    const from = this.from.get(key(cell)) ?? this.backgroundFrom;
    const u = ease((time - this.start - this.delay(cell)) / CARD_DURATION);
    return 4 * u * (1 - u) * Math.abs(this.target - from);
  }
}
