import type { StudyMode } from './optical-study'

export type ShelfView = 'archive' | 'detail'
type View = ShelfView | StudyMode
const ease = (t:number) => {
  const x = Math.max(0, Math.min(1, t))
  return x*x*x*(10+x*(6*x-15))
}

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
// The aperture follows the primary spindle. The sloping gate travels along
// the rack instead, leaving the loop's existing long dolly uninterrupted.
export class StudyPassage {
  private elapsed = 0
  private readonly duration:number
  private readonly gate:HTMLElement
  private readonly base:HTMLElement
  private readonly iris:boolean
  private readonly pivot:number
  private readonly direction:number
  private readonly hud:HTMLElement[]
  private readonly titles:HTMLElement[]
  private readonly rim = document.createElement('div')
  private readonly returning:boolean
  reversing = false
  zoom = 1
  roll = 0

  constructor(private root:HTMLElement, from:View, to:View,
              private plate?:HTMLCanvasElement, private spindle?:{x:number,y:number}) {
    this.returning = to==='archive'||to==='detail'
    this.gate = plate ? root.querySelector<HTMLElement>('.viewer-canvas')! : root
    this.base = plate ?? root.parentElement!.querySelector<HTMLElement>('.archive-stage')!
    this.iris = from==='optics'||to==='optics'
    this.pivot = spindle?.x ?? (from==='detail'||to==='detail' ? 65 : from==='archive'||to==='archive' ? 35 : 50)
    this.direction = from==='detail'||to==='detail'||from==='infinity' ? -1 : 1
    this.duration = this.iris ? 1.14 : 1.02
    // Shared viewer headings remain stationary between optical studies.
    this.hud = [...root.querySelectorAll<HTMLElement>(plate
      ? '.viewer-state,.viewer-actions,.viewer-surface'
      : '.viewer-header,.viewer-footer,.viewer-state,.viewer-surface,.viewer-studies')]
    this.titles = plate ? [] : [...this.base.querySelectorAll<HTMLElement>('.hud > :is(.top,.pv-focus,.selected,.transport,.pv-counter,.pv-nav)')]
    if(!plate)this.base.classList.add('passing')
    this.rim.className='passage-rim '+(this.iris?'aperture':'blade')
    this.rim.setAttribute('aria-hidden','true')
    root.after(this.rim)
    root.dataset.passage = from+'-'+to
    this.frame(0)
  }

  frame(dt:number) {
    this.elapsed = Math.max(0,this.elapsed+(this.reversing ? -dt : dt))
    const t = Math.min(1,this.elapsed/this.duration)
    const open = ease((t-.06)/.86)
    const gate = this.returning ? 1-open : open
    const dir = this.direction
    const width=this.root.clientWidth, height=Math.max(1,this.root.clientHeight)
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
      this.gate.style.clipPath = dir>0
        ? `polygon(0 0,${x+32}% 0,${x}% 100%,0 100%)`
        : `polygon(${100-x}% 0,100% 0,100% 100%,${68-x}% 100%)`
      rim.left=(dir>0 ? x+16 : 84-x)+'%'
      rim.transform=`skewX(${-Math.atan(.32*width/height)}rad) scaleX(${dir})`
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
    this.gate.style.clipPath = ''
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
