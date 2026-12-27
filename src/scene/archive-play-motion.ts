const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export type MusicBands = { low: number; mid: number; high: number; activity: number };
export const quietBands = (): MusicBands => ({ low: 0, mid: 0, high: 0, activity: 0 });
const bandKeys = ["low", "mid", "high"] as const;
// Folia provides a mono spectrum or three normalized bands.
const valid = (v: number) => Number.isFinite(v) ? clamp(v,0,16) : 0;
function rms(samples: ArrayLike<number>, start: number, end: number) {
  let energy = 0;
  for (let i = start; i < end; i++) {
    const l = valid(samples[i]), r = valid(samples[i+64]);
    energy += (l*l + r*r) / 2;
  }
  return Math.sqrt(energy / (end-start));
}
class BandEnvelope {
  bands = quietBands();
  protected target = quietBands();
  protected velocity = quietBands();
  protected received = -Infinity;
  protected audible = -Infinity;
  protected localSoundUntil = -Infinity;
  ignoreLocalSound(until: number) {
    if (Number.isFinite(until)) this.localSoundUntil = Math.max(this.localSoundUntil, until);
  }
  protected accepts(samples: ArrayLike<number>, time: number) {
    // Only established music may continue during local interaction sounds.
    return samples.length===128 && Number.isFinite(time) && time>=this.received &&
      (time>this.localSoundUntil || this.bands.activity>=.1);
  }
  protected rate(_key: typeof bandKeys[number], rising: boolean) {
    return rising ? 58 : 18;
  }
  update(dt: number, time: number, enabled: boolean): MusicBands {
    // A missing callback must not freeze a beat for half a second.
    const fresh = enabled && time - this.received < .095;
    const step=clamp(dt,0,.1);
    for (const key of bandKeys) {
      const target = fresh ? this.target[key] : 0;
      // Exact critically damped step. Rounded shoulders, no overshoot on a
      // direction change, and a response on the very first rendered frame.
      const delta=this.bands[key]-target;
      const rate=this.rate(key,delta<0);
      const v=delta*this.velocity[key]<0 ? this.velocity[key] : 0;
      const slope=v+rate*delta, decay=Math.exp(-step*rate);
      const offset=(delta+slope*step)*decay;
      if(delta*offset<=0||Math.abs(offset)<.00001){
        this.bands[key]=target;
        this.velocity[key]=0;
      }else{
        this.bands[key]=target+offset;
        this.velocity[key]=(v-rate*slope*step)*decay;
      }
    }
    const active = enabled && time-this.audible<.15 ? 1 : 0;
    this.bands.activity += (active - this.bands.activity) * (1 - Math.exp(-step * (active ? 22 : 6)));
    return this.bands;
  }
}

export class SpectrumEnvelope extends BandEnvelope {
  private peak = .15;
  ingest(samples: ArrayLike<number>, time: number) {
    if (!this.accepts(samples,time)) return;
    this.ingestBands(rms(samples,0,8), rms(samples,8,32), rms(samples,32,64), time);
  }
  ingestBands(low: number, mid: number, high: number, time: number) {
    low=valid(low); mid=valid(mid)*1.32; high=valid(high)*1.8;
    const loudest=Math.max(low,mid,high);
    // Share headroom across bands. The fixed floor keeps room noise quiet.
    const elapsed=Math.max(0,time-this.received);
    this.peak=Math.max(.11,loudest,this.peak*Math.exp(-elapsed/2.4));
    const level=(v:number)=>{
      const signal=Math.max(0,v-.003);
      return signal/(signal+.52*this.peak+.018);
    };
    this.target.low=level(low);
    this.target.mid=level(mid);
    this.target.high=level(high);
    this.received = time;
    if (loudest > .006) this.audible = time;
  }
}

// The shelf follows changes within each frequency band. Keep the original
// full levels for the mechanism, viewer and legacy motion.
export class ShelfSpectrum extends BandEnvelope {
  private bed = new Float32Array(64);
  private peaks = quietBands();
  private latest = quietBands();
  private pending = quietBands();
  private pendingAt = quietBands();

