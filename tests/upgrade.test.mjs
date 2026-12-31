import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {motionResource,probeAudioSignals} from '../src/queue.mjs'
import {ArchiveVault} from '../src/personalize.mjs'
import {TerminalSound} from '../src/terminal-sound.mjs'
import {libraryItem,sources,readLibrary,playLibraryItem,replaceLibrary} from '../src/library.mjs'

const signal=()=>new AbortController().signal
const online=id=>({id,name:'Song '+id,sourceRef:{kind:'online',providerId:'lab',mediaId:id}})
const local={id:'one',name:'Local',sourceRef:{kind:'local',mediaId:'one'},localRef:{songId:'one'}}
const view=(...songs)=>({source:{kind:'local'},items:songs.map(libraryItem)})
function host(){
  const store={playQueue:[online(1)],replacePlayQueue(q){this.playQueue=q}}
  const calls=[],account={providerId:'lab',status:'signed-in',accountKey:'a'}
  const api={
    getDailySongs:async()=>[online(3)],
    refreshProviderPlaylists:async()=>['lab','other'].map(providerId=>({type:'playlist',providerId,name:'Test'})),
    getCollectionTracks:async(c,{offset})=>({items:[online(10+offset)],nextOffset:offset+1,hasMore:offset===0})
  }
  const pb={
    version:'v1',kind:'queue',
    getQueue({offset=0}){
      const raw=store.playQueue[offset]
      const items=raw?.sourceRef?[{index:offset,song:{...libraryItem(raw,offset).song,ref:'r'+offset}}]:[]
      return {version:this.version,kind:this.kind,items,length:store.playQueue.length}
    },
    playQueueItem:async(...args)=>{calls.push(args);return true},
    playSong:async s=>{calls.push([s]);return true},
    replaceQueue:async(...args)=>{calls.push(args);return {status:'replaced'}}
  }
  const omni={resolveSongs:async keys=>keys.map(k=>({status:'found',song:{...k,ref:'s'+k.id}}))}
  const f={playback:pb,account:{getState:()=>account},omni,internals:{omni:api,stores:{playback:{getState:()=>store}}}}
  return {f,store,api,pb,calls,account,omni}
}

test('仅接受同目录宿主已加载的本地分析器，公开频谱异常时允许回退',async()=>{
  const home='file:///F:/App/dist/',href=home+'index.html#/home',base=home+'assets/'
  const urls=['motionSignals-ab1_.js?x','motionSignals-test.js#x','sub/motionSignals-abc.js',
    '../motionSignals-1.js','motionSignals-.js','motionSignals-123.json'].map(s=>({name:base+s}))
  urls.push({name:'https://site/assets/motionSignals-x.js'})
  assert.equal(motionResource(href,urls),undefined)
  const name=base+'motionSignals-new_a-23.js'
  assert.equal(motionResource(href,[...urls,{name}]),name)
  assert.equal(motionResource('https://site/index.html',urls),undefined)
  const bands={bass:.4,mid:.3,treble:.2}
  const read=await probeAudioSignals({audio:{getSpectrum(){throw Error()},getBands:()=>bands}})
  assert.equal(read.spectrum(),null)
  assert.equal(read.bands(),bands)
  assert.deepEqual(await probeAudioSignals({get audio(){throw Error()}}),{})
})

test('玻璃与音效偏好可落盘，异常输入不会拉满音量',async()=>{
  const data={},vault=new ArchiveVault({get:k=>data[k],set:(k,v)=>data[k]=v})
  vault.savePrefs({sound:true,soundVolume:.47,glass:'crystal'})
  vault.dispose()
  const p={}
  await vault.load(p)
  assert.deepEqual([p.sound,p.soundVolume,p.glass],[true,.47,'crystal'])
  data.prefs={sound:'on',soundVolume:NaN,glass:'bogus'}
  await vault.load(p)
  assert.deepEqual([p.sound,p.soundVolume,p.glass],[false,.35,'classic'])
  data.prefs.soundVolume=-1
  await vault.load(p)
  assert.equal(p.soundVolume,0)
})

test('交互声服从总音量、静音、减弱动效、暂停与关闭',()=>{
  const prefs={sound:true,soundVolume:.5},v={volume:.6,muted:false}
  const sound=new TerminalSound(prefs,{getVolume:()=>v},false)
  assert.equal(sound.level(),.3)
  let closed=false
  sound.audioContext={close:async()=>{closed=true}}
  sound.sync({...v,muted:true})
  assert.ok(closed)
  assert.equal(sound.audioContext,null)
  for(const property of ['paused','reduced']){
    sound[property]=true
    assert.equal(sound.level(),0)
    sound[property]=false
  }
  prefs.sound=false
  assert.equal(sound.level(),0)
})

test('账号歌单按音源过滤、连续分页，未登录或缺少兼容接口时退回',async()=>{
  const {f,account}=host()
  const list=await sources(f,signal())
  assert.deepEqual(list.map(s=>s.kind),['daily','user'])
  assert.equal((await readLibrary(f,list[0],signal())).items[0].song.id,'3')
  const result=await readLibrary(f,list[1],signal())
  assert.deepEqual(result.items.map(t=>t.song.id),['10','11'])
  account.status='signed-out'
  assert.deepEqual(await sources(f,signal()),[])
  account.status='signed-in'
  delete f.internals
  assert.deepEqual(await sources(f,signal()),[])
})

test('换账号、取消读取或分页不前进时拒绝残缺的歌单',async()=>{
  const {f,api,account}=host(),ctrl=new AbortController()
  const [,list]=await sources(f,ctrl.signal)
  api.getCollectionTracks=async()=>({items:[online(1)],hasMore:true,nextOffset:0})
  await assert.rejects(readLibrary(f,list,ctrl.signal),/分页/)
  api.getCollectionTracks=async()=>{account.accountKey='b';return {items:[online(2)]}}
  await assert.rejects(readLibrary(f,list,ctrl.signal),/账号/)
  ctrl.abort()
  await assert.rejects(readLibrary(f,list,ctrl.signal),{name:'AbortError'})
})

test('只用匹配队列位置的宿主 ref 点播，不追加重复本地歌曲',async()=>{
  const {f,calls,store}=host()
  store.playQueue=[{id:1},{...local,id:-781}]
  const v=view(local)
  assert.ok(await playLibraryItem(f,v,v.items[0],signal()))
  assert.deepEqual(calls,[[1,'r1']])
  assert.equal(store.playQueue.length,2)
})

test('本地追加点播失败只回滚自己的追加，保留并发改动',async()=>{
  for(const race of [false,true]){
    const {f,pb,store}=host(),original=store.playQueue,v=view(local),concurrent=[online(9)]
    pb.playQueueItem=async(i,ref)=>{
      assert.deepEqual([i,ref],[1,'r1'])
      if(race)store.playQueue=concurrent
      return false
    }
    assert.equal(await playLibraryItem(f,v,v.items[0],signal()),false)
    assert.equal(store.playQueue,race?concurrent:original)
  }
})

test('特殊播放、失效的在线引用和缺失本地文件均不得改动队列',async()=>{
  const {f,pb,omni,calls,store}=host(),original=store.playQueue
  for(const kind of ['stage','fm','queue']){
    pb.kind=kind
    omni.resolveSongs=async()=>[{status:'not-found'}]
    const v=view(online(2),{...local,missingLocal:true})
    for(const item of v.items)assert.equal(await playLibraryItem(f,v,item,signal()),false)
    await assert.rejects(replaceLibrary(f,v,'v1',signal()))
  }
  assert.deepEqual(calls,[])
  assert.equal(store.playQueue,original)
})

