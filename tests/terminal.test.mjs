import test from 'node:test'
import assert from 'node:assert/strict'
import {fillBands} from '../src/spectrum.mjs'
import activate from '../src/client.mjs'

test('频谱保留第 11 个频点与末尾最高频，复用的双声道缓存不残留上帧信号',()=>{
  const samples=new Float32Array(128), fft=new Uint8Array(1024)
  fft[11]=226
  fft[1023]=255
  fillBands(fft,samples)
  assert.ok(samples[0]>.88)
  assert.equal(samples[63],1)
  assert.deepEqual(samples.slice(0,64),samples.slice(64))
  fillBands(fft.fill(0),samples)
  assert.ok(!samples.some(Boolean))
})
test('首页启动只自动打开一次，保留手动入口，卸载会取消尚未触发的自动进入',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const opened=[]
  let page,cmd
  const api={env:{context:'main'},registries:{
    homeTabs:{register:x=>page=x},commands:{register:x=>cmd=x}
  },ui:{openHomeTab:id=>opened.push(id)}}
  const stop=activate(api)
  t.mock.timers.tick(500)
  assert.deepEqual(opened,[page.id])
  t.mock.timers.tick(60000)
  assert.equal(opened.length,1)
  cmd.run()
  assert.equal(opened.length,2)
  stop()
  activate(api)()
  t.mock.timers.tick(1000)
  assert.equal(opened.length,2)
  assert.equal(activate({env:{context:'export'}}),undefined)
})

import {startingCell,welcomeOpacity,arrivalWave,waveClock,waveDuration,waveDistance,waveTravel} from '../src/startup/arrival.mjs'
test('右上角单击的相对位移准确落到原目标，包括跨专辑和队列边界',()=>{
  for(const target of [{lane:2,row:12},{lane:-1,row:536},{lane:5,row:-18}]){
    for(const [dx,dz] of [[2,5],[1,-3],[0,8]]){
      const from=startingCell(target,{lane:target.lane+dx,row:target.row+dz})
      assert.deepEqual({lane:from.lane+dx,row:from.row+dz},target)
    }
    assert.equal(startingCell(target,null),null)
    assert.equal(startingCell(target,target),null)
  }
})
test('欢迎界面连续淡出且不会重新变亮',()=>{
  let opacity=1
  for(let i=-20;i<200;i++){
    const p=welcomeOpacity(i/120)
    assert.ok(p<=opacity && p>=0)
    opacity=p
  }
  assert.equal(opacity,0)
})

test('海浪从屏幕右侧宽柔掠过多列，收尾无残余位移',()=>{
  for(const lane of [-1,0,1]){
    let peakTimePrev=-1
    for(const row of [6,0,-6]){
      let best=0,bestT=0
      for(let i=1;i<380;i++){
        const t=i/100
        const h=arrivalWave(t,row,lane)
        if(h>best){best=h;bestT=t}
      }
      assert.ok(best>0.85 && best<1.45,'波峰柔和有层次')
      assert.ok(bestT>peakTimePrev,'波峰沿行序依次掠过')
      assert.equal(arrivalWave(0,row,lane),0)
      assert.equal(arrivalWave(waveDuration,row,lane),0)
      peakTimePrev=bestT
    }
  }
})

test('海浪期间全阵列舒缓滑行并单调回到真实轨道',()=>{
  assert.equal(waveTravel(0),waveDistance)
  assert.ok(waveDuration>=3.5,'进场总时长足够从容')
  let last=waveDistance
  for(let i=0;i<=400;i++){
    const travel=waveTravel((i/400)*waveDuration)
    assert.ok(travel<=last+1e-12 && travel>=0)
    last=travel
  }
  assert.equal(waveTravel(waveDuration),0)
  assert.equal(last,0)
})

test('海浪末帧浮点舍入不会将无效坐标传给镜头和卡片',()=>{
  for(const seconds of [waveDuration-2*Number.EPSILON,waveDuration-1e-9,waveDuration-1e-6]){
    assert.ok(waveTravel(seconds)>=0 && waveTravel(seconds)<1e-10)
    assert.ok(Number.isFinite(arrivalWave(seconds,-10,0)))
  }
})

test('卡片进场起步柔和、中段从容、后半段持续绵长减速至零无刹停或反弹',()=>{
  const startSpeed=(waveTravel(0)-waveTravel(.05))/.05
  const midSpeed=(waveTravel(1.3)-waveTravel(1.35))/.05
  assert.ok(startSpeed<midSpeed*0.1,'起步应柔和加速')
  assert.ok(midSpeed<12,'巡航速度克制优雅不急冲')
  let speed=Infinity
  for(let i=160;i<380;i++){
    const next=(waveTravel(i/100)-waveTravel((i+1)/100))*100
    assert.ok(next>=0 && next<=speed+1e-9)
    speed=next
  }
  assert.ok(speed<.0005)
  assert.equal(waveClock(waveDuration),1.66)
})

import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import vm from 'node:vm'
const require=createRequire(import.meta.url)

test('阵列与单卡只在磨砂玻璃法线异常时保护照明和折射采样',()=>{
  const THREE=require('three')
  const src=readFileSync(new URL('../src/scene/theme-material.ts',import.meta.url),'utf8')
  const mod={exports:{}}
  vm.runInNewContext(require('esbuild').transformSync(src,{loader:'ts',format:'cjs'}).code,
    {module:mod,exports:mod.exports,require})
  for(const instanced of [false,true]){
    for(const name of ['Frosted_Polymer','Ivory_Edges']){
      const mat=new THREE.MeshPhysicalMaterial()
      mod.exports.themeMaterial(mat,name,instanced)
      const shader={...THREE.ShaderLib.physical,uniforms:{}}
      mat.onBeforeCompile(shader)
      const frag=shader.fragmentShader
      if(name==='Ivory_Edges'){
        assert.doesNotMatch(frag,/isnan\(normal\)/)
        continue
      }
      const start=frag.indexOf('#include <normal_fragment_begin>')
      const lights=frag.indexOf('#include <lights_physical_fragment>')
      assert.ok(start>=0 && lights>start && frag.indexOf('#include <transmission_fragment>')>lights)
      assert.match(frag.slice(start,lights),/if \(any\(isnan\(normal\)\) \|\| any\(isinf\(normal\)\)\) \{\s*normal = nonPerturbedNormal = vec3\(0\.0, 0\.0, 1\.0\);/)
    }
  }
})

test('静置微起伏平滑连续、有界克制，且相邻卡片带有柔和波浪相位差',()=>{
  const {transformSync}=require('esbuild')
  const src=transformSync(readFileSync(new URL('../src/scene/motion.ts',import.meta.url),'utf8'),{loader:'ts',format:'cjs',target:'es2022'}).code
  const mod={exports:{}}
  vm.runInNewContext(src,{module:mod,exports:mod.exports})
  const {idleWave}=mod.exports
  let min=Infinity,max=-Infinity,maxStep=0
  let prev=idleWave(12,2,0)
  for(let i=1;i<=400;i++){
    const v=idleWave(12,2,i*0.05)
    min=Math.min(min,v);max=Math.max(max,v)
    maxStep=Math.max(maxStep,Math.abs(v-prev))
    prev=v
  }
  assert.ok(max>0.12 && min<-0.12,'起伏幅度应清晰可见')
  assert.ok(max<=0.2 && min>=-0.2,'起伏幅度应克制柔和不晃眼')
  assert.ok(maxStep<0.02,'每 50ms 变化量应平滑连续无跳变')
  assert.notEqual(idleWave(12,2,1.5),idleWave(13,2,1.5),'相邻行应有相位差')
  assert.notEqual(idleWave(12,2,1.5),idleWave(12,3,1.5),'相邻列应有相位差')
})

import {songKey,refineAccent,resolveMoodAccent,ArchiveVault,intensityInfo} from '../src/personalize.mjs'

test('单曲身份键、AI 意境色校正与优先级稳定可靠',()=>{
  assert.equal(songKey({source:'netease',id:12345,title:'A'}),'netease:12345')
  assert.equal(songKey({source:'local',title:'夜航记录',artist:'Orbit'}),'local::夜航记录::Orbit')
  // 极端亮黄/极暗黑都应校正为清晰柔和的可用色
  assert.match(refineAccent('#ffff00',false),/^#[0-9a-f]{6}$/)
  assert.match(refineAccent('#080808',true),/^#[0-9a-f]{6}$/)
  const custom=resolveMoodAccent({customAccent:'#2e7d9b',aiTheme:{accentColor:'#b84a5e'},adaptive:true,dark:false})
  const aiOnly=resolveMoodAccent({customAccent:'',aiTheme:{accentColor:'#b84a5e'},adaptive:true,dark:false})
  const classic=resolveMoodAccent({customAccent:'',aiTheme:{accentColor:'#b84a5e'},adaptive:false,dark:false})
  assert.notEqual(custom.accent,aiOnly.accent,'单曲自定义色卡应优先于 AI 主题色')
  assert.notEqual(aiOnly.accent,classic.accent,'关闭一歌一色时应回到经典莱茵橙')
  assert.ok(intensityInfo('calm').rhythmScale < intensityInfo('chaotic').rhythmScale)
})

test('ArchiveVault 可持久化读取与清理单曲专属色卡和音效记忆（不保留笔记字段）',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const mem=new Map()
  const storage={get:async k=>mem.get(k),set:async(k,v)=>mem.set(k,structuredClone(v))}
  const v1=new ArchiveVault(storage)
  v1.patchSong('local:1',{accent:'#3d7a5c',eqPreset:'vocal'})
  v1.savePrefs({dark:true,quality:'ultra',rhythm:'wave',entrance:'sea',typeface:'book',ambient:true,adaptiveColor:true,spineLyric:true})
  t.mock.timers.tick(500)
  const v2=new ArchiveVault(storage)
  const loadedPrefs={dark:false,quality:'high'}
  await v2.load(loadedPrefs)
  assert.equal(loadedPrefs.dark,true)
  assert.equal(loadedPrefs.typeface,'book')
  assert.equal(loadedPrefs.spineLyric,true)
  assert.deepEqual(v2.getSong('local:1'),{mood:'',accent:'#3d7a5c',eqPreset:'vocal'})
  v2.patchSong('local:1',{accent:'',eqPreset:''})
  assert.deepEqual(v2.getSong('local:1'),{mood:'',accent:'',eqPreset:''})
  const termSrc=readFileSync(new URL('../src/terminal.mjs',import.meta.url),'utf8')
  assert.ok(!termSrc.includes('song-note') && !termSrc.includes('私人备注'),'已移除档案内的笔记/私人备注输入框')
  v1.dispose();v2.dispose()
})

test('PV 待机封面默认收起，独立记住保留和恢复自动隐藏',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const saved={prefs:{spineLyric:true,uiStyle:'pv'}}
  const vault=new ArchiveVault({get:async key=>saved[key],set:async(key,value)=>{saved[key]=value}})
  const prefs={keepIdleCovers:false}
  await vault.load(prefs)
  assert.equal(prefs.keepIdleCovers,false)
  for(const enabled of [true,false]){
    vault.savePrefs({...prefs,keepIdleCovers:enabled})
    t.mock.timers.tick(300)
    const loaded={}
    await vault.load(loaded)
    assert.equal(loaded.keepIdleCovers,enabled)
    assert.equal(loaded.spineLyric,true)
    assert.equal(loaded.uiStyle,'pv')
  }
  saved.prefs.keepIdleCovers='false'
  const malformed={}
  await vault.load(malformed)
  assert.equal(malformed.keepIdleCovers,false)
  vault.dispose()
})

test('旧版的默认浮层开关不会自动启用顶边印字，手动开关后保留选择',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const saved={prefs:{dark:true,typeface:'book',floatingLyric:true}}
  const vault=new ArchiveVault({get:async key=>saved[key],set:async(key,value)=>{saved[key]=value}})
  const prefs={spineLyric:false}
  await vault.load(prefs)
  assert.deepEqual(prefs,{spineLyric:false,dark:true,typeface:'book'})
  for(const enabled of [true,false]){
    vault.savePrefs({...prefs,spineLyric:enabled})
    t.mock.timers.tick(500)
    const reloaded={}
    await vault.load(reloaded)
    assert.equal(reloaded.spineLyric,enabled)
    assert.equal(reloaded.typeface,'book')
  }
  vault.dispose()
})

