import test from 'node:test'
import assert from 'node:assert/strict'
import {readQueue,collections,playItem,trackOf,key} from '../src/queue.mjs'

function source(length){
  let revision=0, issued=0
  const calls=[]
  const pb={
    getQueue({offset,limit}){
      assert.ok(limit<=500)
      return {length,currentIndex:-1,kind:'queue',version:String(revision),
        items:Array.from({length:Math.min(length-offset,limit)},(_,i)=>{
          const index=offset+i
          return {index,song:{id:String(index),title:'Track '+index,source:'local',ref:String(++issued)}}
        })}
    },
    playQueueItem(index,ref){calls.push(index);return Number(ref)===issued}
  }
  return {pb,calls,change:()=>revision++}
}
test('空队列不伪造歌曲',()=>{
  assert.equal(collections(readQueue(source(0).pb,{}).items)[0].tracks.length,0)
})
test('跨 500 首分页及 5000 个引用之后重新获取最新引用',async()=>{
  const {pb,calls}=source(6037)
  const list=readQueue(pb,{})
  assert.equal(list.items.length,6037)
  for(const i of [0,499,500,6012,6036])assert.equal(await playItem({playback:pb},list,list.items[i]),true)
  assert.deepEqual(calls,[0,499,500,6012,6036])
})
test('遇到队列版本改变或外部 Stage 时拒绝点播',async()=>{
  const {pb,change,calls}=source(3)
  const list=readQueue(pb,{})
  assert.equal(await playItem({playback:pb},{...list,kind:'stage'},list.items[0]),false)
  change()
  assert.equal(await playItem({playback:pb},list,list.items[0]),false)
  assert.equal(calls.length,0)
})
test('分页期间改变队列时放弃混合快照',()=>{
  const {pb,change}=source(510)
  const page=pb.getQueue
  pb.getQueue=o=>{if(o.offset)change();return page(o)}
  assert.throws(()=>readQueue(pb,{}),/队列正在变化/)
})
test('通过公开 omni.describeSong 优先读取在线封面，本地歌曲自动兜底读取队列封面并过滤脚本协议',()=>{
  const table={
    '0':{durationMs:2400,coverUrl:'https://example.org/0'},
    '1':{durationMs:1800,coverUrl:'javascript:bad()'},
    '2':null,
  }
  const omni={
    describeSong(song){
      if(song.id==='2') throw new Error('unavailable')
      return table[song.id]??null
    }
  }
  const raw={
    playQueue:[
      {id:0,durationMs:9999,coverUrl:'https://ignored-when-public-exists.test/0'},
      {id:1,coverUrl:'https://fallback-for-bad-public.test/1'},
      {id:2,durationMs:3200,album:{coverUrl:'folia-local://cover/2'}},
    ]
  }
  const tracks=readQueue(source(3).pb,omni,raw).items.map(trackOf)
  assert.equal(tracks[0].duration,2.4)
  assert.equal(tracks[1].duration,1.8)
  assert.equal(tracks[2].duration,3.2)
  assert.deepEqual(tracks.map(t=>t.coverUrl),['https://example.org/0','','folia-local://cover/2'])
})
test('数值与字符串曲目 ID 在 key() 与 readQueue() 中一致匹配，不丢失兜底元数据',()=>{
  assert.equal(key({source:'netease',id:10086}),key({source:'netease',id:'10086'}))
  assert.equal(key({source:'local',id:null,title:'T',artist:'A'}),key({source:'local',title:'T',artist:'A'}))
  const pb={
    getQueue:()=>({
      length:1,currentIndex:0,kind:'queue',version:'1',
      items:[{index:0,song:{id:10086,title:'Numeric Song',source:'netease',ref:'r1'}}],
    }),
  }
  const raw={playQueue:[{id:'10086',durationMs:185000,coverUrl:'https://example.org/num.jpg'}]}
  const [track]=readQueue(pb,{},raw).items.map(trackOf)
  assert.equal(track.duration,185)
  assert.equal(track.coverUrl,'https://example.org/num.jpg')
})
test('每首歌来自不同专辑时按队列均匀分排，绝不出现一排一首歌，且保持原队列下标顺序',()=>{
  for(const n of [1,5,12,13,21,50,125]){
    const items=Array.from({length:n},(_,i)=>({
      index:i,
      song:{id:String(i),title:'Song '+i,artist:'A',album:'UniqueAlbum-'+i,source:'netease',ref:'r'+i},
      raw:null,
    }))
    const lanes=collections(items)
    const flat=lanes.flatMap(l=>l.tracks)
    assert.deepEqual(flat.map(t=>t.item.index),items.map(x=>x.index),'所有歌曲不重不漏且保序')
    if(n>1){
      for(const l of lanes) assert.ok(l.tracks.length>=4 || n<4,`队列 ${n} 首时单排不应过短，实际 ${l.tracks.length}`)
      const sizes=lanes.map(l=>l.tracks.length)
      assert.ok(Math.max(...sizes)-Math.min(...sizes)<=1,'各排歌曲数量差不超过 1，尾排不落单')
    }
  }
})