test('整单只调用一次公开替换，51 首按 50 + 1 分批解析并保留顺序',async()=>{
  const {f,omni,calls}=host(),sizes=[],resolve=omni.resolveSongs
  omni.resolveSongs=async keys=>{sizes.push(keys.length);return resolve(keys)}
  const v=view(...Array.from({length:51},(_,i)=>online(i)))
  await replaceLibrary(f,v,'v1',signal())
  assert.deepEqual(sizes,[50,1])
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0][1],{expectedVersion:'v1'})
  assert.deepEqual(calls[0][0].map(s=>s.ref),v.items.map(i=>'s'+i.song.id))
})

test('缺 ref、错源、结果残缺、队列过期、取消、超限均不替换',async()=>{
  for(const mode of ['empty','partial','wrong','missing','version','cancel','oversize']){
    const {f,omni,pb,calls}=host(),ctrl=new AbortController(),resolve=omni.resolveSongs
    omni.resolveSongs=async keys=>{
      const answers=await resolve(keys)
      if(mode==='partial')answers.pop()
      if(mode==='wrong')answers[0].song.source='other'
      if(mode==='missing')delete answers[1].song.ref
      if(mode==='version')pb.version='v2'
      if(mode==='cancel')ctrl.abort()
      return answers
    }
    const v=view(online(2),online(3))
    if(mode==='empty')v.items=[]
    if(mode==='oversize')v.items.length=5001
    await assert.rejects(replaceLibrary(f,v,'v1',ctrl.signal))
    assert.deepEqual(calls,[])
  }
})

import vm from 'node:vm'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url)
const THREE=require('three')
function sceneModule(name){
  const built=require('esbuild').buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/'+name+'.ts',import.meta.url))],
    bundle:true,write:false,platform:'node',format:'cjs',external:['three'],loader:{'.glb':'empty'}
  })
  const mod={exports:{}}
  vm.runInNewContext(built.outputFiles[0].text,{module:mod,exports:mod.exports,require})
  return mod.exports
}

test('档案墙分频保留短脉冲，持续音自然回落，停止时不冻结',()=>{
  const {ShelfSpectrum,rhythmFalloff}=sceneModule('archive-play-motion')
  for(const [key,bin] of [['low',2],['mid',16],['high',42]]){
    const spectrum=new ShelfSpectrum(), samples=new Float32Array(128)
    samples[bin]=samples[bin+64]=.85
    spectrum.ingest(samples,1)
    const first={...spectrum.update(1/60,1,true)}
    assert.ok(first[key]>.16)
    for(const other of ['low','mid','high'])if(other!==key)assert.equal(first[other],0)
    for(let i=1;i<=90;i++){
      spectrum.ingest(samples,1+i/60)
      spectrum.update(1/60,1+i/60,true)
    }
    assert.ok(spectrum.bands[key]>0&&spectrum.bands[key]<first[key])
    samples[bin+1]=samples[bin+65]=.85
    samples[bin]=samples[bin+64]=0
    const bed=spectrum.bands[key]
    spectrum.ingest(samples,2.52)
    spectrum.ingest(new Float32Array(128),2.53)
    assert.ok(spectrum.update(1/60,2.53,true)[key]>bed)
    for(let i=1;i<=60;i++)spectrum.update(1/60,2.53+i/60,false)
    assert.ok(spectrum.bands[key]<.001)
  }
  assert.equal(rhythmFalloff(0,0,.1),1)
  assert.ok(rhythmFalloff(12,3,.1)<rhythmFalloff(12,3,.76))
  assert.equal(rhythmFalloff(12,3,1),1)
})

test('切歌横移可从当前姿态重启，入场与归档没有位置残留',()=>{
  const {profileChange}=sceneModule('profile')
  const pose=profileChange(.94,.14)
  const again=profileChange(0,.14,pose.pane,pose.badge,pose.index)
  for(const key of ['pane','badge','index'])assert.equal(again[key],pose[key])
  assert.equal(profileChange(.3,.14).incoming,false)
  assert.equal(profileChange(.32,.14).incoming,true)
  const done=profileChange(1.3,.14)
  assert.equal(done.done,true)
  assert.deepEqual([done.pane,done.badge,done.index],[0,0,1])
})

test('场景跟随、微文和律动设置分别保存，旧配置保留默认项',async()=>{
  const data={}
  const vault=new ArchiveVault({get:key=>data[key],set:(key,value)=>{data[key]=value}})
  vault.savePrefs({loopLabels:true,detailTilt:false,coreFollow:false,ringIdle:false,loopRhythm:true,
    rhythmStrength:240,idleAmount:-1,rhythmRange:NaN,loopFollow:true,detailNotes:true})
  vault.dispose()
  const prefs={}
  await vault.load(prefs)
  for(const name of ['loopLabels','loopFollow','detailNotes','loopRhythm'])assert.equal(prefs[name],true)
  for(const name of ['detailTilt','coreFollow','ringIdle'])assert.equal(prefs[name],false)
  assert.deepEqual([prefs.rhythmStrength,prefs.idleAmount,prefs.rhythmRange],[200,0,76])
  data.prefs={dark:true}
  const legacy={coreFollow:true}
  await vault.load(legacy)
  assert.deepEqual(legacy,{dark:true,coreFollow:true})
})

test('切页临时缩放不缩小绘图缓冲，正常放大仍服从设备与像素上限',()=>{
  const {renderDimensions,qualityPresets}=sceneModule('render-quality')
  const dimensions=(scale,dpr=1,budget)=>renderDimensions(qualityPresets.high,1920,987,scale,dpr,16384,budget)
  for(const scale of [0,1e-8,.5,NaN,Infinity,1]){
    const {ratio,width,height}=dimensions(scale)
    assert.deepEqual([ratio,width,height],[1,1920,987])
  }
  assert.equal(dimensions(1.25).ratio,1.25)
  assert.equal(dimensions(0,1.25).ratio,1.25)
  const capped=dimensions(2,3,921600)
  assert.ok(capped.limited&&capped.width*capped.height<=921600&&capped.ratio>0)
})

test('滚轮首格保留动画，连续、多格滚动暂缓重绘，间隔后重新单步',()=>{
  const {ArchiveScene}=sceneModule('scene')
  const scene=Object.assign(Object.create(ArchiveScene.prototype),{wheelUntil:0})
  scene.noteWheel(400,1)
  assert.equal(scene.isGliding,false)
  scene.noteWheel(526,1)
  assert.equal(scene.isGliding,true)
  scene.noteWheel(655,1)
  assert.equal(scene.isGliding,true)
  scene.noteWheel(1000,1)
  assert.equal(scene.isGliding,false)
  scene.noteWheel(1400,3)
  assert.equal(scene.isGliding,true)
  scene.noteWheel(1700,1)
  scene.dragTrack={lane:1,row:3}
  assert.equal(scene.isGliding,true)
})

test('返回档案墙时先放平旧卡，清理归位副本且重复准备不重复释放',()=>{
  const {ArchiveScene}=sceneModule('scene')
  const removed=[],disposed=[]
  const scene=Object.assign(Object.create(ArchiveScene.prototype),{
    lift:{value:2,velocity:1},outgoing:[{group:1},{group:2}],
    scene:{remove:g=>removed.push(g)},appearance:{dispose:g=>disposed.push(g)}
  })
  scene.prepareArrival()
  scene.prepareArrival()
  assert.deepEqual(scene.lift,{value:0,velocity:0})
  assert.deepEqual(scene.outgoing,[])
  assert.deepEqual(removed,[1,2])
  assert.deepEqual(disposed,[1,2])
})

