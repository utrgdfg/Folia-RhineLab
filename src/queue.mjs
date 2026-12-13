// Read queue pages via public Folium playback API and enrich online songs via public synchronous omni.describeSong.
export const key=s=>JSON.stringify([s?.source,s?.id??[s?.title,s?.artist]])
export const safeCover=url=>typeof url==='string' && /^(https?:|blob:|folia-[a-z-]+:|data:image\/(?!svg\+xml))/i.test(url)?url:''
export function describeSongMeta(omni, song){
  if(!omni?.describeSong || !song?.ref) return null
  try { return omni.describeSong(song) || null } catch { return null }
}
export function readQueue(pb, omni){
  const first=pb.getQueue({offset:0,limit:500})
  const items=[...first.items]
  while(items.length<first.length){
    const page=pb.getQueue({offset:items.length,limit:500})
    if(page.version!==first.version || page.length!==first.length || !page.items.length) throw Error('队列正在变化')
    items.push(...page.items)
  }
  return {...first,items:items.map(item=>({...item,details:describeSongMeta(omni,item.song)}))}
}
export function trackOf(item){
  const {index,song,details}=item
  const duration=details?.durationMs!=null?Number(details.durationMs)/1000:Number(song?.duration??0)
  return {id:String(index),listId:'queue',title:song.title||'无标题',artist:song.artist||'未知艺术家',album:song.album||'',source:song.source||'Folia',
    duration:Number.isFinite(duration)&&duration>0?duration:0,coverUrl:safeCover(details?.coverUrl||song?.coverUrl),item}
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