  private read(samples: ArrayLike<number>, key: typeof bandKeys[number],
               start: number, end: number, gain: number, sustain: number, time: number) {
    const dt = time - this.received;
    const reset = dt >= .095;
    const blend = 1 - Math.exp(-(reset ? 1/30 : dt) / .18);
    let energy = 0, rise = 0;
    for (let i=start; i<end; i++) {
      const l=valid(samples[i]), r=valid(samples[i+64]);
      const level=Math.sqrt((l*l+r*r)*.5);
      const bed=reset ? 0 : this.bed[i];
      // Positive spectral flux also catches a note changing pitch at constant RMS.
      const change=Math.max(0,level-bed);
      energy+=level*level;
      rise+=change*change;
      this.bed[i]=bed+(level-bed)*blend;
    }
    const level=gain*Math.sqrt(energy/(end-start));
    const flux=gain*Math.sqrt(rise/(end-start));
    if (level>.006) this.audible=time;
    const peak=this.peaks[key]=Math.max(.08,level,this.peaks[key]*Math.exp(-dt/1.4));
    const signal=Math.max(0,level-.003);
    const weight=clamp((flux-.003)/(.62*level+.012));
    const value=signal/(signal+.52*peak+.018)*(sustain+(1-sustain)*weight);
    this.latest[key]=value;
    // If two callbacks precede the next draw, keep a short hit for one draw only.
    if (value>=this.pending[key] || time-this.pendingAt[key]>.05) {
      this.pending[key]=value;
      this.pendingAt[key]=time;
    }
  }
  ingest(samples: ArrayLike<number>, time: number) {
    if (!this.accepts(samples,time)) return;
    this.read(samples,'low',0,8,1,.24,time);
    this.read(samples,'mid',8,32,1.32,.42,time);
    this.read(samples,'high',32,64,1.8,.28,time);
    this.received=time;
  }
  protected override rate(key: typeof bandKeys[number], rising: boolean) {
    if (key==='mid') return rising ? 102 : 22;
    return key==='low' ? (rising ? 125 : 25) : (rising ? 120 : 28);
  }
  override update(dt: number, time: number, enabled: boolean) {
    for (const key of bandKeys) {
      const newPeak=time-this.pendingAt[key]<=.05
      this.target[key]=newPeak
        ? Math.max(this.latest[key],this.pending[key]) : this.latest[key];
      this.pending[key]=0;
    }
    return super.update(dt,time,enabled);
  }
}
export function musicDisplacement(row: number, lane: number, time: number, bands: MusicBands, strength: number) {
  const bass = bands.low * .8 * (.5 + .5 * Math.sin(row * .29 - lane * .5 - time * 2.7));
  const middle = bands.mid * .48 * (.5 + .5 * Math.sin(row * .72 + lane * .9 - time * 4.3));
  const treble = bands.high * .18 * Math.pow(Math.max(0, Math.sin(row * 1.7 - lane * 2.2 - time * 6.4)), 4);
  return clamp((bass + middle + treble) * clamp(strength, 0, 2), 0, 1.8);
}
export type RelayStatus = "idle" | "preparing" | "playing" | "over";
export class RelayRound {
  status: RelayStatus = "idle";
  score = 0;
  target: string | null = null;
  remaining = 0;
  total = 0;
  reason = "";
  start() { this.status = "preparing"; this.score = 0; this.target = null; this.remaining = .8; this.reason = ""; }
  stop() { this.status = "idle"; this.target = null; this.remaining = 0; }
  aim(target: string, pace: "gentle" | "normal" | "quick") {
    this.target = target; this.status = "playing";
    const base = pace === "gentle" ? 8 : pace === "quick" ? 4 : 6;
    this.total = this.remaining = Math.max(base * .55, base - this.score * .12);
  }
  tick(dt: number, paused: boolean) {
    if (paused || (this.status !== "playing" && this.status !== "preparing")) return;
    this.remaining = Math.max(0, this.remaining - Math.max(0, dt));
    if (this.status === "playing" && this.remaining === 0) this.finish("这道波纹停下了");
  }
  hit(target: string | null) {
    if (this.status !== "playing") return false;
    if (target !== this.target) { this.finish("接力结束"); return false; }
    this.score++; this.status = "preparing"; this.target = null; this.remaining = .28; return true;
  }
  finish(reason: string) { this.status = "over"; this.target = null; this.reason = reason; }
}