test('解除挂起时仅查看器被打断的封面需要立即续载',()=>{
  const {ArchiveScene}=sceneModule('scene')
  let loads=0
  const scene=Object.assign(Object.create(ArchiveScene.prototype),{
    mediaArchive:{coverUrl:'mock:album'}, loadMediaCover(){loads++;return Promise.resolve()},
    cancelPointer(){},clearReturnCheck(){},checkAfterReturn(){}
  })
  const cycle=()=>{scene.setPaused(true);scene.setPaused(false)}
  cycle()
  assert.equal(scene.frontDecalsDirty,true)
  assert.equal(loads,0)
  scene.assemblyUpgrade=()=>{}
  cycle()
  assert.equal(loads,1)
  scene.lastCoverImage={}
  cycle()
  assert.equal(loads,1)
})

test('切回只在两次全黑后重建，单帧黑、暂停和 GPU 等待超时均释放探测资源',()=>{
  const {ArchiveScene}=sceneModule('scene')
  let dark=true,waiting=false,recoveries=0,reads=0,queries=0
  const gl={
    drawingBufferWidth:1920,drawingBufferHeight:987,isContextLost:()=>false,
    createQuery(){queries++;return {}},deleteQuery(){queries--},
    QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,
    getQueryParameter(query,param){
      if(param===this.QUERY_RESULT_AVAILABLE)return !waiting
      assert.equal(param,this.QUERY_RESULT)
      assert.equal(waiting,false)
      return reads<=2 ? !dark : Number(!dark)
    }
  }
  const scene=Object.assign(Object.create(ArchiveScene.prototype),{
    returnSampler:{width:1920,draw(){reads++}},
    renderer:{getContext:()=>gl},renderState:{invalidate(){}},resize(){},invalidate(){},
    cancelPointer(){},abortCover(){},onBlankReturn(){recoveries++}
  })
  const draw=()=>{if(scene.returnChecks)scene.checkReturnFrame()}
  scene.checkAfterReturn()
  draw();draw()
  assert.equal(recoveries,0)
  dark=false
  draw();draw();draw()
  assert.deepEqual([recoveries,reads,queries],[0,2,0])
  dark=true
  scene.checkAfterReturn()
  draw();draw();draw();draw();draw()
  assert.deepEqual([recoveries,reads,queries],[1,4,0])
  scene.checkAfterReturn()
  draw();scene.setPaused(true)
  assert.equal(queries,0)
  waiting=true
  scene.setPaused(false)
  for(let n=0;n<40;n++)draw()
  assert.deepEqual([recoveries,reads,queries,scene.returnChecks],[1,6,0,0])
})

test('四套玻璃参数同时作用于阵列和聚焦材质，反复切换无累计偏移',()=>{
  const {CardAppearance}=sceneModule('appearance')
  const a=new CardAppearance(),high=new THREE.MeshPhysicalMaterial(),low=high.clone()
  a.register('Frosted_Polymer',high,low)
  const signatures=new Set()
  for(const style of ['classic','frost','crystal','clear','classic']){
    a.setGlass(style,true,false)
    const signature=[low.transmission,low.roughness,high.ior,high.clearcoat].join(',')
    a.setGlass(style,true,false)
    assert.equal([low.transmission,low.roughness,high.ior,high.clearcoat].join(','),signature)
    signatures.add(signature)
  }
  assert.equal(signatures.size,4)
  assert.equal(high.ior,1.46)
  a.disposeSources()
})

test('低频推动主轮，中频推动内圈，高频点亮副轮，减弱动效停止转动',()=>{
  const {CassetteMechanism}=sceneModule('cassette-mechanism')
  function run(low,mid,high,reduced=false){
    const m=new CassetteMechanism()
    m.update(.05,{bands:{low,mid,high,activity:1},energy:0,active:true,playing:true,reduced,clarity:1,dark:0})
    return m
  }
  const base=run(0,0,0),bass=run(1,0,0),mid=run(0,1,0),high=run(0,0,1)
  assert.ok(bass.drive.rotation.z<base.drive.rotation.z)
  assert.equal(bass.idler.rotation.z,-2*bass.drive.rotation.z)
  assert.ok(mid.track.rotation.z>base.track.rotation.z)
  assert.ok(high.matPinion.emissiveIntensity>high.matAccent.emissiveIntensity)
  assert.equal(run(1,1,1,true).drive.rotation.z,0)
  const copy=new CassetteMechanism()
  copy.syncDrive(bass)
  for(const key of ['phase','scanPhase','speed','impact','bassFloor','shimmer'])assert.equal(copy[key],bass[key])
})

test('双环空腔贯通，连带边界成对，透镜可以与转子独立拆分',()=>{
  const {CassetteMechanism}=sceneModule('cassette-mechanism')
  const m=new CassetteMechanism()
  assert.equal(m.lenses.parent,m.root)
  assert.equal(m.lenses.userData.assemblyPart,'optical-lenses')
  let rings=0
  m.root.traverse(node=>{
    if(node.geometry?.type!=='LatheGeometry')return
    rings++
    const v=node.geometry.attributes.position
    const bearing=node.parent===m.drive||node.parent===m.idler?node.parent.parent:node.parent
    const bore=(bearing.position.x<0?203:73)*.0025
    for(let i=0;i<v.count;i++)assert.ok(Math.hypot(v.getX(i),v.getY(i))>=bore-1e-6)
  })
  assert.ok(rings>=15)
  const film=m.lenses.children.find(o=>o.material===m.film)
  const edges=m.lenses.children.filter(o=>o.geometry?.type==='TubeGeometry')
  assert.equal(edges.length,2)
  const {position,uv}=film.geometry.attributes
  for(let i=0;i<position.count;i+=4){
    assert.equal(uv.getY(i),0)
    assert.equal(uv.getY(i+1),1)
    for(const j of [0,1]){
      assert.ok(Math.abs(position.getZ(i+j)-position.getZ(i+3-j)-.008)<1e-6)
      const edge=edges[j].geometry.parameters.path.getPointAt(uv.getX(i))
      assert.ok(edge.distanceTo(new THREE.Vector3().fromBufferAttribute(position,i+j))<1e-5)
    }
  }
})

test('∞ 阵列首尾连续，交点错层，退出查看器释放实例缓冲和材质',()=>{
  const {OpticalStudy}=sceneModule('optical-study')
  const scene=new THREE.Scene(),study=new OpticalStudy(scene)
  const camera=new THREE.PerspectiveCamera(),target=new THREE.Vector3()
  study.select('infinity',camera,target,false)
  const leaves=scene.children.find(o=>o.isInstancedMesh)
  assert.equal(leaves.count,142)
  let freed=0
  for(const obj of [leaves,leaves.material,leaves.geometry])obj.addEventListener('dispose',()=>freed++)
  study.select('optics',camera,target,false)
  study.update(3,camera,target,0,false,false)
  assert.equal(leaves.visible,false)
  assert.ok(camera.position.y<0 && scene.rotation.z<0)
  study.interrupt()
  camera.position.set(5,1,4)
  study.update(1,camera,target,0,false,false)
  assert.deepEqual(camera.position.toArray(),[5,1,4])
  study.release();study.release()
  assert.equal(freed,3)
  assert.equal(scene.rotation.z,0)
  assert.ok(scene.children.every(o=>!o.visible))
  study.select('optics',camera,target,true)
  study.update(.01,camera,target,0,true,false)
  const pose=camera.position.clone()
  study.update(.2,camera,target,0,true,false)
  assert.ok(camera.position.equals(pose))
})

