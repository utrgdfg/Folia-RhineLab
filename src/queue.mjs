// Enrich queue entries via public synchronous omni.describeSong first;
// fall back to read-only local queue metadata when available (e.g. local files where omni returns null).
export const key=s=>JSON.stringify([s?.source,s?.id!=null?String(s.id):[s?.title,s?.artist]])
export const safeCover=url=>typeof url==='string' && /^(https?:|blob:|folia-[a-z-]+:|data:image\/(?!svg\+xml))/i.test(url)?url:''
export function describeSongMeta(omni, song){
  if(!omni?.describeSong || !song?.ref) return null
  try { return omni.describeSong(song) || null } catch { return null }
}
export function readQueue(pb, omni, raw){
  const songs=raw?.playQueue??[]
  const first=pb.getQueue({offset:0,limit:500})
  const items=[...first.items]
  while(items.length<first.length){
    const page=pb.getQueue({offset:items.length,limit:500})
    if(page.version!==first.version || page.length!==first.length || !page.items.length) throw Error('队列正在变化')
    items.push(...page.items)
  }
  return {...first,items:items.map(item=>{
    const details=describeSongMeta(omni,item.song)
    const s=songs[item.index]
    const matches=s && (item.song.id!=null?String(s.id)===String(item.song.id):s.name===item.song.title)
    return {...item,details,raw:matches?s:null}
  })}
}
export function trackOf(item){
  const {index,song,details,raw}=item
  const duration=details?.durationMs!=null
    ? Number(details.durationMs)/1000
    : raw?.durationMs!=null
      ? Number(raw.durationMs)/1000
      : Number(raw?.duration??song?.duration??0)
  return {id:String(index),listId:'queue',title:song.title||'无标题',artist:song.artist||'未知艺术家',album:song.album||'',source:song.source||'Folia',
    duration:Number.isFinite(duration)&&duration>0?duration:0,coverUrl:safeCover(details?.coverUrl||raw?.coverUrl||raw?.album?.coverUrl||song?.coverUrl),item}
}
export function collections(items){
  const tracks=items.map(trackOf)
  const total=tracks.length
  if(total<=12) return [{id:'queue',name:'播放队列',kind:'queue',tracks}]
  // Distribute the queue evenly across lanes so diverse single-track albums never collapse into one-song lanes.
  const target=total<=36?Math.ceil(total/3):total<=100?16:20
  const laneCount=Math.max(2,Math.round(total/target))
  const base=Math.floor(total/laneCount), extra=total%laneCount
  const lanes=[]
  let cursor=0
  for(let i=0;i<laneCount;i++){
    const size=base+(i<extra?1:0)
    const id=`lane-${i+1}`
    const from=String(cursor+1).padStart(3,'0')
    const to=String(cursor+size).padStart(3,'0')
    const slice=tracks.slice(cursor,cursor+size).map(t=>({...t,listId:id}))
    lanes.push({id,name:`队列 ${String(i+1).padStart(2,'0')} · ${from}–${to}`,kind:'queue',tracks:slice})
    cursor+=size
  }
  return lanes
}
export async function playItem(f, snapshot, item){
  const pb=f.playback
  if(!item||snapshot.kind==='stage') return false
  // Re-read just before play. A full pass over >5000 entries evicts the first refs.
  const page=pb.getQueue({offset:item.index,limit:1})
  const latest=page.items[0]
  if(page.version!==snapshot.version || latest?.index!==item.index || key(latest.song)!==key(item.song) || !latest.song.ref) return false
  return pb.playQueueItem(item.index,latest.song.ref)
}
// Only consider a resource the desktop host already fetched from its own assets directory.
export function motionResource(href, entries){
  const base=new URL('./assets/',href)
  if(base.protocol!=='file:')return
  for(const {name} of entries){
    if(typeof name!=='string'||!name.startsWith(base.href))continue
    if(/^motionSignals-[\w-]+\.js$/.test(name.slice(base.href.length)))return name
  }
}

function read(fn){
  try{return fn()}catch{return null}
}
export async function probeAudioSignals(f){
  const audio=read(()=>f?.audio)
  if(typeof audio?.getSpectrum==='function'||typeof audio?.getBands==='function'){
    const spectrum=()=>audio.getSpectrum?.()
    const bands=()=>audio.getBands?.()
    return {spectrum:()=>read(spectrum),bands:()=>read(bands),lyricTime:null,kind:'public'}
  }
  if(globalThis.location?.protocol!=='file:')return {}
  try{
    // Chromium may omit every file: entry from Resource Timing. Vite keeps its
    // resolved modulepreload links in the document even after the buffer fills.
    const links=document.querySelectorAll('head link[rel="modulepreload"][href]')
    const resource=motionResource(location.href,Array.from(links,node=>({name:node.href}))) ||
      motionResource(location.href,performance.getEntriesByType('resource'))
    if(!resource)return {}
    const mod=await import(resource)
    // Bundler export letters may change. Match the complete band object by shape.
    const group=Object.values(mod).find(x=>x?.spectrum?.get && x.bass?.get && x.mid?.get && x.treble?.get)
    if(!group)return {}
    const spectrum=()=>group.spectrum.get()
    // Accept the old lyric clock alias only alongside the matching analyser export layout.
    const knownLayout=mod.t===group && mod.m===group.spectrum && mod.r===group.bass && mod.h===group.treble
    const clock=mod.lyricCurrentTime ?? (knownLayout ? mod.l : undefined)
    const lyricTime=()=>clock.get()
    return {spectrum:()=>read(spectrum),lyricTime:clock?.get?()=>read(lyricTime):null,kind:'desktop'}
  }catch{return {}}
}