export type RhythmStyle = 'legacy' | 'wave' | 'lift';
type Levels = Pick<MusicBands, 'low'|'mid'|'high'>;
export class MusicCurve {
  private shelf:boolean;
  constructor(shelf=false){this.shelf=shelf}
  private drive = quietBands();
  private levels = quietBands();
  update(bands: Levels | undefined, dt: number): Levels {
    // Graceful continuous second-order wave shaper: zero abrupt step jumps,
    // rounded crest shoulders, and a long breathing release across 30-240 FPS.
    const step=clamp(dt,0,.05);
    const follow=this.shelf ? 46 : 39, decay=Math.exp(-follow*step);
    const lift=this.levels;
    for (const key of bandKeys) {
      const target=bands?.[key]??0, offset=this.drive[key]-target;
      const attack=this.shelf ? (key==='low' ? 76 : key==='mid' ? 62 : 68) : 48;
      const release=this.shelf ? 15 : 17;
      const rate=offset<0 ? attack : release;
      const driveDecay=Math.exp(-rate*step);
      this.drive[key]=target+offset*driveDecay;
      lift[key]=target+(lift[key]-target)*decay+
        offset*follow*(driveDecay-decay)/(follow-rate);
    }
    return lift;
  }
}
export type RhythmFrame = { style: Record<RhythmStyle, number>; bassBody:number; accents:Levels };
/** Crossfade styles without a beat gate: sustained notes remain visible. */
export class RhythmMotion {
  private weights = { legacy: 1, wave: 0, lift: 0 };
  private curve = new MusicCurve(true);
  private frame: RhythmFrame = {style:this.weights,bassBody:0,accents:quietBands()};
  update(bands: MusicBands, _time: number, dt: number, style: RhythmStyle): RhythmFrame {
    const step=clamp(dt,0,.05);
    const lift=this.frame.accents=this.curve.update(bands,step);
    const speed=lift.low>this.frame.bassBody ? 56 : 18;
    this.frame.bassBody+=(lift.low-this.frame.bassBody)*(1-Math.exp(-step*speed));
    for (const key of ['legacy', 'wave', 'lift'] as const) this.weights[key] += ((style === key ? 1 : 0) - this.weights[key]) * (1 - Math.exp(-clamp(dt, 0, .1) * 5));
    return this.frame;
  }
}
// Radius follows the continuously interpolated shelf crest. The response at
// the centre is independent of the spread control. At 100% all rows participate.
export function rhythmFalloff(row:number,lane:number,range:number){
  const r=clamp(range,.1,1);
  const distance2=(row*row+lane*lane*56.25)*(1-r*r)/(3+225*r*r);
  return 1/(1+distance2*distance2);
}
/** x is the card's projected horizontal position, left=0, right=1. */
export function rhythmDisplacement(row: number, lane: number, time: number, bands: MusicBands, strength: number, frame: RhythmFrame, x = .5) {
  const accents=frame.accents;
  x = clamp(x);
  const smooth = (v: number) => v * v * (3 - 2 * v);
  const right = smooth(clamp((x - .46) / .4));
  const left = 1 - smooth(clamp((x - .14) / .4));
  const middle = 1 - left - right;
  // Bass reaches the whole array on the same beat. Spatial phase changes
  // the height of neighbouring files, never their audio timestamps.
  const phase=row*.31+lane*.72;
  // Keep the crest on the fast path; let its neighbours carry more of the
  // sustained note. This avoids lifting the whole array as a rigid platform.
  const shoulder=(frame.bassBody<accents.low ? .12 : .52)*(1-1/(1+.044*row*row+lane*lane));
  const bass=accents.low+(frame.bassBody-accents.low)*shoulder;
  const low=bass*(.12+.55*left+.15*middle);
  const mid=accents.mid*(.09+.47*middle);
  const high=accents.high*(.05+.37*right);
  const wave = low*(.72+.28*Math.cos(phase-time*2.25))
    + mid*(.69+.31*Math.sin(.48*row-.65*lane-time*2.95))
    + high*(.66+.34*Math.sin(.68*row+.38*lane-time*3.65));
  // B: layered travelling currents; vocals and sustained treble also carry motion.
  const flow = low * (.64 + .36 * Math.sin(row * .22 + lane * .18 - time * 1.8))
    + mid * (.64 + .36 * Math.sin(row * .38 - lane * .27 - time * 2.8))
    + high * (.64 + .36 * Math.sin(row * .62 + lane * .4 - time * 4.1));
  const displacement=musicDisplacement(row, lane, time, bands, 1) * frame.style.legacy
    + frame.style.wave * wave + frame.style.lift * flow;
  // Leave room for the raised file's upper corner at full strength.
  return .55*Math.tanh(displacement*clamp(strength,0,2)*1.5);
}