test('无限环倒放抽出单张档案，手动轨道不被改写，接管时与墙面镜头对齐',()=>{
  const {OpticalStudy}=sceneModule('optical-study')
  const {spindleShot}=sceneModule('study-passage')
  for(const aspect of [16/9,680/880]){
    const study=new OpticalStudy(new THREE.Scene())
    const orbit=new THREE.PerspectiveCamera(40,aspect),target=new THREE.Vector3()
    study.select('infinity',orbit,target,false)
    study.update(9,orbit,target,0,false)
    orbit.position.set(2,4,14)
    orbit.lookAt(target)
    const original=orbit.quaternion.clone(),pose=spindleShot(.55,aspect)
    const leaves=study.leaves,transform=new THREE.Matrix4()
    for(let i=1;i<=100;i++){
      study.update(.0362,orbit,target,0,false,undefined,1,i/100)
      const camera=study.flight.project(orbit)
      study.flight.extract(leaves,i/100,pose)
      leaves.getMatrixAt(110,transform)
      assert.ok(transform.elements.every(Number.isFinite))
      assert.ok(camera.projectionMatrix.elements.every(Number.isFinite))
      assert.ok(camera.position.toArray().every(Number.isFinite))
    }
    assert.ok(orbit.quaternion.equals(original))
    assert.deepEqual(orbit.position.toArray(),[2,4,14])
    const reveal=leaves.geometry.getAttribute('reveal')
    for(let j=0;j<leaves.count;j++)assert.equal(reveal.getX(j),Number(j===110))
    const camera=study.flight.camera
    camera.updateMatrixWorld()
    const center=new THREE.Vector3().setFromMatrixPosition(transform).project(camera)
    assert.ok(Math.abs(center.x)<1e-5&&Math.abs(center.y+2*pose.aimY/pose.span)<1e-5)
    const height=new THREE.Vector3(0,69.1,0).applyMatrix4(transform).project(camera)
    assert.ok(Math.abs(Math.abs(height.y-center.y)-2*3.7/pose.span)<1e-5)
    study.release()
  }
})

test('六层沿原路收回，运动中不穿过相邻层',()=>{
  const {layerTravel}=sceneModule('motion')
  const depths=[-2,-1,-.2,.6,1.7,2.4]
  for(const d of depths){
    assert.ok(layerTravel(0,d)===0)
    assert.equal(layerTravel(1,d),d)
  }
  for(let i=0;i<=200;i++){
    const p=1-Math.abs(i-100)/100
    const z=depths.map(d=>layerTravel(p,d))
    assert.ok(z.every((x,k)=>!k||x>=z[k-1]))
  }
})

test('双环溶解前后相机同轴，倾角只在完全接管后变化',()=>{
  const {opticalCue,shotEnd}=sceneModule('film-shot')
  for(let i=0;i<shotEnd*200;i++){
    const c=opticalCue(i/200)
    if(c.opacity<1-1e-9)assert.equal(c.independent,0)
    if(c.tilt>0)assert.ok(c.independent>.999999)
  }
  assert.equal(opticalCue(shotEnd).opacity,0)
})

test('渲染中断后机芯、光学夹层与目标缓冲区恢复',()=>{
  const {FilmShot,opticalCue}=sceneModule('film-shot')
  const {CassetteMechanism}=sceneModule('cassette-mechanism')
  const THREE=require('three'),m=new CassetteMechanism(),scene=new THREE.Scene()
  scene.add(m.root)
  const beauty=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,samples:4,resolveDepthBuffer:false})
  const film=new FilmShot(beauty),camera=new THREE.PerspectiveCamera(),prior={}
  const r={domElement:{width:640,height:360},autoClear:false,getRenderTarget:()=>prior,
    setRenderTarget(t){this.current=t},render(){throw Error('interrupted')}}
  camera.position.z=10
  const exposure=()=>[m.body,m.throat,m.roof,m.film].map(v=>v.uniforms.density.value).concat(m.rim.opacity,m.wire.opacity)
  const original=exposure()
  assert.throws(()=>film.draw(r,scene,m,opticalCue(6),4,0,camera,new THREE.Vector3()),/interrupted/)
  assert.equal(m.root.parent,scene)
  assert.equal(m.root.scale.z,1)
  assert.equal(m.root.position.y,0)
  assert.deepEqual(exposure(),original)
  assert.equal(r.current,prior)
  assert.equal(r.autoClear,false)
  film.release()
  assert.equal(film.target.width,1)
  film.dispose()
  beauty.dispose()
})

test('分区镜头先抬升跟拍和扫描，再转正显影，编号先于资料板滑入',()=>{
  const {profileMotion,PROFILE_END}=sceneModule('profile')
  const {decryptionFrame}=sceneModule('decryption')
  const pose=profileMotion
  for(const channel of ['rise','follow','turn','diffuser','badge','dock','axis','index','strip','readout']){
    let previous=0
    for(let i=0;i<=480;i++){
      const v=pose(i*PROFILE_END/480)[channel]
      assert.ok(v>=previous-1e-10 && v<=1.000001,channel)
      previous=v
    }
    assert.ok(Math.abs(previous-1)<1e-10,channel)
    assert.equal(pose(-1)[channel],0)
  }
  assert.ok(pose(.29).rise>pose(.29).follow)
  assert.equal(pose(.92).distance,72)
  assert.ok(pose(2.34).pitch>pose(1.38).pitch)
  assert.equal(pose(1.1).rise,1)
  assert.equal(pose(1.1).follow,1)
  assert.equal(decryptionFrame(pose(1.1).audit).phase,'joining')
  assert.equal(pose(1.38).turn,0)
  assert.equal(decryptionFrame(pose(1.38).audit).phase,'connected')
  assert.equal(decryptionFrame(pose(2.24).audit).phase,'revealing')
  assert.equal(pose(2.41).turn,1)
  assert.equal(pose(2.41).axis,0)
  assert.equal(pose(2.8).dock,0)
  assert.ok(pose(2.8).badge>0)
  assert.equal(pose(3.2).badge,1)
  assert.equal(pose(3.2).readout,0)
  assert.ok(Math.abs(pose(PROFILE_END).distance-11.8)<1e-9)
})

test('归档和资料板首尾对位，回转时保持离架，下降期间镜头连续跟随',()=>{
  const {profileMotion,filingMotion,PROFILE_END}=sceneModule('profile')
  for(const [p,t] of [[0,PROFILE_END],[1,0]]){
    const actual=filingMotion(p),expected=profileMotion(t)
    for(const key of Object.keys(expected))assert.ok(Math.abs(actual[key]-expected[key])<1e-8,key)
  }
  assert.equal(filingMotion(.2).readout,0)
  assert.equal(filingMotion(.5).rise,1)
  assert.ok(filingMotion(.5).turn<.5)
  assert.ok(filingMotion(.8).follow<filingMotion(.8).rise)
  assert.ok(filingMotion(.99).rise<.0001)
  for(let i=1;i<=240;i++){
    const a=filingMotion((i-1)/240),b=filingMotion(i/240)
    for(const k of ['rise','follow','turn','dock','readout','strip','axis','badge']){
      assert.ok(b[k]<=a[k]+1e-9 && a[k]-b[k]<.05,k)
    }
    if(i>12&&i<231)assert.ok(a.rise+a.dock+a.turn>b.rise+b.dock+b.turn,'抬升、转向和回落之间不空等')
  }
})

