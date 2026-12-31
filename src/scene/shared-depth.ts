import * as THREE from 'three';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { BokehPass, type BokehPassParameters } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** Emit BokehPass's original packed HalfFloat depth alongside the AO normal.
 * A raw hardware depth texture has different precision; do not substitute it.
 * The local three revision uses _renderOverride as the normal-pass extension.
 */
export class SharedDepthAO extends SSAOPass {
  private packed: THREE.Texture;
  private sharing = true;
  private savedColor = new THREE.Color();
  private hidden: THREE.Object3D[] = [];
  private exclude = (object: THREE.Object3D) => {
    if (object.userData.excludeFromAO) this.hidden.push(object);
  };
  private depthClear = new Float32Array([1, 1, 1, 1]);
  constructor(scene: THREE.Scene, camera: THREE.Camera, width: number, height: number, kernel = 32, compact = false) {
    super(scene, camera, width, height, kernel);
    // SSAO multiplies the scene after fog. Fade towards white (neutral
    // multiplier), never black, when the camera lifts above the rack.
    // Only the final blur is monochrome. Keep RGBA for the normal-aware
    // filter input and reconstruct the identical RGB multiplier on read.
    // R16F produced different filtered pixels on ANGLE/D3D11. RG16F keeps
    // the original interpolation while halving the render target size.
    if (compact) this.blurRenderTarget.texture.format = THREE.RGFormat;
    this.copyMaterial.fragmentShader = this.copyMaterial.fragmentShader.replace(
      'gl_FragColor = opacity * texel;', compact
        ? 'gl_FragColor = mix(vec4(1.), vec4(texel.rrr,1.), opacity);'
        : 'gl_FragColor = mix(vec4(1.), texel, opacity);');
    // The box blur used to pull unoccluded end faces into the neighbouring
    // shadow, leaving a bright vertical seam. Carry the existing view normal
    // in spare channels so the 5x5 filter needs no second normal lookup per tap.
    this.ssaoMaterial.fragmentShader=this.ssaoMaterial.fragmentShader.replace(
      'vec3( 1.0 - occlusion ), 1.0','1.0 - occlusion, viewNormal');
    this.blurMaterial.fragmentShader=`
      uniform sampler2D tDiffuse;
      uniform vec2 resolution;
      varying vec2 vUv;
      void main(){
        vec2 sum=vec2(0.), face=vec2(0.), endFace=vec2(0.);
        float coverage=0.;
        for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){
          vec4 tap=texture2D(tDiffuse,vUv+vec2(x,y)/resolution);
          float upright=1.-smoothstep(.5,.8,abs(tap.b));
          float weight=1.-.31*upright*smoothstep(.62,1.,tap.r);
          vec2 sampleAO=vec2(tap.r,1.)*weight;
          sum+=sampleAO;
          // The exposed short end and occluded long face have opposite
          // horizontal normals. Filter them separately at vertical joints.
          float plane=smoothstep(.25,.7,tap.g);
          face+=sampleAO*(plane*upright);
          endFace+=sampleAO*((1.-plane)*upright);
          coverage+=plane*upright;
        }
        // Coverage across the footprint avoids a binary centre-normal
        // decision as a moving edge crosses the single-sampled depth pass.
        float seam=smoothstep(.1,3.,min(face.y,endFace.y));
        float separate=mix(endFace.x/max(endFace.y,.001),face.x/max(face.y,.001),
                           smoothstep(.33,.67,coverage/25.));
        gl_FragColor=vec4(vec3(mix(sum.x/sum.y,separate,seam)),1.);
      }`;
    // PR #15: fullscreen AO targets never use a depth attachment.
    this.ssaoRenderTarget.depthBuffer = false;
    this.blurRenderTarget.depthBuffer = false;
    this.packed = this.normalRenderTarget.texture.clone();
    this.packed.name = 'Archive.packedDepth';
    this.normalRenderTarget.textures.push(this.packed);
    this.normalMaterial.onBeforeCompile = shader => {
      if (!this.sharing) return;
      shader.vertexShader = 'varying vec2 vArchiveZW;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvArchiveZW = gl_Position.zw;');
      shader.fragmentShader = 'varying vec2 vArchiveZW;\nlayout(location = 1) out vec4 archivePackedDepth;\n#include <packing>\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'void main() {\narchivePackedDepth = packDepthToRGBA(0.5 * vArchiveZW.x / vArchiveZW.y + 0.5);');
    };
    this.normalMaterial.customProgramCacheKey = () => `archive-normal-packed-depth-v1-${this.sharing}`;
  }
  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget, delta: number, mask: boolean) {
    const hidden = this.hidden;
    hidden.length = 0;
    this.scene.traverseVisible(this.exclude);
    for (const object of hidden) object.visible = false;
    try { super.render(renderer, write, read, delta, mask); }
    finally { for (const object of hidden) object.visible = true; }
  }
  setStrength(value:number) { this.copyMaterial.uniforms.opacity.value=value; }
  setSharing(enabled: boolean) {
    if (enabled === this.sharing) return;
    this.normalRenderTarget.dispose();
    this.sharing = enabled;
    this.normalRenderTarget.textures.length = 1;
    if (enabled) this.normalRenderTarget.textures.push(this.packed);
    this.normalMaterial.needsUpdate = true;
  }
  _renderOverride(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget, color: THREE.ColorRepresentation, alpha: number) {
    renderer.getClearColor(this.savedColor);
    const savedAlpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
    const override = this.scene.overrideMaterial;
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    renderer.setClearColor(color, alpha);
    renderer.clear();
    // AO's normal clear remains unchanged; the packed depth background is white.
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (this.sharing) gl.clearBufferfv(gl.COLOR, 1, this.depthClear);
    this.scene.overrideMaterial = material;
    try { renderer.render(this.scene, this.camera); }
    finally {
      this.scene.overrideMaterial = override;
      renderer.autoClear = autoClear;
      renderer.setClearColor(this.savedColor, savedAlpha);
    }
  }
  dispose() {
    super.dispose();
    this.ssaoMaterial.dispose();
    this.noiseTexture?.dispose();
    this.normalRenderTarget.depthTexture?.dispose();
    this.packed.dispose();
  }
}

