import * as THREE from "three";
import {LoopFlight,START,STOP} from "./loop-flight";
import {createLoop,LoopGlass} from "./loop-glass";
import {MusicCurve,type MusicBands} from "./archive-play-motion";

import {sampleCurve} from "./decryption";
import {rewindTime,type SpindleShot} from "./study-passage";

// Walk the original entrance backwards. Slow down on the fast bend,
// accelerate on the straight run, then ride onto the near rack.
const rewind=[
  [0,STOP],[.077,5402],[.14,5394],[.205,5387],[.29,5374],
  [.39,5354],[.47,5340],[.55,5330],[.62,5324],[.73,5321]
] as const;

// Measured drive centre on a 1920×1080 gate, pitch, spindle azimuth and
// image scale. Adapted from RhineLabFilm's turntable study (LBEILC, MIT).
const poses=[
  [1050,747,598,0,0,1],
  [1088,756,587,0,0,1],[1100,717,537,9,3,1.055],[1110,705,443,23.7,8.38,1.086],
  [1120,732,425,36,14.1,1.08],[1130,754,473,43,19,1.05],[1140,758,498,46,22,1.034],
  // The two spindles already sit 19.4° apart from horizontal in model space.
  // Settle just past that axis, with the side walls still in view.
  [1160,725,516,48,25.6,1.016],[1190,700,522,48.5,27,1.006]
];
const tableEnd=poses[poses.length-1][0];
const curves=[1,2,3,4,5].map(i=>poses.map(row=>[row[0],row[i]] as const));
// Keep the sensor fit live after the table stops and during manual orbit.
// Fitting via radius instead would retain the previous monitor's framing.
export const tableZoom=(fov:number,aspect:number)=>
  2*Math.tan(THREE.MathUtils.degToRad(fov/2))*4000/1080/Math.max(1,1.47/aspect);

const unit = (x:number) => THREE.MathUtils.smootherstep(x,0,1);
export type StudyMode = "case"|"optics"|"infinity";

// Companion plane for the mechanism. Derivatives keep the drafting grid stable
// during the long orbit and fade the lines before they alias at grazing angles.
export function studyGrid(){
  const surface=new THREE.ShaderMaterial({
    uniforms:{level:{value:0},theme:{value:0},outline:{value:0}},
    vertexShader:`varying vec2 paper;
      void main(){
        paper=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec2 paper;
      uniform float level;
      uniform float theme;
      uniform float outline;
      float segment(vec2 p, vec2 a, vec2 b){
        vec2 diff=b-a;
        return length(p-a-diff*clamp(dot(p-a,diff)/dot(diff,diff),0.,1.));
      }
      float ruling(vec2 p, float px){
        vec2 width=max(fwidth(p),vec2(.00001));
        vec2 edge=abs(fract(p-.5)-.5)/width;
        return (1.-smoothstep(.15,px,min(edge.x,edge.y)))*(1.-smoothstep(.2,.75,max(width.x,width.y)));
      }
      void main(){
        // Refract the grid under both curved shoulders, leaving the bores clear.
        vec2 main=paper-vec2(-.425,-.05);
        vec2 aux=paper-vec2(1.129,.498);
        vec2 radial=length(main)-.93<length(aux)-.55?main:aux;
        bool primary=length(main)-.93<length(aux)-.55;
        float center=primary?.765:.434;
        float width=primary?.176:.13;
        float d=(length(radial)-center)/width;
        float footprint=1.-smoothstep(.44,1.46,abs(d));
        vec2 bent=paper+radial/max(length(radial),.001)*d*footprint*.024;
        vec2 cell=bent*5.88;
        float grid=.58*ruling(cell,2.65)+.065*ruling(cell*.2,2.2);
        float fade=1.-smoothstep(3.48,6.2,length(paper));
        float shade=1.-smoothstep(.4,2.1,abs(d));
        float caustic=exp(-abs(d-1.35)*5.);
        vec3 tint=mix(vec3(.135,.132,.125),vec3(.083,.164,.235),theme);
        tint=mix(tint,mix(vec3(1.,.83,.61),vec3(.28,.51,.68),theme),caustic*.55);
        gl_FragColor=vec4(tint,(grid+.195*shade+.088*caustic)*fade*level*(1.-.64*theme));
        float phase=4.*theme*(1.-theme);
        if(phase>.001){
          float radius=length(paper-vec2(.18,.14));
          float front=mix(.2,5.2,theme);
          float ring=exp(-5.5*abs(radius-front))*pow(phase,1.2);
          vec3 ringTint=mix(vec3(1.,.68,.34),vec3(.42,.84,1.),theme);
          gl_FragColor.rgb+=ringTint*ring*(.45+.75*grid)*fade*level;
          gl_FragColor.a=min(1.,gl_FragColor.a+ring*.28*fade*level);
        }
        if(outline>0.){
          vec2 p=paper;
          vec2 a=vec2(-1.35,1.35),b=vec2(.39,1.35),c=vec2(.39,1.05),d=vec2(1.83,1.05);
          vec2 e=vec2(1.83,-.74),f=vec2(.56,-.74),g=vec2(.56,-1.13),h=vec2(-1.35,-1.13);
          float dist=min(min(segment(p,a,b),segment(p,b,c)),min(segment(p,c,d),segment(p,d,e)));
          dist=min(dist,min(min(segment(p,e,f),segment(p,f,g)),min(segment(p,g,h),segment(p,h,a))));
          gl_FragColor.a+=outline*.19*(1.-smoothstep(.001,.002+fwidth(p.x),dist));
        }
        #include <colorspace_fragment>
      }`,
    // Render before the thin shell so that the grid is visible through it.
    blending:THREE.CustomBlending,blendSrc:THREE.SrcAlphaFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneMinusSrcAlphaFactor,
    depthWrite:false,side:THREE.DoubleSide
  });
  const grid=new THREE.Mesh(new THREE.PlaneGeometry(16,16),surface);
  grid.position.z=-.202;
  grid.renderOrder=-1;
  grid.visible=false;
  return grid;
}

