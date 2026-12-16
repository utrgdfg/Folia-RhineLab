import * as THREE from 'three'
import {smooth} from './motion'
import {sampleCurve} from './decryption'

// Compress the original hold for mouse navigation. The case and camera
// travel together during the initial pull (32.5–34 s). Only orbit once the
// diagonal closes, then let the section marker lead the pane (96–98 s).
export const PROFILE_END=3.78
const referenceKeys=[
  [0,32.48],[.92,34.12],[1.38,36.04],[1.59,37.72],
  [2.12,38.84],[2.41,39.56]
] as const

// Frame 812..848, re-timed for a reversible drag/click. The carriage
// rises before the lens lengthens. Interpolate each channel independently.
const carriage=[[0,0],[.18,.08],[.29,.307],[.404,.51],[.628,.958],[.81,1]] as const
const dolly=[[0,0],[.18,.006],[.29,.16],[.404,.59],[.628,.992],[.81,1]] as const
const orbit=[[37.6,0],[38.5,.386],[39.04,.742],[39.2,.84],[39.52,.944],[39.56,1]] as const

export function profileMotion(time:number){
  const audit=sampleCurve(referenceKeys,time)
  const rise=sampleCurve(carriage,time)
  const follow=sampleCurve(dolly,time)
  const turn=sampleCurve(orbit,audit)
  const dock=smooth((time-2.82)/.9)
  const badge=smooth((time-2.73)/.43)
  return {audit,rise,follow,turn,dock,badge,
    pitch:18.8+.3*turn+5.25*smooth((audit-39)/.56),
    // Refrost the case before the index sweeps through its centre.
    diffuser:smooth((time-2.47)/.36),
    index:smooth((time-2.93)/.48),
    focus:1-smooth((time-.25)/.43),
    axis:smooth((time-2.49)/.22),
    strip:smooth((time-2.46)/.68),
    readout:smooth((time-3.37)/.41),
    // Use a longer lens until the section view needs visible perspective.
    distance:1/THREE.MathUtils.lerp(1/72,1/11.8,dock),
    span:THREE.MathUtils.lerp(6.53,6.15,turn),
    x:THREE.MathUtils.lerp(.349,.548,turn),
    y:THREE.MathUtils.lerp(.485,.531,turn)}
}

export const FILE_DURATION=1.56
type Pose=ReturnType<typeof profileMotion>
const mix=THREE.MathUtils.lerp

// Filing has no scan hold. Keep the cassette clear of the shelf while
// turning, then let the lens lead the last few millimetres of descent.
export function filingMotion(p:number):Pose {
  const dock=1-smooth((p-.035)/.44)
  const turn=1-smooth((p-.235)/.47)
  const follow=1-smooth((p-.49)/.48)
  return {
    dock,turn,follow,
    rise:1-smooth((p-.515)/.485),
    pitch:18.8+5.55*turn,
    distance:1/mix(1/72,1/11.8,dock),
    span:mix(6.53,6.15,turn),
    x:mix(.349,.548,turn),y:mix(.485,.531,turn),
    audit:mix(39.56,38.84,smooth((p-.34)/.38))-6.36*smooth((p-.72)/.28),
    diffuser:1-smooth((p-.08)/.33),
    readout:1-smooth(p/.17),
    axis:1-smooth(p/.22),index:1-smooth(p/.29),
    badge:1-smooth(p/.88),strip:1-smooth(p/.38),
    focus:smooth((p-.77)/.23)
  }
}

// Reuse the same shelf and dossier projections, including their exact
// endpoints. A single reversible camera track serves both play buttons.
export function playbackPose(start:Pose,p:number):Pose {
  const shelf=start.rise<.01
  const move=smooth(p/(shelf ? .81 : .75))
  const face=smooth((p-(shelf ? .15 : 0))/(shelf ? .64 : .75))
  const lift=smooth(p/.47)
  const ink=1-smooth(p/.26)
  return {
    ...start,
    rise:mix(start.rise,1,lift), follow:mix(start.follow,1,smooth(p/.5)),
    turn:mix(start.turn,1,face), pitch:mix(start.pitch,13,face),
    dock:start.dock*(1-move),diffuser:start.diffuser*(1-smooth((p-.045)/.39)),
    distance:1/mix(1/start.distance,1/29,move),
    span:mix(start.span,6.26,move),
    x:mix(start.x,.5,move),y:mix(start.y,.483,move),
    badge:start.badge*(.96+.04*ink),index:start.index*ink,
    readout:start.readout*ink,axis:start.axis*ink,strip:start.strip*(1-smooth(p/.48))
  }
}

