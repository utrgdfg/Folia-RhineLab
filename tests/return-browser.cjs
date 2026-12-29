// Run after building, with playwright-core on NODE_PATH and RHINE_CHROME pointing to Chrome.
// No live Folia profile, real media, or network requests.
const {chromium} = require('playwright-core')
const {unzipSync} = require('fflate')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {id,version} = require('../mod.json')
const zip = unzipSync(fs.readFileSync((process.env.RHINE_OUT||'dist')+'/'+id+'-'+version+'.zip'))

async function check(){
  const browser = await chromium.launch({executablePath:process.env.RHINE_CHROME,headless:true,
    args:['--enable-gpu','--disable-background-networking']})
  try{
    const page = await browser.newPage({viewport:{width:1440,height:810}})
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
    await page.evaluate(async()=>{
      const {default:activate}=await import('/client.mjs')
      const listeners=new Map()
      const items=Array.from({length:353},(_,index)=>({index,song:{id:String(index),source:'mock',title:'File '+index,artist:'Test'}}))
      const song=items[35].song
      let tab,detach,host,lines=[]
      const stop=activate({
        registries:{homeTabs:{register:v=>tab=v},commands:{register(){}}},
        ui:{openHomeTab(){}},log:console,storage:{get:key=>key==='prefs'?{quality:'performance',logoPreset:'original'}:null},
        events:{on:(name,fn)=>{listeners.set(name,fn);return ()=>listeners.delete(name)}},
        playback:{getState:()=>({song,state:'paused',duration:180,position:53}),
          getQueue:({offset=0,limit})=>({kind:'queue',version:'v1',length:items.length,currentIndex:35,items:items.slice(offset,offset+limit)})},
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
    })
    await page.waitForFunction(()=>q('.rhine-scene')?.inert&&archive())
    await page.evaluate(()=>q('#skip').click())
    await page.waitForTimeout(350)
    assert.equal(await page.evaluate(()=>q('[data-pref="logoPreset"][data-value="original"]')===null),true)
    await page.evaluate(async()=>{
      window.before=archive()
      const gl=before.getContext('webgl2')
      const copy=gl.copyTexSubImage2D.bind(gl),result=gl.getQueryParameter.bind(gl)
      const read=gl.getBufferSubData.bind(gl)
      window.probe={black:0,results:[],reads:0}
      gl.getBufferSubData=(...args)=>{probe.reads++;return read(...args)}
      gl.getQueryParameter=(query,param)=>{
        const value=result(query,param)
        if(param===gl.QUERY_RESULT)probe.results.push(Boolean(value))
        return value
      }
      gl.copyTexSubImage2D=(...args)=>{
        // Black out only the sampled scanline's source frame, not the next draw.
        if(probe.black && args[6]===gl.drawingBufferWidth && args[7]===1){
          gl.clearBufferfv(gl.COLOR,0,new Float32Array([0,0,0,1]))
          probe.black--
        }
        return copy(...args)
      }
      leave()
      test.late()
      test.main.style.transform='scale(0)'
      test.mount()
      await new Promise(r=>setTimeout(r,180))
      test.main.style.transform=''
    })
    await page.waitForFunction(()=>q('#lyric').textContent==='late line'&&archive().width>0)
    await page.waitForFunction(()=>probe.results.length)
    assert.deepEqual(await page.evaluate(()=>probe),{black:0,results:[true],reads:0})
    assert.equal(await page.evaluate(()=>['::before','::after'].every(p=>
      getComputedStyle(q('.pv-file-prefix'),p).content==='none' &&
      getComputedStyle(q('.pv-file-row'),p).content==='""')),true)
    await page.evaluate(()=>{leave();probe.black=1;test.mount()})
    await page.waitForFunction(()=>probe.results.length>=3)
    assert.deepEqual(await page.evaluate(()=>probe),{black:0,results:[true,false,true],reads:0})
    assert.equal(await page.evaluate(()=>archive()===before),true)
    await page.evaluate(()=>q('#lyric').click())
    assert.equal(await page.evaluate(()=>q('#results .active')?.textContent),'late line')
    await page.evaluate(()=>{q('#dismiss').click();q('#pv-access').click()})
    await page.waitForFunction(()=>!q('.dossier').inert&&!q('.dossier').hidden)
    await page.evaluate(()=>q('#pv-study').click())
    const loaded=()=>page.waitForFunction(()=>viewer()&&q('.viewer-loading').hidden&&viewer().width>1)
    await loaded()
    await page.evaluate(()=>{
      window.oldViewer=viewer()
      oldViewer.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
    })
    await page.waitForFunction(()=>viewer()&&viewer()!==oldViewer)
    await loaded()
    assert.equal(await page.evaluate(()=>viewer().getContext('webgl2').isContextLost()),false)
    await page.evaluate(()=>q('[data-viewer="close"]').click())
    await page.waitForFunction(()=>q('.model-viewer').hidden)
    await page.evaluate(()=>{leave();probe.black=2;test.mount()})
    await page.waitForFunction(()=>archive()&&archive()!==before&&archive().width>1)
    assert.deepEqual(await page.evaluate(()=>probe),{black:0,results:[true,false,true,false,false],reads:0})
    await page.evaluate(()=>{window.before=archive()})
    await page.waitForFunction(()=>!q('.rhine-scene').inert)
    await page.evaluate(()=>q('#pv-access').click())
    await page.waitForFunction(()=>!q('.dossier').inert&&!q('.dossier').hidden)
    await page.evaluate(()=>q('#pv-study').click())
    await loaded()
    await page.evaluate(async()=>{
      const ext=archive().getContext('webgl2').getExtension('WEBGL_lose_context')
      leave()
      const lost=new Promise(r=>before.addEventListener('webglcontextlost',r,{once:true}))
      ext.loseContext()
      await lost
      // Chromium checks preventDefault after all loss listeners return.
      await new Promise(r=>setTimeout(r,50))
      const restored=new Promise(r=>before.addEventListener('webglcontextrestored',r,{once:true}))
      ext.restoreContext()
      await Promise.race([restored,new Promise((_,reject)=>setTimeout(()=>reject(Error('restore timed out')),3000))])
      test.mount()
    })
    await page.waitForFunction(()=>archive()&&archive()!==before&&archive().width>1)
    await page.waitForTimeout(800)
    assert.equal(await page.evaluate(()=>archive().getContext('webgl2').getError()),0)
    assert.equal(await page.evaluate(()=>{test.stop();return test.listeners.size}),0)
    assert.deepEqual(errors,[])
    console.log('PASS',version,'lyrics, remount, markers, single/double black frame, both WebGL contexts, teardown')
  }finally{await browser.close()}
}
check().catch(e=>{console.error(e);process.exitCode=1})