test('精密齿轮机芯按 2:1 反向啮合运转，带平滑阻尼加减速并遵守减少动效设置',()=>{
  const {transformSync}=require('esbuild')
  const THREE=require('three')
  const src=transformSync(readFileSync(new URL('../src/scene/cassette-mechanism.ts',import.meta.url),'utf8'),{loader:'ts',format:'cjs',target:'es2022'}).code
  const mod={exports:{}}
  vm.runInNewContext(src,{module:mod,exports:mod.exports,require:id=>id==='three'?THREE:require(id)})
  const {CassetteMechanism}=mod.exports
  const mech=new CassetteMechanism()
  assert.equal(mech.root.userData.assemblyPart,'optical-core')
  for(const part of [mech.drive,mech.idler,mech.track,mech.lenses])
    assert.ok(mech.root.getObjectById(part.id)===part,'主副轮、光学弧和透镜都应装在机芯内')
  for(let i=0;i<30;i++) mech.update(0.05,{active:true,playing:true,clarity:1,energy:0.4,dark:0,reduced:false,accentHex:'#2e7d9b'})
  const mainZ=mech.drive.rotation.z
  const subZ=mech.idler.rotation.z
  assert.ok(mainZ < -0.2,'主齿轮应顺时针运转')
  assert.ok(Math.abs(subZ + mainZ*2) < 1e-6,'副齿轮应保持精确 2:1 反向齿比')
  const mechReduced=new CassetteMechanism()
  mechReduced.update(0.05,{active:true,playing:true,clarity:1,energy:0.8,dark:1,reduced:true})
  assert.equal(mechReduced.drive.rotation.z,0,'减少动态效果时应保持静止')
})

test('CardAppearance 处理包含齿轮机芯分组的档案盒时全程不崩溃且材质遍历安全',()=>{
  const {buildSync}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const THREE=require('three')
  const loadTs=rel=>{
    const out=buildSync({
      entryPoints:[fileURLToPath(new URL(rel,import.meta.url))],
      bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',external:['three'],
    })
    const mod={exports:{}}
    vm.runInNewContext(out.outputFiles[0].text,{module:mod,exports:mod.exports,require:id=>id==='three'?THREE:require(id)})
    return mod.exports
  }
  const {CardAppearance}=loadTs('../src/scene/appearance.ts')
  const {CassetteMechanism}=loadTs('../src/scene/cassette-mechanism.ts')
  const appearance=new CardAppearance()
  const high=new THREE.MeshPhysicalMaterial({color:'#e8e0d2',roughness:0.3,metalness:0,transmission:0.6,thickness:0.2})
  const low=new THREE.MeshPhysicalMaterial({color:'#dfd8c8',roughness:0.8,metalness:0,transmission:0,thickness:0})
  appearance.register('Frosted_Polymer',high,low)
  const model=new THREE.Group()
  const shell=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),high.clone())
  shell.userData.surface='Frosted_Polymer'
  const label=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({color:'#ffffff',transparent:true}))
  const mech=new CassetteMechanism()
  model.add(shell,label,mech.root)

  assert.doesNotThrow(()=>{
    appearance.prepare(model)
    appearance.apply(model,0)
    appearance.apply(model,0.5)
    appearance.apply(model,1)
    appearance.setClarity(model,0.85)
    appearance.setTheme(model,1,0.5)
    model.traverse(obj=>{
      if(!(obj instanceof THREE.Mesh)) return
      const mat=obj.material
      assert.ok(mat && typeof mat.uuid==='string','每个 Mesh 都应有合法材质')
      assert.equal(typeof mat.opacity,'number')
      if(mat.isShaderMaterial){
        assert.ok(Number.isFinite(mat.uniforms.night.value))
        assert.ok(mat.uniforms.density.value>0 && Number.isFinite(mat.uniforms.density.value))
        assert.equal(mat.depthWrite,false)
      }else assert.ok(Number.isFinite(mat.color.r),'普通材质应带 color 供 renderState 采样')
    })
    appearance.dispose(model)
  })
  appearance.disposeSources()
})

test('长按拖拽起滑零跳变、惯性滑行修长丝滑并平稳收敛到整数卡片',()=>{
  const {transformSync}=require('esbuild')
  const src=transformSync(readFileSync(new URL('../src/scene/archive-drag.ts',import.meta.url),'utf8'),{loader:'ts',format:'cjs',target:'es2022'}).code
  const mod={exports:{}}
  vm.runInNewContext(src,{module:mod,exports:mod.exports})
  const {ArchiveDrag,ArchivePlaneMomentum}=mod.exports
  const drag=new ArchiveDrag()
  const proj={lane:{x:120,y:0},row:{x:0,y:60}}
  drag.start(100,100,proj,0)
  // 跨过 10px 激活阈值瞬间应重锚为 0，不能突然跳出 10px
  drag.move(100,112,16)
  assert.equal(drag.active,true)
  assert.equal(drag.value.lane,0,'起滑激活瞬间横向位移应从 0 起步，避免咯噔跳变')
  assert.equal(drag.value.row,0,'起滑激活瞬间纵向位移应从 0 起步，避免咯噔跳变')
  drag.move(100,142,32)
  assert.ok(Math.abs(drag.value.row-0.5)<1e-6,'后续滑动应连续精准跟手')
  drag.move(100,202,48)
  const vel=drag.releaseVelocity(56,false)
  assert.ok(vel.row>10 && vel.row<=34,'甩动释放速度应流畅且有安全上限')
  const momentum=new ArchivePlaneMomentum({lane:0,row:1.5},vel)
  assert.equal(momentum.phase,'coasting')
  let prevRow=momentum.value.row
  let overshot=false
  for(let i=0;i<240;i++){
    momentum.step(1/60)
    if(momentum.value.row < prevRow - 1e-4) overshot=true
    prevRow=momentum.value.row
    if(momentum.phase==='idle') break
  }
  assert.equal(momentum.phase,'idle','惯性滑行应在合理时间内平滑停稳')
  assert.equal(overshot,false,'正向滑行与吸附落位应平滑单调无反向反弹')
  assert.equal(momentum.value.row,Math.round(momentum.value.row),'最终应精确落位在整数格上')
})

test('双击启封拆解转场曲线按「抬升变透 → 六层拆解侧转 → 镜头推进溶入」顺序单调平滑演进',()=>{
  const {transformSync}=require('esbuild')
  const src=transformSync(readFileSync(new URL('../src/scene/motion.ts',import.meta.url),'utf8'),{loader:'ts',format:'cjs',target:'es2022'}).code
  const mod={exports:{}}
  vm.runInNewContext(src,{module:mod,exports:mod.exports})
  const {launchTransitionCurves,LAUNCH_DURATION,LAUNCH_DURATION_DETAIL}=mod.exports
  assert.ok(LAUNCH_DURATION>=1.2 && LAUNCH_DURATION<=1.6,'正常拆解转场时长应优雅不拖沓')
  assert.ok(LAUNCH_DURATION_DETAIL<LAUNCH_DURATION,'详情态双击应跳过初始抬升更干脆')
  const c0=launchTransitionCurves(0,false)
  const cMid=launchTransitionCurves(0.55,false)
  const cEnd=launchTransitionCurves(1,false)
  assert.equal(c0.rise,0);assert.equal(c0.spread,0);assert.equal(c0.veil,0)
  assert.ok(cMid.rise>0.95 && cMid.clarity>0.95,'中段应已完成抬升与玻璃通透')
  assert.ok(cMid.spread>0.35 && cMid.spread<0.95,'中段六层拆解应处于优雅展开过程')
  assert.equal(cMid.veil,0,'拆解中段遮罩应保持全透明不挡卡片拆解秀')
  assert.equal(cEnd.spread,1);assert.equal(cEnd.veil,1);assert.equal(cEnd.zoom,1)
  // 校验所有通道在 0..1 内严格单调非减
  let prev=c0
  for(let i=1;i<=50;i++){
    const cur=launchTransitionCurves(i/50,false)
    for(const k of ['rise','clarity','spread','yaw','zoom','veil','mechBoost']){
      assert.ok(cur[k]>=prev[k]-1e-9,`曲线 ${k} 应单调平滑`)
    }
    prev=cur
  }
  const cd0=launchTransitionCurves(0,true)
  assert.equal(cd0.rise,1,'详情态启封起始就处于高位')
  assert.equal(cd0.clarity,1,'详情态启封起始玻璃已清透')
})

function spineFixture(overrides={}){
  const {buildSync}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const THREE=require('three')
  const out=buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/spines.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',external:['three'],
  })
  const mod={exports:{}},texts=[],images=[],clears=[]
  const ctx={
    clearRect(...args){clears.push(args)},fillRect(){},drawImage(...args){images.push(args)},save(){},restore(){},
    beginPath(){},moveTo(){},arcTo(){},closePath(){},stroke(){},clip(){},
    createLinearGradient:()=>({addColorStop(){}}),
    measureText:s=>({width:s.length*12}),
    fillText(t,x){texts.push({t,x})},
  }
  const document={createElement:()=>({getContext:()=>ctx})}
  vm.runInNewContext(out.outputFiles[0].text,{module:mod,exports:mod.exports,require,document,performance,...overrides})
  return {THREE,...mod.exports,ctx,texts,images,clears}
}

test('顶边左侧保留编号歌名，右侧歌词靠右对齐，长句不挤压歌名',()=>{
  const {drawTopSpineCanvas,ctx,texts,images}=spineFixture()
  const opts={id:'4',title:'很长的测试歌曲标题'.repeat(8),dark:false}
  drawTopSpineCanvas(ctx,0,0,416,32,opts)
  assert.equal(texts.length,2)
  assert.equal(texts[0].t,'005')
  assert.ok(texts[1].t.endsWith('…'))
  const full=texts[1].t
  texts.length=0
  drawTopSpineCanvas(ctx,0,0,416,32,{...opts,lyric:'远方的灯火渐渐亮起'.repeat(5)})
  const [idx,title,lyric]=texts.sort((a,b)=>a.x-b.x)
  assert.equal(idx.t,'005')
  assert.ok(title.t.length<full.length && title.t.endsWith('…'))
  assert.ok(lyric.t.startsWith('远方') && lyric.t.endsWith('…'))
  assert.ok(title.x+ctx.measureText(title.t).width<lyric.x-16)
  assert.equal(lyric.x+ctx.measureText(lyric.t).width,406)
  assert.equal(images.length,0,'顶边不再绘制封面')
})