test('播放沿当前相机启封，播放结束或取消后可沿原路径闭合',()=>{
  const {profileMotion,playbackPose,PROFILE_END}=sceneModule('profile')
  const {launchTransitionCurves,layerTravel}=sceneModule('motion')
  for(const fromDetail of [false,true]){
    const start=profileMotion(fromDetail?PROFILE_END:0)
    const poses=[]
    for(let i=0;i<=100;i++){
      const pose=playbackPose(start,i/100)
      assert.ok(Object.values(pose).every(Number.isFinite))
      if(i>0){
        assert.ok(Math.abs(pose.follow-poses[i-1].follow)<.04)
        assert.ok(Math.abs(pose.dock-poses[i-1].dock)<.03)
      }
      poses.push(pose)
    }
    for(const k of Object.keys(start))assert.ok(Math.abs(start[k]-poses[0][k])<1e-9,k)
    assert.equal(poses[100].readout,0)
    assert.equal(poses[100].dock,0)
    assert.equal(poses[100].turn,1)
    for(let i=100;i>=0;i--){
      assert.deepEqual(playbackPose(start,i/100),poses[i])
      const {spread}=launchTransitionCurves(i/100,fromDetail)
      if(!i)for(const z of [2.25,1.4,.56,0,-.92,-1.68])assert.ok(Math.abs(layerTravel(spread,z))<1e-9)
    }
  }
})

test('逆向归位时分区卡带收起，重复进入保持同一组实例',()=>{
  const {profileStrip,profileMotion,PROFILE_END}=sceneModule('profile')
  const {strip,update}=profileStrip(),eye=new THREE.PerspectiveCamera(25,16/9,.1,160)
  const buffer=strip.instanceMatrix
  assert.equal(strip.visible,false)
  for(const t of [PROFILE_END,2.95,2,0,3.2,PROFILE_END,0]){
    const level=profileMotion(t).strip
    update(eye,level,.1,1/60)
    assert.equal(strip.visible,level>0)
    assert.equal(strip.instanceMatrix,buffer)
    assert.ok(strip.matrix.elements.every(Number.isFinite))
  }
  strip.geometry.dispose()
  strip.material.dispose()
  strip.dispose()
})

test('右侧资料按玻璃四角透视定位，窄屏保留旧布局',()=>{
  const {ProfilePlane,profileFrame}=sceneModule('profile')
  assert.equal(profileFrame(880,550).enabled,false)
  assert.equal(profileFrame(1024,800).enabled,false)
  const eye=new THREE.PerspectiveCamera(26,16/9,1,120)
  const plane=new ProfilePlane(),model=new THREE.Object3D()
  eye.position.set(4,.35,9)
  eye.lookAt(0,0,0)
  eye.updateMatrixWorld()
  for(const a of [-.24,0,.31]){
    model.rotation.y=a
    model.updateMatrixWorld()
    const css=plane.project(model,eye,1280,720)
    const matrix=new THREE.Matrix4().fromArray(css.slice(9,-1).split(',').map(Number))
    for(const x of [0,500,1000])for(const y of [0,370,740]){
      const pos=new THREE.Vector3(x,y,0).applyMatrix4(matrix)
      const ndc=model.localToWorld(new THREE.Vector3(x*.005-2.5,3.7-y*.005,.257)).project(eye)
      assert.ok(Math.abs(pos.x-640*(1+ndc.x))<.001 && Math.abs(pos.y-360*(1-ndc.y))<.001)
    }
  }
})

function loopRig(){
  const {LoopFlight,START,STOP,LOOP_FILES}=sceneModule('loop-flight')
  const {createLoop}=sceneModule('loop-glass')
  const mesh=createLoop(),flight=new LoopFlight()
  const camera=new THREE.PerspectiveCamera(34,16/9,.3,120)
  camera.position.z=16
  const pose=j=>{
    const m=new THREE.Matrix4()
    mesh.getMatrixAt(j,m)
    const p=new THREE.Object3D()
    m.decompose(p.position,p.quaternion,p.scale)
    return p
  }
  return {mesh,flight,camera,pose,START,STOP,LOOP_FILES}
}

test('∞ 第 5416 帧前后交点错层，142 个转轴首尾闭合且档案薄边比例正确',()=>{
  const {mesh,flight,camera,pose,STOP,LOOP_FILES}=loopRig()
  flight.update(mesh,STOP,0)
  const cam=flight.project(camera)
  cam.updateMatrixWorld()
  const at=j=>pose(j).position.project(cam)
  assert.equal(LOOP_FILES,142)
  assert.ok(Math.abs(at(0).x-.429)<.005 && Math.abs(at(71).x+.437)<.006)
  assert.ok(Math.abs(at(34).x)<.025 && Math.abs(at(106).x)<.025)
  assert.ok(pose(106).position.z-pose(34).position.z>.5)
  const gaps=Array.from({length:142},(_,i)=>pose(i).position.distanceTo(pose((i+1)%142).position)*6470/16)
  assert.ok(Math.min(...gaps)>13 && Math.max(...gaps)<19)
  mesh.geometry.computeBoundingBox()
  const size=mesh.geometry.boundingBox.getSize(new THREE.Vector3())
  assert.ok(size.z/size.x>.036 && size.z/size.x<.038)
  for(let j=0;j<142;j++)assert.equal(mesh.geometry.attributes.reveal.getX(j),1)
})

test('∞ 镜头交接时可见卡片不跳轴，停机后每 250 帧一周且轴心固定',()=>{
  const {mesh,flight,pose,START,STOP}=loopRig()
  const prev=[]
  for(let f=START;f<=STOP;f+=.25){
    flight.update(mesh,f,0)
    for(let i=0;i<142;i++){
      if(mesh.geometry.attributes.reveal.getX(i)<.05){prev[i]=null;continue}
      const {quaternion:q}=pose(i)
      if(prev[i])assert.ok(q.angleTo(prev[i])<.17,'frame '+f+' leaf '+i)
      prev[i]=q
    }
  }
  const a=pose(100)
  flight.update(mesh,STOP,-.4*Math.PI)
  const b=pose(100)
  assert.ok(a.position.equals(b.position))
  assert.ok(Math.abs(a.quaternion.angleTo(b.quaternion)-.4*Math.PI)<1e-5)
  flight.update(mesh,STOP,-2*Math.PI)
  assert.ok(a.quaternion.angleTo(pose(100).quaternion)<.001)
})

test('∞ 拉远后主点回正，竖屏保留全环，交互接管不覆盖主镜头',()=>{
  const {mesh,flight,camera,STOP}=loopRig()
  const projection=camera.projectionMatrix.clone()
  flight.update(mesh,5350,0)
  const close=flight.project(camera)
  assert.ok(Math.abs(close.projectionMatrix.elements[8])>.35)
  assert.ok(camera.projectionMatrix.equals(projection))
  flight.update(mesh,STOP,0)
  const wide=flight.project(camera)
  assert.equal(wide.projectionMatrix.elements[8],0)
  const focal=wide.projectionMatrix.elements[0]
  camera.aspect=.6
  assert.ok(Math.abs(flight.project(camera).projectionMatrix.elements[0]-focal)<1e-6)
  const target=new THREE.Vector3()
  const {OpticalStudy}=sceneModule('optical-study')
  const scene=new THREE.Scene(),study=new OpticalStudy(scene),cam=new THREE.PerspectiveCamera()
  study.select('infinity',cam,target,false)
  study.update(.01,cam,target,0,false,false)
  study.interrupt()
  const held=cam.position.clone()
  study.update(.4,cam,target,0,false,false)
  assert.ok(cam.position.equals(held))
  study.release()
})

