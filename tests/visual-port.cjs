// Run after building, with playwright-core on NODE_PATH and RHINE_CHROME pointing to Chrome.
// No live Folia profile, real media, or network requests.
const {chromium} = require('playwright-core')
const {unzipSync} = require('fflate')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {id,version} = require('../mod.json')
for(const arg of process.argv.slice(2)){
  assert.ok(['--baseline','--night','--motion','--details','--quick','--late','--release','--wheel'].includes(arg),
    'Unknown visual test argument: '+arg)
}
const baseline=process.argv.includes('--baseline')
const testedVersion=baseline?'0.5.20':version
const zip = unzipSync(fs.readFileSync((process.env.RHINE_OUT || 'dist')+'/'+id+'-'+testedVersion+'.zip'))
assert.equal(JSON.parse(Buffer.from(zip['mod.json']).toString()).version,testedVersion)

async function check(){
  const browser = await chromium.launch({executablePath:process.env.RHINE_CHROME,headless:true,
    args:['--enable-gpu','--disable-background-networking']})
  try{
    const page = await browser.newPage({viewport:{width:1280,height:720}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{
      if(m.type()==='error'||/WebGL: INVALID_/.test(m.text()))errors.push(m.text())
    })
    await page.route('**/*',r=>{
      const url=new URL(r.request().url())
      if(url.origin!=='https://test.invalid')return r.abort()
      const file=url.pathname.slice(1)
      if(!file)return r.fulfill({contentType:'text/html',body:'<style>body{margin:0}main{height:100vh}</style><main></main>'})
      return zip[file]?r.fulfill({contentType:'application/javascript',body:Buffer.from(zip[file])}):r.abort()
    })
    await page.goto('https://test.invalid/')
    await page.evaluate(async(dark)=>{
      const {default:activate}=await import('/client.mjs')
      const listeners=new Map()
      const art=Array.from({length:6},(_,i)=>{const a=document.createElement("canvas");a.width=a.height=512;const c=a.getContext("2d");c.fillStyle=["#294453","#c07457","#5d727d","#859eaa","#466482","#a86b3f"][i];c.fillRect(0,0,512,512);c.fillStyle="#efdfb9";c.beginPath();c.arc(190+i*26,268,124,0,Math.PI*2);c.fill();c.fillStyle="#ffffff";c.font="26px Arial";c.fillText("DAYBREAK   /   0"+i,32,58);return a.toDataURL()});const items=Array.from({length:353},(_,index)=>({index,song:{id:String(index),ref:'test-'+index,source:'mock',title:'Daybreak '+index,artist:'Rhine Lab',album:'Test Signal',coverUrl:art[index%6]}}))
      const small=document.createElement('canvas')
      small.width=small.height=100
      const ctx=small.getContext('2d')
      ctx.fillStyle='#496970'
      ctx.fillRect(0,0,100,100)
      ctx.fillStyle='#f8d592'
      ctx.font='20px Arial'
      ctx.fillText('100 PX',14,54)
      items[201].song.coverUrl=small.toDataURL()
      items[200].song.coverUrl=''
      // The playback snapshot can gain artwork without mutating the queue.
      window.deliverCover=()=>{song={...song,coverUrl:art[4]}}
      let song=items[35].song;window.index=35;window.playing=false;window.band=[0,0,0];window.select=i=>{window.index=i;song=items[i].song}
      let version='v1'
      window.replaceCurrent=()=>{
        const index=window.index
        song={...song,id:'replacement',ref:'replacement',title:'After refresh',coverUrl:art[1]}
        items[index]={index,song}
        version='v2'
        listeners.get('playback.queueChanged')({version,currentIndex:index})
      }
      window.emptyQueue=()=>{
        items.length=0
        song=null
        window.index=-1
        listeners.get('playback.queueChanged')({version:'empty',currentIndex:-1})
      }
      let tab,detach,host,lines=[]
      const stop=activate({
        registries:{homeTabs:{register:v=>tab=v},commands:{register(){}}},
        ui:{openHomeTab(){}},log:console,audio:{getBands:()=>({bass:band[0],mid:band[1],treble:band[2]})},storage:{get:key=>key==='prefs'?{dark,quality:'performance',keepIdleCovers:true,ambient:false}:null},
        events:{on:(name,fn)=>{listeners.set(name,fn);return ()=>listeners.delete(name)}},
        playback:{toggleLike:()=>window.liked=!window.liked,playQueueItem:(i,ref)=>{window.played=[i,ref];window.select(i);return true},getState:()=>({song,canLike:true,liked:!!window.liked,state:playing?'playing':'paused',duration:180,position:53}),
          getQueue:({offset=0,limit})=>({kind:'queue',version,length:items.length,currentIndex:window.index,items:items.slice(offset,offset+limit)})},
        lyrics:{getLines:()=>lines}
      })
      const main=document.querySelector('main'),outer=main.attachShadow({mode:'open'})
      const mount=()=>{
        host=document.createElement('div')
        host.style.height='100%'
        outer.replaceChildren(host)
        detach=tab.mount(host)
      }
      window.q=s=>host.firstChild.shadowRoot.querySelector(s)
      window.archive=()=>q('.rhine-scene canvas')
      window.viewer=()=>q('.viewer-canvas canvas')
      window.leave=()=>{host.remove();detach()}
      window.test={mount,main,stop,listeners,late(){
        lines=[{startTime:0,fullText:'previous'},{startTime:50,fullText:'late line'}]
        listeners.get('lyrics.loaded')({song,lines})
      }}
      mount()
    }, process.argv.includes("--night"))
    const out=process.env.RHINE_CAPTURE
    const wait=ms=>page.waitForTimeout(ms)
    const click=s=>page.evaluate(s=>q(s).click(),s)
    const pref=(name,v)=>click('[data-pref="'+name+'"][data-value="'+v+'"]')
    const study=v=>click('[data-viewer="'+v+'"]')
    const shot=async name=>{
      if(out){
        fs.mkdirSync(out,{recursive:true})
        await page.screenshot({path:out+'/'+name+'.jpg',quality:92})
      }
      assert.deepEqual(errors,[])
      console.log(name)
    }
    const settle=()=>page.waitForFunction(()=>q('.model-viewer')?.dataset.transition==='open'&&!q('.model-viewer').dataset.passage&&q('.viewer-loading').hidden)
    const rest=()=>page.waitForFunction(()=>!q('.dossier').inert&&!q('.dossier').hidden&&+q('.dossier').style.opacity>.985)
    const ready=()=>page.waitForFunction(()=>q('.rhine-scene')?.inert&&archive())
    await ready()
    await wait(380)
    assert.equal(await page.evaluate(()=>q('.lab').classList.contains('night')),process.argv.includes('--night'))
    await shot('boot')
    if(process.argv.includes('--details')){
      for(const [ms,title] of [[4700,'permission'],[8100,'scan'],[4200,'welcome']]){
        await wait(ms)
        await shot(title)
      }
      await page.waitForFunction(()=>q('.opening').hidden)
      await wait(820)
      await shot('arrival')
      await wait(2250)
      await click('#settings-btn')
      await wait(420)
      await shot('settings')
      await pref('detailNotes','on')
      await pref('loopLabels','on')
      await click('#settings-btn')
      await click('#pv-access')
      await rest()
      for(const [n,name] of [[200,'missing'],[201,'small'],[202,'full']]){
        await page.evaluate(n=>select(n),n)
        await page.waitForFunction(n=>q('#name').textContent==='Daybreak '+n,n)
        await rest()
        await wait(520)
        assert.deepEqual(await page.evaluate(()=>[q('#art').hidden,q('#art').classList.contains('thumbnail')]),[n===200,n===201])
        await shot(name)
      }
      await page.mouse.move(60,590)
      await wait(680)
      const pose=await page.evaluate(()=>q('.lab').style.getPropertyValue('--profile-plane'))
      await shot('tilt-left')
      await page.mouse.move(1220,220)
      await wait(680)
      assert.notEqual(await page.evaluate(()=>q('.lab').style.getPropertyValue('--profile-plane')),pose)
      await shot('tilt-right')
      await click('#collapse')
      await wait(2000)
      await pref('ambient','on')
      for(let i=0;i<6;i++){await wait(95);await shot('swell-'+i)}
      await page.evaluate(()=>{playing=true;band=[.48,.22,.16]})
      for(const slot of ['performance','original']){
        await pref('quality',slot)
        await wait(1100)
        const report=await page.evaluate(async()=>{
          const gl=archive().getContext('webgl2'),info=gl.getExtension('WEBGL_debug_renderer_info')
          const times=[]
          for(let i=0;i<361;i++){
            if(i%8===0)q('#pv-down').click()
            times.push(await new Promise(r=>requestAnimationFrame(r)))
          }
          const steps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
          return {renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown',fps:steps.length*1000/(times.at(-1)-times[0]),p95:steps[Math.ceil(steps.length*.95)-1],max:steps.at(-1)}
        })
        console.log('rAF',slot,report)
      }
      await pref('quality','performance')
      await pref('extraction','optics')
      await click('#pv-access')
      await wait(3800)
      await shot('decrypt')
      await click('#skip-scan')
      await rest()
      await shot('decrypted')
      await page.setViewportSize({width:680,height:880})
      await wait(860)
      await shot('portrait')
      await click('#study')
      await settle()
      await study('infinity')
      await page.waitForFunction(()=>q('.model-viewer').classList.contains('crossing'))
      await wait(2200)
      await shot('portrait-loop')
      await page.evaluate(()=>emptyQueue())
      await page.waitForFunction(()=>!q('.empty').hidden&&!q('.model-viewer'))
      await shot('empty')
      await page.evaluate(()=>test.stop())
      assert.deepEqual(errors,[])
      console.log('PASS full opening, covers, tilt, optics, portrait, empty queue')
      return
    }
    await click('#skip')
    await wait(1350)
    if(process.argv.includes('--wheel')){
      await page.setViewportSize({width:1640,height:950})
      await pref('quality','original')
      await wait(1500)
      await page.mouse.move(620,320)
      await page.mouse.wheel(0,100)
      await page.waitForFunction(()=>q('#pv-title').textContent==='Daybreak 36')
      await wait(650)
      const report=await page.evaluate(async()=>{
        const canvas=archive(),gl=canvas.getContext('webgl2'),upload=gl.texSubImage2D
        let labels=0,covers=0
        const gaps=[]
        gl.texSubImage2D=function(...args){
          const src=args.at(-1)
          if(src instanceof HTMLCanvasElement && src.width===1024){
            if(src.height===440)labels++
            if(src.height===1024)covers++
          }
          return upload.apply(this,args)
        }
        try{
          let last=performance.now(),next=last,steps=0
          while(steps<24){
            await new Promise(requestAnimationFrame)
            const now=performance.now()
            gaps.push(now-last)
            last=now
            if(now<next)continue
            canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:steps<16?100:-100,bubbles:true,cancelable:true}))
            steps++
            next=now+90
          }
          await new Promise(resolve=>setTimeout(resolve,850))
          gaps.sort((a,b)=>a-b)
          return {labels,covers,frameP95:gaps[Math.ceil(gaps.length*.95)-1],title:q('#pv-title').textContent,
            index:q('#pv-idx').textContent,sheet:q('#name').textContent}
        }finally{gl.texSubImage2D=upload}
      })
      console.log('wheel',report)
      assert.deepEqual([report.index,report.title,report.sheet],['25','Daybreak 24','Daybreak 24'])
      assert.ok(report.labels>=1 && report.labels<=2 && report.covers===1)
      await shot('wheel-settled')
      await page.mouse.move(470,390)
      await page.mouse.down()
      await page.mouse.move(1120,650,{steps:48})
      await page.mouse.up()
      await wait(1900)
      await page.waitForFunction(()=>q('#pv-title').textContent===q('#name').textContent)
      await shot('drag-settled')
      await page.evaluate(()=>test.stop())
      assert.deepEqual(errors,[])
      console.log('PASS wheel, reversal, final artwork and drag')
      return
    }
    if(process.argv.includes('--release')){
      const press=async selector=>{
        await page.mouse.move(570,160)
        await page.locator(selector).click({timeout:5000})
      }
      await press('#settings-btn')
      await press('#jump-optics')
      await settle()
      await page.keyboard.press('Escape')
      await page.waitForFunction(()=>q('.model-viewer').hidden)
      await press('#pv-access')
      await rest()
      await wait(920)
      await page.evaluate(()=>select(41))
      await page.waitForFunction(()=>q('#name').textContent==='Daybreak 41'&&q('.dossier').inert)
      await page.evaluate(()=>replaceCurrent())
      await rest()
      await wait(600)
      await shot('refreshed')
      assert.equal(await page.evaluate(()=>q('#name').textContent),'After refresh')
      await press('#study')
      await settle()
      await page.evaluate(()=>{
        window.oldCanvas=archive()
        oldCanvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
      })
      await page.waitForFunction(()=>archive()&&archive()!==oldCanvas&&archive().width>1&&!q('.model-viewer'))
      await rest()
      await press('#collapse')
      await wait(2050)
      await press('#pv-model')
      await settle()
      await page.keyboard.press('Escape')
      await page.waitForFunction(()=>q('.model-viewer').hidden&&!q('.archive-stage').inert)
      await shot('recovered')
      await page.evaluate(()=>test.stop())
      assert.deepEqual(errors,[])
      console.log('PASS pointer, Escape, mid-transition queue replacement, live context loss')
      return
    }
    if(process.argv.includes('--late')){
      await page.setViewportSize({width:1920,height:1080})
      await page.evaluate(()=>select(200))
      await page.waitForFunction(()=>q('#name').textContent==='Daybreak 200')
      await click('#pv-access')
      await rest()
      await wait(760)
      assert.ok(await page.evaluate(()=>q('#art').hidden))
      for(const value of ['off','on']){
        await pref('detailNotes',value)
        await wait(380)
        const offsets=await page.evaluate(()=>{
          const center=s=>{const r=q(s).getBoundingClientRect();return r.x+r.width/2}
          const line=parseFloat(getComputedStyle(q('.section-axis'),'::before').left)
          return [center('.section-badge')-line,center('.section-axis i')-line]
        })
        console.log('registration',value,offsets)
        assert.ok(offsets.every(x=>Math.abs(x)<.1))
        await shot('axis-'+value)
      }
      await page.evaluate(()=>deliverCover())
      await wait(1250)
      assert.ok(await page.evaluate(()=>!q('#art').hidden&&q('#art').naturalWidth===512),'late cover missing')
      await shot('late-art')
      await page.evaluate(()=>test.stop())
      assert.deepEqual(errors,[])
      console.log('PASS late artwork and registration')
      return
    }
    const night=process.argv.includes('--night')
    if(process.argv.includes('--motion')){
      const closed=async()=>{
        await page.waitForFunction(()=>q('.model-viewer')?.hidden)
        assert.ok(await page.evaluate(()=>!q('.passage-rim,.study-plate')&&!q('.archive-stage').inert&&!q('.archive-stage').style.transform&&viewer().width===1))
      }
      const mid=async name=>{
        await page.waitForFunction(()=>q('.model-viewer')?.dataset.passage)
        await wait(480)
        await shot(name)
      }
      const jump=async(mode,from)=>{
        await click('#settings-btn')
        await click('#jump-'+mode)
        await mid(from+'-'+mode)
        await settle()
        assert.equal(await page.evaluate(()=>q('.model-viewer').dataset.study),mode)
      }
      const back=async(action,name)=>{
        await study(action)
        await mid(name)
        await closed()
      }
      await pref('detailNotes','on')
      await pref('loopLabels','on')
      await pref('loopFollow','on')
      await pref('loopRhythm','on')
      await pref('aaStyle','soft')
      await pref('ambient','on')
      for(const mode of ['wave','lift','legacy','off']){
        await pref('rhythm',mode)
        await page.evaluate(()=>{window.playing=true;window.band=[.95,0,0]})
        await wait(550)
        await shot(mode+'-low')
        await page.evaluate(()=>{window.band=[0,.9,0]})
        await wait(330)
        await shot(mode+'-mid')
        await page.evaluate(()=>{window.band=[0,0,.9]})
        await wait(330)
        await shot(mode+'-high')
      }
      await pref('rhythm','wave')
      await page.evaluate(()=>{window.playing=false;window.band=[0,0,0]})
      await click('#theme')
      if(!baseline){
        await page.waitForFunction(()=>!q('.theme-veil').hidden&&+q('.theme-flare').style.opacity>.17)
        await shot('theme-prism')
        await page.waitForFunction(()=>q('.theme-veil').hidden&&!q('.lab').classList.contains('theme-shifting'))
      }else await wait(1250)
      await shot('theme')
      await click('#theme')
      await wait(1300)
      await click('#pv-model')
      await page.waitForFunction(()=>q('.model-viewer')?.dataset.passage)
      await wait(180)
      await study('close')
      await closed()
      await jump('infinity','wall')
      await page.waitForFunction(()=>q('.model-viewer').classList.contains('crossing'))
      await shot('loop-settled')
      await study('optics')
      await mid('infinity-optics')
      if(!baseline){
        await wait(1600)
        await shot('loop-rewind')
        await page.waitForFunction(()=>q('.model-viewer').dataset.study==='infinity'&&parseFloat(q('.model-viewer').style.opacity)<.95)
        await shot('loop-pick')
        await page.waitForFunction(()=>q('.model-viewer').dataset.study==='optics'&&parseFloat(q('.model-viewer').style.opacity)>.2)
        await shot('loop-transfer')
      }
      await settle()
      await wait(5200)
      await shot('optics-settled')
      await back('switch-back','optics-detail')
      await rest()
      await shot('docked')
      for(const n of [21,48,208,177]){
        await page.evaluate(n=>select(n),n)
        await wait(235)
        await shot('change-'+n)
      }
      await rest()
      await wait(750)
      assert.equal(await page.evaluate(()=>q('#name').textContent),'Daybreak 177')
      await shot('changed')
      await jump('optics','detail')
      await study('infinity')
      await mid('optics-infinity')
      await settle()
      await back('switch-back','infinity-wall')
      await jump('optics','wall')
      await back('close','optics-wall')
      await click('#pv-access')
      await wait(940)
      await shot('wall-detail')
      await rest()
      await jump('infinity','detail')
      await back('close','infinity-detail')
      await rest()
      await click('#collapse')
      await wait(800)
      await shot('detail-wall')
      await wait(1300)
      await click('#pv-model')
      await settle()
      await study('optics')
      await study('explode')
      await page.waitForFunction(()=>q('.model-viewer').dataset.study==='case'&&q('.model-viewer').dataset.exploded==='true')
      await settle()
      await study('assemble')
      if(!baseline){
        await study('infinity')
        await settle()
        await study('explode')
        await page.waitForFunction(()=>q('.model-viewer').dataset.study==='case'&&q('.model-viewer').dataset.exploded==='true')
        await settle()
        await shot('loop-exploded')
        await study('assemble')
      }
      await study('optics')
      await study('infinity')
      await study('close')
      await closed()
      await page.emulateMedia({reducedMotion:'reduce'})
      await wait(220)
      if(!baseline){
        await click('#theme')
        assert.ok(await page.evaluate(()=>q('.theme-veil').hidden))
      }
      await click('#pv-model')
      await settle()
      await study('optics')
      await study('infinity')
      await settle()
      assert.ok(await page.evaluate(()=>!q('.study-plate,.passage-rim')))
      await study('close')
      await closed()
      await click('#like')
      await page.waitForFunction(()=>window.liked)
      await click('#find')
      await page.locator('#drawer-input').fill('Daybreak 248')
      await click('.result-row')
      await rest()
      await click('#listen')
      await page.waitForFunction(()=>!!window.played)
      assert.deepEqual(await page.evaluate(()=>window.played),[248,'test-248'])
      await shot('searched')
      await page.evaluate(()=>test.stop())
      assert.deepEqual(errors,[])
      console.log('PASS transitions, rapid return, reduced motion, like, search, playback')
      return
    }
    const loop=async()=>{
      await study('infinity')
      await wait(570)
      await shot('gate')
      await page.waitForFunction(()=>q('.model-viewer').classList.contains('crossing'))
      await wait(2350)
      await shot('infinity')
      if(!baseline){
        const dot=()=>page.evaluate(()=>q('.loop-labels circle')?.getAttribute('transform')?.split(' scale')[0])
        const start=await dot()
        assert.ok(start)
        await page.mouse.move(1150,90)
        await wait(730)
        assert.notEqual(await dot(),start)
        await shot('follow')
      }
    }
    if(!process.argv.includes('--quick')){
      for(const quality of ['performance','original','high','ultra']){
        await pref('quality',quality)
        for(const glass of ['classic','clear','crystal','frost']){
          await pref('glass',glass)
          await wait(650)
          await shot(quality+'-'+glass)
        }
      }
      await pref('quality','original')
      await pref('glass','classic')
    }
    await shot('wall')
    await page.mouse.move(620,320)
    for(let i=0;i<7;i++){
      await page.mouse.wheel(0,400)
      await wait(60)
    }
    await wait(950)
    await shot('scroll')
    if(!baseline){
      for(const key of ['detailNotes','loopLabels','loopFollow','loopRhythm'])await pref(key,'on')
    }
    await click('#pv-access')
    await wait(900)
    await shot('pull')
    await rest()
    await wait(950)
    await shot('sheet')
    if(!baseline){
      assert.equal(await page.evaluate(()=>q('#art').naturalWidth),512)
      await page.evaluate(()=>{window.playing=true;window.band=[.8,.05,.1]})
      await page.waitForFunction(()=>q('.sheet-bars b').textContent==='VISUALIZED')
      await wait(250)
      assert.ok(await page.evaluate(()=>+q('.sheet-bars').style.getPropertyValue('--v-low')>0))
      await page.evaluate(()=>{window.playing=false;window.band=[0,0,0]})
    }
    await page.evaluate(()=>select(89))
    await wait(550)
    await shot('song')
    await wait(1500)
    await rest()
    await shot('next')
    assert.equal(await page.evaluate(()=>q('#name').textContent),'Daybreak 89')
    await click('#pv-study')
    await settle()
    await wait(350)
    await shot('core')
    await study('frosted')
    await wait(650)
    await shot('matte')
    await study('explode')
    await wait(1600)
    await shot('layers')
    if(!baseline){
      await page.evaluate(()=>select(92))
      await page.waitForFunction(()=>q('#viewer-title').textContent==='Daybreak 92')
      await wait(390)
      await shot('viewer-change')
    }
    await study('assemble')
    await wait(1400)
    await study('optics')
    await wait(2500)
    await shot('optics')
    await loop()
    await study('close')
    await page.waitForFunction(()=>q('.model-viewer').hidden)
    await wait(1000)
    if(!baseline){
      assert.equal(await page.evaluate(()=>!!q('.study-plate,.passage-rim')||q('.archive-stage').inert),false)
      await rest()
    }
    await click('#collapse')
    await wait(1850)
    await pref('uiStyle','card')
    await wait(550)
    await shot('card')
    await click('#detail')
    await wait(4300)
    await shot('card-detail')
    await wait(2400)
    await shot('card-rest')
    await page.evaluate(()=>test.stop())
    assert.deepEqual(errors,[])
    console.log('PASS',testedVersion,night?'dark':'light')
  }finally{await browser.close()}
}
check().catch(e=>{console.error(e);process.exitCode=1})
