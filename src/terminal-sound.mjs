// Short pitched transients, a filtered mechanical click and a scanner chirp.
// This context never takes ownership of Folia's music graph.
const cues={
  tick:     [[0,1230,490,.042,.08],[.009,2450,1300,.026,.035]],
  extract:  [[0,180,74,.14,.16],[.035,510,960,.19,.06],[.12,1380,1410,.15,.035]],
  decrypt:  [[0,950,950,.08,.055],[.055,1425,1425,.15,.05],[.108,1900,1900,.22,.028]],
  explode:  [[0,155,44,.29,.18],[.05,400,1760,.33,.056],[.15,920,2700,.26,.022]],
  assemble: [[0,1500,270,.26,.05],[.2,200,76,.15,.18],[.215,1120,890,.1,.075]],
  launch:   [[0,125,48,.38,.18],[.03,330,660,.22,.065],[.14,660,1320,.32,.042]],
  scan:     [[0,320,1860,.58,.05],[.14,490,2950,.52,.024],[.57,1290,1300,.24,.055]],
  arrive:   [[0,160,80,.31,.13],[.02,660,660,.4,.05],[.11,990,990,.45,.038]],
}
export class TerminalSound {
  constructor(prefs, playback, reduced){
    this.prefs=prefs
    this.playback=playback
    this.reduced=reduced
    this.lastTick=-Infinity
    this.warmTimer=0
  }
  level(volume){
    if(!this.prefs.sound || this.reduced || this.paused || globalThis.document?.hidden)return 0
    const v=volume ?? this.playback.getVolume?.()
    if(!v || v.muted || !Number.isFinite(v.volume) || !Number.isFinite(this.prefs.soundVolume))return 0
    return Math.max(0,Math.min(1,v.volume))*Math.max(0,Math.min(1,this.prefs.soundVolume))
  }
  sync(volume){
    if(!this.audioContext)return
    try {
      const value=this.level(volume)
      if(!value)return this.close()
      this.bus.gain.setTargetAtTime(value,this.audioContext.currentTime,.015)
    } catch { this.close() }
  }
  close(){
    clearTimeout(this.warmTimer)
    this.warmTimer=0
    const ctx=this.audioContext
    this.audioContext=this.bus=this.noise=null
    if(ctx){
      this.lastTick=-Infinity
      try {ctx.close().catch(()=>{})} catch {}
    }
  }
  suspend(){
    clearTimeout(this.warmTimer)
    this.warmTimer=0
    const ctx=this.audioContext
    if(ctx && typeof ctx.suspend==='function'){
      try {ctx.suspend().catch(()=>{})} catch {}
    }
  }
  ensureContext(){
    if(this.audioContext)return this.audioContext
    if(!globalThis.AudioContext || globalThis.navigator?.userActivation?.hasBeenActive===false)return null
    const ctx=this.audioContext=new AudioContext({latencyHint:'interactive'})
    this.bus=ctx.createGain()
    this.bus.gain.value=this.level()
    this.bus.connect(ctx.destination)
    this.noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.04),ctx.sampleRate)
    const a=this.noise.getChannelData(0)
    for(let i=0;i<a.length;i++)a[i]=(Math.random()*2-1)*(1-i/a.length)**3
    return ctx
  }
  warm(){
    try {
      if(this.level()<=0 || this.audioContext)return
      this.ensureContext()
    } catch { this.close() }
  }
  play(name){
    try {
      const gain=this.level()
      if(!gain||!cues[name]||!globalThis.AudioContext)return
      if(!this.audioContext){
        if(name==='tick'){
          // Defer Windows AudioContext initialization until scrolling/stepping settles
          // so the 45-50ms synchronous device open never stalls an active glide frame.
          if(globalThis.navigator?.userActivation?.hasBeenActive===false)return
          clearTimeout(this.warmTimer)
          this.warmTimer=setTimeout(()=>{
            this.warmTimer=0
            if(typeof globalThis.requestIdleCallback==='function'){
              globalThis.requestIdleCallback(()=>this.warm(),{timeout:500})
            }else this.warm()
          },420)
          return
        }
        if(!this.ensureContext())return
      }
      const ctx=this.audioContext,t=ctx.currentTime
      if(ctx.state==='suspended'){
        if(!globalThis.navigator?.userActivation?.isActive)return
        ctx.resume().catch(()=>{})
      }
      if(name==='tick'){
        if(t-this.lastTick<.064)return
        this.lastTick=t
      }
      const tap=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),trim=ctx.createGain()
      tap.buffer=this.noise
      filter.type='bandpass'
      filter.frequency.value=name==='tick'?3400:1650
      trim.gain.value=name==='tick'?.07:.13
      tap.connect(filter).connect(trim).connect(this.bus)
      tap.start(t+(name==='assemble'?.21:0))
      for(const [delay,from,to,len,peak] of cues[name]){
        const osc=ctx.createOscillator(),env=ctx.createGain(),start=t+delay
        osc.type=from<250?'triangle':'sine'
        osc.frequency.setValueAtTime(from,start)
        osc.frequency.exponentialRampToValueAtTime(to,start+len)
        env.gain.setValueAtTime(0,start)
        env.gain.linearRampToValueAtTime(peak,start+.004)
        env.gain.exponentialRampToValueAtTime(.00005,start+len)
        osc.connect(env).connect(this.bus)
        osc.start(start)
        osc.stop(start+len+.005)
      }
    } catch { this.close() }
  }
}