test('正面嵌件居中方裁，缺图清空小框，归位时方形封面和小框保留原曲槽位',()=>{
  const {createSpineGeometry,setSpineSlot,drawFallback,ctx,images,clears,COVER_SIZE,COVER_POSITION}=spineFixture()
  const geo=createSpineGeometry()
  const pos=geo.getAttribute('position')
  assert.equal(pos.count,12)
  assert.equal(geo.index.count,18)
  assert.ok(Math.abs((pos.getX(4)+pos.getX(5))/2+2.159)<1e-4 && pos.getZ(4)>.206)
  assert.ok(Math.abs(pos.getY(4)-3.7)<1e-4)
  assert.ok(Math.abs(pos.getX(5)-pos.getX(4)-(pos.getY(4)-pos.getY(6)))<1e-5)
  const [x,y,z]=COVER_POSITION
  assert.ok(Math.abs(x+COVER_SIZE/2-2.28)<1e-5)
  for(let i=8;i<12;i++){
    assert.ok(Math.abs(pos.getX(i)-x-(i%2 ? 1 : -1)*COVER_SIZE/2)<1e-5)
    assert.ok(Math.abs(pos.getY(i)-y-(i<10 ? 1 : -1)*COVER_SIZE/2)<1e-5)
    assert.ok(Math.abs(pos.getZ(i)-z)<1e-5)
  }
  setSpineSlot(geo,'12',191)
  const outgoing=geo.clone()
  setSpineSlot(geo,'5')
  for(let i=0;i<pos.count;i++){
    assert.equal(outgoing.getAttribute('tile').getX(i),191)
    assert.equal(outgoing.getAttribute('tile').getY(i),12)
    assert.equal(geo.getAttribute('tile').getX(i),-2)
    assert.equal(geo.getAttribute('tile').getY(i),5)
  }
  drawFallback(ctx,'0','测试',false,{naturalWidth:300,naturalHeight:200})
  assert.deepEqual(images[0].slice(1),[50,0,200,200,0,0,44,44])
  assert.deepEqual(images[1].slice(1),[418,2])
  drawFallback(ctx,'1','缺图',true)
  assert.deepEqual(clears.at(-1),[416,0,48,48])
  assert.equal(images.length,2)
})

function dossierFixture(){
  const {buildSync}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const out=buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/scene.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',external:['three'],loader:{'.glb':'empty'},
  })
  const mod={exports:{}}
  let finishDecode
  class Image { decode(){return new Promise(resolve=>{finishDecode=resolve})} }
  vm.runInNewContext(out.outputFiles[0].text,{module:mod,exports:mod.exports,require,performance,Image})
  const track={id:'4',title:'Fifth',coverUrl:'cover-5'}
  const scene=Object.assign(Object.create(mod.exports.ArchiveScene.prototype),{
    selectedRecord:0,catalog:{collections:[],records:[{track},{track:{id:'5',title:'Sixth'}}]},
    mediaArchive:track,mediaCover:{visible:true},mediaCoverTexture:{},coverGeneration:0,
    mediaLabel:{visible:false},labelDirty:false,lastLabelKey:'',
    targetDetail:0,lift:{value:0.4},mediaFromLibrary:true,mediaProgressPaint:0,
    drawLabel(){},paintTopSpine(){},renderState:{invalidate(){}},
  })
  return {scene,track,finishDecode:()=>finishDecode()}
}

test('左侧歌名标签在选中浏览、抽取与归档全程一直显示，切歌更新、滑行暂缓、空队列隐藏',()=>{
  const {scene}=dossierFixture()
  const titles=[]
  scene.drawLabel=()=>titles.push(scene.mediaArchive.title)
  scene.loadMediaCover=()=>{}
  scene.detail=0
  scene.syncMediaDossier()
  assert.equal(scene.mediaLabel.visible,true)
  assert.equal(titles.at(-1),'Fifth')
  scene.targetDetail=1
  scene.syncMediaDossier()
  assert.equal(scene.mediaLabel.visible,true)
  scene.targetDetail=0
  for(const detail of [1,0.04,0.031,0.029,0]){
    scene.detail=detail
    scene.updateMediaDossier()
    scene.syncMediaDossier()
    assert.equal(scene.mediaLabel.visible,true)
  }
  scene.selectedRecord=1
  scene.syncMediaDossier()
  assert.equal(scene.mediaLabel.visible,true)
  assert.equal(titles.at(-1),'Sixth')
  const countBeforeGlide=titles.length
  scene.dragTrack={lane:0,row:0}
  scene.selectedRecord=0
  scene.syncMediaDossier()
  assert.equal(scene.mediaLabel.visible,false)
  assert.equal(scene.labelDirty,true)
  assert.equal(titles.length,countBeforeGlide)
  scene.dragTrack=null
  scene.syncMediaDossier()
  assert.equal(scene.mediaLabel.visible,true)
  assert.equal(scene.labelDirty,false)
  assert.equal(titles.at(-1),'Fifth')
  scene.catalog.records=[]
  scene.syncMediaDossier()
  assert.equal(scene.mediaLabel.visible,false)
})

test('正方形封面跨过归档阈值仍在原卡上，切到缺图歌曲时拒绝迟到的旧图',async()=>{
  const {scene,track,finishDecode}=dossierFixture()
  for(const detail of [1,0.1,0.041,0.04,0.02,0]){
    scene.detail=detail
    scene.updateMediaDossier()
    assert.equal(scene.mediaCover.visible,true)
  }
  scene.syncMediaDossier()
  assert.equal(scene.mediaCover.visible,true)
  const pending=scene.loadMediaCover(track.coverUrl,true)
  scene.selectedRecord=1
  scene.syncMediaDossier()
  assert.equal(scene.mediaCover.visible,false)
  finishDecode()
  await pending
  assert.equal(scene.lastCoverImage,undefined)
  assert.equal(scene.mediaCover.visible,false)
})

test('换句只更新小纹理，重复进度不重绘，关掉歌词后立即撤下当前句',()=>{
  const {SpineInk,SpineAtlas,THREE}=spineFixture()
  const ink=new SpineInk(),atlas=new SpineAtlas(new THREE.Scene(),ink)
  const before=atlas.texture.version
  assert.equal(ink.setLine('1','测试','第一句',false),true)
  const painted=ink.texture.version
  assert.equal(ink.setLine('1','测试','第一句',false),false)
  assert.equal(ink.texture.version,painted)
  assert.equal(ink.setLine('1','测试','第二句',false),true)
  assert.equal(ink.texture.version,painted+1)
  assert.equal(ink.active.value,1)
  assert.equal(ink.setLine('1','测试','',false),true)
  assert.equal(ink.active.value,-1)
  assert.equal(atlas.texture.version,before)
  let disposed=0
  ink.texture.addEventListener('dispose',()=>disposed++)
  ink.dispose()
  assert.equal(disposed,1)
})

test('长队列复用图集槽位时，上传前不显示被淘汰的封面或歌名',()=>{
  const {SpineInk,SpineAtlas,THREE}=spineFixture()
  const atlas=new SpineAtlas(new THREE.Scene(),new SpineInk())
  const records=Array.from({length:525},(_,i)=>({track:{id:String(i),title:'Track '+i}}))
  const catalog={records,columnFiles:()=>records.map((_,i)=>i)}
  const source=new THREE.InstancedMesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial(),512)
  atlas.preload(catalog,250)
  atlas.flushTexture(undefined,true)
  const cells=[{lane:0,row:536}]
  atlas.update(cells,source,catalog,cells[0],true,undefined,true)
  assert.equal(atlas.mesh.instanceMatrix,source.instanceMatrix)
  assert.equal(atlas.getUploadedSlot('524'),null)
  assert.equal(atlas.tiles.getX(0),-1)
  atlas.update(cells,source,catalog,cells[0],false)
  assert.equal(atlas.tiles.getX(0),atlas.getUploadedSlot('524').slot)
  assert.equal(atlas.tiles.getY(0),524)
  atlas.clear()
  assert.equal(atlas.mesh.count,0)
  assert.equal(atlas.getUploadedSlot('524'),null)
})

test('滑动按槽位更新标题与封面，每批只重建一次 mipmap，换图不重复上传标题',()=>{
  const {SpineInk,SpineAtlas,THREE,ctx}=spineFixture()
  const atlas=new SpineAtlas(new THREE.Scene(),new SpineInk())
  const records=Array.from({length:525},(_,i)=>({track:{id:String(i),title:'Track '+i}}))
  atlas.preload({records},250)
  atlas.flushTexture(undefined,true)
  const calls=[],props={__version:atlas.texture.version,__webglTexture:{}}
  ctx.getImageData=(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)})
  const gl={pixelStorei(){},texSubImage2D(t,l,x,y,w,h){calls.push([x,y,w,h])},generateMipmap(){calls.push('mip')}}
  const renderer={properties:{get:()=>props},capabilities:{maxTextureSize:4096},getContext:()=>gl,
    state:{activeTexture(){},bindTexture(){},unbindTexture(){}}}
  const before=atlas.stateVersion
  const tile=atlas.ensureTile('524','New','',new Set())
  assert.equal(atlas.getUploadedSlot('524'),null)
  assert.equal(atlas.flushTexture(renderer),true)
  assert.notEqual(atlas.stateVersion,before)
  assert.equal(atlas.texture.version,props.__version)
  const slot=tile.slot
  const cover=[3328+48*(slot%13),2048-48*(1+Math.floor(slot/13)),48,48]
  assert.deepEqual(calls,[[416*(slot%8),2048-32*(1+Math.floor(slot/8)),416,32],cover,'mip'])
  calls.length=0
  tile.coverDrawn=true
  atlas.textureDirty=true
  assert.equal(atlas.flushTexture(renderer),true)
  assert.equal(atlas.flushTexture(renderer),false)
  assert.deepEqual(calls,[cover,'mip'])
  assert.equal(tile.coverUploaded,true)
  calls.length=0
  atlas.clear()
  atlas.preload({records},0,1)
  assert.equal(atlas.flushTexture(renderer,true),true)
  assert.deepEqual(calls,[[0,2016,416,32],[3328,2000,48,48],'mip'])
  assert.equal(atlas.texture.version,props.__version)
  atlas.setDark(true)
  assert.equal(atlas.flushTexture(renderer,true),true)
  assert.equal(atlas.texture.version,props.__version+1)
  props.__version=atlas.texture.version
  props.__webglTexture=undefined
  atlas.ensureTile('523','Next','',new Set())
  assert.equal(atlas.flushTexture(renderer),true)
  assert.equal(atlas.texture.version,props.__version+1)
})

test('同一曲目在短队列循环出现时只给最近一份档案印歌词',()=>{
  const {SpineInk,SpineAtlas,THREE}=spineFixture()
  const ink=new SpineInk(),atlas=new SpineAtlas(new THREE.Scene(),ink)
  const records=[{track:{id:'0',title:'一'}},{track:{id:'1',title:'二'}}]
  const catalog={records,laneCount:1,columnFiles:()=>[0,1],fileLocation:i=>({row:12+i,lane:0})}
  const source=new THREE.InstancedMesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial(),512)
  atlas.preload(catalog,0)
  atlas.flushTexture(undefined,true)
  const cells=[{lane:0,row:13},{lane:0,row:15},{lane:1,row:13}]
  ink.setLine('1','二','歌词',false)
  atlas.update(cells,source,catalog,cells[0],true)
  assert.deepEqual(cells.map((_,i)=>atlas.tiles.getY(i)),[1,-1,-1])
  atlas.update(cells,source,catalog,cells[2],true)
  assert.deepEqual(cells.map((_,i)=>atlas.tiles.getY(i)),[-1,-1,1])
})