export class OpticalStudy {
  private flight=new LoopFlight();
  private glass?:LoopGlass;
  private shot=START;
  private spin=0;
  private ripple=new MusicCurve();
  // If the entrance is interrupted near the pick-up point, skip the
  // already covered part of the approach, keeping the lift at full length.
  get rewindStart(){
    return .48*(1-unit(Math.abs(this.shot-5321)/64))
  }
  get crossing(){return this.mode==="infinity" && this.shot>=STOP && this.elapsed>7.2}
  // Use the same film lens as renderLoop, including user orbit and zoom.
  projectLeaf(index:number,point:THREE.Vector3){
    const mesh=this.leaves
    if(!mesh||index>=mesh.count)return false
    point.fromArray(mesh.instanceMatrix.array,index*16+12)
      .applyMatrix4(mesh.matrixWorld).project(this.flight.camera)
    return point.z>=-1&&point.z<=1&&Math.abs(point.x)<1&&Math.abs(point.y)<1
  }
  prepareLoop(renderer:THREE.WebGLRenderer,camera:THREE.PerspectiveCamera){
    if(this.glass || !renderer.extensions.has('KHR_parallel_shader_compile'))return;
    if(!this.leaves){
      this.leaves=createLoop();
      this.leaves.visible=false;
      this.scene.add(this.leaves);
    }
    this.glass=new LoopGlass(renderer,this.leaves);
    this.glass.prepare(renderer,this.scene,camera,this.leaves);
  }
  renderLoop(renderer:THREE.WebGLRenderer,camera:THREE.PerspectiveCamera,take=0,shot?:SpindleShot,incoming=1){
    if(!this.leaves?.visible)return;
    this.glass??=new LoopGlass(renderer,this.leaves);
    const lens=this.flight.project(camera);
    this.flight.extract(this.leaves,take,shot);
    if(incoming<1){
      // Leave the native flight clock running. Bring the first bank down
      // into frame on its existing diagonal and meet its lens at rest.
      const lead=1-unit(.15+incoming/.99);
      lens.translateZ(.64*lead);
      lens.rotateZ(-.19*lead);
      lens.projectionMatrix.elements[8]-=1.25*lead;
      lens.projectionMatrix.elements[9]-=.94*lead;
      lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
    }
    this.glass.render(renderer,this.scene,lens,this.leaves,unit((incoming-.36)/.48));
  }
  mode:StudyMode="case";
  private elapsed=0;
  private tableFrame=1050;
  inclination=0;
  private follow=false;
  readonly grid=studyGrid();
  private leaves?:ReturnType<typeof createLoop>;
  private start=new THREE.Vector3();
  private center=new THREE.Vector3();
  private offset=new THREE.Vector3();
  constructor(private scene:THREE.Scene){scene.add(this.grid)}
  // During infinity, follow advances the fitted animation, not the orbit
  // camera. Interrupting it before STOP would freeze both approach and spin.
  interrupt(){if(this.mode!=="infinity")this.follow=false}
  release(){
    this.follow=false;
    this.mode="case";
    this.scene.rotation.z=0;
    this.grid.visible=false;
    const leaves=this.leaves;
    if(!leaves)return;
    this.glass?.dispose();
    this.glass=undefined;
    this.scene.remove(leaves);
    leaves.dispose();
    leaves.geometry.dispose();
    leaves.material.dispose();
    this.leaves=undefined;
  }
  select(mode:StudyMode,camera:THREE.Camera,target:THREE.Vector3,reduced:boolean){
    this.scene.rotation.z=0;
    if(this.mode==="infinity" && mode!=="infinity")this.glass?.shrink();
    this.mode=mode;
    this.inclination=0;
    this.tableFrame=1050;
    this.elapsed=reduced?10:0;
    this.shot=reduced?STOP:START;
    this.spin=0;
    this.follow=mode!=="case";
    this.start.copy(camera.position);
    this.center.copy(target);
    this.grid.visible=mode==="optics";
    if(mode==="infinity"){
      camera.position.set(0,0,16);
      target.set(0,0,0);
      if(!this.leaves){
        this.leaves=createLoop();
        this.scene.add(this.leaves);
      }
    }
    if(this.leaves)this.leaves.visible=mode==="infinity";
  }
  update(dt:number,camera:THREE.PerspectiveCamera,target:THREE.Vector3,dark:number,reduced:boolean,music?:MusicBands,open=1,take=0,themeTarget=dark,themeFrom=dark,themeSweep=1){
    if(this.mode==="case")return;
    if(reduced && this.follow)this.elapsed=10;
    else if(!reduced)this.elapsed+=dt;
    const t=this.elapsed;
    this.grid.material.uniforms.theme.value=dark;
    if(this.leaves?.visible){
      if(take<=0&&this.follow){
        const frame=START+t*25;
        this.shot=Math.min(STOP,frame);
        this.spin=reduced?0:-Math.max(0,frame-STOP)*2*Math.PI/250;
        if(this.shot>=STOP)this.follow=false;
      }else if(take<=0 && !reduced && this.shot>=STOP)this.spin-=dt*2*Math.PI/10;
      const settled=this.shot>=STOP && !reduced;
      const levels=this.ripple.update(settled && take<=0 ? music : undefined,dt);
      let frame=this.shot, spin=this.spin;
      if(take>0){
        // A switch during entry continues from the visible frame. A half
        // turn of the unprinted stock is optically equivalent.
        const start=this.rewindStart;
        const run=sampleCurve(rewind,start)-5321;
        frame=5321+(frame-5321)*(sampleCurve(rewind,take)-5321)/run;
        const carry=spin-Math.round(spin/Math.PI)*Math.PI;
        spin=(carry-take*rewindTime*2*Math.PI/10)*(1-unit(take/.31));
      }
      this.flight.update(this.leaves,frame,spin,settled ? levels : undefined);
      const u=this.leaves.material.uniforms;
      u.roomTheme.value=dark;
      u.dark.value=themeTarget;
      u.themeFrom.value=themeFrom;
      u.themeSweep.value=themeSweep;
      u.frame.value=frame;
      u.spin.value=spin;
      return;
    }
    if(this.follow)this.tableFrame=Math.min(tableEnd,1050+t*25);
    const frame=this.tableFrame;
    this.grid.material.uniforms.level.value=open*unit((frame-1090)/37);
    this.grid.material.uniforms.outline.value=open*unit((frame-1050)/27)*(1-unit((frame-1090)/42));
    if(!this.follow)return;
    const azimuth=THREE.MathUtils.degToRad(sampleCurve(curves[3],frame));
    const elevation=THREE.MathUtils.degToRad(sampleCurve(curves[2],frame));
    const sin=Math.sin(elevation),cos=Math.cos(elevation);
    this.inclination=elevation/.94;
    this.scene.rotation.z=-azimuth;
    const scale=sampleCurve(curves[4],frame);
    const radius=10/scale;
    // Offset along the camera's image plane, keeping depth independent
    // of the drive centre as the paper turns under the lens.
    const dx=(960-sampleCurve(curves[0],frame))*.0025/scale;
    const dy=(sampleCurve(curves[1],frame)-540)*.0025/scale;
    const amount=unit(t/.94);
    target.set(-.425,-.05,0).applyQuaternion(this.scene.quaternion);
    target.x+=dx;
    target.y+=dy*cos;
    target.z+=dy*sin;
    target.lerp(this.center,1-amount);
    this.offset.set(0,-sin,cos);
    camera.position.copy(this.start).lerp(this.offset.multiplyScalar(radius).add(target),amount);
    if(frame===tableEnd)this.follow=false;
  }
}
