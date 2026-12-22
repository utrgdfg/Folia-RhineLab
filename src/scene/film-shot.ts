import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { studyGrid } from "./optical-study";
import { smooth } from "./motion";
import type { CassetteMechanism } from "./cassette-mechanism";

// Seconds after the face has turned towards the viewer at 39.56 s.
// Keep the card and close-up on the same optical axis through the dissolve.
export const shotEnd=13.4;
export function opticalCue(t:number){
  const push=smooth((t-.76)/2.03);
  const tilt=smooth((t-3.8)/1.83);
  const orbit=smooth((t-5.08)/6.22);
  const out=smooth((t-11.32)/.97);
  return {
    push:push*(1-smooth((t-12.26)/1.14)),
    independent:smooth((t-2.66)/.69)*(1-smooth((t-12.3)/.48)),
    opacity:smooth((t-1.83)/.82)*(1-smooth((t-12.79)/.61)),
    tilt:tilt*(1-out),
    azimuth:(.359*tilt+1.016*orbit)*(1-out),
    grid:smooth((t-4.13)/1.15)*(1-out),
  };
}

export class FilmShot {
  private scene=new THREE.Scene();
  private rig=new THREE.Group();
  private grid=studyGrid();
  private eye=new THREE.PerspectiveCamera(12,1,.2,80);
  private center=new THREE.Vector3();
  private localEye=new THREE.Vector3();
  private localAim=new THREE.Vector3();
  private inverse=new THREE.Matrix4();
  private target:THREE.WebGLRenderTarget;
  private composite:THREE.MeshBasicMaterial;
  private quad:FullScreenQuad;
  private key=new THREE.DirectionalLight("#fff3e7",1.14);
  private fill=new THREE.HemisphereLight("#fffdf9","#bea393",.48);
  constructor(renderer?:THREE.WebGLRenderer){
    let type:THREE.TextureDataType=THREE.UnsignedByteType;
    let samples=0;
    if(renderer){
      const maxSamples=renderer.capabilities?.isWebGL2?renderer.capabilities.maxSamples||0:0;
      samples=Math.min(4,maxSamples);
      if(renderer.extensions?.has?.("EXT_color_buffer_float")){
        const gl=renderer.getContext?.() as WebGL2RenderingContext|undefined;
        const counts=gl?.getInternalformatParameter?.(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES) as Int32Array|null|undefined;
        const supported=counts?.find(n=>n<=Math.min(4,samples)&&n>=2);
        if(supported){
          type=THREE.HalfFloatType;
          samples=supported;
        }else if(samples===0){
          type=THREE.HalfFloatType;
        }
      }
    }else{
      type=THREE.HalfFloatType;
      samples=4;
    }
    this.target=new THREE.WebGLRenderTarget(1,1,{type,samples});
    this.composite=new THREE.MeshBasicMaterial({
      map:this.target.texture,transparent:true,depthTest:false,depthWrite:false
    });
    this.quad=new FullScreenQuad(this.composite);
    this.scene.add(this.rig,this.key,this.fill);
    this.rig.add(this.grid);
    this.key.position.set(-3,6,4);
    this.grid.visible=true;
  }
  release(){
    if(this.target.width!==1)this.target.setSize(1,1);
  }
  dispose(){
    this.target.dispose();
    this.quad.dispose();
    this.composite.dispose();
    this.grid.geometry.dispose();
    this.grid.material.dispose();
    this.scene.clear();
  }
  draw(renderer:THREE.WebGLRenderer,archive:THREE.Scene,mechanism:CassetteMechanism,
       cue:ReturnType<typeof opticalCue>,span:number,dark:number,
       camera:THREE.PerspectiveCamera, aim:THREE.Vector3){
    const source=mechanism.root, parent=source.parent!;
    const {width,height}=renderer.domElement;
    const tilt=.945*cue.tilt;
    this.rig.rotation.z=-cue.azimuth;
    this.grid.material.uniforms.theme.value=dark;
    this.grid.material.uniforms.level.value=cue.grid;
    this.grid.material.uniforms.outline.value=cue.independent*(1-cue.tilt);
    this.scene.background=archive.background;
    this.scene.environment=archive.environment;
    this.scene.environmentIntensity=.39-.15*dark;
    this.fill.intensity=.48-.19*dark;
    this.key.intensity=1.14-.36*dark;
    this.eye.aspect=width/Math.max(1,height);
    // Match both eye and aim in case-local space during the crossfade.
    // Matching only the lens angle causes two displaced rims on the return.
    this.inverse.copy(parent.matrixWorld).invert();
    this.localEye.copy(camera.position).applyMatrix4(this.inverse);
    this.localAim.copy(aim).applyMatrix4(this.inverse);
    this.localEye.y-=1.85; this.localAim.y-=1.85;
    const radius=19-6*cue.tilt;
    this.center.set(.083-.027*cue.tilt,.125-.18*cue.tilt,0);
    this.eye.position.set(0,-Math.sin(tilt)*radius,Math.cos(tilt)*radius).add(this.center);
    this.center.lerp(this.localAim,1-cue.independent);
    this.eye.position.lerp(this.localEye,1-cue.independent);
    this.eye.fov=THREE.MathUtils.radToDeg(2*Math.atan(span*(1-.033*cue.tilt)/(2*this.eye.position.distanceTo(this.center))));
    this.eye.updateProjectionMatrix();
    this.eye.lookAt(this.center);
    // Borrow the live mechanism, including its current track angle and audio.
    // Restore it before any raycast, cloning or teardown on the next frame.
    const auto=renderer.autoClear, prior=renderer.getRenderTarget();
    this.rig.add(source);
    source.position.y=-1.85;
    source.scale.z=1+.69*cue.tilt;
    mechanism.extendProbes(cue.tilt);
    mechanism.setExposure(cue.independent,cue.tilt);
    try{
      // Keep the same linear blend and tone mapping even at full opacity.
      this.target.setSize(width,height);
      renderer.setRenderTarget(this.target);
      renderer.autoClear=true;
      renderer.render(this.scene,this.eye);
      renderer.setRenderTarget(prior);
      renderer.autoClear=false;
      this.composite.opacity=cue.opacity;
      this.quad.render(renderer);
    }finally{
      renderer.autoClear=auto;
      renderer.setRenderTarget(prior);
      parent.add(source);
      source.position.y=0;
      source.scale.z=1;
      mechanism.extendProbes(0);
      mechanism.setExposure(0,0);
    }
  }
}