test('ArchiveVault 在卸载时立即落盘尚未触发防抖的偏好和单曲设置',()=>{
  const saved={}
  const vault=new ArchiveVault({set:async(k,v)=>{saved[k]=v}})
  vault.savePrefs({dark:true,quality:'ultra',rhythm:'wave',entrance:'sea',typeface:'book',ambient:true,adaptiveColor:true,spineLyric:true})
  vault.patchSong('netease:99',{accent:'#2e7d9b',eqPreset:'vocal'})
  assert.equal(saved.prefs,undefined)
  assert.equal(saved.songNotes,undefined)
  vault.dispose()
  assert.equal(saved.prefs?.dark,true)
  assert.equal(saved.prefs?.spineLyric,true)
  assert.equal(saved.songNotes?.['netease:99']?.accent,'#2e7d9b')
  assert.equal(saved.songNotes?.['netease:99']?.eqPreset,'vocal')
})

test('SpineAtlas 切换明暗主题时无视下载节流与移动延迟立即上传文字贴图',()=>{
  const {SpineInk,SpineAtlas,THREE}=spineFixture()
  const ink=new SpineInk(),atlas=new SpineAtlas(new THREE.Scene(),ink)
  const records=[{track:{id:'0',title:'晴天'}}]
  const catalog={records,laneCount:1,columnFiles:()=>[0],fileLocation:()=>({row:12,lane:0})}
  atlas.preload(catalog,0)
  atlas.flushTexture(undefined,true)
  atlas.requests.set(atlas.cache.get('0'),Infinity)
  atlas.setDark(true)
  assert.equal(atlas.flushTexture(undefined,false,true),true)
  assert.equal(atlas.flushTexture(undefined,false,true),false)
})

test('开场动画遵循 25fps PV 关键帧轨迹、故障闪跳与核心闪光，且不含原版角色名',()=>{
  const {buildSync}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const out=buildSync({
    entryPoints:[fileURLToPath(new URL('../src/startup/boot-motion.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',
  })
  const mod={exports:{}}
  vm.runInNewContext(out.outputFiles[0].text,{module:mod,exports:mod.exports})
  const {bootMotion,BOOT_DURATION,VIDEO_START_TIME}=mod.exports
  assert.ok(BOOT_DURATION>19 && BOOT_DURATION<21,'从有效首帧起算总时长应与 PV 匹配')
  const sAccess=bootMotion(7.2-VIDEO_START_TIME)
  assert.equal(sAccess.step,'access')
  assert.ok(sAccess.access.length>0 && 'ACCESS PERMISSION REQUIRED'.startsWith(sAccess.access))
  const sAuth=bootMotion(13.8-VIDEO_START_TIME)
  assert.equal(sAuth.step,'auth')
  assert.match(sAuth.auth,/FOLIA ARCHIVE/)
  assert.doesNotMatch(sAuth.auth,/JOYCE MOORE/i,'不得保留未经授权的游戏角色名')
  const sGlitch=bootMotion(525/25-VIDEO_START_TIME)
  assert.equal(sGlitch.ringScale,1.94,'第 525 帧应触发扫描圆环故障缩放')
  assert.ok(sGlitch.ringBlur>2)
  const sCoreFlash=bootMotion(546/25-VIDEO_START_TIME)
  assert.ok(sCoreFlash.coreRadius>40,'第 546 帧应触发扫描核心大闪光')
  const sWelcome=bootMotion(24.0-VIDEO_START_TIME)
  assert.equal(sWelcome.step,'welcome')
  assert.equal(sWelcome.companyVisible,true)
  assert.ok(sWelcome.highlight>0.5,'欢迎页应展开黑底高亮擦入')
  const sEnd=bootMotion(BOOT_DURATION)
  assert.equal(sEnd.white,1)
})

test('ArchiveDrawCoverage 与 ArchiveShadowCoverage 仅向颜色通道提交视锥内卡片并保持画外投射阴影',()=>{
  const {buildSync}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const THREE=require('three')
  const out=buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/archive-draw-coverage.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',external:['three'],
  })
  const mod={exports:{}}
  vm.runInNewContext(out.outputFiles[0].text,{module:mod,exports:mod.exports,require:id=>id==='three'?THREE:require(id)})
  const {ArchiveDrawCoverage,ArchiveShadowCoverage}=mod.exports
  const cam=new THREE.PerspectiveCamera(30,16/9,5,100)
  cam.position.set(0,5,30)
  cam.lookAt(0,0,0)
  cam.updateMatrixWorld()
  cam.updateProjectionMatrix()
  const drawCov=new ArchiveDrawCoverage()
  drawCov.update(cam)
  assert.equal(drawCov.contains(0,0,0),true,'视锥中心卡片应保留绘制')
  assert.equal(drawCov.contains(80,0,0),false,'视锥外卡片应被裁剪跳过颜色通道')
  const src=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial(),4)
  src.castShadow=true
  const shadowCov=new ArchiveShadowCoverage(src)
  assert.equal(src.castShadow,false,'原网格应让渡阴影投射给独立阴影覆盖体')
  assert.equal(shadowCov.mesh.castShadow,true)
  assert.equal(shadowCov.mesh.userData.excludeFromAO,true,'影子专用网格应跳过 AO 通道')
  shadowCov.begin()
  shadowCov.add(new THREE.Matrix4())
  shadowCov.add(new THREE.Matrix4().makeTranslation(5,0,0))
  assert.equal(shadowCov.commit(),true)
  assert.equal(shadowCov.mesh.count,2)
  shadowCov.mesh.onBeforeRender()
  assert.equal(shadowCov.mesh.count,0,'颜色通道渲染前应提交 0 三角形')
  shadowCov.mesh.onAfterRender()
  assert.equal(shadowCov.mesh.count,2,'颜色通道渲染后应恢复真实阴影实例数')
})

test('RollingText 在关闭动画或同值时直切且在开启动画时触发平滑过渡',()=>{
  const {transformSync}=require('esbuild')
  const src=transformSync(readFileSync(new URL('../src/rolling-text.ts',import.meta.url),'utf8'),{loader:'ts',format:'cjs',target:'es2022'}).code
  const mod={exports:{}}
  let created=0,animatedCalls=0
  const makeEl=()=>{
    const el={
      className:'',textContent:'',children:[],
      classList:{add(){}},
      setAttribute(){},
      remove(){},
      replaceChildren(...nodes){this.children=nodes},
      animate(){animatedCalls++;return {cancel(){},onfinish:null}},
    }
    return el
  }
  vm.runInNewContext(src,{module:mod,exports:mod.exports,document:{createElement(){created++;return makeEl()}}})
  const {RollingText}=mod.exports
  const host=makeEl()
  const roller=new RollingText(host)
  roller.setText('RL / 0001',false,1)
  assert.equal(host.textContent,'RL / 0001')
  assert.equal(animatedCalls,0)
  roller.setText('RL / 0002',true,1)
  assert.equal(created,2,'开启动画时应生成进/出双层节点')
  assert.equal(animatedCalls,2,'应同时驱动旧值滚出与新值滚入动画')
  roller.setText('RL / 0003',false,1)
  assert.equal(host.textContent,'RL / 0003','高速滑行直切应立刻覆盖文本')
  roller.dispose()
})

test('ArchiveVault 可持久化双界面风格 uiStyle，非法值自动回退为默认 pv',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const mem=new Map()
  const storage={get:async k=>mem.get(k),set:async(k,v)=>mem.set(k,structuredClone(v))}
  const v1=new ArchiveVault(storage)
  v1.savePrefs({uiStyle:'card',dark:false,quality:'high',rhythm:'wave',entrance:'sea',typeface:'lab'})
  t.mock.timers.tick(400)
  const loaded={uiStyle:'pv'}
  await new ArchiveVault(storage).load(loaded)
  assert.equal(loaded.uiStyle,'card','保存音乐卡片风格后应可准确读回')
  v1.savePrefs({uiStyle:'invalid'})
  v1.dispose()
  const fallback={uiStyle:'card'}
  await new ArchiveVault(storage).load(fallback)
  assert.equal(fallback.uiStyle,'pv','非法风格值应安全回退为默认 PV 原版界面')
})

test('视锥裁剪列表收缩时 deferUpload=true 仍实时对齐每个实例的封面槽位且不触发贴图上传',()=>{
  const {SpineInk,SpineAtlas,THREE}=spineFixture()
  const ink=new SpineInk(),atlas=new SpineAtlas(new THREE.Scene(),ink)
  const records=[0,1,2,3].map(i=>({track:{id:String(i),title:'曲目 '+i,coverUrl:''}}))
  const catalog={records,laneCount:1,columnFiles:()=>[0,1,2,3],fileLocation:i=>({row:12+i,lane:0})}
  const source=new THREE.InstancedMesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial(),16)
  atlas.preload(catalog,0)
  atlas.flushTexture(undefined,true)
  const full=[{lane:0,row:12},{lane:0,row:13},{lane:0,row:14},{lane:0,row:15}]
  atlas.update(full,source,catalog,full[0],true,undefined,false)
  const slotsBefore=full.map((_,i)=>atlas.tiles.getX(i))
  // 模拟播放过渡镜头推进时首张卡片移出视锥，列表收缩并重排下标
  const cropped=full.slice(1)
  const verBefore=atlas.texture.version
  atlas.update(cropped,source,catalog,full[0],true,undefined,true)
  assert.equal(atlas.mesh.count,3,'实例数应实时收缩对齐')
  assert.deepEqual(cropped.map((_,i)=>atlas.tiles.getX(i)),slotsBefore.slice(1),'每张背景卡片的封面槽位应严格跟随自身移动绝不乱切换')
  assert.equal(atlas.texture.version,verBefore,'过渡期 deferUpload=true 不应触发贴图上传')
})

