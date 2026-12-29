import type { StudyMode } from './optical-study'
import type { CassetteMechanism } from './cassette-mechanism'

export type ShelfView = 'archive' | 'detail'
type View = ShelfView | StudyMode
export const rewindTime=3.62
const handoff=1.54
const ease = (t:number) => {
  const x = Math.max(0, Math.min(1, t))
  return x*x*x*(10+x*(6*x-15))
}

// Integrate smoothstep over the lead-in. Meet the live dolly at t=0
// with its exact position and velocity, without a kink at the start.
function dollyLead(t:number,lead:number){
  if(t>=0)return t
  const x=Math.max(0,1+t/lead)
  return lead*(x*x*x*(1-.5*x)-.5)
}

// Both renderers look at the same point, 0.06 above the cassette centre.
// Stop rotating before transferring the glass, but keep the dolly moving.
// The shelf near plane is at 5, so change focal length independently.
export function spindleShot(p:number, aspect:number) {
  const fit=Math.max(1,1.12/aspect)
  const travel=ease((p-.22)/.78)
  return {
    rise:ease(p/.42), follow:ease((p-.025)/.405), face:ease((p-.125)/.415),
    clear:ease((p-.14)/.37), mix:ease((p-.55)/.22),
    paper:1-ease(p/.25), unseal:ease(p/.15),
    lock:1-ease((p-.77)/.23),
    distance:12-5*travel,
    span:(6.15-3.08*travel)*fit,
    aimY:.06,
    bank:0,
    rackDrop:0,
    mechanism:undefined as CassetteMechanism|undefined
  }
}
export type SpindleShot=ReturnType<typeof spindleShot>

// The rack and viewer have independent renderers. During their hand-off both
// draw live. Two studies share a framebuffer, so retain just the outgoing
// frame, before changing the camera or releasing the loop render targets.
export function holdStudy(canvas:HTMLCanvasElement) {
  const plate = document.createElement('canvas')
  plate.width = canvas.width
  plate.height = canvas.height
  const ctx = plate.getContext('2d', {alpha:false})
  if (!ctx) return
  ctx.drawImage(canvas,0,0)
  plate.className = 'study-plate'
  plate.setAttribute('aria-hidden','true')
  canvas.parentElement!.before(plate)
  return plate
}

// Driven by the viewer's active frame clock, including pauses and recovery.
// The loop brings its own foreground geometry across the outgoing view.
export class StudyPassage {
  private elapsed = 0
  private readonly duration:number
  private readonly gate:HTMLElement
  private readonly base:HTMLElement
  private readonly iris:boolean
  private readonly matched:boolean
  private readonly pivot:number
  private readonly direction:number
  private readonly hud:HTMLElement[]
  private readonly titles:HTMLElement[]
  private readonly rim = document.createElement('div')
  private readonly returning:boolean
  readonly fromLoop:boolean
  private readonly visibility:string
  take=0
  incoming?:number
  transfer?:StudyMode
  reversing = false
  zoom = 1
  roll = 0
  shot?:SpindleShot

  constructor(private root:HTMLElement, from:View, private to:View,
              private plate?:HTMLCanvasElement, private spindle?:{x:number,y:number}) {
    this.returning = to==='archive'||to==='detail'
    this.gate = plate ? root.querySelector<HTMLElement>('.viewer-canvas')! : root
    this.base = plate ?? root.parentElement!.querySelector<HTMLElement>('.archive-stage')!
    this.fromLoop=from==='infinity'&&!plate
    this.visibility=this.base.style.visibility
    if(this.fromLoop)this.base.style.visibility=''
    this.matched = !plate && (this.fromLoop||from==='optics'||to==='optics')
    this.iris = !this.matched && (from==='optics'||to==='optics')
    this.pivot = spindle?.x ?? (from==='detail'||to==='detail' ? 65 : from==='archive'||to==='archive' ? 35 : 50)
    this.direction = from==='detail'||to==='detail'||from==='infinity' ? -1 : 1
    this.duration = this.fromLoop ? rewindTime+handoff : to==='infinity' ? 1.08 : this.matched ? (this.returning ? 2.38 : 2.32) : this.iris ? 1.14 : 1.02
    // Shared viewer headings remain stationary between optical studies.
    this.hud = [...root.querySelectorAll<HTMLElement>(plate
      ? '.viewer-state,.viewer-actions,.viewer-surface'
      : '.viewer-header,.viewer-footer,.viewer-state,.viewer-surface,.viewer-studies')]
    this.titles = plate ? [] : [...this.base.querySelectorAll<HTMLElement>(this.matched || to==='infinity' ? '.hud' : '.hud > :is(.top,.pv-focus,.selected,.transport,.pv-counter,.pv-nav)')]
    if(!plate)this.base.classList.add('passing')
    this.rim.className='passage-rim '+(this.iris?'aperture':'blade')
    this.rim.setAttribute('aria-hidden','true')
    if(to==='infinity')root.style.backgroundColor='transparent'
    else if(!this.matched)root.after(this.rim)
    root.dataset.passage = from+'-'+to
    this.frame(0)
  }

