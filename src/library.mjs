import {key, safeCover, playItem} from './queue.mjs'

// Read only existing host stores. Never create, migrate, or retain a connection to either DB.
async function readStore(name, table, read, signal){
  const idb=globalThis.indexedDB
  if(!idb?.databases || !(await idb.databases()).some(db=>db.name===name))return []
  signal?.throwIfAborted()
  const db=await new Promise((resolve,reject)=>{
    const open=idb.open(name)
    open.onupgradeneeded=()=>open.transaction.abort()
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>resolve(open.result)
  })
  try{
    signal?.throwIfAborted()
    if(!db.objectStoreNames.contains(table))return []
    const tx=db.transaction(table,'readonly')
    const abort=()=>{try{tx.abort()}catch{}}
    signal?.addEventListener('abort',abort,{once:true})
    try{
      return await new Promise((resolve,reject)=>{
        const requests=read(tx.objectStore(table))
        tx.oncomplete=()=>resolve(Array.isArray(requests)?requests.map(r=>r.result):requests.result)
        tx.onabort=()=>reject(tx.error||Error('读取已取消'))
      })
    }finally{signal?.removeEventListener('abort',abort)}
  }finally{db.close()}
}
export async function localPlaylists(signal){
  const lists=await readStore('FoliaPlaylistsDB','playlists',s=>s.getAll(),signal)
  return lists.filter(p=>p&&typeof p.id==='string'&&p.name).sort((a,b)=>(a.rank??0)-(b.rank??0))
}

async function localTracks(id,signal){
  const entries=await readStore('FoliaPlaylistsDB','entries',store=>
    store.index('[playlistId+pos]').getAll(IDBKeyRange.bound([id,-Infinity],[id,Infinity])),signal)
  const ids=entries.map(e=>e?.localSongId||e?.song?.localRef?.songId).filter(Boolean)
  const byId=new Map()
  // Read only selected playlist members, in bounded batches. Never keep audio blobs or paths.
  for(let i=0;i<ids.length;i+=64){
    const records=await readStore('KineticPlayerDB','local_music',s=>ids.slice(i,i+64).map(k=>s.get(k)),signal)
    for(const rec of records){
      if(!rec)continue
      const embedded=/^sha256:[a-f0-9]{64}$/.test(rec.localCoverAssetId)
        ? 'folia-cover://asset/'+encodeURIComponent(rec.localCoverAssetId)+'?size=512' : ''
      const online=rec.titleOrigin!=='import' && rec.onlineMetadata
      const artists=online?.artists||rec.importedMetadata?.artistNames?.map(name=>({id:0,name}))
      const coverUrl=(rec.useOnlineCover && safeCover(rec.onlineMetadata?.coverUrl)) || embedded
      byId.set(rec.id,{name:rec.title,artists,durationMs:rec.duration,
        album:{name:online?.album?.name||rec.importedMetadata?.albumName,coverUrl}})
    }
  }
  return entries.filter(e=>e && (e.song || e.localSongId)).map(e=>{
    const song=e.song||{}, localId=e.localSongId||song?.localRef?.songId
    if(!localId)return song
    const localRef=song.localRef?.songId?song.localRef:{...song.localRef,songId:localId}
    const current=byId.get(localId)
    if(!current)return {...song,localRef,missingLocal:true}
    return {...song,localRef,name:current.name||song.name,artists:current.artists||song.artists,
      album:{...song.album,name:current.album.name||song.album?.name,coverUrl:current.album.coverUrl},
      durationMs:current.durationMs??song.durationMs,coverUrl:current.album.coverUrl}
  })
}

function songSource(raw){
  const ref=raw?.sourceRef
  return (ref?.kind==='online'?ref.providerId:ref?.kind) || raw?.providerId ||
    (raw?.localRef?.songId?'local':null)
}
export function libraryItem(raw,index){
  const source=songSource(raw)
  if(!source || raw?.id==null || !raw.name)throw Error('此版本的曲目结构暂不兼容')
  return {index,raw,song:{source,id:String(raw.id),title:raw.name,
    artist:(Array.isArray(raw.artists)?raw.artists:[]).map(a=>a?.name).filter(Boolean).join(' / '),album:raw.album?.name||''}}
}