test('自定义 SVG 安全清洗器彻底拦截脚本与外链并保留合法矢量深浅色适配',()=>{
  const {buildSync}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const out=buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/brand.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',
  })
  const mod={exports:{}}
  vm.runInNewContext(out.outputFiles[0].text,{module:mod,exports:mod.exports})
  const {
    sanitizeCustomSvg,
    validateCustomPngDataUrl,
    isPngMagicBytes,
    resolveLogoPreset,
    renderBrandMarkMarkup,
    renderLabelMarkDataUrl,
    HAS_OFFICIAL_FAN_MARK,
  }=mod.exports

  assert.equal(HAS_OFFICIAL_FAN_MARK,false)
  const malicious=[
    '<svg viewBox="0 0 10 10"><script>alert(1)</script><path d="M0 0h10"/></svg>',
    '<svg viewBox="0 0 10 10"><path d="M0 0h10" onload="alert(1)"/></svg>',
    '<svg viewBox="0 0 10 10"><foreignObject width="10" height="10"></foreignObject></svg>',
    '<svg viewBox="0 0 10 10"><image href="https://evil.example/a.png"/></svg>',
    '<svg viewBox="0 0 10 10"><use href="https://evil.example/x.svg#a"/></svg>',
    '<svg viewBox="0 0 10 10"><style>@import url(https://evil.example/x.css);</style><path d="M0 0h10"/></svg>',
    '<svg viewBox="0 0 10 10"><a href="javascript:alert(1)"><path d="M0 0h10"/></a></svg>',
    '<?xml-stylesheet type="text/css" href="https://evil.example/x.css"?><svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>',
    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>',
  ]
  for(const bad of malicious){
    const res=sanitizeCustomSvg(bad)
    assert.equal(res.ok,false,'必须拦截恶意 SVG: '+bad.slice(0,48))
  }

  const good='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="none" stroke="#000000" stroke-width="6"/></svg>'
  const cleaned=sanitizeCustomSvg(good)
  assert.equal(cleaned.ok,true,'带标准 W3C xmlns 的合法 SVG 必须正常放行')
  assert.match(cleaned.svg,/stroke="currentColor"/,'单色纯黑 SVG 应自动转为 currentColor 适配深浅色')
  assert.equal(cleaned.viewBox,'0 0 100 100')

  // 无显式 fill 的单色图标与 Inkscape/Illustrator 导出的标准头部命名空间 SVG
  const implicitBlack='<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 24 24"><path d="M3 12h18"/></svg>'
  const cleanedImplicit=sanitizeCustomSvg(implicitBlack)
  assert.equal(cleanedImplicit.ok,true,'Inkscape/Illustrator 导出的标准本地 SVG 不应被误拦')
  assert.match(cleanedImplicit.svg,/fill="currentColor"/,'无显式 fill 的单色 SVG 应补齐 fill="currentColor" 适配暗色主题')
  assert.match(cleanedImplicit.svg,/preserveAspectRatio="xMidYMid meet"/,'清洗后应保持等比居中缩放')
  assert.doesNotMatch(cleanedImplicit.svg,/inkscape/,'序列化后应剥离非标准命名空间')

  // 彩色多色 SVG 保持原色不被误改
  const multiColor='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32"><rect width="32" height="32" fill="#e65100"/><circle cx="48" cy="16" r="12" fill="#1e88e5"/></svg>'
  const cleanedColor=sanitizeCustomSvg(multiColor)
  assert.equal(cleanedColor.ok,true)
  assert.match(cleanedColor.svg,/fill="#e65100"/)
  assert.match(cleanedColor.svg,/fill="#1e88e5"/)
  assert.doesNotMatch(cleanedColor.svg,/fill="currentColor"/,'多色 SVG 不应覆盖原色')

  assert.equal(isPngMagicBytes(new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0])),true)
  assert.equal(isPngMagicBytes(new Uint8Array([0xff,0xd8,0xff,0xe0,0,0,0,0])),false)
  assert.equal(validateCustomPngDataUrl('data:image/png;base64,iVBORw0KGgo=').ok,true)
  assert.equal(validateCustomPngDataUrl('data:image/svg+xml;base64,PHN2Zz4=').ok,false)

  // 旧标志迁移与空自定义自动回退
  assert.equal(resolveLogoPreset('default',null),'default')
  assert.equal(resolveLogoPreset('original',null),'default')
  assert.equal(resolveLogoPreset('minimal',null),'minimal')
  assert.equal(resolveLogoPreset('custom',null),'default','未导入自定义素材时应安全回退默认标志')
  const customSvg={kind:'svg',data:cleaned.svg,name:'test.svg',viewBox:'0 0 100 100'}
  assert.equal(resolveLogoPreset('custom',customSvg),'custom')
  assert.equal(renderBrandMarkMarkup({preset:'original'}),renderBrandMarkMarkup({preset:'default'}))
  assert.match(renderBrandMarkMarkup({preset:'minimal'}),/r="56"/)
  assert.match(renderBrandMarkMarkup({preset:'custom',custom:customSvg}),/custom-logo-svg/)
  const labelUrl=renderLabelMarkDataUrl({preset:'custom',custom:{kind:'svg',data:cleanedColor.svg,name:'color.svg',viewBox:'0 0 64 32'}})
  assert.match(labelUrl,/^data:image\/svg\+xml/)
  assert.match(decodeURIComponent(labelUrl),/width="310" height="155"/,'3D 卡片标签 SVG 应按 viewBox 等比生成高清尺寸')
})

test('ArchiveVault 可持久化终端标志预设与本地自定义素材，并支持恢复默认清空',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const mem=new Map()
  const storage={get:async k=>mem.get(k),set:async(k,v)=>mem.set(k,structuredClone(v))}
  const v1=new ArchiveVault(storage)
  v1.savePrefs({logoPreset:'minimal',uiStyle:'pv',dark:true})
  v1.setCustomLogo({kind:'svg',data:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10"/></svg>',name:'my.svg',viewBox:'0 0 10 10'})
  t.mock.timers.tick(400)
  const v2=new ArchiveVault(storage)
  const loadedPrefs={logoPreset:'default'}
  await v2.load(loadedPrefs)
  assert.equal(loadedPrefs.logoPreset,'minimal','重启后应恢复上次选择的终端标志预设')
  assert.equal(v2.getCustomLogo()?.name,'my.svg','重启后应恢复本地自定义标志素材')
  v2.setCustomLogo(null)
  v2.savePrefs({...loadedPrefs,logoPreset:'default'})
  v2.dispose()
  const v3=new ArchiveVault(storage)
  const resetPrefs={logoPreset:'original'}
  await v3.load(resetPrefs)
  assert.equal(resetPrefs.logoPreset,'default')
  assert.equal(v3.getCustomLogo(),null,'恢复默认后应清空自定义素材')
})

test('大歌单封面合图具备 512+ 槽位零淘汰能力、先画后传原子顺序及落回卡防覆盖保护',()=>{
  const spinesSrc=readFileSync(new URL('../src/scene/spines.ts',import.meta.url),'utf8')
  const sceneSrc=readFileSync(new URL('../src/scene/scene.ts',import.meta.url),'utf8')

  const num=name=>{
    const m=spinesSrc.match(new RegExp(`const\\s+${name}\\s*=\\s*(\\d+)`))
    assert.ok(m,`spines.ts 应定义常量 ${name}`)
    return Number(m[1])
  }
  const cols=num('COLS'), rows=num('ROWS'), tileW=num('TILE_W'), tileH=num('TILE_H')
  const artCols=num('ART_COLS'), artSize=num('ART_SIZE')
  const slots=cols*rows
  const atlasW=cols*tileW+artCols*artSize
  const atlasH=rows*tileH
  assert.ok(slots>=512,`合图槽位数应 >= 512 以覆盖 350+ 首歌单零淘汰，实际 ${slots}`)
  assert.ok(atlasW<=4096 && atlasH<=2048,`合图尺寸 ${atlasW}x${atlasH} 应在 WebGL2 4096x2048 安全范围内`)
  assert.ok(artCols*Math.floor(atlasH/artSize)>=slots,'右侧封面区网格应能容纳全部槽位不越界')

  // 验证 update() 中先 ensureTile 再 flushTexture，杜绝同帧先约上传后覆盖画布引发串图
  const updateBody=spinesSrc.slice(spinesSrc.indexOf('update('))
  const ensureIdx=updateBody.indexOf('this.ensureTile(')
  const flushIdx=updateBody.indexOf('this.flushTexture(')
  assert.ok(ensureIdx>0 && flushIdx>ensureIdx,'SpineAtlas.update 必须先完成 ensureTile 槽位分配再调用 flushTexture')
  assert.match(spinesSrc,/priorityQueue/,'应具备可见区封面优先下载队列')
  assert.match(spinesSrc,/coverUploaded/,'应追踪新封面是否已上传，避免滑行中已下载封面迟迟不刷出')
  assert.match(spinesSrc,/touchTile/,'应使用 LRU 续命而非 FIFO 淘汰')

  // 验证 scene.ts 传入落回卡保护名单、区分严格延迟（launch）与滑行节流，并纳入帧缓存版本
  assert.match(sceneSrc,/outgoingProtected/,'scene.ts 应把正在落回的卡片加入槽位防覆盖保护名单')
  assert.match(sceneSrc,/strictDeferUpload\s*=\s*Boolean\(this\.launch\)/,'仅在 launch 过渡期严格禁用上传，滑行期允许节流刷出新歌')
  assert.match(sceneSrc,/this\.spines\.stateVersion/,'RenderState 静止帧复用应追踪 SpineAtlas 版本变化')
})

test('从全屏歌词退出返回卡片页时定位到当前播放曲目并重播卡片入场动画',()=>{
  const termSrc=readFileSync(new URL('../src/terminal.mjs',import.meta.url),'utf8')
  assert.match(termSrc,/function focusPlayingTrack\(\)/,'应独立封装定位当前播放曲目逻辑')
  assert.match(termSrc,/function playReturnEntrance\(\)/,'应封装返回入场动画入口')
  assert.match(termSrc,/if\(prefs\.boot&&!reduced\)intro\(\)\s*else playReturnEntrance\(\)/,'非首次挂载（如从全屏歌词返回）应触发卡片入场动画')
  const body=termSrc.slice(termSrc.indexOf('function playReturnEntrance()'),termSrc.indexOf('function resize()'))
  const focusIdx=body.indexOf('focusPlayingTrack()')
  const snapIdx=body.indexOf('scene.snapToArchive()')
  const flushIdx=body.indexOf('scene.flushSpines()')
  const waveIdx=body.indexOf('scene.startArrivalWave()')
  assert.ok(focusIdx>0 && snapIdx>focusIdx && flushIdx>snapIdx && waveIdx>flushIdx,'返回入场必须按「定位当前播放曲目 -> 对齐基准镜头 -> 刷齐封面合图 -> 启动海浪入场」顺序执行')
  assert.match(termSrc,/const returningFromHidden=wasHiddenBox/,'容器尺寸微调不得误触发返回入场，仅在真正从隐藏恢复时触发')
})

test('默认强调色为经典莱茵橙，设置面板移除色彩意境并提供边缘质感双选（默认高清锐利）',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {resolveMoodAccent,DEFAULT_LIGHT_ACCENT,DEFAULT_DARK_ACCENT}=await import('../src/personalize.mjs')
  assert.equal(DEFAULT_LIGHT_ACCENT,'#c9621d','亮色默认应为经典莱茵橙')
  assert.equal(DEFAULT_DARK_ACCENT,'#f2a35e','暗色默认应为经典莱茵橙')
  const defLight=resolveMoodAccent({customAccent:'',aiTheme:{accentColor:'#b84a5e'},dark:false})
  assert.equal(defLight.accent,DEFAULT_LIGHT_ACCENT,'默认固定经典莱茵橙')

  const termSrc=readFileSync(new URL('../src/terminal.mjs',import.meta.url),'utf8')
  assert.ok(!termSrc.includes('色彩意境') && !termSrc.includes('adaptiveColor'),'设置面板应已移除色彩意境选项')
  assert.match(termSrc,/data-pref="aaStyle" data-value="crisp"/,'应提供默认高清锐利抗锯齿风格')
  assert.match(termSrc,/data-pref="aaStyle" data-value="soft"/,'应提供可选柔和抗锯齿风格')

  const mem=new Map()
  const storage={get:async k=>mem.get(k),set:async(k,v)=>mem.set(k,structuredClone(v))}
  const v1=new ArchiveVault(storage)
  v1.savePrefs({aaStyle:'soft',quality:'high',uiStyle:'pv'})
  t.mock.timers.tick(300)
  const v2=new ArchiveVault(storage)
  const loaded={aaStyle:'crisp'}
  await v2.load(loaded)
  assert.equal(loaded.aaStyle,'soft','边缘质感选择应可持久化恢复')
  const v3=new ArchiveVault(storage)
  v3.savePrefs({aaStyle:'invalid'})
  t.mock.timers.tick(300)
  const fallback={aaStyle:'soft'}
  await v3.load(fallback)
  assert.equal(fallback.aaStyle,'crisp','非法值应回退为默认高清锐利')
  v1.dispose();v2.dispose();v3.dispose()
})

