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
    readout:time>=PROFILE_END?1:smooth((time-3.37)/.41),
    // Use a longer lens until the section view needs visible perspective.
    distance:1/THREE.MathUtils.lerp(1/72,1/11.8,dock),
    span:THREE.MathUtils.lerp(6.53,6.15,turn),
    x:THREE.MathUtils.lerp(.349,.548,turn),
    y:THREE.MathUtils.lerp(.485,.531,turn)}
}

export const FILE_DURATION=1.56
// Clip frames 762–856. The old plate and glass separate, then the new
// plate waits on the right before landing. Compress the empty hold for music.
export function profileChange(t:number,left:number,fromPane=0,fromBadge=0,fromIndex=1){
  const incoming=t>=.31
  const pane=incoming ? .78*(1-smooth((t-.58)/.56)) : fromPane+(.78-fromPane)*smooth(t/.31)
  const stop=.70-left
  const badge=incoming ? stop*(1-smooth((t-.72)/.46))+.34*(1-THREE.MathUtils.clamp((t-.31)/.34,0,1))**3
    : fromBadge-(fromBadge+.42)*smooth(t/.25)
  return {pane,badge,incoming,index:fromIndex*(1-smooth(t/.24))+smooth((t-.83)/.43),done:t>=1.26}
}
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

// Lower-left ribbon. Timing is in the supplied clip's 30 fps timebase.
export function profileStrip(){
  const material=new THREE.ShaderMaterial({
    uniforms:{dark:{value:0},themeFrom:{value:0},themeSweep:{value:1}},
    vertexShader:`varying vec2 st; varying float cardIdx;
      void main(){st=uv;cardIdx=float(gl_InstanceID)/17.;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 st; varying float cardIdx; uniform float dark,themeFrom,themeSweep;
    void main(){
      vec2 p=st-.5;
      float px=max(.002,max(fwidth(p.x),fwidth(p.y)));
      float rim=min(.5-abs(p.x),.5-abs(p.y));
      float alphaEdge=smoothstep(0.,px*1.35,rim);
      float lip=1.-smoothstep(.003,.024+px,rim);
      float thicknessBand=1.-smoothstep(.018,.048,rim);
      float shine=smoothstep(.10,.52,p.x-.30*p.y);
      vec2 u=p*vec2(1.,.74);
      float f=dot(u,u)*dot(u,u)-.047*(u.x*u.x-u.y*u.y);
      float dSeal=abs(f)/max(.001,length(4.*u*dot(u,u)-.094*vec2(u.x,-u.y)));
      float seal=1.-smoothstep(.008,.017+px*.8,dSeal);
      float dRivet=length((abs(p)-vec2(.44,.42))*vec2(1.,.74));
      float rivet=1.-smoothstep(.016,.028+px,dRivet);
      float localDark=dark;
      float sweepGlow=0.;
      if(themeSweep<.999){
        float ord=dark>.5?cardIdx:(1.-cardIdx);
        float w=smoothstep(ord-.18,ord+.18,themeSweep*1.36-.18);
        localDark=mix(themeFrom,dark,w);
        sweepGlow=pow(4.*w*(1.-w),1.35);
      }
      vec3 body=mix(vec3(.41,.36,.29),vec3(1.34,1.29,1.18),smoothstep(-.36,.46,p.x+.16*p.y));
      body=mix(body,vec3(.028,.055,.086),localDark);
      body+=mix(vec3(.78,.77,.73),vec3(.085,.122,.162),localDark)*(lip*1.05+thicknessBand*.26+shine*.72+seal*1.9);
      body+=localDark*vec3(.11,.042,.008)*seal;
      if(sweepGlow>.001){
        body+=mix(vec3(1.,.66,.32),vec3(.40,.82,1.),dark)*sweepGlow*(lip*.95+seal*1.2+.14);
      }
      gl_FragColor=vec4(body*(1.-.62*rivet),.85*alphaEdge);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,transparent:true,side:THREE.DoubleSide,depthWrite:false
  })
  const count=18
  const strip=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,.74),material,count)
  strip.visible=false
  strip.frustumCulled=false
  strip.userData.excludeFromAO=true
  strip.renderOrder=20
  strip.matrixAutoUpdate=false
  const item=new THREE.Object3D()
  strip.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  let clock=0
  const waveEase=(v:number)=>{
    const c=THREE.MathUtils.clamp(v,0,1)
    return c*c*c*(c*(c*6-15)+10)
  }
  function place(dt:number){
    clock+=Math.max(0,dt)
    const frame=clock*30%465
    // The two turn/return waves happen at rest. The long advance is a
    // separate shot (frames 348–445), with a faster attack and a long coast.
    const progress=THREE.MathUtils.clamp((frame-348)/97,0,1)
    const travel=18*waveEase(1-(1-progress)**1.5)%1
    const phase=frame-(frame>=190?165:0)
    for(let i=0;i<strip.count;i++){
      const u=i-8+travel
      const turn=waveEase((phase-73+3.65*u)/24)
      const settle=waveEase((phase-137+3.2*u)/20)
      const twist=turn*(1-settle)
      // Centres and spacing along the observed arc, in a 1278×720 frame.
      const x=258+u*(42.2-u*(1.86+.08*u))
      const y=522+u*(33.4+u*(1.5+.028*u))
      item.position.set(x,360-y,0)
      // Roll in the card's own plane. Its short edge becomes the leading
      // edge, and the infinity mark rotates with it, not against the wave.
      item.rotation.set(.34+.016*u,.48-.026*u,-.16-.025*u,'ZXY')
      item.rotateZ((.99-.03*u)*twist)
      item.scale.setScalar(129+4.9*u+twist*3)
      item.updateMatrix()
      strip.setMatrixAt(i,item.matrix)
    }
    strip.instanceMatrix.needsUpdate=true
  }
  const local=new THREE.Matrix4()
  function update(camera:THREE.PerspectiveCamera,level:number,dark:number,dt:number,themeFrom=dark,themeSweep=1){
    strip.visible=level>0
    if(!strip.visible){clock=0;return}
    place(dt)
    const height=20*Math.tan(camera.fov*Math.PI/360)
    const size=height/720
    local.makeScale(size,size,size).setPosition(-.5*height*camera.aspect,-.45*(1-level)*height,-10)
    strip.matrix.multiplyMatrices(camera.matrixWorld,local)
    strip.matrixWorldNeedsUpdate=true
    material.uniforms.dark.value=dark
    material.uniforms.themeFrom.value=themeFrom
    material.uniforms.themeSweep.value=themeSweep
    material.uniformsNeedUpdate=true
  }
  return {strip,update}
}
