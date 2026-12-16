import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import { renderDimensions, type RenderQuality } from "./render-quality";

export function applyTextureQuality(
  root: THREE.Object3D,
  renderer: THREE.WebGLRenderer,
  quality: RenderQuality,
) {
  const maximum = Math.min(
    quality.anisotropy,
    renderer.capabilities.getMaxAnisotropy(),
  );
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material]) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture && !value.isRenderTargetTexture)
          textures.add(value);
      }
    }
  });
  for (const texture of textures) {
    if (texture.anisotropy === maximum) continue;
    texture.anisotropy = maximum;
    texture.needsUpdate = true;
  }
}

export function createAntialiasedComposer(
  renderer: THREE.WebGLRenderer,
  width = 1,
  height = 1,
  preserveHighlights = false,
) {
  const maxSamples = renderer.capabilities.isWebGL2
    ? renderer.capabilities.maxSamples || 0
    : 0;
  // A normalized target clips the red and green channels of transmitted
  // light before ACES can roll them off. Query the actual MSAA support for
  // RGBA16F; keep the standard target on devices without that combination.
  let samples=Math.min(8,maxSamples);
  let type:THREE.TextureDataType=THREE.UnsignedByteType;
  if(preserveHighlights && renderer.extensions.has('EXT_color_buffer_float')){
    const gl=renderer.getContext() as WebGL2RenderingContext;
    const counts=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES) as Int32Array;
    const supported=counts?.find(n=>n<=Math.min(4,samples) && n>=2);
    if(supported){
      type=THREE.HalfFloatType;
      samples=supported;
    }
  }
  const target = new THREE.WebGLRenderTarget(
    Math.max(1, width),
    Math.max(1, height),
    {
      samples, type,
    },
  );
  return new EffectComposer(renderer, target);
}

export function createFxaaPass() {
  return new ShaderPass(FXAAShader);
}

export function updateFxaaResolution(
  pass: ShaderPass,
  width: number,
  height: number,
) {
  const res = pass.uniforms?.resolution?.value as THREE.Vector2 | undefined;
  if (res) res.set(1 / Math.max(1, width), 1 / Math.max(1, height));
}

export function resizeQuality(
  renderer: THREE.WebGLRenderer,
  composer: EffectComposer,
  host: HTMLElement,
  quality: RenderQuality,
  superPerformance = false,
) {
  const width = Math.max(1, host.clientWidth),
    height = Math.max(1, host.clientHeight);
  const dimensions = renderDimensions(
    quality,
    width,
    height,
    host.getBoundingClientRect().width / width,
    devicePixelRatio,
    renderer.capabilities.maxTextureSize,
    superPerformance ? 921_600 : 6_220_800,
  );
  // Both setters clear the canvas, even when its size hasn't changed.
  const size = renderer.getSize(new THREE.Vector2());
  if (renderer.getPixelRatio() !== dimensions.ratio) renderer.setPixelRatio(dimensions.ratio);
  if (size.x !== width || size.y !== height ||
      renderer.domElement.width !== dimensions.width || renderer.domElement.height !== dimensions.height) {
    renderer.setSize(width, height);
  }
  composer.setPixelRatio(dimensions.ratio);
  composer.setSize(width, height);
  renderer.transmissionResolutionScale = quality.transmission;
  host.dataset.renderQuality = JSON.stringify({
    ...dimensions,
    antialias: quality.antialias,
    transmission: quality.transmission,
    anisotropy: Math.min(
      quality.anisotropy,
      renderer.capabilities.getMaxAnisotropy(),
    ),
    superPerformance,
  });
  return dimensions;
}

export function createViewerPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
) {
  const composer = createAntialiasedComposer(renderer);
  const smaa = new SMAAPass();
  const fxaa = createFxaaPass();
  fxaa.enabled = false;
  // Diffuse the light crossing multiple translucent edges in the loop.
  // Reuse the composer's buffers; labels, controls and album art are outside
  // this pass. Keep the central ray to resolve screws in the macro view.
  const diffusion=new ShaderPass({
    uniforms:{tDiffuse:{value:null},focusDistance:{value:0},day:{value:1}},
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 st;uniform sampler2D tDiffuse;
      uniform float focusDistance,day;
      void main(){
        vec3 base=texture2D(tDiffuse,st).rgb;
        vec2 pitch=1./vec2(textureSize(tDiffuse,0));
        float farMix=smoothstep(4.,12.,focusDistance);
        vec2 spread=vec2(1.,1.3)*max(1.,1./(pitch.y*820.))*pitch*(.85+1.35*farMix);
        vec3 field=vec3(0.);
        vec2 dir=vec2(.48,.0);
        for(int i=0;i<6;i++){
          vec2 off=dir*spread;
          field+=texture2D(tDiffuse,st+off).rgb+texture2D(tDiffuse,st-off).rgb;
          dir=mat2(.44,1.18,-1.18,.44)*dir;
        }
        field/=12.;
        vec3 color=mix(base,field,.26+.43*farMix);
        color+=day*max(vec3(0.),field-.55)*vec3(.20,.138,.096);
        gl_FragColor=vec4(color,1.);
      }`
  });
  diffusion.enabled=false;
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(smaa);
  composer.addPass(diffusion);
  composer.addPass(new OutputPass());
  composer.addPass(fxaa);
  return { composer, smaa, fxaa, diffusion };
}