test('旧标志设置回退到默认，不改变画质和本地存储',async()=>{
  const saved={logoPreset:'original',quality:'original'}
  const vault=new ArchiveVault({get:k=>k==='prefs'?saved:null})
  const prefs={}
  await vault.load(prefs)
  assert.equal(prefs.logoPreset,'default')
  assert.equal(prefs.quality,'original')
  assert.equal(saved.logoPreset,'original')
  vault.dispose()
})

function coverFixture(){
  let now=0
  const requests=[]
  class Image{
    set src(url){this.url=url;requests.push(this)}
    removeAttribute(){this.cancelled=true}
    succeed(){this.naturalWidth=this.naturalHeight=64;this.onload?.()}
  }
  const {SpineInk,SpineAtlas,THREE}=spineFixture({Image,performance:{now:()=>now}})
  const atlas=new SpineAtlas(new THREE.Scene(),new SpineInk())
  const mesh=new THREE.InstancedMesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial(),32)
  const records=Array.from({length:24},(_,i)=>({track:{id:String(i),title:String(i),coverUrl:'pic-'+i}}))
  const catalog={records,columnFiles:lane=>Array.from({length:12},(_,i)=>lane*12+i)}
  const frame=(time,lane,rows)=>{
    now=time
    atlas.update(rows.map(row=>({lane,row:row+12})),mesh,catalog,{lane,row:12},true)
  }
  return {requests,atlas,frame,records}
}

test('队列不变时补上迟到的封面，复用原槽位且只请求一次',()=>{
  const {requests,atlas,frame,records}=coverFixture()
  records[0].track.coverUrl=''
  frame(0,0,[0])
  const tile=atlas.cache.get('0')
  assert.equal(requests.length,0)
  records[0].track.coverUrl='late-cover'
  frame(240,0,[0,0])
  frame(260,0,[0])
  assert.deepEqual(requests.map(r=>r.url),['late-cover'])
  requests[0].succeed()
  frame(330,0,[0])
  assert.equal(atlas.cache.get('0'),tile)
  assert.ok(tile.coverUploaded)
  atlas.clear()
})

test('快滑换列优先补当前列，超时和旧请求回调不能覆盖新图',()=>{
  const {requests,atlas,frame}=coverFixture()
  frame(0,0,[0,1,2,3,4,5,6,7,8,9,10,11])
  const late=requests[0].onload
  assert.equal(requests.length,8)
  frame(100,1,[3,2,1,0,12])
  assert.equal(requests.length,8)
  frame(1250,1,[3,2,1,0,12])
  assert.deepEqual(requests.slice(8).map(r=>r.url),['pic-12','pic-13','pic-14'])
  assert.equal(atlas.requests.size,8)
  requests[0].naturalWidth=64
  late()
  assert.equal(atlas.cache.get('0').coverPending,false)
  assert.equal(atlas.requests.size,8)
  requests[8].succeed()
  frame(1280,1,[0,1,2,3])
  assert.equal(atlas.cache.get('12').coverUploaded,true)
  frame(6500,1,[0,1,2,3])
  assert.equal(requests[9].cancelled,true)
  frame(7200,1,[0,1,2,3])
  assert.equal(requests.filter(r=>r.url==='pic-13').length,2)
  atlas.clear()
  assert.equal(atlas.requests.size,0)
})

test('缩略图只在可见时有限重试，高清封面可补回同一首歌的灰框',()=>{
  const {requests,atlas,frame,records}=coverFixture()
  records[1].track.coverUrl=''
  frame(0,0,[0,1])
  requests[0].onerror()
  frame(600,0,[0,1])
  frame(750,0,[1])
  assert.equal(requests.length,1)
  frame(800,0,[0,1])
  requests[1].onerror()
  frame(2800,0,[0,1])
  requests[2].onerror()
  frame(12000,0,[0,1])
  assert.equal(requests.length,3)
  const hd={naturalWidth:256,naturalHeight:256}
  atlas.supplyCover('0','other',hd)
  assert.equal(atlas.cache.get('0').coverDrawn,false)
  atlas.supplyCover('0','pic-0',hd)
  frame(12050,0,[0,1])
  assert.equal(atlas.cache.get('0').coverUploaded,true)
  assert.equal(atlas.cache.get('1').coverDrawn,false)
  assert.equal(requests.length,3)
})

test('SpineAtlas 封面加载失败或已解码待绘制时不每帧重复请求，杜绝重试风暴',()=>{
  let requests=0
  const {SpineInk,SpineAtlas,THREE}=spineFixture()
  const OrigImage=globalThis.Image
  // 使用带失败模拟的 Image 构造器拦截重复请求
  const {build}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const built=require('esbuild').buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/spines.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',external:['three'],
  })
  const makeCanvas=()=>({width:0,height:0,getContext:()=>({clearRect(){},fillRect(){},fillText(){},drawImage(){},measureText:s=>({width:s.length*8}),beginPath(){},moveTo(){},arcTo(){},closePath(){},clip(){},save(){},restore(){},stroke(){},createLinearGradient:()=>({addColorStop(){}})})})
  class MockFailImage{
    set src(v){
      requests++
      this._src=v
      if(v.includes('broken')) { this.naturalWidth=0; this.onerror?.() }
      else { this.naturalWidth=64; this.naturalHeight=64; this.onload?.() }
    }
    get src(){ return this._src||'' }
    removeAttribute(){ this._src='' }
  }
  const mod={exports:{}}
  vm.runInNewContext(built.outputFiles[0].text,{
    module:mod,exports:mod.exports,require:id=>id==='three'?THREE:require(id),
    document:{createElement:()=>makeCanvas()},Image:MockFailImage,performance:{now:()=>1000},
  })
  const ink=new mod.exports.SpineInk()
  const atlas=new mod.exports.SpineAtlas(new THREE.Scene(),ink)
  const records=[
    {track:{id:'0',title:'Broken Cover',coverUrl:'https://example.test/broken.jpg'}},
    {track:{id:'1',title:'Good Cover',coverUrl:'https://example.test/good.jpg'}},
  ]
  const catalog={records,columnFiles:()=>[0,1],fileLocation:i=>({lane:0,row:12+i,slot:i}),laneCount:1}
  const mesh=new THREE.InstancedMesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial(),8)
  const cells=[{lane:0,row:12},{lane:0,row:13}]
  // strictDefer=true 让已解码的 good.jpg 保持在 pendingCovers 未立即绘制，同时 broken.jpg 立即失败
  for(let f=0;f<8;f++){
    atlas.update(cells,mesh,catalog,cells[0],false,undefined,false,undefined,true)
  }
  assert.equal(requests,2,'坏封面失败后与已解码待绘封面均只能请求 1 次，不得每帧重复发起网络请求')
  globalThis.Image=OrigImage
})

test('全量深审安全与状态回归：协议过滤、零宽高防护、资源释放、拆解复位与搜索防竞态',async()=>{
  const {safeCover}=await import('../src/queue.mjs')
  assert.equal(safeCover('https://example.com/a.jpg'),'https://example.com/a.jpg')
  assert.equal(safeCover('data:image/png;base64,abc'),'data:image/png;base64,abc')
  assert.equal(safeCover('data:image/svg+xml,<svg/>'),'','safeCover 应拦截 data:image/svg+xml')
  assert.equal(safeCover('javascript:alert(1)'),'','safeCover 应拦截 javascript: 协议')

  const termSrc=readFileSync(new URL('../src/terminal.mjs',import.meta.url),'utf8')
  const sceneSrc=readFileSync(new URL('../src/scene/scene.ts',import.meta.url),'utf8')
  const viewerSrc=readFileSync(new URL('../src/scene/model-viewer.ts',import.meta.url),'utf8')
  const lightSrc=readFileSync(new URL('../src/scene/archive-lighting.ts',import.meta.url),'utf8')
  const depthSrc=readFileSync(new URL('../src/scene/shared-depth.ts',import.meta.url),'utf8')

  assert.match(termSrc,/root\.activeElement!==volInput/,'Shadow DOM 中应使用 root.activeElement 防止音量滑块回弹')
  assert.match(termSrc,/reqId!==omniReqId/,'全网搜歌应使用递增请求 ID 彻底消除异步竞态与越界覆写')
  assert.match(termSrc,/if\(host\.clientWidth<=0\|\|host\.clientHeight<=0\)/,'容器隐藏零宽高时 animate 应暂停渲染避免后台空转')
  assert.match(termSrc,/eqState\?\.mode\?\.kind==='mod'/,'手调 10 段自定义曲线时不得静默保存为原声 flat')
  assert.match(termSrc,/openPopover\|\|mode\|\|inField/,'设置/声学弹窗打开时应拦截底层快捷键穿透')
  assert.match(termSrc,/lostpointercapture/,'进度条与 EQ 滑块应监听 lostpointercapture 防止卡死')
  assert.match(sceneSrc,/if \(w <= 0 \|\| h <= 0\) return;/,'ArchiveScene.resize 应防止零宽高除零导致 camera NaN')
  assert.match(sceneSrc,/if \(!this\.targetDetail\) this\.decryption\.leave\(\);/,'取消或复位 launchTransition 时应退出透明解密态恢复磨砂')
  assert.match(lightSrc,/environmentTarget = envTarget/,'createArchiveLighting 应保留 PMREM target 供销毁释放')
  assert.match(depthSrc,/this\.packed\.dispose\(\)/,'SharedDepthAO.dispose 应显式释放 packed 深度纹理')
  assert.match(viewerSrc,/this\.setMotion\(reduced \? reducedMotion\(\) : fullMotion\(\)\)/,'ModelViewer.open 应遵守系统减弱动效偏好')
  assert.match(viewerSrc,/this\.finishClose\(false\)/,'ModelViewer.dispose 销毁期不应反向抢焦点')
})

