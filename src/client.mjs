// Adapted from album-wall-folia (MIT, Zr!no-Genzy, 2026).
// Each mount owns its asynchronous import, UI, and disposal. No global player.
const label = {'zh-CN':'莱茵生命',en:'Rhine Lab'}
export default function activate(folium) {
  if (folium.env?.context && folium.env.context !== 'main') return
  let active, autoTimer, opened=false
  // faceStyle：档案面样式，glass=默认磨砂玻璃，cover=封面整面填充（由 ArchiveVault 覆盖已存值）。
const prefs = {boot:true, dark:false, quality:'high', aaStyle:'crisp', rhythm:'wave', entrance:'sea', typeface:'lab', ambient:true, spineLyric:false, uiStyle:'pv', logoPreset:'default', faceStyle:'glass'}
  function mount(container) {
    opened=true
    clearTimeout(autoTimer)
    active?.()
    const host = document.createElement('div')
    host.style.cssText='height:100%;width:100%;position:relative;overflow:hidden;'
    host.style.background=prefs.dark?'#1b1e1a':'#e8e5e1'
    container.append(host)
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      host.animate([{opacity:0},{opacity:1}],{duration:260,easing:'ease-out'})
    const root=host.attachShadow({mode:'open'})
    root.innerHTML='<div style="display:grid;place-items:center;height:100%;font:14px Microsoft YaHei,sans-serif;color:#87877e">正在加载三维档案…</div>'
    const controller=new AbortController()
    const dispose=()=>{
      if (controller.signal.aborted) return
      controller.abort()
      host.remove()
      if(active===dispose) active=null
    }
    active=dispose
    import('./terminal.mjs').then(({start})=>{
      if(!controller.signal.aborted) return start(root,folium,controller.signal,prefs)
    }).catch(err=>{
      if(controller.signal.aborted) return
      folium.log.error('RhineLab',String(err))
      root.textContent='档案加载失败，请返回后重试。'+String(err)

    })
    return dispose
  }
  folium.registries.homeTabs.register({id:'archive',label,order:910,mount})
  const opener=()=>folium.ui.openHomeTab('archive')
  folium.registries.commands.register({id:'open-archive',label,keywords:['莱茵','rhine','archive'],run:opener})
  // Open once per activation. A manual close never arms another auto-open.
  let attempts=0
  function firstOpen(){
    if(opened)return
    try{
      opener()
      opened=true
    }catch(error){
      if(++attempts<6)autoTimer=setTimeout(firstOpen,300)
      else folium.log.warn('请通过首页入口打开莱茵生命',String(error))
    }
  }
  autoTimer=setTimeout(firstOpen,0)
  return ()=>{clearTimeout(autoTimer);active?.()}
}
