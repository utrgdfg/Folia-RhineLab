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

// RenderPass and the in-place AO blend share the original MSAA target.
// After the first swap every pass shades a full-screen triangle using the
// resolved colour. No geometry, depth tests or subpixel coverage remain.
class ArchiveComposer extends EffectComposer {
  private scratch: THREE.WebGLRenderTarget;
  constructor(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
    super(renderer, target);
    // EffectComposer cloned the scene target into renderTarget2.
    target.samples = 0;
    target.depthBuffer = false;
    this.scratch = target.clone();
  }
  override swapBuffers() {
    super.swapBuffers();
    if (this.writeBuffer === this.renderTarget2) this.writeBuffer = this.scratch;
  }
  override render(delta?: number) {
    try { super.render(delta); }
    finally {
      this.readBuffer = this.renderTarget2;
      this.writeBuffer = this.renderTarget1;
    }
  }
  override setSize(width: number, height: number) {
    super.setSize(width, height);
    this.scratch.setSize(this.renderTarget1.width, this.renderTarget1.height);
  }
  override dispose() {
    this.scratch.dispose();
    super.dispose();
  }
}

// ANGLE exposes per-format sample counts. MAX_SAMPLES alone doesn't guarantee
// that colour and the depth attachment can use the same sample count.
export function sceneTargetOptions(renderer: THREE.WebGLRenderer, preserveHighlights: boolean) {
  const ceiling = renderer.capabilities?.isWebGL2 === false
    ? 0
    : Math.min(8, renderer.capabilities?.maxSamples || 0);
  if (!ceiling) return { type: THREE.UnsignedByteType, samples: 0 };
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const counts = (format: number): Int32Array =>
    gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) ?? new Int32Array();
  const depth = counts(gl.DEPTH_COMPONENT24);
  const common = (format: number, limit: number) =>
    counts(format).reduce((best, n) =>
      n > best && n >= 2 && n <= limit && depth.includes(n) ? n : best, 0);
  if (preserveHighlights && renderer.extensions.has('EXT_color_buffer_float')) {
    const samples = common(gl.RGBA16F, Math.min(4, ceiling));
    if (samples) return { type: THREE.HalfFloatType, samples };
  }
  return { type: THREE.UnsignedByteType, samples: common(gl.RGBA8, ceiling) };
}

export function createAntialiasedComposer(
  renderer: THREE.WebGLRenderer,
  width = 1,
  height = 1,
  preserveHighlights = false,
) {
  const { samples, type } = sceneTargetOptions(renderer, preserveHighlights);
  const target = new THREE.WebGLRenderTarget(
    Math.max(1, width),
    Math.max(1, height),
    {
      samples,
      type,
      // Geometry still depth-tests against the multisampled attachment.
      // The composer reads only colour. AO and bokeh own their depth maps.
      resolveDepthBuffer: false,
    },
  );
  return new ArchiveComposer(renderer, target);
}

const DITHER_GLSL = `
  float rlNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float rlTri = rlNoise * 2.0 - 1.0;
  rlTri = sign(rlTri) * (1.0 - sqrt(1.0 - abs(rlTri)));
  gl_FragColor.rgb = clamp(gl_FragColor.rgb + rlTri * (0.75 / 255.0), 0.0, 1.0);
`;

export function createSmaaPass(renderer: THREE.WebGLRenderer) {
  const smaa = new SMAAPass();
  const internal = smaa as unknown as {
    _edgesRT?: THREE.WebGLRenderTarget;
    _materialEdges?: THREE.ShaderMaterial;
    _materialWeights?: THREE.ShaderMaterial;
    _materialBlend?: THREE.ShaderMaterial;
  };
  // Three r183's SMAA searches use only .rg. Keep the same half-float
  // interpolation and leave the four independent blend weights untouched.
  if (internal._edgesRT && renderer.extensions.has('EXT_color_buffer_float')) {
    internal._edgesRT.texture.format = THREE.RGFormat;
  }
  // Operate in sRGB space after OutputPass with ultra-sensitive edge detection
  // so dark-theme bevels, fasteners and rings are detected instead of skipped.
  if (internal._materialEdges) {
    internal._materialEdges.defines = {
      ...internal._materialEdges.defines,
      SMAA_THRESHOLD: "0.04",
    };
    internal._materialEdges.needsUpdate = true;
  }
  if (internal._materialWeights) {
    internal._materialWeights.defines = {
      ...internal._materialWeights.defines,
      SMAA_MAX_SEARCH_STEPS: "16",
    };
    internal._materialWeights.needsUpdate = true;
  }
  if (internal._materialBlend) {
    internal._materialBlend.fragmentShader =
      internal._materialBlend.fragmentShader.replace(
        "gl_FragColor = SMAANeighborhoodBlendingPS( vUv, vOffset, tColor, tDiffuse );",
        `gl_FragColor = SMAANeighborhoodBlendingPS( vUv, vOffset, tColor, tDiffuse );\n${DITHER_GLSL}`,
      );
    internal._materialBlend.needsUpdate = true;
  }
  return smaa;
}

export function createDitheredOutputPass() {
  const pass = new OutputPass();
  pass.material.fragmentShader = pass.material.fragmentShader.replace(
    "#endif\n\n\t\t}",
    `#endif\n${DITHER_GLSL}\n\t\t}`,
  );
  pass.material.needsUpdate = true;
  return pass;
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
  const composer = createAntialiasedComposer(renderer, 1, 1, true);
  const smaa = createSmaaPass(renderer);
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
  composer.addPass(diffusion);
  composer.addPass(createDitheredOutputPass());
  composer.addPass(smaa);
  composer.addPass(fxaa);
  return { composer, smaa, fxaa, diffusion };
}