export class SharedDepthBokeh extends BokehPass {
  private width = 1;
  private height = 1;
  private quad: FullScreenQuad;
  constructor(scene: THREE.Scene, camera: THREE.Camera, params: BokehPassParameters, private source: () => SharedDepthAO) {
    super(scene, camera, params);
    // Keep the raised label in focus. Widen the existing lens kernel
    // continuously on the near and far shelves without blurring the HUD.
    this.materialBokeh.uniforms.archiveField={value:0};
    this.materialBokeh.uniforms.filament={value:new THREE.Vector4()};
    this.materialBokeh.fragmentShader='uniform float archiveField; uniform vec4 filament;\n'+
      this.materialBokeh.fragmentShader.replace('vec2 dofblur9 =', `
        // Tilt across the new rack, keeping both rows of fasteners legible and
        // avoiding hard foreground/background blur halos along upper card edges.
        float gap=factor-.244*5.984*aspect*(vUv.x-.28);
        float defocus = smoothstep(.9,5.8,abs(gap));
        float periphery = smoothstep(.24,.64,length((vUv-vec2(.38,.52))*vec2(.86,1.)));
        // Three uses focus + viewZ. Positive gaps lie in front of the
        // focal plane. Keep near and distant card edges softly feathered.
        float radius = .00036+.00048*defocus+.00020*periphery
          +.00105*smoothstep(4.5,9.5,gap)
          +.00022*smoothstep(.65,2.6,-gap)*(1.-smoothstep(2.8,5.0,-gap));
        dofblur=mix(dofblur,vec2(radius),archiveField);
        vec2 dofblur9 =`).replace('gl_FragColor.a = 1.0;',`
        // Porcelain, in scene-linear space. Reuse the existing colour/depth
        // pass. This buffer contains only the scene, never the HTML overlay.
        if(filament.w>0.){
          vec3 lit=gl_FragColor.rgb;
          vec2 tap=.0052*vec2(1./aspect,1.);
          vec3 bleed=.25*(texture2D(tColor,vUv+tap).rgb+texture2D(tColor,vUv-tap).rgb
            +texture2D(tColor,vUv+vec2(tap.x,-tap.y)).rgb
            +texture2D(tColor,vUv-vec2(tap.x,-tap.y)).rgb);
          lit=mix(lit,bleed,.045*(.43+.57*smoothstep(.18,.45,lit.g))*archiveField);
          // Corner reflection and its wider return follow the lens projection
          // of the moving slot. No mask or white wash behind the readout.
          vec2 d=(vUv-filament.xy)*vec2(aspect,1.);
          vec2 bank=d*vec2(8.78,6.17);
          vec2 core=(d-vec2(0.,.0185))*vec2(23.48,8.85);
          float warm=.155*exp(-.5*dot(bank,bank))+.339*exp(-.5*dot(core,core));
          float middle=smoothstep(.05,.36,lit.g)*(1.-smoothstep(.59,.80,lit.g));
          lit=mix(lit,vec3(1.41,.76,.41),.48*warm*filament.z);
          lit+=middle*(vec3(.006,.0,-.004)+.024*(lit-.46));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,lit,filament.w);
        }
        gl_FragColor.a = 1.0;`);
    this.quad = new FullScreenQuad(this.materialBokeh);
  }
  setSize(width: number, height: number) { super.setSize(width, height); this.width = width; this.height = height; }
  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget, delta: number, mask: boolean) {
    const ao = this.source(), uniforms = this.uniforms as Record<string, {value: any}>;
    // Lower resolution AO must retain the original full resolution depth pass.
    if (!ao.enabled || ao.width !== this.width || ao.height !== this.height) {
      return super.render(renderer, write, read, delta, mask);
    }
    const originalDepth = uniforms.tDepth.value;
    uniforms.tDepth.value = ao.normalRenderTarget.textures[1];
    uniforms.tColor.value = read.texture;
    uniforms.nearClip.value = (this.camera as THREE.PerspectiveCamera).near;
    uniforms.farClip.value = (this.camera as THREE.PerspectiveCamera).far;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    if (!this.renderToScreen) renderer.clear();
    try { this.quad.render(renderer); }
    finally { uniforms.tDepth.value = originalDepth; renderer.autoClear = autoClear; }
  }
  dispose() { super.dispose(); this.quad.dispose(); }
}