test('双保险兼容回归：公开 API 优先、本地封面与真频谱安全兜底且清单元数据合法',async()=>{
  const manifest=JSON.parse(readFileSync(new URL('../mod.json',import.meta.url),'utf8'))
  assert.equal(manifest.folium,1,'mod.json 应声明 Folium 1 以保留本地歌单封面兼容层')
  assert.equal(manifest.repository,undefined,'Folium 1 清单不得包含仅 Folium 2 支持的 repository 字段')
  assert.equal(manifest.bugs,undefined,'Folium 1 清单不得包含仅 Folium 2 支持的 bugs 字段')

  const {probeAudioSignals}=await import('../src/queue.mjs')
  const pubArr=new Uint8Array([120,200,80])
  const pubSig=await probeAudioSignals({audio:{getSpectrum:()=>pubArr},host:{folia:'0.8.2'}})
  assert.equal(pubSig.kind,'public','存在公开 audio.getSpectrum 时应优先采用')
  assert.equal(pubSig.spectrum(),pubArr)
  const fallbackSig=await probeAudioSignals({host:{folia:'0.8.3'}})
  assert.deepEqual(fallbackSig,{},'非 0.8.2 或非 file: 环境下应安全降级为空对象且不抛错')

  const {fillPlaybackPulse}=await import('../src/spectrum.mjs')
  const samples=new Float32Array(128)
  fillPlaybackPulse(1.25,samples)
  let max=0
  for(const v of samples){
    assert.ok(Number.isFinite(v) && v>=0 && v<=1,'兜底播放律动值应在 0..1 内')
    if(v>max) max=v
  }
  assert.ok(max>0.2,'兜底播放态应产生清晰可感知的律动能量')
})

test('3D 画布防偶发空白回归：0x0 缓冲防护、webglcontextlost 恢复与切回前台强制重绘',()=>{
  const sceneSrc=readFileSync(new URL('../src/scene/scene.ts',import.meta.url),'utf8')
  const termSrc=readFileSync(new URL('../src/terminal.mjs',import.meta.url),'utf8')
  assert.match(sceneSrc,/const initW = Math\.max\(1, container\.clientWidth\)/,'ArchiveScene 构造阶段应防止 0 宽创建残废 FBO')
  assert.match(sceneSrc,/const initH = Math\.max\(1, container\.clientHeight\)/,'ArchiveScene 构造阶段应防止 0 高创建残废 FBO')
  assert.match(sceneSrc,/"webglcontextlost"[\s\S]*?event\.preventDefault\(\)/,'必须监听 webglcontextlost 并调用 preventDefault 允许上下文恢复')
  assert.match(sceneSrc,/get isContextLost\(\)/,'ArchiveScene 应暴露 isContextLost 供宿主循环监测')
  assert.match(sceneSrc,/invalidate\(\)/,'ArchiveScene 应暴露 invalidate 强制重绘')
  assert.match(termSrc,/next\.onContextLost=[\s\S]*?lostScene=true[\s\S]*?next\.dispose\(\)[\s\S]*?scheduleRecover\(0\)/,'失去上下文时释放旧实例并请求重建')
  assert.match(termSrc,/listen\(window,'focus'/, '窗口重新聚焦时应触发 wakeScene 强制重绘防清空透明')
  assert.match(termSrc,/scene\?\.invalidate\(\)/,'切回前台与窗口缩放时应强制失效 RenderState 重绘')
})

test('热休眠秒切复挂与入场期零后台纹理轰炸回归',()=>{
  const clientSrc=readFileSync(new URL('../src/client.mjs',import.meta.url),'utf8')
  const termSrc=readFileSync(new URL('../src/terminal.mjs',import.meta.url),'utf8')
  const sceneSrc=readFileSync(new URL('../src/scene/scene.ts',import.meta.url),'utf8')
  const spinesSrc=readFileSync(new URL('../src/scene/spines.ts',import.meta.url),'utf8')
  assert.match(clientSrc,/reused\.handle\.resume\(\)/,'切回首页时应直接复用热休眠实例而跳过 WebGL 重建')
  assert.match(clientSrc,/handle\.suspend\(\)/,'临时离开首页时应暂停渲染进入热休眠而非立即销毁上下文')
  assert.match(clientSrc,/STANDBY_TTL_MS/,'热休眠应设置空闲超时自动回收显存')
  assert.match(clientSrc,/destroyStandby\(\)/,'禁用或卸载模组时应立即彻底销毁休眠实例')
  assert.match(termSrc,/return \{suspend,resume\}/,'terminal.start 应暴露 suspend/resume 生命周期控制')
  assert.match(termSrc,/if\(signal\.aborted\|\|document\.hidden\|\|suspended\)return/,'休眠期间 animate 必须完全停转保持零消耗')
  assert.match(sceneSrc,/deferAtlasUpload = activeGlide \|\| cameraMoving \|\| liftMoving \|\| Boolean\(this\.entranceWave\)/,'海浪入场动画期间应开启纹理上传节流保护')
  assert.match(spinesSrc,/const BG_UPLOAD_INTERVAL_MS = 2400/,'屏幕外后台封面合批间隔应放宽以杜绝频繁 32MB 纹理上传卡顿')
})

test('安全与稳定性最小修复回归：SVG 驼峰保留与 ID 隔离、存储校验、音量 NaN 防护、FilmShot 降级与主循环容错',async()=>{
  const {buildSync}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const THREE=require('three')

  // 1. brand.ts: 驼峰标签/属性保留、ID 前缀隔离、防重名、实体解码与闭合栈校验、渲染兜底清洗
  const brandOut=buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/brand.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',
  })
  const brandMod={exports:{}}
  vm.runInNewContext(brandOut.outputFiles[0].text,{module:brandMod,exports:brandMod.exports})
  const {sanitizeCustomSvg,renderBrandMarkMarkup,renderLabelMarkDataUrl}=brandMod.exports

  const gradSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" preserveAspectRatio="xMinYMin meet"><defs><linearGradient id="title" gradientUnits="userSpaceOnUse" gradientTransform="rotate(45)"><stop offset="0%" stop-color="#c9621d"/><stop offset="100%" stop-color="#2e7d9b"/></linearGradient><clipPath id="art"><rect width="64" height="64"/></clipPath></defs><path d="M0 0h64v64H0z" fill="url(#title)" clip-path="url(#art)"/></svg>'
  const gradRes=sanitizeCustomSvg(gradSvg)
  assert.equal(gradRes.ok,true)
  assert.match(gradRes.svg,/<linearGradient\b/,'XML 驼峰标签 linearGradient 必须保留正确大小写')
  assert.match(gradRes.svg,/<clipPath\b/,'XML 驼峰标签 clipPath 必须保留正确大小写')
  assert.match(gradRes.svg,/gradientUnits="userSpaceOnUse"/,'驼峰属性 gradientUnits 必须保留正确大小写')
  assert.match(gradRes.svg,/gradientTransform="rotate\(45\)"/,'驼峰属性 gradientTransform 必须保留正确大小写')
  assert.match(gradRes.svg,/preserveAspectRatio="xMinYMin meet"/,'驼峰属性 preserveAspectRatio 必须保留正确大小写')
  assert.doesNotMatch(gradRes.svg,/\bid="title"/,'SVG ID 必须加前缀，避免撞名 Shadow DOM 的 #title')
  assert.doesNotMatch(gradRes.svg,/\bid="art"/,'SVG ID 必须加前缀，避免撞名 Shadow DOM 的 #art')
  assert.match(gradRes.svg,/id="rl-svg-title"/)
  assert.match(gradRes.svg,/fill="url\(#rl-svg-title\)"/)
  assert.match(gradRes.svg,/clip-path="url\(#rl-svg-art\)"/)

  const render1=renderBrandMarkMarkup({preset:'custom',custom:{kind:'svg',data:gradRes.svg,name:'g.svg',viewBox:gradRes.viewBox}})
  const render2=renderBrandMarkMarkup({preset:'custom',custom:{kind:'svg',data:gradRes.svg,name:'g.svg',viewBox:gradRes.viewBox}})
  const id1=render1.match(/\bid="([^"]+)"/)?.[1]
  const id2=render2.match(/\bid="([^"]+)"/)?.[1]
  assert.ok(id1 && id2 && id1!==id2,'多次渲染同一自定义 SVG 应生成互不冲突的作用域 ID')
  assert.ok(render1.includes(`url(#${id1})`),'作用域重写应同步更新 url(#...) 引用')

  // 畸形闭合标签、实体绕过与未清洗的直传输入必须被拦截或回退默认
  assert.equal(sanitizeCustomSvg('<svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg><path d="M0 0h10"/></svg>').ok,false)
  assert.equal(sanitizeCustomSvg('<svg viewBox="0 0 10 10"><g><path d="M0 0h10"/></svg>').ok,false)
  assert.equal(sanitizeCustomSvg('<svg viewBox="0 0 10 10"><path d="M0 0" fill="&#106;avascript:alert(1)"/></svg>').ok,false)
  const fallbackMarkup=renderBrandMarkMarkup({preset:'custom',custom:{kind:'svg',data:'<svg><script>alert(1)</script></svg>',name:'bad.svg'}})
  assert.doesNotMatch(fallbackMarkup,/<script/i,'renderBrandMarkMarkup 必须拒绝未清洗的恶意自定义标志并回退默认')
  const fallbackLabel=renderLabelMarkDataUrl({preset:'custom',custom:{kind:'svg',data:'<svg><script>alert(1)</script></svg>',name:'bad.svg'}})
  assert.doesNotMatch(decodeURIComponent(fallbackLabel),/<script/i,'renderLabelMarkDataUrl 必须拒绝恶意输入')

  // 2. ArchiveVault: 持久化枚举白名单与脏 customLogo 过滤
  const mem={prefs:{quality:'__proto__',rhythm:'bad',dark:'true',uiStyle:'bad',logoPreset:'bad'},customLogo:{kind:'svg',data:'<svg><script>x</script></svg>'}}
  const vault=new ArchiveVault({get:async k=>mem[k],set:async(k,v)=>{mem[k]=v}})
  const prefs={dark:false,quality:'high',rhythm:'wave',uiStyle:'pv',logoPreset:'default'}
  await vault.load(prefs)
  assert.equal(prefs.quality,'high','非法画质枚举不得覆盖默认值')
  assert.equal(prefs.rhythm,'wave','非法律动枚举不得覆盖默认值')
  assert.equal(prefs.dark,false,'非布尔 dark 值不得覆盖默认值')
  assert.equal(prefs.uiStyle,'pv')
  assert.equal(prefs.logoPreset,'default')
  assert.equal(vault.getCustomLogo(),null,'包含脚本的持久化 customLogo 必须在加载阶段被拒绝')
  vault.dispose()

  // 3. TerminalSound: 非有限音量 NaN 防护
  const {TerminalSound}=await import('../src/terminal-sound.mjs')
  const sound=new TerminalSound({sound:true,soundVolume:0.5},{getVolume:()=>({volume:NaN,muted:false})},false)
  assert.equal(sound.level(),0,'NaN 宿主音量应安全归零')
  const sound2=new TerminalSound({sound:true,soundVolume:NaN},{getVolume:()=>({volume:0.8,muted:false})},false)
  assert.equal(sound2.level(),0,'NaN 交互音量偏好应安全归零')

  // 4. FilmShot: 继承协商后的 MSAA/格式，不支持浮点 MSAA 时自动降级 UnsignedByteType
  const filmOut=buildSync({
    stdin:{
      resolveDir:fileURLToPath(new URL('../src/scene/',import.meta.url)),
      contents:`export {FilmShot} from './film-shot'\nexport {sceneTargetOptions} from './quality-renderer'`,
    },
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',external:['three'],
  })
  const filmMod={exports:{}}
  vm.runInNewContext(filmOut.outputFiles[0].text,{module:filmMod,exports:filmMod.exports,require:id=>id==='three'?THREE:require(id)})
  const {FilmShot,sceneTargetOptions}=filmMod.exports
  const noFloatOpts=sceneTargetOptions({
    capabilities:{isWebGL2:true,maxSamples:4},
    extensions:{has:()=>false},
    getContext:()=>({
      RENDERBUFFER:10,SAMPLES:11,DEPTH_COMPONENT24:0,RGBA16F:1,RGBA8:2,
      getInternalformatParameter:()=>new Int32Array([4,2]),
    }),
  },true)
  const noFloatBeauty=new THREE.WebGLRenderTarget(1,1,noFloatOpts)
  const noFloatShot=new FilmShot(noFloatBeauty)
  assert.equal(noFloatShot.target.texture.type,THREE.UnsignedByteType,'无 EXT_color_buffer_float 时应回退到 UnsignedByteType')
  assert.equal(noFloatShot.target.samples,4)
  assert.equal(noFloatShot.target.resolveDepthBuffer,false)
  noFloatShot.dispose()
  noFloatBeauty.dispose()
  const floatOpts=sceneTargetOptions({
    capabilities:{isWebGL2:true,maxSamples:4},
    extensions:{has:name=>name==='EXT_color_buffer_float'},
    getContext:()=>({
      RENDERBUFFER:10,SAMPLES:11,DEPTH_COMPONENT24:0,RGBA16F:1,RGBA8:2,
      getInternalformatParameter:()=>new Int32Array([4,2]),
    }),
  },true)
  const floatBeauty=new THREE.WebGLRenderTarget(1,1,floatOpts)
  const floatMsaaShot=new FilmShot(floatBeauty)
  assert.equal(floatMsaaShot.target.texture.type,THREE.HalfFloatType,'支持浮点 MSAA 时保持 HalfFloatType')
  assert.equal(floatMsaaShot.target.samples,4)
  assert.equal(floatMsaaShot.target.resolveDepthBuffer,false)
  floatMsaaShot.dispose()
  floatBeauty.dispose()

  // 5. SpineAtlas: 画布污染容错与 dispose 收缩尺寸
  const {SpineInk,SpineAtlas,ctx}=spineFixture()
  const atlas=new SpineAtlas(new THREE.Scene(),new SpineInk())
  const records=[{track:{id:'0',title:'A'}}]
  atlas.preload({records},0)
  atlas.flushTexture(undefined,true)
  atlas.ensureTile('1','B','',new Set())
  ctx.getImageData=()=>{throw new Error('SecurityError')}
  const taintRenderer={
    properties:{get:()=>({__version:atlas.texture.version,__webglTexture:{}})},
    capabilities:{isWebGL2:true,maxTextureSize:4096},
    getContext:()=>({pixelStorei(){},texSubImage2D(){},generateMipmap(){}}),
    state:{activeTexture(){},bindTexture(){},unbindTexture(){}},
  }
  assert.doesNotThrow(()=>atlas.flushTexture(taintRenderer),'getImageData 抛错时应优雅降级而非崩溃整个 3D 场景')
  atlas.dispose()
  assert.equal(atlas.canvas.width,1,'SpineAtlas.dispose 应释放离屏 32MB 画布尺寸')

  // 6. terminal.mjs 与 library.mjs 关键源码防护回归
  const termSrc=readFileSync(new URL('../src/terminal.mjs',import.meta.url),'utf8')
  const libSrc=readFileSync(new URL('../src/library.mjs',import.meta.url),'utf8')
  assert.match(termSrc,/file\.size>256\*1024/,'导入 SVG 前应预检文件体积')
  assert.match(termSrc,/file\.size>10\*1024\*1024/,'导入 PNG 前应预检文件体积')
  assert.match(termSrc,/try\{playing=sync\(\)\}catch/,'animate 中的 sync 应独立捕获异常，避免中断 RAF 循环')
  assert.match(termSrc,/Math\.max\(0,Math\.min\(\.1,last\?t-last:\.016\)\)/,'animate 的 dt 应防止负值导致频谱发散')
  assert.match(termSrc,/!\(boot && arrivalTime>=0\)/,'开场溶解阶段后台切歌不得打断入场动画')
  assert.match(libSrc,/const localRef=song\.localRef\?\.songId\?song\.localRef:\{\.\.\.song\.localRef,songId:localId\}/,'localTracks 应保留 localSongId 到 localRef.songId')
})