function active(f){
  try{
    const account=f.account?.getState?.()
    if(account?.status!=='signed-in')return null
    const api=f.internals?.omni
    const provider=account.providerId||api?.getActiveProviderSummary?.()?.id
    if(!provider||!api)return null
    return {api,provider,account:account.accountKey}
  }catch{return null}
}

export async function sources(f,signal){
  signal.throwIfAborted()
  const session=active(f)
  const list=[]
  if(session){
    const {api,provider}=session
    if(api.getDailySongs)list.push({kind:'daily',name:'每日推荐',session})
    if(api.refreshProviderPlaylists && api.getCollectionTracks){
      try{
        const found=await api.refreshProviderPlaylists(provider)
        for(const c of Array.isArray(found)?found:[]){
          if(c?.type==='playlist' && c.providerId===provider && c.name)list.push({kind:'user',name:c.name,collection:c,session})
        }
      }catch{/* A provider without a library must not hide local playlists. */}
    }
  }
  signal.throwIfAborted()
  if(session && !sameSession(f,session))return []
  return list
}
function sameSession(f,session){
  const next=active(f)
  return next?.provider===session.provider && next.account===session.account
}
export async function readLibrary(f,source,signal){
  const {session,kind,name}=source
  const check=()=>{
    signal.throwIfAborted()
    if(session&&!sameSession(f,session))throw Error('当前音源或账号已切换，请重新选择')
  }
  check()
  let songs=[]
  if(kind==='local')songs=await localTracks(source.id,signal)
  else if(kind==='daily')songs=await session.api.getDailySongs()
  else {
    let offset=0
    for(;;){
      const page=await session.api.getCollectionTracks(source.collection,{limit:100,offset})
      check()
      const pageItems=Array.isArray(page?.items)?page.items:null
      if(!pageItems)throw Error('音源分页不完整，请在 Folia 中打开这张歌单')
      songs.push(...pageItems)
      if(!page.hasMore)break
      if(!pageItems.length||!Number.isSafeInteger(page.nextOffset)||page.nextOffset<=offset||songs.length>=50000)
        throw Error('音源分页不完整，请在 Folia 中打开这张歌单')
      offset=page.nextOffset
    }
  }
  check()
  if(!Array.isArray(songs)||!songs.length)throw Error('暂无可用曲目，请检查歌单、登录或音源')
  const items=songs.map(libraryItem)
  const positions=new Map()
  for(const {song,raw,index} of items){
    if(!positions.has(key(song)))positions.set(key(song),index)
    if(raw.localRef?.songId)positions.set('file:'+raw.localRef.songId,index)
  }
  return {kind:'library',name,source,items,positions}
}

function checkQueue(f,version){
  const head=f.playback.getQueue({limit:1})
  if(head.kind!=='queue'||!head.version||head.version!==version)throw Error('队列已变化或正在特殊播放，请重试')
  return head
}
function sameSong(raw,item){
  if(!raw)return false
  return item.raw.localRef?.songId
    ? raw.localRef?.songId===item.raw.localRef.songId
    : songSource(raw)===item.song.source && raw.id!=null && String(raw.id)===item.song.id
}
async function resolveOnline(f,items,signal){
  if(!f.omni?.resolveSongs)return null
  const songs=[]
  for(let i=0;i<items.length;i+=50){
    signal.throwIfAborted()
    const batch=items.slice(i,i+50)
    const answers=await f.omni.resolveSongs(batch.map(({song:{source,id}})=>({source,id})),{signal})
    signal.throwIfAborted()
    if(!Array.isArray(answers))return null
    for(let j=0;j<batch.length;j++){
      const a=answers[j]
      if(a?.status!=='found'||!a.song?.ref||key(a.song)!==key(batch[j].song))return null
      songs.push(a.song)
    }
  }
  return songs
}

