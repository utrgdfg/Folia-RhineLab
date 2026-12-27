// Adapted from album-wall-folia (MIT, Zr!no-Genzy, 2026).
// Each mount owns its asynchronous import, UI, and disposal. No global player.
// Keeps a suspended warm standby across brief tab/player switches (e.g. fullscreen lyrics)
// so returning skips WebGL context teardown, shader recompilation and atlas rebuilding.
const label = {'zh-CN':'莱茵生命',en:'Rhine Lab'}
const STANDBY_TTL_MS = 5 * 60 * 1000
export default function activate(folium) {
  if (folium.env?.context && folium.env.context !== 'main') return
  let active, autoTimer, opened=false, standby=null
  const prefs = {boot:true, dark:false, quality:'high', glass:'classic', sound:false, soundVolume:.35, aaStyle:'crisp', rhythm:'wave', entrance:'sea', typeface:'lab', ambient:true, spineLyric:false, keepIdleCovers:false, uiStyle:'pv', logoPreset:'default'}
  function destroyStandby(){
    if(!standby) return
    const cur=standby
    standby=null
    clearTimeout(cur.idleTimer)
    if(!cur.controller.signal.aborted) cur.controller.abort()
    cur.host.remove()
  }
  function mount(container) {
    opened=true
    clearTimeout(autoTimer)
    active?.()
    if(standby && !standby.controller.signal.aborted && standby.handle){
      const reused=standby
      standby=null
      clearTimeout(reused.idleTimer)
      reused.host.style.background=prefs.dark?'#0d151f':'#eeebe6'
      container.append(reused.host)
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
        reused.host.animate([{opacity:0},{opacity:1}],{duration:180,easing:'ease-out'})
      reused.handle.resume()
      let detached=false
      const detach=()=>{
        if(detached) return
        detached=true
        if(active===detach) active=null
        if(reused.controller.signal.aborted){reused.host.remove();return}
        reused.handle.suspend()
        reused.host.remove()
        destroyStandby()
        reused.idleTimer=setTimeout(destroyStandby,STANDBY_TTL_MS)
        standby=reused
      }
      active=detach
      return detach
    }
    destroyStandby()
    const host = document.createElement('div')
    host.style.cssText='height:100%;width:100%;position:relative;overflow:hidden;'
    // Let the native Folia surface show through until storage resolves the theme.
    host.style.background='transparent'
    container.append(host)
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      host.animate([{opacity:0},{opacity:1}],{duration:260,easing:'ease-out'})
    const root=host.attachShadow({mode:'open'})
    root.innerHTML='<div style="display:grid;place-items:center;height:100%;font:14px Microsoft YaHei,sans-serif;color:#87877e">正在加载三维档案…</div>'
    const controller=new AbortController()
    let handle=null, detached=false
    const dispose=()=>{
      if (detached) return
      detached=true
      if(active===dispose) active=null
      if(handle && !controller.signal.aborted){
        handle.suspend()
        host.remove()
        destroyStandby()
        const entry={host,controller,handle,idleTimer:0}
        entry.idleTimer=setTimeout(destroyStandby,STANDBY_TTL_MS)
        standby=entry
        return
      }
      if(!controller.signal.aborted) controller.abort()
      host.remove()
    }
    active=dispose
    import('./terminal.mjs').then(({start})=>{
      if(!controller.signal.aborted) return start(root,folium,controller.signal,prefs)
    }).then(ctrl=>{
      if(controller.signal.aborted) return
      handle=ctrl||null
      if(detached && handle){
        handle.suspend()
        host.remove()
        destroyStandby()
        const entry={host,controller,handle,idleTimer:0}
        entry.idleTimer=setTimeout(destroyStandby,STANDBY_TTL_MS)
        standby=entry
      }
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
  return ()=>{clearTimeout(autoTimer);active?.();destroyStandby()}
}