test('二轮全量复审回归：曲库畸形响应防护、存储 SVG 加固、四元数反余弦防 NaN、SSAOPass 释放与非有限时长防护',async()=>{
  const {buildSync}=require('esbuild')
  const {fileURLToPath}=require('node:url')
  const THREE=require('three')

  // 1. library.mjs: 畸形 artists、null 歌单项、非法分页结构防护
  const {libraryItem,sources,readLibrary}=await import('../src/library.mjs')
  const item=libraryItem({providerId:'netease',id:42,name:'Song',artists:[null,{name:'Artist A'},{},undefined]},0)
  assert.equal(item.song.id,'42')
  assert.equal(item.song.artist,'Artist A')
  const itemBadArtists=libraryItem({providerId:'netease',id:43,name:'Solo',artists:'not-an-array'},1)
  assert.equal(itemBadArtists.song.artist,'')

  const ctrl=new AbortController()
  const mockFolia={
    account:{getState:()=>({status:'signed-in',providerId:'p1',accountKey:'u1'})},
    internals:{omni:{
      getDailySongs:async()=>'invalid-non-array',
      refreshProviderPlaylists:async()=>[null,{type:'playlist',providerId:'p1',name:''},{type:'playlist',providerId:'p1',name:'Valid'}],
      getCollectionTracks:async()=>({items:null,hasMore:false}),
    }},
  }
  const srcList=await sources(mockFolia,ctrl.signal)
  assert.deepEqual(srcList.map(s=>s.name),['每日推荐','Valid'])
  await assert.rejects(()=>readLibrary(mockFolia,srcList[0],ctrl.signal),/暂无可用曲目/)
  await assert.rejects(()=>readLibrary(mockFolia,srcList[1],ctrl.signal),/音源分页不完整/)

  // 2. ArchiveVault: 严格拒绝未闭合或含危险标签/外链的存储 SVG，保留合法 xmlns SVG
  for(const badSvg of [
    '<svg viewBox="0 0 10 10"><path d="M0 0h10">',
    '<svg><foreignObject><div>x</div></foreignObject></svg>',
    '<svg><image href="https://evil.example/a.png"/></svg>',
    '<svg><style>@import "x";</style><path d="M0 0h1"/></svg>',
    '<svg><use href="data:image/svg+xml,..."/><path d="M0 0h1"/></svg>',
  ]){
    const v=new ArchiveVault({get:async k=>k==='customLogo'?{kind:'svg',data:badSvg}:null})
    await v.load({})
    assert.equal(v.getCustomLogo(),null,`应拒绝危险或残缺的存储 SVG: ${badSvg}`)
    v.dispose()
  }
  const goodVault=new ArchiveVault({
    get:async k=>k==='customLogo'?{kind:'svg',data:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10"/></svg>',name:'ok.svg'}:null,
  })
  await goodVault.load({})
  assert.equal(goodVault.getCustomLogo()?.name,'ok.svg','带标准 xmlns 的合法闭合 SVG 应正常通过')
  goodVault.dispose()

  // 3. LoopFlight: 全帧（含 j===118 跨 pi 轴与浮点边界）矩阵元素均不得出现 NaN
  const loopOut=buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/loop-flight.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',external:['three'],
  })
  const loopMod={exports:{}}
  vm.runInNewContext(loopOut.outputFiles[0].text,{module:loopMod,exports:loopMod.exports,require:id=>id==='three'?THREE:require(id)})
  const {LoopFlight,LOOP_FILES,START,STOP}=loopMod.exports
  const flight=new LoopFlight()
  const geom=new THREE.BoxGeometry(1,1,1)
  geom.setAttribute('reveal',new THREE.InstancedBufferAttribute(new Float32Array(LOOP_FILES),1))
  const inst=new THREE.InstancedMesh(geom,new THREE.MeshBasicMaterial(),LOOP_FILES)
  for(let f=START;f<=STOP;f+=0.5){
    flight.update(inst,f,0.15)
    for(let i=0;i<inst.instanceMatrix.array.length;i++){
      assert.ok(Number.isFinite(inst.instanceMatrix.array[i]),`帧 ${f} 下实例矩阵下标 ${i} 不得为 NaN/Infinity`)
    }
  }
  inst.dispose();inst.geometry.dispose();inst.material.dispose()

  // 4. SharedDepthAO.dispose: 补齐 Three.js SSAOPass 漏掉的 ssaoMaterial / noiseTexture / depthTexture 释放
  const depthOut=buildSync({
    entryPoints:[fileURLToPath(new URL('../src/scene/shared-depth.ts',import.meta.url))],
    bundle:true,write:false,format:'cjs',platform:'node',target:'es2022',external:['three'],
  })
  const depthMod={exports:{}}
  vm.runInNewContext(depthOut.outputFiles[0].text,{module:depthMod,exports:depthMod.exports,require:id=>id==='three'?THREE:require(id)})
  const ao=new depthMod.exports.SharedDepthAO(new THREE.Scene(),new THREE.PerspectiveCamera(),16,16,8)
  const disposed=[]
  for(const [tag,res] of [['ssaoMaterial',ao.ssaoMaterial],['noiseTexture',ao.noiseTexture],['depthTexture',ao.normalRenderTarget.depthTexture],['packed',ao.packed]]){
    res.addEventListener('dispose',()=>disposed.push(tag))
  }
  ao.dispose()
  assert.deepEqual(disposed.sort(),['depthTexture','noiseTexture','packed','ssaoMaterial'])

  // 5. terminal.mjs & scene.ts & document-decryption.ts 关键边界防护断言
  const termSrc=readFileSync(new URL('../src/terminal.mjs',import.meta.url),'utf8')
  const sceneSrc=readFileSync(new URL('../src/scene/scene.ts',import.meta.url),'utf8')
  const docSrc=readFileSync(new URL('../src/document-decryption.ts',import.meta.url),'utf8')
  assert.match(termSrc,/const stamp=sec=>\{const v=Number\.isFinite\(sec\)&&sec>0\?sec:0/,'stamp() 应防御 Infinity/NaN/负数秒数')
  assert.match(termSrc,/currentDuration=Number\.isFinite\(s\.duration\)&&s\.duration>0\?s\.duration:0/,'sync() 应过滤非有限或负时长防止 seek(NaN/Infinity)')
  assert.match(termSrc,/if\(line>=0\|\|mode==='lyrics'\)displayLyrics/,'曲目前奏打开歌词抽屉时收到 AI theme.changed 也应刷新着色')
  assert.match(termSrc,/pref==='extraction'[\s\S]*?if\(detail\) requestAnimationFrame\(\(\)=>docDecrypt\.refresh\(\)\)/,'详情展开期切换抽出动效模式应刷新遮罩定位')
  assert.match(termSrc,/function suspend\(\)[\s\S]*?cancelLibraryRead\(\)/,'热休眠应无条件中止挂起的曲库读取')
  assert.match(sceneSrc,/fog\.color\.r,\s*fog\.color\.g,\s*fog\.color\.b/,'RenderState 应追踪雾效颜色变化')
  assert.match(sceneSrc,/this\.labelCanvas\.width = this\.labelCanvas\.height = 1/,'ArchiveScene.dispose 应收缩离屏标签画布')
  assert.match(docSrc,/classList\.remove\("document-redacted"\)/,'DocumentDecryption 清理时应移除 .document-redacted 类名')
})