export async function playLibraryItem(f,snapshot,item,signal){
  signal.throwIfAborted()
  const pb=f.playback, head=pb.getQueue({limit:1})
  if(head.kind!=='queue'||!head.version||item.raw.missingLocal)return false
  if(snapshot.source.session&&!sameSession(f,snapshot.source.session))return false
  let raw
  try {raw=f.internals?.stores?.playback?.getState?.()}catch{}
  const queue=raw?.playQueue
  const index=queue?.findIndex(s=>sameSong(s,item))??-1
  if(index>=0){
    const page=pb.getQueue({offset:index,limit:1})
    const entry=page.items[0]
    return page.version===head.version && entry?.index===index && entry.song.ref ? pb.playQueueItem(index,entry.song.ref) : false
  }
  if(item.song.source!=='local' && item.song.source!=='navidrome'){
    const provider=f.omni?.listProviders?.().find(p=>p.providerId===item.song.source)
    if(provider?.configured===false)return false
    if(provider?.supports?.resolve!==false){
      const songs=await resolveOnline(f,[item],signal)
      if(!songs || (snapshot.source.session&&!sameSession(f,snapshot.source.session)))return false
      checkQueue(f,head.version)
      return pb.playSong(songs[0])
    }
  }
  // Local entries and providers without resolution have no public song ref. Append just this song, then ask the
  // public queue for its ref. Never write a database, drop tracks or leave FM.
  if(!queue||!raw.replacePlayQueue||raw.transitionDisplay||raw.isFmMode||
     f.internals.stores.playback.getState().playQueue!==queue)return false
  signal.throwIfAborted()
  checkQueue(f,head.version)
  const appended=queue.concat(item.raw)
  raw.replacePlayQueue(appended,false)
  let ok=false
  try{
    const page=pb.getQueue({offset:queue.length,limit:1})
    if(page.kind==='queue' && page.items[0]?.song.ref && page.length===appended.length &&
       f.internals.stores.playback.getState().playQueue===appended)
      ok=await playItem(f,page,{...item,index:queue.length})
    return ok
  }finally{
    let state
    try{state=f.internals?.stores?.playback?.getState?.()}catch{}
    if(!ok && state?.playQueue===appended && !state.transitionDisplay && pb.getQueue({limit:1}).kind==='queue')
      state.replacePlayQueue(queue,false)
  }
}

// Full replacement is opt-in and only goes through the host's atomic, undoable API.
export async function replaceLibrary(f,snapshot,version,signal){
  signal.throwIfAborted()
  if(!f.playback.replaceQueue||!snapshot.items.length||snapshot.items.length>5000)throw Error('该歌单不支持整单替换，请单曲点播')
  checkQueue(f,version)
  const session=snapshot.source.session
  if(session&&!sameSession(f,session))throw Error('账号已切换，请重新打开歌单')
  const local=snapshot.items.some(i=>i.song.source==='local'||i.song.source==='navidrome')
  let songs
  if(local){
    const current=f.internals?.stores?.playback?.getState?.()?.playQueue||[]
    const byKey=new Map(current.map((s,i)=>[s?.localRef?.songId?'file:'+s.localRef.songId:
      key({source:songSource(s),id:String(s?.id)}),i]))
    songs=[]
    for(const item of snapshot.items){
      const index=byKey.get(item.raw.localRef?.songId?'file:'+item.raw.localRef.songId:key(item.song))
      if(index==null||item.raw.missingLocal)throw Error('本地或混合歌单缺少队列引用，请单曲点播或在 Folia 中整单播放')
      const page=f.playback.getQueue({offset:index,limit:1})
      if(page.version!==version||page.items[0]?.index!==index||!page.items[0]?.song.ref)throw Error('队列已变化，请重试')
      songs.push(page.items[0].song)
    }
  }else songs=await resolveOnline(f,snapshot.items,signal)
  signal.throwIfAborted()
  if(!songs || (session&&!sameSession(f,session)))throw Error('无法完整解析歌单，请单曲点播')
  checkQueue(f,version)
  const result=await f.playback.replaceQueue(songs,{expectedVersion:version})
  if(result?.status!=='replaced')throw Error('Folia 拒绝了本次替换，原队列保持不变')
}