test('树脂光路采集当前卡片、邻卡和归位卡的真实高度，抽出后关闭槽灯',()=>{
  const {ResinLight}=sceneModule('resin')
  const rig=new ResinLight(),light=new THREE.DirectionalLight(0xffcc99,1.68)
  light.position.set(-9,10,-8)
  const matrix=new THREE.Matrix4().makeTranslation(0,-3,-.62)
  const instances={instanceMatrix:{array:matrix.elements},count:1}
  const pos=new THREE.Vector3(0,-2,0)
  const returns=[{group:{position:new THREE.Vector3(0,-2.8,.62)}}]
  rig.update(light,pos,instances,returns,1,0)
  const i=32*64+16
  const version=rig.texture.version
  rig.update(light,pos,instances,returns,1,0)
  assert.equal(rig.texture.version,version)
  assert.ok(rig.slot.w>0 && rig.key.z<0)
  assert.ok(Math.abs(rig.heights[i-32]-.7)<1e-5)
  assert.ok(Math.abs(rig.heights[i]-1.7)<1e-5)
  assert.ok(Math.abs(rig.heights[i+32]-.9)<1e-5)
  light.position.z=8
  pos.y+=3
  rig.update(light,pos,instances,[],1,1)
  assert.ok(rig.key.z>0 && rig.slot.w===0)
  const dock=pos.clone()
  dock.y-=3
  rig.update(light,pos,instances,[],1,1,.18,dock,0)
  assert.ok(rig.slot.w>0 && rig.slot.y<pos.y)
  assert.equal(rig.rack.value,0)
  rig.update(light,pos,instances,[],1,1,.18,dock,1)
  assert.equal(rig.slot.w,0)
  assert.ok(Math.abs(rig.heights[i]-4.7)<1e-5)
  assert.equal(rig.heights[i+32],-100)
  assert.ok(rig.texture.version>version)
  rig.texture.dispose()
})

test('滑动换卡时槽灯跟随连续波峰，遮挡高度仍以实际选中格为基准',()=>{
  const {ResinLight}=sceneModule('resin')
  const {ROW_SPACING,SHELF_LIFT}=sceneModule('archive-loop')
  const rig=new ResinLight(),light=new THREE.DirectionalLight()
  const empty={instanceMatrix:{array:[]},count:0}
  const crest=new THREE.Vector3(0,-1.7,-2.17)
  rig.update(light,crest,empty,[],1,0)
  const slot=rig.slot.clone(),lamp=rig.lamp.position.clone()
  const next=crest.clone().add(new THREE.Vector3(0,-SHELF_LIFT,ROW_SPACING))
  rig.update(light,next,empty,[{group:{position:crest}}],1,0,0,crest)
  assert.ok(rig.slot.equals(slot))
  assert.ok(rig.lamp.position.equals(lamp))
  assert.equal(rig.reference.y,next.z)
  assert.ok(Math.abs(rig.heights[32*63+16]-(crest.y+3.7))<1e-5)
  assert.ok(Math.abs(rig.heights[32*64+16]-(next.y+3.7))<1e-5)
  rig.texture.dispose()
})

test('薄片按背向到前向排列，扩容后矩阵和主题保持同步，静置不重复上传',()=>{
  const {ArchiveVisibility}=sceneModule('archive-visibility')
  const {ROW_SPACING,SHEET_DEPTH_SCALE,COLUMN_SPACING,shelfCamera:c}=sceneModule('archive-loop')
  const {FilmStack}=sceneModule('resin')
  const camera=new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2*Math.atan(c.span/(2*c.distance))),1280/720,5,300)
  const target=new THREE.Vector3(c.x,c.y,c.z)
  camera.position.setFromSphericalCoords(c.distance,THREE.MathUtils.degToRad(90-c.elevation),-THREE.MathUtils.degToRad(c.yaw)).add(target)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  const cells=new ArchiveVisibility().update(camera,c.distance+10,0,0,false)
  assert.ok(cells.length>32)
  assert.ok(cells.every(({lane,row},i)=>!i || lane>cells[i-1].lane ||
    (lane===cells[i-1].lane && row<cells[i-1].row)))
  // Project the near and far top corners at rest, excluding the host navigation.
  const {SHELF_LIFT}=sceneModule('archive-loop')
  const {shelfHeight,columnStrength}=sceneModule('motion')
  const point=(x,row,z=.206,lane=0,h=3.7)=>{
    const lift=lane===0&&row===0?SHELF_LIFT:0
    const y=-4.6+shelfHeight(row,columnStrength(lane,0))+lift+h
    const p=new THREE.Vector3(x+lane*COLUMN_SPACING,y,-2.17+row*ROW_SPACING+z*SHEET_DEPTH_SCALE).project(camera)
    return new THREE.Vector2(640*(1+p.x),360*(1-p.y))
  }
  const near=point(-2.5,0),far=point(2.5,0)
  const pitch=point(-2.5,1).x-near.x
  const side=near.x-point(-2.5,0,-.13).x
  assert.ok(near.distanceTo(new THREE.Vector2(348,195))<8)
  assert.ok(far.distanceTo(new THREE.Vector2(600,63))<6)
  for(const [lane,row,x,y] of [[0,0,598,77],[0,6,856,253],[0,12,1125,385],[-1,6,616,501]]){
    assert.ok(point(2.389,row,.206,lane,3.546).distanceTo(new THREE.Vector2(x,y))<5)
  }
  assert.ok(pitch>45 && pitch<48)
  assert.ok(side/pitch>.27 && side/pitch<.31)
  const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshPhysicalMaterial(),2)
  const stack=new FilmStack(mesh),pose=new THREE.Matrix4()
  function submit(){
    stack.begin(cells.length)
    for(const c of cells){
      pose.makeScale(1,1,SHEET_DEPTH_SCALE).setPosition(c.lane,0,c.row*ROW_SPACING)
      stack.add(pose,c.lane%2===0 ? .5 : 1)
    }
    return stack.commit()
  }
  assert.ok(submit())
  const matrix=mesh.instanceMatrix,theme=mesh.geometry.getAttribute('archiveTheme')
  assert.equal(matrix.usage,THREE.DynamicDrawUsage)
  assert.equal(mesh.count,cells.length)
  Array.from(cells).reverse().forEach(({lane,row},i)=>{
    mesh.getMatrixAt(i,pose)
    assert.equal(pose.elements[12],lane)
    assert.equal(pose.elements[14],Math.fround(row*ROW_SPACING))
    assert.equal(pose.elements[10],Math.fround(SHEET_DEPTH_SCALE))
    assert.equal(theme.getX(i),lane%2===0 ? .5 : 1)
  })
  assert.equal(submit(),false)
  assert.equal(mesh.instanceMatrix,matrix)
  stack.begin(0)
  assert.ok(stack.commit())
  assert.equal(mesh.count,0)
  mesh.dispose();mesh.geometry.dispose();mesh.material.dispose()
})

test('薄膜随选中和归位卡交接，详情展开后恢复机芯背板',()=>{
  const {FilmStack,ResinLight}=sceneModule('resin')
  const {CardAppearance}=sceneModule('appearance')
  const rig=new ResinLight(),app=new CardAppearance(),group=new THREE.Group()
  const low=new THREE.MeshPhysicalMaterial({color:0x916e54}),high=low.clone()
  high.color.set(0xf2e9e3)
  const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(),low,4)
  const stack=new FilmStack(mesh),sheet=new THREE.Mesh(mesh.geometry,high)
  group.add(sheet)
  sheet.userData.surface='Optical_Diffuser'
  app.register('Optical_Diffuser',high,low)
  app.prepare(group,rig)
  for(const [detail,stacked,depth] of [[0,true,false],[.32,false,false],[1,false,true],[.1,true,false]]){
    app.apply(group,1,detail)
    stack.setStacked(group,stacked,detail>.8)
    assert.equal(sheet.material.colorWrite,!stacked)
    assert.equal(sheet.material.depthWrite,depth)
    assert.equal(sheet.material.color.getHex(),(depth?high:low).color.getHex())
  }
  app.dispose(group);mesh.dispose();mesh.geometry.dispose();app.disposeSources();rig.texture.dispose()
})