  frame(dt:number,rewindStart=0) {
    if(this.fromLoop && this.elapsed===0 && dt>0)this.elapsed=rewindStart*rewindTime
    this.elapsed = Math.max(0,this.elapsed+(this.reversing ? -dt : dt))
    const width=Math.max(1,this.root.clientWidth), height=Math.max(1,this.root.clientHeight)
    if(this.fromLoop){
      // The travelling sleeve is already face-on when the live rack picks
      // it up. Continue the camera motion across the renderer hand-off.
      this.take=Math.min(1,this.elapsed/rewindTime)
      const t=(this.elapsed-rewindTime)/handoff
      const p=this.returning ? .50*(1-dollyLead(t,.32)) : .55+.45*dollyLead(t,.40)
      const aspect=width/Math.max(1,height)
      const pose=this.shot=spindleShot(p,aspect)
      const coast=1-ease((this.elapsed-.80*rewindTime)/(.20*rewindTime+(this.returning ? .32 : 0)))
      pose.bank=.13*coast
      // A portrait fit opens up more of the far end of the shelf below.
      pose.rackDrop=(1.25+5.5*Math.max(0,1.12/aspect-1))*ease((p-.24)/.21)
      if(!this.returning&&t>=0)this.transfer=this.to
      const cover=this.transfer ? pose.mix : 1-ease((this.take-.893)/.107)
      this.gate.style.opacity=String(cover)
      for(const el of this.titles)el.style.opacity=String(pose.paper)
      for(const el of this.hud)el.style.opacity=String(1-ease(this.take/.27)+(this.transfer?ease((p-.71)/.29):0))
      return this.elapsed>=this.duration
    }
    const t = Math.min(1,this.elapsed/this.duration)
    if(this.to==='infinity'){
      this.incoming=t
      // Keep the previous view visible while the first glass pass compiles.
      this.gate.style.opacity=String(ease(t/.15))
      for(const el of this.titles)el.style.opacity=String(1-ease(t/.46))
      for(const el of this.hud)el.style.opacity=String(ease((t-.60)/.40))
      return this.reversing ? t===0 : t===1
    }
    if(this.matched){
      // Give a freely rotated close-up more time to face the lens again.
      const p=this.returning ? 1-t+.38*t*(1-t)**3 : t
      this.shot=spindleShot(p,width/Math.max(1,height))
      this.gate.style.opacity=String(this.shot.mix)
      for(const el of this.titles) el.style.opacity=String(this.shot.paper)
      for(const el of this.hud) el.style.opacity=String(ease((p-.74)/.26))
      return this.reversing ? t===0 : t===1
    }
    const open = ease((t-.06)/.86)
    const gate = this.returning ? 1-open : open
    const dir = this.direction
    const rim = this.rim.style
    rim.opacity=String((this.iris ? 1 : .24)*ease(gate/.08)*(1-ease((gate-.72)/.27)))
    if (this.iris) {
      const x=this.pivot+(this.spindle ? 0 : (44-this.pivot)*ease(t/.67))
      const y=this.spindle?.y ?? 50
      const radius=gate*(1+Math.hypot(width*Math.max(x,100-x)/100,height*Math.max(y,100-y)/100))
      this.gate.style.clipPath = `circle(${radius}px at ${x}% ${y}%)`
      rim.left=x+'%'
      rim.top=y+'%'
      rim.width=radius*2+'px'
      rim.transform=`translate(-50%,-50%) rotate(${dir*open*62}deg)`
    } else {
      const x = 132*gate-32
      const angle = Math.atan(.32*width/height)
      this.gate.style.clipPath = dir>0
        ? `polygon(0 0,${x+32}% 0,${x}% 100%,0 100%)`
        : `polygon(${100-x}% 0,100% 0,100% 100%,${68-x}% 100%)`
      rim.left=(dir>0 ? x+16 : 84-x)+'%'
      rim.transform=`skewX(${-angle}rad) scaleX(${dir})`
    }
    // Push into the departing object, then ease back onto the new framing.
    // Keep the projected dossier and its type registered as a single layer.
    const push = this.returning ? 1-ease(t) : ease(t/.9)
    const scale = 1+push*(this.iris ? .4 : .21)
    const shift = this.iris ? (50-this.pivot)*(scale-1) : -dir*push*7
    const dy = (50-(this.spindle?.y ?? 50))*(scale-1)
    this.base.style.transform = `translate(${shift}%,${dy}%) scale(${scale})`
    const travel = this.returning ? ease(t/.96) : 1-ease(t)
    this.zoom = 1+travel*(this.iris ? .56 : .29)
    this.roll = dir*travel*(this.iris ? .14 : .055)
    const title = this.returning ? ease((t-.58)/.42) : 1-ease(t/.28)
    for(const el of this.titles) el.style.opacity=String(title)
    for(let i=0;i<this.hud.length;i++){
      const amount = this.returning ? 1-ease(t/.32) : ease((t-.53-i*.022)/.37)
      const el = this.hud[i]
      el.style.opacity = String(amount)
      el.style.translate = `0 ${(1-amount)*(i===0?-16:16)}px`
    }
    return this.reversing ? t===0 : t===1
  }

  dispose() {
    if(this.fromLoop && !this.returning)this.base.style.visibility=this.visibility
    this.gate.style.clipPath = ''
    if(this.to==='infinity')this.root.style.backgroundColor=''
    if(this.matched || this.to==='infinity')this.gate.style.opacity = ''
    this.base.style.transform = ''
    this.base.classList.remove('passing')
    this.rim.remove()
    for(const el of this.titles) el.style.opacity=''
    for(const el of this.hud){
      el.style.opacity = ''
      el.style.translate = ''
    }
    this.plate?.remove()
    if(this.plate) this.plate.width = this.plate.height = 0
    delete this.root.dataset.passage
  }
}