// The archive profile in the film (01:35–03:27) is seen obliquely.
// Keep type, artwork and controls on the front pane even on resize/drag.
export function profileFrame(width:number,height:number) {
  const aspect=width/Math.max(1,height)
  const span=Math.max(4.56,8.02/aspect)
  return {enabled:width>=940 && height>=510 && aspect>=1.35,
    span, x:.674, y:.496}
}

export class ProfilePlane {
  private m=new THREE.Matrix4()
  private transform=new THREE.Matrix4()
  project(model:THREE.Object3D,eye:THREE.Camera,w:number,h:number) {
    // 1000×740 logical pixels correspond to the 5×3.7 model surface.
    this.transform.makeScale(.005,-.005,.005).setPosition(-2.5,3.7,.257)
    const m=this.m.copy(eye.projectionMatrix).multiply(eye.matrixWorldInverse)
      .multiply(model.matrixWorld).multiply(this.transform)
    this.transform.set(w/2,0,0,w/2, 0,-h/2,0,h/2, 0,0,0,0, 0,0,0,1)
    m.premultiply(this.transform)
    m.multiplyScalar(1/Math.max(.001,m.elements[15]))
    m.elements[10]=1
    return 'matrix3d('+m.elements.join(',')+')'
  }
}

// A separate curved index strip, matching the lower left arc of the profile.
// One draw call, positioned in camera space; no song textures or extra renderer.
export function profileStrip(){
  const material=new THREE.ShaderMaterial({
    uniforms:{dark:{value:0}},
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 st; uniform float dark;
    void main(){
      vec2 p=st-.5;
      float rim=min(.5-abs(p.x),.5-abs(p.y));
      float lip=1.-smoothstep(.002,.026,rim);
      float shine=smoothstep(.16,.51,p.x-.32*p.y);
      vec2 u=p*vec2(1.,.74);
      float f=dot(u,u)*dot(u,u)-.047*(u.x*u.x-u.y*u.y);
      float seal=1.-smoothstep(.015,.028,abs(f)/max(.001,length(4.*u*dot(u,u)-.094*vec2(u.x,-u.y))));
      float rivet=1.-smoothstep(.018,.034,length((abs(p)-vec2(.45,.43))*vec2(1.,.74)));
      vec3 body=mix(vec3(.375,.349,.294),vec3(1.16,1.13,1.09),.51+.47*sin(5.*p.x-2.*p.y));
      body=mix(body,vec3(.024,.044,.05),dark);
      body+=vec3(.8,.79,.74)*(lip+shine*.92+seal*1.21)*mix(1.,.35,dark);
      gl_FragColor=vec4(body*(1.-.72*rivet),.86);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,transparent:true,side:THREE.DoubleSide,depthWrite:false
  })
  const strip=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,.74),material,16)
  strip.visible=false
  strip.frustumCulled=false
  strip.userData.excludeFromAO=true
  strip.renderOrder=20
  strip.matrixAutoUpdate=false
  const item=new THREE.Object3D()
  strip.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  let travel=0
  function place(dt:number){
    travel=(travel+dt*.108)%1
    // Back-to-front order remains fixed. Each leaf rolls as it goes
    // around the bend, and wraps outside the visible frame at either end.
    for(let i=0;i<strip.count;i++){
      const t=(i+travel)/12.4-.086
      item.position.set(-.55+4.04*t-.89*t*t,-.83*t-1.78*t*t,.26*t)
      item.rotation.set(-.28+.55*Math.sin(t*5.2),.72-.83*t,-.56+.61*t)
      item.scale.setScalar(.69+.23*t)
      item.updateMatrix()
      strip.setMatrixAt(i,item.matrix)
    }
    strip.instanceMatrix.needsUpdate=true
  }
  const local=new THREE.Matrix4()
  function update(camera:THREE.PerspectiveCamera,level:number,dark:number,dt:number){
    strip.visible=level>0
    if(!strip.visible)return
    place(dt)
    const height=20*Math.tan(camera.fov*Math.PI/360)
    const size=height*.199
    local.makeScale(size,size,size).setPosition(-.496*height*camera.aspect,(-.012-.45*(1-level))*height,-10)
    strip.matrix.multiplyMatrices(camera.matrixWorld,local)
    strip.matrixWorldNeedsUpdate=true
    material.uniforms.dark.value=dark
    material.uniformsNeedUpdate=true
  }
  return {strip,update}
}