test('PV 仅保留编号两侧定位方块和横线，卡片上方无多余标记或局部雾层',()=>{
  const css=readFileSync(new URL('../src/terminal.css',import.meta.url),'utf8')
  assert.doesNotMatch(css,/\.pv-focus::?before\b/)
  assert.doesNotMatch(css,/\.pv-file-prefix::?(before|after)\b/)
  assert.match(css,/\.pv-file-row::?before,.*\.pv-file-row::?after\s*\{[^}]*top:0;bottom:0[^}]*linear-gradient/)
  assert.doesNotMatch(css,/\.pv-focus::?after\b/)
  assert.match(css,/\.pv-rule span\s*\{/)
})

test('同列未抬起档案在细一级的透射图上积分，独立档案保留原有采样',()=>{
  const {ResinLight}=sceneModule('resin')
  const {themeMaterial}=sceneModule('theme-material')
  const rig=new ResinLight()
  for(const surface of ['Frosted_Polymer','Ivory_Edges','Index_Inlay']){
    for(const instanced of [false,true]){
      const m=new THREE.MeshPhysicalMaterial()
      const sh={...THREE.ShaderLib.physical,uniforms:{}}
      themeMaterial(m,surface,instanced,undefined,rig)
      m.onBeforeCompile(sh)
      if(instanced){
        assert.match(sh.fragmentShader,/textureLod\(transmissionSamplerMap, uv, sampleLod\)/)
        assert.match(sh.fragmentShader,/sampleLod = max\(0\., lod - /)
        assert.doesNotMatch(sh.fragmentShader,/return textureBicubic\( transmissionSamplerMap/)
      }else{
        assert.match(sh.fragmentShader,/#include <transmission_pars_fragment>/)
      }
      m.dispose()
    }
  }
  rig.texture.dispose()
})

test('原生折射、菲涅尔反射和玻璃预设参与薄片渲染，扩散膜保留透射背景',()=>{
  const {ResinLight}=sceneModule('resin')
  const {themeMaterial}=sceneModule('theme-material')
  const rig=new ResinLight()
  for(const surface of ['Frosted_Polymer','Ivory_Edges','Index_Inlay','Optical_Diffuser']){
    const m=new THREE.MeshPhysicalMaterial()
    const sh={...THREE.ShaderLib.physical,uniforms:{}}
    themeMaterial(m,surface,true,undefined,rig)
    m.onBeforeCompile(sh)
    if(surface==='Optical_Diffuser'){
      assert.equal(m.depthWrite,false)
      assert.equal(m.blendDst,THREE.OneMinusSrcAlphaFactor)
      assert.match(sh.fragmentShader,/exp\(-thicknessOptical\)/)
    }else{
      assert.match(sh.fragmentShader,/isnan\(normal\)/)
      assert.match(sh.fragmentShader,/getIBLVolumeRefraction\(/)
      assert.match(sh.fragmentShader,/totalDiffuse \+ totalSpecular/)
      assert.match(sh.fragmentShader,/path\*fill/)
      assert.match(sh.fragmentShader,/n, v, frost, material\.diffuseContribution/)
      assert.match(sh.fragmentShader,/float stockFrost=mix\(roughnessFactor,/)
      assert.match(sh.fragmentShader,/float spread=stockFrost\*sqrt/)
      assert.match(sh.fragmentShader,/sqrt\(thickness\//)
      assert.match(sh.fragmentShader,/clearMargin\(\)/)
      assert.match(sh.fragmentShader,/scatterSlab\(sampleEntry,ray,/)
      assert.doesNotMatch(sh.fragmentShader,/lightResin|resinMix/)
    }
    m.dispose()
  }
  rig.texture.dispose()
})

test('树脂保持线性高光，仅在设备支持相应半浮点多重采样时启用',()=>{
  const {createAntialiasedComposer}=sceneModule('quality-renderer')
  for(const [hdr,counts,expected,type] of [
    [true,[8,4,2,1],4,THREE.HalfFloatType],
    [true,[2,1],2,THREE.HalfFloatType],
    [true,[1],8,THREE.UnsignedByteType],
    [true,null,8,THREE.UnsignedByteType],
    [false,[4],8,THREE.UnsignedByteType]
  ]){
    const gl={
      RENDERBUFFER:10,SAMPLES:11,DEPTH_COMPONENT24:0,RGBA16F:1,RGBA8:2,
      getInternalformatParameter:(_target,format)=>{
        if(format===0||format===2)return Int32Array.from([8,4,2,1])
        return counts?Int32Array.from(counts):null
      }
    }
    const renderer={
      capabilities:{isWebGL2:true,maxSamples:8},getPixelRatio:()=>1,
      getSize:target=>target.set(128,72),
      extensions:{has:()=>!!counts},getContext:()=>gl
    }
    const composer=createAntialiasedComposer(renderer,128,72,hdr)
    assert.equal(composer.renderTarget2.samples,expected)
    assert.equal(composer.renderTarget2.texture.type,type)
    assert.equal(composer.renderTarget2.resolveDepthBuffer,false)
    assert.equal(composer.renderTarget1.samples,0)
    assert.equal(composer.renderTarget1.depthBuffer,false)
    assert.equal(composer.renderTarget1.texture.type,type)
    composer.dispose()
  }
})

test('ThemeWave 支持斜向波浪扩散、涟漪脉冲、收敛快路径和立即切换', () => {
  const {ThemeWave}=sceneModule('theme-motion')
  const wave = new ThemeWave()
  assert.equal(wave.active(10), false)
  assert.equal(wave.background(10), 0)
  assert.equal(wave.pulse(10), 0)

  const origin = {row: 12, lane: 2}
  const near = {row: 12, lane: 2}
  const far = {row: 24, lane: 4}

  wave.set(true, 1.0, origin, false)
  assert.equal(wave.active(1.0), true)
  assert.equal(wave.startBackground, 0)
  assert.equal(wave.background(1.0), 0)
  assert.equal(wave.progress(1.0), 0)

  // 中途近处卡片先启动且先抬起波峰，远处卡片滞后跟进
  wave.beginFrame()
  const nearMid = wave.sample(near, 1.28)
  const farMid = wave.sample(far, 1.28)
  const nearRipple = wave.ripple(near, 1.28)
  const farRipple = wave.ripple(far, 1.28)
  assert.ok(nearMid > farMid, `near (${nearMid}) should lead far (${farMid})`)
  assert.ok(nearRipple > 0.7 && nearRipple <= 1.01, `unexpected nearRipple ${nearRipple}`)
  assert.ok(farRipple < nearRipple, `farRipple (${farRipple}) should lag nearRipple (${nearRipple})`)
  assert.ok(wave.pulse(1.46) > 0.9, 'background pulse peaks near midpoint')

  // 收敛后进入快路径，状态与涟漪归零
  assert.equal(wave.active(2.2), false)
  assert.equal(wave.background(2.2), 1)
  assert.equal(wave.progress(2.2), 1)
  assert.equal(wave.pulse(2.2), 0)
  assert.equal(wave.sample(far, 2.2), 1)
  assert.equal(wave.ripple(far, 2.2), 0)

  // 立即切换跳过过渡
  wave.set(false, 3.0, origin, true)
  assert.equal(wave.active(3.0), false)
  assert.equal(wave.background(3.0), 0)
  assert.equal(wave.ripple(near, 3.0), 0)
})

test('ThemeWave 半途反向打断时从当前位置无缝折返且不跳变', () => {
  const {ThemeWave}=sceneModule('theme-motion')
  const wave = new ThemeWave()
  const origin = {row: 10, lane: 1}
  wave.set(true, 0, origin, false)
  wave.beginFrame()
  const beforeBg = wave.background(0.45)
  const beforeCard = wave.sample(origin, 0.45)
  assert.ok(beforeBg > 0.2 && beforeBg < 0.8)
  assert.ok(beforeCard > 0.5 && beforeCard <= 1)

  wave.set(false, 0.45, origin, false)
  const rightAfterBg = wave.background(0.45)
  const rightAfterCard = wave.sample(origin, 0.45)
  assert.ok(Math.abs(rightAfterBg - beforeBg) < 1e-6)
  assert.ok(Math.abs(rightAfterCard - beforeCard) < 1e-6)
  assert.ok(wave.background(1.65) === 0)
})

test('themeSweepState 亮暗双向扫光方向相反、首尾淡出归零、回波滞后随行', () => {
  const {themeSweepState}=sceneModule('../theme-transition')
  const d0 = themeSweepState(0, true)
  const dMid = themeSweepState(0.5, true)
  const d1 = themeSweepState(1, true)
  assert.equal(d0.beamX, -26)
  assert.equal(d1.beamX, 126)
  assert.equal(d0.beamOpacity, 0)
  assert.equal(d1.beamOpacity, 0)
  assert.equal(d0.flareOpacity, 0)
  assert.ok(d1.flareOpacity < 1e-6)
  assert.ok(dMid.beamOpacity > 0.9 && dMid.beamOpacity <= 0.94)
  assert.ok(dMid.echoOpacity > 0.5 && dMid.echoOpacity <= 0.58)
  assert.ok(dMid.flareOpacity > 0.2 && dMid.flareOpacity <= 0.24)
  assert.ok(dMid.echoX < dMid.beamX, 'echo lags behind beam when sweeping left-to-right')

  const l0 = themeSweepState(0, false)
  const lMid = themeSweepState(0.5, false)
  const l1 = themeSweepState(1, false)
  assert.equal(l0.beamX, 126)
  assert.equal(l1.beamX, -26)
  assert.ok(lMid.echoX > lMid.beamX, 'echo lags behind beam when sweeping right-to-left')
})

test('TerminalSound suspend 保留上下文，且首次 tick 异步预热不阻塞输入帧', async () => {
  const prevAC = globalThis.AudioContext
  let created = 0, suspended = 0
  globalThis.AudioContext = class FakeAudioContext {
    constructor() {
      created++
      this.state = 'running'
      this.sampleRate = 48000
      this.currentTime = 0
      this.destination = {}
    }
    createGain() { return { gain: { value: 1, setTargetAtTime() {} }, connect() { return this } } }
    createBuffer(_ch, len) { return { getChannelData: () => new Float32Array(len) } }
    suspend() { suspended++; this.state = 'suspended'; return Promise.resolve() }
    resume() { this.state = 'running'; return Promise.resolve() }
    close() { return Promise.resolve() }
  }
  try {
    const sound = new TerminalSound({ sound: true, soundVolume: 0.5 }, { getVolume: () => ({ volume: 0.8, muted: false }) }, false)
    sound.play('tick')
    assert.equal(created, 0, 'tick 不应在无上下文时同步创建 AudioContext')
    assert.ok(sound.warmTimer, 'tick 应调度延迟异步预热')
    sound.warm()
    assert.equal(created, 1, '空闲预热后应建立 AudioContext')
    const kept = sound.audioContext
    sound.suspend()
    assert.equal(suspended, 1)
    assert.equal(sound.audioContext, kept, 'suspend 应保留上下文避免返回后再卡 48ms')
    sound.close()
    assert.equal(sound.audioContext, null)
  } finally {
    globalThis.AudioContext = prevAC
  }
})

test('ArchiveScene.noteStep 识别长按与连按滑行态并在空闲后恢复', () => {
  const { ArchiveScene } = sceneModule('scene')
  const scene = Object.assign(Object.create(ArchiveScene.prototype), {
    wheelUntil: 0, wheelBurst: false, keyUntil: 0, keyBurst: false,
  })
  scene.noteStep(false, 1000)
  assert.equal(scene.isGliding, false)
  scene.noteStep(false, 1120)
  assert.equal(scene.isGliding, true)
  scene.noteStep(false, 2000)
  assert.equal(scene.isGliding, false)
  scene.noteStep(true, 2000)
  assert.equal(scene.isGliding, true)
})

test('SpineAtlas 分批上传只标记已上传槽位并保留 textureDirty 直到全部传完', () => {
  const vm = require('node:vm')
  const { buildSync } = require('esbuild')
  const { fileURLToPath } = require('node:url')
  const out = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/scene/spines.ts', import.meta.url))],
    bundle: true, format: 'cjs', platform: 'node', write: false, external: ['three'],
  }).outputFiles[0].text
  const mod = { exports: {} }
  let fakeNow = 1000
  vm.runInNewContext(out, {
    module: mod, exports: mod.exports, require,
    performance: { now: () => fakeNow },
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) },
  })
  const { SpineAtlas } = mod.exports
  let mipmaps = 0, subImages = 0
  const texHandle = {}
  const gl = {
    TEXTURE0: 0, TEXTURE_2D: 1, RGBA: 2, UNSIGNED_BYTE: 3,
    UNPACK_FLIP_Y_WEBGL: 4, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 5, UNPACK_ALIGNMENT: 6,
    pixelStorei() {},
    texSubImage2D() { subImages++ },
    generateMipmap() { mipmaps++ },
  }
  const cache = new Map()
  for (let i = 0; i < 14; i++) {
    cache.set(String(i), {
      id: String(i), slot: i, title: 'T' + i, url: '',
      textDrawn: true, coverDrawn: false, uploaded: false, coverUploaded: false,
    })
  }
  const fakeTexture = { version: 7, needsUpdate: false }
  const renderer = {
    capabilities: { isWebGL2: true, maxTextureSize: 8192 },
    properties: { get: () => ({ __webglTexture: texHandle, __version: 7 }) },
    state: { activeTexture() {}, bindTexture() {}, unbindTexture() {} },
    getContext: () => gl,
  }
  const atlas = Object.assign(Object.create(SpineAtlas.prototype), {
    texture: fakeTexture,
    ctx: { getImageData: (_x, _y, w, h) => ({ data: new Uint8Array(w * h * 4) }) },
    cache,
    requests: new Map(),
    pendingCovers: [],
    textureDirty: true,
    urgentUpload: false,
    revision: 0,
    lastUpload: 0,
  })
  const first = atlas.flushTexture(renderer, false, true, true, false)
  assert.equal(first, true)
  const uploadedAfterFirst = [...cache.values()].filter(t => t.uploaded).length
  assert.equal(uploadedAfterFirst, 10, '快滑单批最多上传 10 个槽位')
  assert.equal(atlas.textureDirty, true, '尚有未上传槽位时应保持 textureDirty=true')
  assert.equal(mipmaps, 1)
  assert.ok(subImages > 0)

  fakeNow += 200
  const second = atlas.flushTexture(renderer, false, true, true, false)
  assert.equal(second, true)
  const uploadedAfterSecond = [...cache.values()].filter(t => t.uploaded).length
  assert.equal(uploadedAfterSecond, 14, '第二批应上传剩余 4 个槽位')
  assert.equal(atlas.textureDirty, false, '全部上传完毕后应清除 textureDirty')
  assert.equal(mipmaps, 2)
})
