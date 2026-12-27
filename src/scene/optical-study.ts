import * as THREE from "three";
import {LoopFlight,START,STOP} from "./loop-flight";
import {createLoop,LoopGlass} from "./loop-glass";
import {MusicCurve,type MusicBands} from "./archive-play-motion";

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
        vec2 aux=paper-vec2(1.125,.605);
        vec2 radial=length(main)-.93<length(aux)-.55?main:aux;
        bool primary=length(main)-.93<length(aux)-.55;
        float center=primary?.765:.434;
        float width=primary?.176:.13;
        float d=(length(radial)-center)/width;
        float footprint=1.-smoothstep(.44,1.46,abs(d));
        vec2 bent=paper+radial/max(length(radial),.001)*d*footprint*.024;
        vec2 cell=bent*6.25;
        float grid=.32*ruling(cell,1.55)+.085*ruling(cell*.2,1.8);
        float fade=1.-smoothstep(3.48,6.2,length(paper));
        float shade=1.-smoothstep(.4,2.1,abs(d));
        float caustic=exp(-abs(d-1.35)*5.);
        vec3 tint=mix(vec3(.135,.132,.125),vec3(.083,.164,.235),theme);
        tint=mix(tint,mix(vec3(1.,.83,.61),vec3(.28,.51,.68),theme),caustic*.55);
        gl_FragColor=vec4(tint,(grid+.195*shade+.088*caustic)*fade*level*(1.-.64*theme));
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
  grid.position.z=-.18;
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
  renderLoop(renderer:THREE.WebGLRenderer,camera:THREE.PerspectiveCamera){
    if(!this.leaves?.visible)return;
    this.glass??=new LoopGlass(renderer,this.leaves);
    this.glass.render(renderer,this.scene,this.flight.project(camera),this.leaves);
  }
  mode:StudyMode="case";
  private elapsed=0;
  private follow=false;
  private grid=studyGrid();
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
    this.elapsed=reduced?9:0;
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
  update(dt:number,camera:THREE.PerspectiveCamera,target:THREE.Vector3,dark:number,reduced:boolean,music?:MusicBands){
    if(this.mode==="case")return;
    if(reduced && this.follow)this.elapsed=9;
    else if(!reduced)this.elapsed+=dt;
    const t=this.elapsed;
    const isCore=this.mode==="optics";
    const tilt=unit((t-1.18)/1.05);
    const pan=unit((t-1.62)/4.25);
    // The film orbits in the plane of the optical path. Retain the camera's
    // horizontal axis to keep both reels level as the view drops to grazing.
    const azimuth=.19*tilt+pan*.56;
    const elevation=.51*tilt;
    this.grid.material.uniforms.level.value=tilt;
    this.grid.material.uniforms.theme.value=dark;
    if(this.leaves?.visible){
      if(this.follow){
        const frame=START+t*25;
        this.shot=Math.min(STOP,frame);
        this.spin=reduced?0:-Math.max(0,frame-STOP)*2*Math.PI/250;
        if(this.shot>=STOP)this.follow=false;
      }else if(!reduced && this.shot>=STOP)this.spin-=dt*2*Math.PI/10;
      const settled=this.shot>=STOP && !reduced;
      const levels=this.ripple.update(settled ? music : undefined,dt);
      this.flight.update(this.leaves,this.shot,this.spin,settled ? levels : undefined);
      const u=this.leaves.material.uniforms;
      u.dark.value=dark;
      u.frame.value=this.shot;
      u.spin.value=this.spin;
      return;
    }
    if(!this.follow)return;
    this.scene.rotation.z=isCore?-azimuth:0;
    const radius=(5.02+tilt*.57)*Math.max(1,1.12/camera.aspect);
    this.offset.set(0,-Math.sin(elevation),Math.cos(elevation));
    const amount=unit(t/.92);
    target.copy(this.center).multiplyScalar(1-amount);
    target.y+=.06*amount;
    camera.position.copy(this.start).lerp(this.offset.multiplyScalar(radius).add(target),amount);
    if(t>=6)this.follow=false;
  }
}
