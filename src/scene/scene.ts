// Folia-RhineLab adaptation of Rhine Lab Music (Apache-2.0), derived from RhineLabUI (MIT).
// Use Folia identities, system fonts and Folia labels.
// Folia-RhineLab: full-color artwork and instanced archive edge labels.
import {
  SpineAtlas, SpineInk, createSpineGeometry, setSpineSlot, drawFallback,
  FALLBACK_W, FALLBACK_H, getPersistentCover, createCoverGeometry,
  COVER_POSITION,
} from './spines'
import { CassetteMechanism } from './cassette-mechanism'
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { ArchiveVisibility } from "./archive-visibility";
import {
  ArchiveDrawCoverage,
  ArchiveShadowCoverage,
} from "./archive-draw-coverage";
import { InstanceUpdates } from "./instance-updates";
import { RenderState } from "./render-state";
import { SharedDepthAO, SharedDepthBokeh } from "./shared-depth";
import { disposeThreeTree } from "./three-resources";
import { ThemeWave } from "./theme-motion";
import { themeMaterial, themeEnvironment } from "./theme-material";
import {
  RhythmMotion,
  rhythmFalloff,
  rhythmDisplacement,
  quietBands,
  type MusicBands,
  type RhythmStyle,
} from "./archive-play-motion";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createArchiveLighting, type LightingLook } from "./archive-lighting";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { BokehPass } from "three/examples/jsm/postprocessing/BokehPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { normalizeQuality, type RenderQuality } from "./render-quality";
import {
  applyTextureQuality,
  createAntialiasedComposer,
  createDitheredOutputPass,
  createFxaaPass,
  createSmaaPass,
  resizeQuality,
  updateFxaaResolution,
} from "./quality-renderer";
import { CardAppearance, type GlassStyle } from "./appearance";
import { configureInternalOptics } from "./internal-optics";
import { DecryptionController } from "./decryption";
import { ArchiveCatalog } from "./data";
import {
  cellKey,
  sameCell,
  selectionCell,
  fileAtCell,
  poolCell,
  LOOP_COLUMNS,
  LOOP_ROWS,
  COLUMN_SPACING,
  ROW_SPACING,
  SHEET_DEPTH_SCALE,
  SHELF_LIFT,
  shelfCamera,
  type ArchiveCell,
  type ArchiveNavigation,
} from "./archive-loop";
import { startingCell, arrivalWave, waveDuration, waveDistance, waveTravel } from "../startup/arrival.mjs";
import { labelMarkSvg } from "./brand";
import { archiveFraming } from "./viewport-layout";
import {
  ArchiveDrag,
  ArchivePlaneMomentum,
  type DragAxis,
  type DragProjection,
  type DragPosition,
} from "./archive-drag";
import { assetUrl as publicAsset } from "./asset-url";
import {
  fullMotion,
  reducedMotion,
  type MotionPreferences,
} from "./motion-preferences";
import type { RhineNowPlaying, RhineCollection } from "../types";
import {
  archiveWave,
  extraction,
  baselineSelectionWave,
  rippleEnvelope,
  settlingWave,
  shelfHeight,
  damp,
  columnStrength,
  idleWave,
  cinematicField,
  INSPECTION_LIFT,
  LAUNCH_DURATION,
  LAUNCH_DURATION_DETAIL,
  launchTransitionCurves,
  layerTravel,
  returnStep,
} from "./motion";
import {FilmStack,ResinLight} from "./resin";
import {PROFILE_END,FILE_DURATION,filingMotion,playbackPose,profileFrame,profileMotion,profileStrip,ProfilePlane} from "./profile";
import {FilmShot, opticalCue, shotEnd} from "./film-shot";
import type {SpindleShot} from "./study-passage";

// Exact 6-layer disassembly offsets matching assets/archive-assembly.glb parts.
const EXPLODE_DEPTH: Record<string, number> = {
  Titanium_Fasteners: 2.25,
  Case_Engraving_Highlight: 1.72,
  Frosted_Polymer: 1.4,
  Index_Inlay: 1.4,
  Printed_Label: 1.4,
  Case_Engraving: 1.4,
  Moulded_Lettering: 1.4,
  Optical_Edges: 0.56,
  Optical_Film: 0.56,
  Optical_Film_Edge: 0.56,
  Subsurface_Optics: 0,
  Amber_Optical_Inlay: 0,
  Optical_Diffuser: -0.92,
  Internal_Ceramic: -0.92,
  Champagne_Index: -0.92,
  Ivory_Edges: -1.68,
};

const WHEEL_QUIET_MS = 180;

// Keep the three black-frame samples on the GPU. Even after a fence signals,
// getBufferSubData can block Chromium behind several newer archive frames.
class ReturnSampler {
  private row: THREE.FramebufferTexture;
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly quad: FullScreenQuad;
  constructor(width: number) {
    this.row = new THREE.FramebufferTexture(width, 1);
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { scanline: { value: this.row } },
      depthWrite: false, depthTest: false,
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        uniform sampler2D scanline;
        void main(){
          vec3 rgb = texture2D(scanline, vec2(.25,.5)).rgb
                   + texture2D(scanline, vec2(.50,.5)).rgb
                   + texture2D(scanline, vec2(.75,.5)).rgb;
          if (all(equal(rgb, vec3(0.)))) discard;
          gl_FragColor = vec4(1.);
        }`,
    }));
  }
  draw(renderer: THREE.WebGLRenderer, query?: WebGLQuery) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const previous = renderer.getRenderTarget();
    if (query) renderer.copyFramebufferToTexture(this.row, new THREE.Vector2(0, gl.drawingBufferHeight >> 1));
    renderer.setRenderTarget(this.target);
    if (query) gl.beginQuery(gl.ANY_SAMPLES_PASSED, query);
    try { this.quad.render(renderer); }
    finally {
      if (query) gl.endQuery(gl.ANY_SAMPLES_PASSED);
      renderer.setRenderTarget(previous);
    }
  }
  get width() { return this.row.image.width; }
  dispose() {
    this.row.dispose();
    this.target.dispose();
    this.quad.material.dispose();
    this.quad.dispose();
  }
}

const ease = (t: number) => {
  t = THREE.MathUtils.clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
// Cache raw GLB bytes across Folia home tab unmount/remount cycles (e.g. returning from fullscreen lyrics).
const cachedGlbBuffers = new Map<string, Promise<ArrayBuffer>>();
// Front bounds measured on the polymer opening in archive-cassette.glb.
// The source insert leaves a .001 gap and has a .0008 bevel. At shelf
// distance these turn into isolated specular pixels along the lower seam.
// Match the opening exactly; the assembly viewer keeps its separate GLB.
function createShelfInlay() {
  const left = -2.2839770317077637, right = -2.0339770317077637;
  const bottom = 3.4750967025756836, top = 3.7, front = .206, back = .202;
  return new THREE.BoxGeometry(right-left,top-bottom,front-back)
    .translate((left+right)/2,(bottom+top)/2,(front+back)/2);
}

// One continuous volume for ordinary rack cards. No internal reflective seam.
// Preserve the carrier back (-.13) and clearance below the screw caps (.206).
function createSeamlessShelfPolymer() {
  return new THREE.BoxGeometry(4.986, 3.68, 0.332).translate(0, 1.85, 0.036);
}

function loadCachedGlb(url: string) {
  let promise = cachedGlbBuffers.get(url);
  if (!promise) {
    promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`GLB HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .catch((err) => {
        cachedGlbBuffers.delete(url);
        throw err;
      });
    cachedGlbBuffers.set(url, promise);
  }
  return promise.then(
    (buf) =>
      new Promise<Awaited<ReturnType<GLTFLoader["loadAsync"]>>>(
        (resolve, reject) => {
          new GLTFLoader().parse(buf.slice(0), "", resolve, reject);
        },
      ),
  );
}
// The supplied cassette and exploded GLBs bake the same static double ring
// into several surfaces. Only the assembly splits the rim and the lenses.
// Retain the perimeter and registration cuts on the combined cassette mesh.
const staticOptics = new Set(["Subsurface_Optics","Optical_Film","Optical_Film_Edge","Amber_Optical_Inlay"]);
function retainFrame(geometry: THREE.BufferGeometry) {
  const p=geometry.getAttribute("position"), index=geometry.index;
  const keep:number[]=[];
  for(let i=0;i<(index?.count??p.count);i+=3){
    const a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2;
    const x=(p.getX(a)+p.getX(b)+p.getX(c))/3,y=(p.getY(a)+p.getY(b)+p.getY(c))/3;
    if(Math.hypot(x+.425,y-1.8)<1.01 || Math.hypot(x-1.125,y-2.455)<.61)continue;
    keep.push(a,b,c);
  }
  geometry.setIndex(keep);
}

// In archive-cassette.glb the database text shares a mesh with the
// internal ceramic parts. Only its raised print sits above the front plate.
function retainCeramic(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute("position"), index = geometry.index;
  const keep: number[] = [];
  for (let i=0; i<(index?.count ?? p.count); i+=3) {
    const a=index?index.getX(i):i, b=index?index.getX(i+1):i+1, c=index?index.getX(i+2):i+2;
    if (Math.min(p.getZ(a),p.getZ(b),p.getZ(c)) <= .218) keep.push(a,b,c);
  }
  geometry.setIndex(keep);
}

export class ArchiveScene {
  private disposed = false;
  private coverGeneration = 0;
  private inputEvents = new AbortController();
  private presence = 1;
  private presenceTarget = 1;
  setPresentationVisible(visible: boolean, immediate = false) {
    this.presenceTarget = Number(visible);
    if (immediate) this.presence = this.presenceTarget;
    if (!visible) this.cancelPointer();
  }
  get presentationHidden() {
    return this.presenceTarget === 0 && this.presence === 0;
  }
  private presentationDrop(cell: ArchiveCell) {
    const delay =
      0.15 *
      (1 +
        Math.tanh(
          (cell.row - this.selectedCell.row) * 0.1 +
            (cell.lane - this.selectedCell.lane) * 0.25,
        ));
    return (
      35 *
      Math.pow(
        THREE.MathUtils.clamp((1 - this.presence - delay) / 0.7, 0, 1),
        2,
      )
    );
  }
  private snapCamera = false;
  private entranceWave?: ArchiveCell & { seconds: number };
  get arrivalActive() { return !!this.entranceWave; }
  startArrivalWave() {
    if (!this.reduced) this.entranceWave = { ...this.selectedCell, seconds: 0 };
  }
  // No previous card is on screen during a remount. Seat it before sync
  // selects the current song, so select() won't clone its glass and artwork.
  prepareArrival() {
    this.lift.value = this.lift.velocity = 0;
    this.clearOutgoing();
  }
  private clearOutgoing() {
    for (const old of this.outgoing) {
      this.scene.remove(old.group);
      this.appearance.dispose(old.group);
    }
    this.outgoing.length = 0;
  }
  // Folia mounts directly on the selected song, even hundreds of rows into a queue.
  snapToArchive() {
    this.setMode("archive");
    const chosen = this.cellPosition(this.selectedCell);
    this.columnCamera.value = chosen.x;
    this.rail.value = -2.17 - chosen.z;
    this.shoulder.value = this.selectedCell.row;
    this.laneFocus.value = this.selectedCell.lane;
    this.lift.value = this.pv ? SHELF_LIFT : .4;
    for (const spring of [this.columnCamera, this.rail, this.shoulder, this.laneFocus, this.lift])
      spring.velocity = 0;
    this.archiveMomentum = null;
    this.pulses = [];
    this.pendingPulse = null;
    this.hoverLifts.clear();
    this.rotation = this.scanBlend = this.detail = 0;
    this.studyTurn = this.studyPause = this.studyReadout = this.sectionTime = 0;
    this.profile=false;
    this.filingPath=false;
    this.shotSkipped = false;
    this.film?.release();
    this.returnY = null;
    this.reveal = this.targetReveal;
    this.entranceWave = undefined;
    this.launch = null;
    this.explodeSpread = 0;
    this.applyModelSpread(0);
    this.snapCamera = true;
    this.renderState.invalidate();
  }
  stageUpperRightClick() {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || this.reduced) return null;
    const target = { ...this.selectedCell };
    for (const [x, y] of [[.83, .21], [.8, .25], [.76, .2]]) {
      const hit = this.pickCell(rect.left + x * rect.width, rect.top + y * rect.height);
      const origin = startingCell(target, hit);
      if (!origin) continue;
      // No outgoing clone for the hidden staging pose. Once revealed, use
      // the same onSelect callback as pointerup, once, with the original target.
      this.lift.value = 0;
      this.select(fileAtCell(origin, this.catalog), { cell: origin });
      this.snapToArchive();
      return target;
    }
    return null;
  }
  dispose() {
    if (this.disposed) return;
    this.clearReturnCheck();
    this.returnSampler?.dispose();
    this.disposed = true;
    this.spines?.dispose();
    this.spines = undefined;
    this.spineInk.dispose();
    this.film?.dispose();
    this.resin.texture.dispose();
    this.films=undefined;
    this.abortCover();
    this.assemblyUpgrade = undefined;
    this.mediaCoverCanvas.width = this.mediaCoverCanvas.height = 1;
    this.labelCanvas.width = this.labelCanvas.height = 1;
    this.mediaTopSpineCanvas.width = this.mediaTopSpineCanvas.height = 1;
    this.inputEvents.abort();
    this.cancelPointer();
    if (!this.sectionStrip.strip.parent) disposeThreeTree(this.sectionStrip.strip);
    const disposedMaterials = disposeThreeTree(this.scene);
    (this.scene.userData.environmentTarget as THREE.WebGLRenderTarget | undefined)?.dispose();
    this.scene.userData.environmentTarget = undefined;
    this.appearance.disposeSources(disposedMaterials);
    this.labelTexture?.dispose();
    this.mediaCoverTexture?.dispose();
    this.mediaTopSpineTexture?.dispose();
    this.labelMark.onload = this.labelMark.onerror = null;
    this.lastCoverImage = undefined;
    this.model.clear();
    this.outgoing = [];
    this.instances = [];
    this.shadowCoverage = undefined;
    this.assemblyTemplate?.then(disposeThreeTree).catch(() => {});
    this.assemblyTemplate = undefined;
    this.light.shadow.map?.dispose();
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    try { if (!this.renderer.getContext()?.isContextLost?.()) this.renderer.forceContextLoss(); } catch {}
    this.renderer.domElement.remove();
    this.loaded = false;
  }
  uiOnlyParallax = false;
  private theme = new ThemeWave();
  private themeClock = 0;
  private subduedIndex = { value: 0 };
  private selectedIndexOnly = false;
  private superPerformance = false;
  setSuperPerformance(enabled: boolean) {
    if (this.superPerformance === enabled) return;
    this.superPerformance = enabled;
    for (const inst of this.instances) {
      const original = (inst.userData.fullMaterial ??=
        inst.material) as THREE.MeshPhysicalMaterial;
      if (enabled && !inst.userData.fastMaterial) {
        const fast = original.clone();
        fast.onBeforeCompile = original.onBeforeCompile;
        fast.customProgramCacheKey =
          original.customProgramCacheKey.bind(original);
        fast.transmission = 0;
        fast.clearcoat = 0;
        fast.roughness = Math.max(0.45, original.roughness);
        inst.userData.fastMaterial = fast;
      }
      inst.material = enabled ? inst.userData.fastMaterial : original;
      inst.visible =
        !enabled ||
        original.name.replace(/\.\d+$/, "") !== "Titanium_Fasteners";
    }
    this.resize();
  }
  setSelectedIndexAccent(onlySelected: boolean) {
    this.selectedIndexOnly = onlySelected;
  }
  private themeAttribute?: THREE.InstancedBufferAttribute;
  get themeAmount() {
    return this.theme.background(this.themeClock);
  }
  private darkMode = false;
  setTheme(dark: boolean, immediate = false) {
    this.darkMode = dark;
    this.theme.set(
      dark,
      this.themeClock,
      this.selectedCell,
      immediate || this.reduced,
    );
    this.spines?.setDark(dark);
    this.setSpineLyric(this.spineLine);
    this.paintTopSpine(this.lastCoverImage);
    this.renderState.invalidate();
  }
  private playfield = {
    enabled: false,
    bands: quietBands(),
    accents: quietBands(),
    strength: 1,
    flatten: 0,
    target: null as string | null,
    breathing: true,
  };
  private flatMix = 0;
  private rhythm = new RhythmMotion();
  private rhythmRange = .76;
  private rhythmGain = 1;
  private targetRange = .76;
  setRhythmRange(range: number) { this.targetRange = range; }
  private rhythmStyle: RhythmStyle = "legacy";
  setRhythmStyle(style: RhythmStyle) {
    this.rhythmStyle = style;
  }
  private relayLifts = new Map<string, number>();
  private relayPoints = new Map<
    string,
    { cell: ArchiveCell; point: THREE.Vector3 }
  >();
  private relayActive = false;
  onRelayPick?: (key: string | null) => void;
  setPlayfield(
    enabled: boolean,
    bands: MusicBands,
    strength: number,
    flatten: number,
    target: string | null,
    breathing = true,
    accents = bands,
  ) {
    const play = this.playfield;
    play.enabled = enabled; play.bands = bands; play.accents = accents; play.strength = strength;
    play.flatten = flatten; play.target = target; play.breathing = breathing;
  }
  setRelayActive(active: boolean) {
    if (active === this.relayActive) return;
    this.cancelPointer();
    this.setHover(null);
    this.relayActive = active;
    this.pointer.set(0, 0);
  }
  relayPulse(key: string) {
    const cell = this.relayPoints.get(key)?.cell;
    if (cell && !this.reduced) this.emitPulse(cell);
  }
  projectRelay(key: string) {
    const item = this.relayPoints.get(key);
    if (!item) return null;
    const point = item.point.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((point.x + 1) * rect.width) / 2,
      y: rect.top + ((1 - point.y) * rect.height) / 2,
    };
  }
  relayCandidates() {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.scene.updateMatrixWorld(true);
    return [...this.relayPoints.keys()].filter((key) => {
      const p = this.projectRelay(key)!;
      const x = (p.x - rect.left) / rect.width,
        y = (p.y - rect.top) / rect.height;
      if (x < 0.18 || x > 0.82 || y < 0.32 || y > 0.76) return false;
      const hit = this.pickCell(p.x, p.y);
      return hit && cellKey(hit) === key;
    });
  }
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  // The reference uses a long lens 41–140 units from the cassette. A 0.1 near
  // plane quantizes adjacent optical layers to the same depth (visible shimmer).
  // All visible foreground geometry is beyond 5; retain the framing and lens.
  readonly camera = new THREE.PerspectiveCamera(34, 16 / 9, 5, 300);
  private composer: EffectComposer;
  private ao: SharedDepthAO;
  private bokeh: BokehPass;
  private spines?: SpineAtlas;
  private spineInk = new SpineInk();
  private spineLine = "";
  setSpineLyric(line: string) {
    this.spineLine = line;
    const song = this.playbackMedia;
    if (this.spineInk.setLine(song?.id ?? "-1", song?.title ?? "", line, this.darkMode))
      this.renderState.invalidate();
  }
  private instances: THREE.InstancedMesh[] = [];
  private matrixUpdates?: InstanceUpdates;
  private themeUpdates?: InstanceUpdates;
  private renderState = new RenderState();
  private shadowState = new RenderState();
  private renderedFrames = 0;
  private reusedFrames = 0;
  private visibility = new ArchiveVisibility();
  private drawCoverage = new ArchiveDrawCoverage();
  private shadowCoverage?: ArchiveShadowCoverage;
  private instanceCapacity = LOOP_COLUMNS * LOOP_ROWS;
  private drawnCells: ArchiveCell[] = [];
  private extraCoverage = false;
  setArchiveCoverage(extra: boolean) {
    this.extraCoverage = extra;
  }
  private model = new THREE.Group();
  private mechanism?: CassetteMechanism;
  private accentHex = "#c9621d";
  private aaStyle: "crisp" | "soft" = "crisp";
  private glass: GlassStyle = "classic";
  setGlass(style: GlassStyle) {
    this.glass = style;
    this.appearance.setGlass(style, this.aaStyle === "soft", this.lightingLook === "refined");
    this.renderState.invalidate();
  }
  setPaused(paused: boolean) {
    this.spines?.setPaused(paused);
    if (paused) this.clearReturnCheck();
    else this.checkAfterReturn();
    if (paused) {
      this.cancelPointer();
      this.abortCover();
    } else if (!this.lastCoverImage && this.mediaArchive?.coverUrl) {
      this.frontDecalsDirty = true;
      // While a viewer covers the shelf its update loop is suspended. Restart
      // an interrupted cover decode now instead of waiting for the viewer to close.
      if (this.assemblyUpgrade) this.requestFocusCover();
    }
  }
  private arrayIvoryMat?: THREE.MeshPhysicalMaterial;
  // Localized spill from the raised slot. One uniform for the entire array.
  private resin=new ResinLight();
  private readonly slotSource=new THREE.Vector3();
  private films?:FilmStack;
  private readonly shelfFog=new THREE.Color("#f1cfb4");
  setAccentColor(hex: string) {
    if (hex && hex !== this.accentHex) {
      this.accentHex = hex;
      // Never repaint all 512 spine atlas tiles on song selection; only refresh the hero top spine.
      this.paintTopSpine(this.lastCoverImage);
    }
  }
  setAntialiasStyle(style: "crisp" | "soft") {
    const next = style === "soft" ? "soft" : "crisp";
    if (next === this.aaStyle && this.appliedQuality) return;
    this.aaStyle = next;
    this.applyAntialiasStyle();
    this.renderState.invalidate();
  }
  private applyAntialiasStyle() {
    const soft = this.aaStyle === "soft";
    const wantAA = this.quality.antialias === "smaa";
    const hwSamples = this.renderer.capabilities.isWebGL2
      ? this.renderer.capabilities.maxSamples || 0
      : 0;
    this.fxaa.enabled = wantAA && soft;
    this.smaa.enabled = wantAA && (!soft || hwSamples < 4);
    const target = this.composer.renderTarget1;
    this.smaa.setSize(this.smaa.enabled ? target.width : 1, this.smaa.enabled ? target.height : 1);
    this.ao.kernelRadius = soft
      ? this.lightingLook === "refined"
        ? 0.52
        : 0.56
      : this.lightingLook === "refined"
        ? 0.44
        : 0.38;
    this.ao.minDistance = soft ? 0.0028 : 0.001;
    this.ao.maxDistance = soft ? 0.095 : 0.09;
    this.light.shadow.radius = soft ? 5.5 : 4.5;
    this.setGlass(this.glass);
    if (this.arrayIvoryMat) {
      this.arrayIvoryMat.roughness = soft ? 0.46 : 0.38;
    }
  }
  private appearance = new CardAppearance();
  private decryption = new DecryptionController();
  private cursor = new THREE.Vector2();
  private raycaster = new THREE.Raycaster();
  private dummy = new THREE.Object3D();
  private cells: ArchiveCell[] = [];
  private selectedCell: ArchiveCell = { lane: 2, row: 12 };
  private looping = false;
  private coordinateOrigin: ArchiveCell = { lane: 0, row: 0 };
  private lift = { value: 0, velocity: 0 };
  private rail = { value: 0, velocity: 0 };
  private shoulder = { value: 12, velocity: 0 };
  private laneFocus = { value: 2, velocity: 0 };
  private columnCamera = { value: 0, velocity: 0 };
  private returnY: number | null = null;
  private canInspect = false;
  private clearance = 0;
  private pulseGain = 1;
  private idleGain = 0;
  private idleAmount = 1;
  setIdleAmount(value:number){ this.idleAmount=THREE.MathUtils.clamp(value,0,1.8); }
  private lastInteraction = 0;
  private scanTime = 29.1;
  private scanBlend = 0;
  private cameraAim = new THREE.Vector3();
  private outgoing: {
    group: THREE.Group;
    slot: number;
    cell: ArchiveCell;
    lift: { value: number; velocity: number };
    returnY: number | null;
    clarity: number;
  }[] = [];
  private pulses: { row: number; lane: number; time: number }[] = [];
  private pendingPulse: ArchiveCell | null = null;
  private selectedSlot = 0;
  private detail = 0;
  private targetDetail = 0;
  private reveal = 0;
  private targetReveal = 0;
  private last = 0;
  private pointer = new THREE.Vector2();
  private dragging = false;
  private hoverCell: ArchiveCell | null = null;
  private hoverLifts = new Map<string, number>();
  private archiveDrag = new ArchiveDrag();
  private dragTrack: DragPosition | null = null;
  private navigatingDrag = false;
  private wheelUntil = 0;
  private wheelBurst = false;
  private keyUntil = 0;
  private keyBurst = false;
  private glideShadowTick = false;
  private shadowSkippedDuringGlide = false;
  private glideVelocity = { lane: 0, row: 0 };
  private glideMix = 0;
  private launch: {
    elapsed: number;
    duration: number;
    fromDetail: boolean;
    start: ReturnType<typeof profileMotion>;
    initialLift: number;
    cancelling: boolean;
    done: boolean;
  } | null = null;
  private explodeSpread = 0;
  private partsExploded = false;
  private archiveMomentum: {
    motion: ArchivePlaneMomentum;
    time: number;
  } | null = null;
  private holdingArchive = false;
  private cancelPointer: (keepBurst?: boolean) => void = () => {};
  private rotation = 0;
  private targetRotation = 0;
  private light: THREE.DirectionalLight;
  private clock = 0;
  private loaded = false;
  private labelCanvas = document.createElement("canvas");
  private labelTexture?: THREE.CanvasTexture;
  private mediaLabel?: THREE.Mesh;
  private labelDirty = false;
  private lastLabelKey = "";
  private labelMark = new Image();
  private labelMarkUrl = "";
  setLogoMark(dataUrl: string) {
    if (!dataUrl || dataUrl === this.labelMarkUrl) return;
    this.labelMarkUrl = dataUrl;
    const img = new Image();
    img.onload = () => {
      if (this.disposed || this.labelMarkUrl !== dataUrl) return;
      this.labelMark = img;
      this.lastLabelKey = "";
      this.drawLabel(this.selectedRecord);
      this.renderState.invalidate();
    };
    img.onerror = () => {
      img.onload = img.onerror = null;
    };
    img.src = dataUrl;
  }
  private selectedRecord = 0;
  private playbackMedia?: RhineNowPlaying;
  private mediaArchive?: RhineNowPlaying;
  private mediaFromLibrary = false;
  private mediaPlaylist = "";
  private mediaQueueCount = 0;
  private mediaProgressStamp = 0;
  private mediaProgressPaint = -1;
  private modelShell?: THREE.Mesh;
  private boundsDirty = true;
  private lastHoverPick = 0;
  private cachedRect: DOMRect | null = null;
  private frontDecalsDirty = false;
  private coverRequest?: HTMLImageElement;
  private coverPending?: Promise<void>;
  private coverFailed = "";
  private coverAfter = 0;
  private mediaCoverCanvas = document.createElement("canvas");
  private mediaCoverTexture?: THREE.CanvasTexture;
  private mediaCover?: THREE.Mesh;
  private mediaTopSpineCanvas = document.createElement("canvas");
  private mediaTopSpineTexture?: THREE.CanvasTexture;
  private mediaTopSpine?: THREE.Mesh;
  private lastCoverImage?: HTMLImageElement;
  private motion: MotionPreferences = fullMotion();
  private motionReduced = false;
  private spectrumPoint = new THREE.Vector3();
  private aimPoint = new THREE.Vector3();
  private viewRay = new THREE.Vector3();
  private outgoingProtected: string[] = [];
  private viewRight = new THREE.Vector3();
  private viewUp = new THREE.Vector3();
  private detailPoint = new THREE.Vector3();
  private eyePoint = new THREE.Vector3();
  private viewRayProfile = new THREE.Vector3(.535,.004,.845).normalize();
  private detailDirection = new THREE.Vector3();
  private studyTurn = 0;
  private studyPause = 0;
  private studyReadout = 0;
  private shotSkipped = false;
  private film?:FilmShot;
  private sectionStrip=profileStrip();
  private sectionPlane=new ProfilePlane();
  private preferProfile=true;
  private profile=false;
  private sectionTime=0;
  private sectionStart=SHELF_LIFT;
  private filingPath=false;
  private sectionPose=profileMotion(0);
  get profileCue(){return this.sectionPose}
  profileSlide=0;
  setProfile(enabled:boolean){this.preferProfile=enabled;this.invalidate()}
  get profileActive(){return this.profile && !!this.targetDetail}
  get profileReturning(){return this.profile && !this.targetDetail && this.sectionTime>0}
  get profileTransform(){
    return this.sectionPlane.project(this.model,this.camera,this.container.clientWidth,this.container.clientHeight);
  }
  private printLevel = 1;
  private wantPrint = 1;
  private wantCover = 1;
  setShowMusic(show:boolean,showCover=show){
    this.wantPrint=Number(show);
    this.wantCover=Number(showCover);
  }
  get inCloseUp(){return !this.shotSkipped && this.studyPause>1.79 && this.studyPause<shotEnd && this.pv}
  get filmTime(){return this.studyPause}
  private pv = true;
  setFilmLayout(enabled: boolean) { this.pv = enabled; this.invalidate(); }
  private worldUp = new THREE.Vector3(0,1,0);
  private fixedCells = Array.from({length:160},(_,i)=>poolCell(i))
    .sort((a,b)=>a.lane-b.lane || b.row-a.row);
  private silence = quietBands();
  private quality = normalizeQuality(undefined);
  private appliedQuality = "";
  private smaa = createSmaaPass();
  private fxaa = createFxaaPass();
  private aoKernelSize = 32;
  private displayHeight = 0;
  private layoutKind = "";
  onSelect?: (index: number, cell?: ArchiveCell) => void;
  onHover?: (index: number | null) => void;
  onNavigate?: (axis: "row" | "lane", direction: number, steps?: number) => void;
  onPlay?: (index: number, cell: ArchiveCell) => void;
  onContextLost?: () => void;
  onBlankReturn?: () => void;
  private returnChecks = 0;
  private returnSampler?: ReturnSampler;
  private returnProbe?: { query: WebGLQuery; polls: number };
  private clearReturnCheck() {
    const probe = this.returnProbe;
    this.returnProbe = undefined;
    this.returnChecks = 0;
    if (probe && !this.isContextLost) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      gl.deleteQuery(probe.query);
    }
  }
  checkAfterReturn() {
    this.clearReturnCheck();
    this.returnChecks = 2;
    this.invalidate();
  }
  // Sample the presented canvas before it is discarded. Never request a
  // query result until the GPU has explicitly marked it available.
  private checkReturnFrame() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (this.isContextLost) return;
    this.renderState.invalidate();
    const probe = this.returnProbe;
    if (!probe) {
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      if (!w || !h) {
        if (--this.returnChecks) this.resize();
        else this.onBlankReturn?.();
        return;
      }
      if (this.returnSampler?.width !== w) {
        this.returnSampler?.dispose();
        this.returnSampler = new ReturnSampler(w);
      }
      const query = gl.createQuery();
      if (!query) { this.returnChecks = 0; return; }
      this.returnProbe = { query, polls: 0 };
      this.returnSampler.draw(this.renderer, query);
      return;
    }
    if (!gl.getQueryParameter(probe.query, gl.QUERY_RESULT_AVAILABLE)) {
      if (++probe.polls >= 30) this.clearReturnCheck();
      return;
    }
    const visible = gl.getQueryParameter(probe.query, gl.QUERY_RESULT);
    const remaining = this.returnChecks - 1;
    this.clearReturnCheck();
    // Chromium can return numeric 0/1 for an ANY_SAMPLES_PASSED query.
    if (visible !== false && visible !== 0) return;
    if (!remaining) { this.onBlankReturn?.(); return; }
    this.returnChecks = remaining;
    this.resize();
    this.invalidate();
  }
  private contextLost = false;
  get isContextLost() {
    if (this.disposed) return false;
    if (this.contextLost) return true;
    try {
      return Boolean(this.renderer.getContext()?.isContextLost?.());
    } catch {
      return true;
    }
  }
  invalidate() {
    this.renderState.invalidate();
    this.shadowState.invalidate();
  }
  constructor(
    private container: HTMLElement,
    private readonly selectionPulse = baselineSelectionWave,
    private readonly deferSelectionPulse = false,
    private readonly lightingLook: LightingLook = "baseline",
    readonly catalog = new ArchiveCatalog(),
  ) {
    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    // resizeQuality allocates the actual drawing buffer before warm-up.
    // Don't allocate a temporary screen-scaled MSAA canvas during loading.
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    // All composer passes see the same geometry within one application frame.
    // Generate the shadow map in the beauty pass and reuse it in depth/normal passes.
    this.renderer.shadowMap.autoUpdate = false;
    // Three r183 already maps the old PCFSoft enum to this same PCF path.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.setAttribute(
      "aria-label",
      "三维音乐档案，单击选曲，双击播放，拖动浏览歌单，滚轮切换歌曲",
    );
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        if (this.disposed) return;
        this.contextLost = true;
        this.clearReturnCheck();
        this.renderState.invalidate();
        this.shadowState.invalidate();
        this.onContextLost?.();
      },
      { signal: this.inputEvents.signal },
    );
    this.scene.background = new THREE.Color("#f4ece7");
    // The frame updates world matrices once after simulation; subsequent
    // beauty, normal, depth and transmission renders reuse those same matrices.
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.fog = new THREE.Fog("#f4ece7", 22, 47);
    this.light = createArchiveLighting(this.renderer, this.scene, lightingLook);
    this.light.castShadow = true;
    this.scene.add(this.resin.lamp);
    Object.assign(this.light.shadow.camera, {
      left: -16,
      right: 16,
      top: 15,
      bottom: -15,
      near: 0.1,
      far: 45,
    });
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.normalBias = lightingLook === "refined" ? 0.018 : 0.035;
    this.light.shadow.bias = lightingLook === "refined" ? -0.00012 : -0.0003;
    this.light.shadow.radius = 4.5;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: "#d8c9b9", roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.name = "archive-floor";
    floor.position.y = -4.63;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.camera.position.set(-62.26, 35.98, 43.28);
    this.cameraAim.set(-0.5, 1.1, 0.4);
    this.camera.fov = 6.15;
    this.camera.lookAt(this.cameraAim);
    this.composer = createAntialiasedComposer(
      this.renderer,
      initW,
      initH,
      true,
    );
    // RenderPass draws geometry into readBuffer. Only that target needs
    // MSAA and depth. AO and bokeh use their own depth, not a resolved copy.
    this.composer.renderTarget2.resolveDepthBuffer = false;
    this.composer.renderTarget1.samples = 0;
    this.composer.renderTarget1.depthBuffer = false;
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new SharedDepthAO(
      this.scene,
      this.camera,
      initW,
      initH,
    );
    this.ao.kernelRadius = lightingLook === "refined" ? 0.44 : 0.38;
    this.ao.minDistance = 0.001;
    this.ao.maxDistance = 0.09;
    this.composer.addPass(this.ao);
    this.bokeh = new SharedDepthBokeh(
      this.scene,
      this.camera,
      {
        focus: 25,
        aperture: 0.0018,
        maxblur: 0.011,
      },
      () => this.ao,
    );
    this.composer.addPass(this.bokeh);
    this.composer.addPass(createDitheredOutputPass());
    this.smaa.enabled = false;
    this.composer.addPass(this.smaa);
    this.fxaa.enabled = false;
    this.composer.addPass(this.fxaa);
    this.bindPointer();
    this.syncMediaDossier();
  }
  async load(assetUrl = publicAsset("assets/archive-cassette.glb")) {
    const initialMark =
      this.labelMarkUrl ||
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(labelMarkSvg)}`;
    this.labelMarkUrl = initialMark;
    this.labelMark.src = initialMark;
    try {
      await this.labelMark.decode();
    } catch {}
    if (this.disposed) return;
    const gltf = await loadCachedGlb(assetUrl);
    if (this.disposed) {
      disposeThreeTree(gltf.scene);
      return;
    }
    gltf.scene.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    const count = LOOP_COLUMNS * LOOP_ROWS;
    for (let index = 0; index < count; index++) {
      const cell = poolCell(index);
      this.cells.push(cell);
    }
    for (const mesh of meshes) {
      const source = mesh.material as THREE.MeshStandardMaterial;
      const name = source.name.replace(/\.\d+$/, "");
      if (staticOptics.has(name)) continue;
      const geom = name === "Index_Inlay"
        ? createShelfInlay()
        : mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      if (name === "Optical_Edges") retainFrame(geom);
      if (name === "Internal_Ceramic") retainCeramic(geom);
      const mat = name==="Index_Inlay" ? new THREE.MeshPhysicalMaterial({
        name:source.name,roughness:source.roughness,metalness:source.metalness,
        transmission:.001,thickness:.02,ior:1.46
      }) : source.clone() as THREE.MeshPhysicalMaterial;
      mat.envMapIntensity = 0.6;
      if (name === "Frosted_Polymer") {
        mat.color.set("#fffdfa");
        mat.transmission = 0.9;
        mat.thickness = 0.12;
        mat.roughness = 0.21;
        mat.ior = 1.46;
        mat.attenuationColor = new THREE.Color("#eee6df");
        mat.attenuationDistance = 2;
      }
      if (name === "Internal_Ceramic") {
        mat.color.set(this.lightingLook === "refined" ? "#c4baae" : "#c7beb6");
        mat.roughness = 0.6;
      }
      if (name === "Printed_Label") mat.color.set("#eae5dc");
      if (name === "Case_Engraving" || name === "Moulded_Lettering") {
        mat.color.set("#92867b");
        mat.metalness=.32;
        mat.roughness=.3;
      }
      if (name === "Case_Engraving_Highlight") {
        mat.color.set("#fff8ef");
        mat.metalness=.47;
        mat.roughness=.16;
      }
      if (name === "Ivory_Edges") {
        mat.color.set("#f0e7df");
        mat.roughness = 0.31;
        mat.transmission = 0.65;
        mat.thickness = 0.04;
      }
      if (name === "Optical_Diffuser") {
        mat.color.set("#f2e9e3");
        mat.transmission = 0;
        mat.roughness = 0.7;
      }
      if (name === "Optical_Edges") {
        // Internal refractive shoulders must be in the opaque capture: WebGL's
        // screen-space transmission cannot recursively sample another glass mesh.
        mat.transmission = 0;
        mat.color.set(this.lightingLook === "refined" ? "#d8c7b5" : "#b8a695");
        mat.roughness = 0.26;
        mat.metalness = 0.08;
      }
      // The flush insert shares the transmissive pass with its surrounding
      // cover, keeping it out of the captured background.
      if (name === "Index_Inlay") {
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
        mat.forceSinglePass = true;
        mat.color.set("#c6af90");
      }
      configureInternalOptics(name, mat);
      if (name === "Carbon_Ink") {
        geom.dispose();
        mat.dispose();
        continue;
      }
      const selectedMesh = new THREE.Mesh(geom, mat);
      selectedMesh.userData.surface = name;
      selectedMesh.userData.explodeDepth = EXPLODE_DEPTH[name] ?? 0;
      selectedMesh.userData.baseZ = selectedMesh.position.z;
      // The bare Printed_Label plate would leave a grey patch on a raised card.
      // The printed canvas has its own background and can stay without the plate.
      selectedMesh.userData.detailOnly = ![
        "Frosted_Polymer",
        "Ivory_Edges",
        "Titanium_Fasteners",
        "Index_Inlay",
        "Optical_Diffuser",
      ].includes(name);
      selectedMesh.castShadow = name === "Optical_Diffuser";
      if(selectedMesh.castShadow)selectedMesh.renderOrder=5;
      selectedMesh.receiveShadow = true;
      if (name === "Frosted_Polymer") this.modelShell = selectedMesh;
      this.model.add(selectedMesh);
      if (selectedMesh.userData.detailOnly) {
        this.appearance.register(name, mat);
        continue;
      }
      const arrayMat = mat.clone();
      if (name === "Frosted_Polymer") {
        arrayMat.transmission = 0.78;
        if (this.lightingLook === "refined") {
          // Longer oblique paths pick up the warm body tint, while the thin
          // edges and the extracted clear cover retain a brighter response.
          arrayMat.thickness = 0.28;
          arrayMat.attenuationColor.set("#d4c7b4");
          arrayMat.attenuationDistance = 1.2;
        }
        arrayMat.transparent = false;
        arrayMat.color.set("#fff7ed");
        arrayMat.onBeforeCompile = (shader) => {
          shader.vertexShader =
            "varying float vPanelHeight;\n" + shader.vertexShader;
          shader.vertexShader = shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvPanelHeight = position.y / 3.7;",
          );
          shader.fragmentShader =
            "varying float vPanelHeight;\n" + shader.fragmentShader;
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            "#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(0.40, 0.30, 0.20), vec3(1.0, 0.98, 0.94), smoothstep(0.1, 1.0, vPanelHeight));",
          );
        };
        arrayMat.roughness = 0.28;
        arrayMat.clearcoat = 0.3;
        arrayMat.clearcoatRoughness = 0.25;
      }
      if (name === "Optical_Diffuser") arrayMat.color.set("#916e54");
      if (name === "Ivory_Edges") {
        // Retain the low palette for the returning hero's material transition.
        // Only the full model has a separate frame.
        arrayMat.transmission = .72;
        arrayMat.thickness = .21;
        arrayMat.ior = 1.47;
        arrayMat.attenuationColor.set("#e7be96");
        arrayMat.attenuationDistance = 1.08;
        arrayMat.color.set(
          this.lightingLook === "refined" ? "#d6bca7" : "#eedaca",
        );
        arrayMat.roughness = 0.38;
        this.arrayIvoryMat = arrayMat as THREE.MeshPhysicalMaterial;
        this.appearance.register(name, mat, arrayMat);
        continue;
      }
      if (name === "Index_Inlay") {
        arrayMat.color.set("#b6a58e");
        arrayMat.metalness = 0.05;
        this.appearance.register(name, mat, arrayMat);
        // Normal rack cards now use a solid seamless Frosted_Polymer plate without
        // the upper-left index cutout, so no extra instanced Index_Inlay mesh is needed.
        continue;
      }
      this.appearance.register(name, mat, arrayMat);
      this.themeAttribute ??= new THREE.InstancedBufferAttribute(
        new Float32Array(count),
        1,
      ).setUsage(THREE.DynamicDrawUsage);
      const instGeom = name === "Frosted_Polymer"
        ? createSeamlessShelfPolymer()
        : geom;
      instGeom.setAttribute("archiveTheme", this.themeAttribute);
      themeMaterial(arrayMat, name, true, this.subduedIndex, this.resin);
      const inst = new THREE.InstancedMesh(instGeom, arrayMat, count);
      // All surfaces move rigidly together; share the transform buffer on the GPU.
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      this.scene.add(inst);
      if(name==="Optical_Diffuser"){
        inst.renderOrder=4;
        this.films=new FilmStack(inst);
        // The closed rack's opaque-output glass already samples the entire
        // film stack in the transmission pass. Avoid compositing all layers
        // a second time under it. Keep the capture, shadow and open-file paths.
        inst.userData.excludeFromAO = true;
        let filmCount = 0;
        inst.onBeforeRender = renderer => {
          filmCount = inst.count;
          if (this.resin.arrayRack.value === 1 && !this.superPerformance &&
              renderer.getRenderTarget() === this.composer.readBuffer) inst.count = 0;
        };
        inst.onAfterRender = () => { inst.count = filmCount; };
        this.shadowCoverage=new ArchiveShadowCoverage(inst);
        this.scene.add(this.shadowCoverage.mesh);
      }else{
        inst.instanceMatrix=this.instances[0]?.instanceMatrix ??
          inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.instances.push(inst);
      }
    }
    // The scene uses cloned geometry/materials. Release the loader's originals;
    // cloned materials retain any shared image textures until scene disposal.
    const sourceGeometries = new Set(meshes.map(mesh => mesh.geometry));
    const sourceMaterials = new Set(meshes.flatMap(mesh => Array.isArray(mesh.material) ? mesh.material : [mesh.material]));
    sourceGeometries.forEach(geometry => geometry.dispose());
    sourceMaterials.forEach(material => material.dispose());
    gltf.scene.clear();
    this.labelCanvas.width = 1024;
    this.labelCanvas.height = 440;
    this.labelTexture = new THREE.CanvasTexture(this.labelCanvas);
    this.labelTexture.colorSpace = THREE.SRGBColorSpace;
    this.labelTexture.anisotropy =
      this.renderer.capabilities.getMaxAnisotropy();
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.99, 0.46),
      new THREE.MeshBasicMaterial({
        map: this.labelTexture,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
      }),
    );
    label.position.set(-1.36, 3.04, 0.255);
    label.userData.dynamicDecal = true;
    label.userData.excludeFromAO = true;
    label.userData.printedLabel = true;
    label.visible = false;
    this.mediaLabel = label;
    label.userData.explodeDepth = 1.4;
    label.userData.baseZ = 0.255;
    this.model.add(label);
    this.mediaCoverCanvas.width = this.mediaCoverCanvas.height = 1024;
    this.mediaCoverTexture = new THREE.CanvasTexture(this.mediaCoverCanvas);
    this.mediaCoverTexture.colorSpace = THREE.SRGBColorSpace;
    this.mediaCoverTexture.anisotropy =
      this.renderer.capabilities.getMaxAnisotropy();
    this.mediaCover = new THREE.Mesh(
      createCoverGeometry(),
      new THREE.MeshBasicMaterial({
        map: this.mediaCoverTexture,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mediaCover.position.set(...COVER_POSITION);
    // The atlas print stays underneath the full-size photo during extraction and return.
    this.mediaCover.renderOrder = 3;
    this.mediaCover.visible = false;
    this.mediaCover.userData.dynamicDecal = true;
    this.mediaCover.userData.excludeFromAO = true;
    this.mediaCover.userData.keepColor = true;
    this.mediaCover.userData.explodeDepth = 1.4;
    this.mediaCover.userData.baseZ = COVER_POSITION[2];
    this.model.add(this.mediaCover);
    this.mediaTopSpineCanvas.width = FALLBACK_W;
    this.mediaTopSpineCanvas.height = FALLBACK_H;
    this.mediaTopSpineTexture = new THREE.CanvasTexture(this.mediaTopSpineCanvas);
    this.mediaTopSpineTexture.colorSpace = THREE.SRGBColorSpace;
    this.mediaTopSpineTexture.generateMipmaps = true;
    this.mediaTopSpineTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.mediaTopSpineTexture.magFilter = THREE.LinearFilter;
    this.mediaTopSpineTexture.anisotropy = 16;
    this.mediaTopSpine = new THREE.Mesh(
      createSpineGeometry(),
      this.spineInk.material(this.mediaTopSpineTexture),
    );
    this.mediaTopSpine.renderOrder = 2;
    this.mediaTopSpine.visible = false;
    this.mediaTopSpine.userData.dynamicDecal = true;
    this.mediaTopSpine.userData.excludeFromAO = true;
    this.mediaTopSpine.userData.topSpine = true;
    this.mediaTopSpine.userData.keepColor = true;
    this.mediaTopSpine.userData.explodeDepth = 1.4;
    this.mediaTopSpine.userData.baseZ = 0;
    this.model.add(this.mediaTopSpine);
    this.setGlass(this.glass);
    this.appearance.prepare(this.model,this.resin);
    this.appearance.apply(this.model, 0);
    this.mechanism = new CassetteMechanism();
    this.mechanism.root.userData.explodeDepth = 0.06;
    this.mechanism.root.userData.baseZ = 0;
    this.model.add(this.mechanism.root);
    this.syncMediaDossier();
    this.scene.add(this.model,this.sectionStrip.strip);
    this.model.position.copy(this.cellPosition(this.selectedCell));
    this.spines ??= new SpineAtlas(this.scene, this.spineInk);
    this.spines.setDark(this.darkMode);
    this.spines.preload(this.catalog, this.selectedRecord, 96);
    this.loaded = true;
  }

  /** Pre-compile shaders before opening animation starts so boot playback & first selection never stall mid-flight. */
  warmUp() {
    if (!this.loaded || this.disposed) return;
    // Compile the one-pixel check before the first return animation.
    this.returnSampler ??= new ReturnSampler(this.renderer.getContext().drawingBufferWidth);
    this.returnSampler.draw(this.renderer);
    this.spines ??= new SpineAtlas(this.scene, this.spineInk);
    this.spines.setDark(this.darkMode);
    this.spines.preload(this.catalog, this.selectedRecord, 96);
    this.spines.flushTexture(this.renderer, true);
    this.paintTopSpine(this.lastCoverImage || getPersistentCover(this.mediaArchive?.coverUrl));
    // Ensure detail-only interior meshes & mechanism compile during startup rather than mid-interaction.
    const savedVis: Array<[THREE.Object3D, boolean]> = [];
    for (const child of this.model.children) {
      if (child.userData.detailOnly && !child.visible) {
        savedVis.push([child, child.visible]);
        child.visible = true;
      }
    }
    if (this.mechanism && !this.mechanism.root.visible) {
      savedVis.push([this.mechanism.root, false]);
      this.mechanism.root.visible = true;
    }
    this.scene.updateMatrixWorld(true);
    // Compile the actual linear composer variant. Compiling to the
    // default sRGB framebuffer leaves the interior shaders cold on click.
    const target=this.renderer.getRenderTarget();
    try {
      if(!this.superPerformance)this.renderer.setRenderTarget(this.composer.readBuffer);
      // Three's transmission capture draws the backs of double-sided glass
      // separately. compile(scene) only prepares the main side for opaque
      // output materials. Queue the missing variants before the first draw.
      const parallel = this.renderer.extensions.has("KHR_parallel_shader_compile");
      if (parallel && !this.renderer.extensions.has("WEBGL_multisampled_render_to_texture")) {
        this.scene.traverseVisible(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const mat = object.material;
          if (!(mat.transmission > 0) || mat.side !== THREE.DoubleSide) return;
          mat.side = THREE.BackSide;
          mat.needsUpdate = true;
          try { this.renderer.compile(object, this.camera, this.scene); }
          finally { mat.side = THREE.DoubleSide; mat.needsUpdate = true; }
        });
      }
      this.renderer.compile(this.scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(target);
      for (const [obj, vis] of savedVis) obj.visible = vis;
    }
  }

  /** Incrementally paint a couple of finished covers during idle opening frames without causing frame drops. */
  stepPreload(budget = 2) {
    if (!this.loaded || this.disposed) return;
    this.spines?.stepWork(budget);
  }

  flushSpines() {
    if (!this.loaded || this.disposed) return;
    if (this.spines?.flushTexture(this.renderer, true)) {
      if (this.mediaTopSpine && !this.mediaTopSpine.userData.sharedAtlas) {
        this.paintTopSpine(this.lastCoverImage || getPersistentCover(this.mediaArchive?.coverUrl));
      }
      this.renderState.invalidate();
    }
  }

  setCollections(collections: RhineCollection[]) {
    this.spines?.clear();
    this.catalog.update(collections);
    if (this.loaded) {
      this.spines ??= new SpineAtlas(this.scene, this.spineInk);
      this.spines.preload(this.catalog, this.selectedRecord, 96);
    }
    // The adapter immediately reselects by stable IDs. Leave the old artwork
    // intact until select() has cloned any cassette that is returning home.
  }

  setNowPlaying(media: RhineNowPlaying) {
    const previous = this.playbackMedia;
    const metadataChanged = !previous ||
      (["id", "listId", "title", "artist", "album", "coverUrl", "playing", "duration"] as const)
        .some(key => previous[key] !== media[key]);
    // Keep a snapshot: reactive callers may mutate their object in place.
    this.playbackMedia = media.title ? { ...media } : undefined;
    this.mediaProgressStamp = performance.now() / 1000;
    if (previous?.id !== this.playbackMedia?.id || previous?.title !== this.playbackMedia?.title) this.setSpineLyric("");
    if (metadataChanged) {
      this.mediaProgressPaint = -1;
      this.syncMediaDossier();
    } else if (!this.mediaFromLibrary && this.mediaArchive) {
      // Only the printed label tracks progress. Keep the artwork texture unchanged.
      this.mediaArchive.progress = media.progress;
    }
  }

  private syncMediaDossier() {
    const previousCover = this.mediaArchive?.coverUrl ?? "";
    const entry = this.catalog.records[this.selectedRecord];
    const active = this.catalog.collections[entry?.lane ?? 0];
    const libraryTrack = entry?.track;
    const matching = Boolean(libraryTrack && this.playbackMedia?.id === libraryTrack.id && this.playbackMedia?.listId === libraryTrack.listId);
    this.mediaPlaylist = active?.name ?? "";
    this.mediaQueueCount = active?.tracks.length ?? 0;
    this.mediaFromLibrary = !matching;
    this.mediaArchive = libraryTrack
        ? {
            id: libraryTrack.id,
            listId: libraryTrack.listId,
            title: libraryTrack.title,
            artist: libraryTrack.artist,
            album: libraryTrack.album || active?.name || "FOLIA",
            coverUrl: libraryTrack.coverUrl || (matching ? this.playbackMedia?.coverUrl ?? "" : ""),
            playing: matching && Boolean(this.playbackMedia?.playing),
            progress: matching ? this.playbackMedia?.progress ?? 0 : 0,
            duration: matching ? this.playbackMedia?.duration || libraryTrack.duration : libraryTrack.duration,
          }
        : undefined;
    const visible = Boolean(this.mediaArchive?.title);
    const detailFaceVisible =
      visible &&
      (this.targetDetail > 0 || this.detail > 0.04 || Boolean(this.launch));
    if (this.mediaTopSpine) this.mediaTopSpine.visible = visible;

    const nextCover = this.mediaArchive?.coverUrl ?? "";
    if (this.mediaCover && (!visible || previousCover !== nextCover)) this.mediaCover.visible = false;
    const cachedThumb = getPersistentCover(nextCover);
    if (nextCover !== previousCover) {
      this.abortCover();
      this.lastCoverImage = undefined;
      this.coverFailed = "";
      this.coverAfter = Math.max(performance.now() + 220, this.wheelUntil, this.keyUntil);
    }
    // Paint top spine immediately via zero-upload SpineAtlas slot when available.
    this.paintTopSpine(this.lastCoverImage || cachedThumb);

    // Always show the printed info label on the selected cassette (browsing, detail,
    // and return alike); defer repaints only during high-speed gliding while the card sits flush.
    if (this.mediaLabel) {
      if (!visible) {
        this.mediaLabel.visible = false;
        this.labelDirty = false;
        this.lastLabelKey = "";
      } else if (this.isGliding) {
        this.mediaLabel.visible = false;
        this.labelDirty = true;
      } else {
        this.mediaLabel.visible = true;
        this.labelDirty = false;
        this.drawLabel(this.selectedRecord);
      }
    }

    // Keep the atlas visible until the new photo has decoded. Do not fetch every card during a fling.
    this.frontDecalsDirty = Boolean(visible && nextCover && !this.lastCoverImage &&
      this.coverFailed !== nextCover && !this.coverPending);
    if (detailFaceVisible && this.frontDecalsDirty) this.requestFocusCover();
    if (detailFaceVisible && !nextCover && !this.mediaCover?.visible && this.mediaCoverCanvas) {
      this.paintMediaArtwork(undefined,false);
      if (this.mediaCover) this.mediaCover.visible = true;
    }
    if (nextCover !== previousCover) this.assemblyUpgrade?.();
    this.renderState.invalidate();
  }

  private mediaProgressRatio() {
    const media = this.mediaArchive;
    if (!media || this.mediaFromLibrary || media.duration <= 0) return 0;
    const elapsed = media.playing
      ? Math.max(0, performance.now() / 1000 - this.mediaProgressStamp)
      : 0;
    return THREE.MathUtils.clamp(
      (media.progress + elapsed) / media.duration,
      0,
      1,
    );
  }

  private drawCoverCrop(
    context: CanvasRenderingContext2D,
    image: HTMLImageElement,
    x: number,
    y: number,
    width: number,
    height: number,
  ) {
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (!sourceWidth || !sourceHeight) return;
    const targetRatio = width / height;
    const sourceRatio = sourceWidth / sourceHeight;
    let cropWidth = sourceWidth;
    let cropHeight = sourceHeight;
    let cropX = 0;
    let cropY = 0;
    if (sourceRatio > targetRatio) {
      cropWidth = sourceHeight * targetRatio;
      cropX = (sourceWidth - cropWidth) / 2;
    } else {
      cropHeight = sourceWidth / targetRatio;
      cropY = (sourceHeight - cropHeight) / 2;
    }
    context.drawImage(
      image,
      cropX,
      cropY,
      cropWidth,
      cropHeight,
      x,
      y,
      width,
      height,
    );
  }

  private paintTopSpine(image?: HTMLImageElement | HTMLCanvasElement) {
    if (!this.mediaTopSpineTexture || !this.mediaTopSpine) return;
    const media = this.mediaArchive;
    const visible = Boolean(media?.title);
    this.mediaTopSpine.visible = visible;
    if (!visible || !media) return;
    const mat = this.mediaTopSpine.material as THREE.MeshBasicMaterial;
    // Fast zero-upload path: reuse the already-uploaded SpineAtlas slot on the GPU!
    // Eliminates synchronous Canvas2D -> WebGL texSubImage2D + generateMipmap stalls while gliding/clicking.
    const slot = this.spines?.getUploadedSlot(media.id, media.coverUrl);
    mat.map = slot?.texture ?? this.mediaTopSpineTexture;
    setSpineSlot(this.mediaTopSpine.geometry, media.id, slot?.slot);
    this.mediaTopSpine.userData.sharedAtlas = Boolean(slot);
    if (slot) return;
    const ctx = this.mediaTopSpineCanvas.getContext("2d", {willReadFrequently: true})!;
    drawFallback(ctx, media.id, media.title, this.darkMode, image ?? getPersistentCover(media.coverUrl));
    this.mediaTopSpineTexture.needsUpdate = true;
  }

  private paintMediaArtwork(image?: HTMLImageElement, updateTop = true) {
    this.lastCoverImage = image;
    if (updateTop) this.paintTopSpine(image || getPersistentCover(this.mediaArchive?.coverUrl));
    if (!this.mediaCoverTexture) return;
    // CPU-backed dynamic canvases avoid GPU readback when Three uploads
    // the sRGB cover, printed label and the returning file's snapshot.
    const coverContext = this.mediaCoverCanvas.getContext("2d", {willReadFrequently: true})!;
    coverContext.setTransform(2,0,0,2,0,0);
    coverContext.imageSmoothingQuality = "high";
    coverContext.clearRect(0, 0, 512, 512);
    coverContext.fillStyle = "#171713";
    coverContext.fillRect(0, 0, 512, 512);
    if (image) this.drawCoverCrop(coverContext, image, 10, 10, 492, 492);
    else {
      coverContext.strokeStyle = "#b7ab98";
      coverContext.lineWidth = 5;
      coverContext.strokeRect(44, 44, 424, 424);
      coverContext.fillStyle = "#e8e2d7";
      coverContext.font = "600 76px sans-serif";
      coverContext.fillText("FL", 190, 270);
      coverContext.fillStyle = "#b7ab98";
      coverContext.font = "22px sans-serif";
      coverContext.fillText("AUDIO ARCHIVE", 150, 320);
    }
    coverContext.strokeStyle = "rgba(238,233,222,.92)";
    coverContext.lineWidth = 10;
    coverContext.strokeRect(6, 6, 500, 500);
    coverContext.fillStyle = "rgba(23,23,19,.78)";
    coverContext.fillRect(18, 438, 476, 56);
    coverContext.fillStyle = "#eee9de";
    coverContext.font = "20px sans-serif";
    coverContext.fillText("RHINE LAB / FOLIA", 32, 473, 440);

    this.mediaCoverTexture.needsUpdate = true;
  }

  private abortCover() {
    this.coverGeneration++;
    this.coverRequest?.removeAttribute?.("src");
    this.coverRequest = this.coverPending = undefined;
  }

  private requestFocusCover() {
    this.frontDecalsDirty = false;
    const url = this.mediaArchive?.coverUrl;
    if (!url || this.coverPending || this.coverFailed === url || this.lastCoverImage) return;
    this.coverPending = this.loadMediaCover(url);
  }

  private async loadMediaCover(url: string) {
    if (!this.mediaCover || !this.mediaCoverTexture || !url) return;
    const request = ++this.coverGeneration;
    const image = this.coverRequest = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    // Request the host's HD variant only for its own local cover protocol.
    image.src = url.startsWith("folia-cover://asset/") ? url.replace(/([?&]size=)[0-9]+/, (_,prefix) => prefix + "1024") : url;
    try {
      try { await image.decode(); }
      catch {
        if (request !== this.coverGeneration || image.src === url) throw Error("cover");
        image.src = url;
        await image.decode();
      }
      if (this.disposed || request !== this.coverGeneration || url !== this.mediaArchive?.coverUrl) return;
      this.spines?.supplyCover(this.mediaArchive.id, url, image);
      this.paintMediaArtwork(image, true);
      this.assemblyUpgrade?.();
      this.mediaCover.visible = true;
      this.renderState.invalidate();
    } catch {
      if (request === this.coverGeneration) this.coverFailed = url;
    } finally {
      if (request === this.coverGeneration) this.coverRequest = this.coverPending = undefined;
    }
  }

  private cloneDynamicDecals(group: THREE.Group, shellOnly = false) {
    const toRemove: THREE.Object3D[] = [];
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !object.userData.dynamicDecal)
        return;
      // Snapshot visible ink before the next selection can repaint it. The
      // square cover already travels with the shared atlas on a closed file.
      if (!object.visible || (shellOnly && !object.userData.topSpine && !object.userData.printedLabel)) {
        toRemove.push(object);
        return;
      }
      const source = object.material as THREE.MeshBasicMaterial;
      if (object.userData.topSpine) {
        // Snapshot all three quads before selecting another record.
        object.geometry = object.geometry.clone();
        object.userData.clonedGeometry = true;
        if (object.userData.sharedAtlas && source.map) {
          object.material = this.spineInk.material(source.map as THREE.CanvasTexture);
          return;
        }
      }
      const image = source.map?.image;
      if (image instanceof HTMLCanvasElement) {
        const halfRes = !object.userData.topSpine && (shellOnly || !object.userData.printedLabel);
        const canvas = document.createElement("canvas");
        canvas.width = halfRes ? Math.max(1, image.width >> 1) : image.width;
        canvas.height = halfRes ? Math.max(1, image.height >> 1) : image.height;
        canvas.getContext("2d", {willReadFrequently: halfRes})!.drawImage(image, 0, 0, canvas.width, canvas.height);
        const map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        map.generateMipmaps = !halfRes;
        map.minFilter = halfRes ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
        map.magFilter = THREE.LinearFilter;
        map.anisotropy = halfRes ? 4 : this.renderer.capabilities.getMaxAnisotropy();
        object.material = object.userData.topSpine ? this.spineInk.material(map) : new THREE.MeshBasicMaterial({
          map,
          toneMapped: false,
          transparent: true,
          depthWrite: false,
          polygonOffset: source.polygonOffset,
          polygonOffsetFactor: source.polygonOffsetFactor,
          polygonOffsetUnits: source.polygonOffsetUnits,
        });
      } else object.material = source.clone();
    });
    for (const obj of toRemove) obj.removeFromParent();
  }

  private addMediaAssemblyDecals(
    model: THREE.Group,
    meshes: THREE.Mesh[],
    textures: THREE.Texture[],
  ) {
    if (!this.mediaArchive?.title) return;
    // Distinct WebGL contexts can share the decoded pixels. The generation
    // check in loadMediaCover prevents a late result repainting the next song.
    const texture = new THREE.CanvasTexture(this.mediaCoverCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    textures.push(texture);
    const mesh = new THREE.Mesh(createCoverGeometry(),new THREE.MeshBasicMaterial({
      map:texture, toneMapped:false, transparent:true, depthWrite:false,
    }));
    mesh.position.set(...COVER_POSITION);
    mesh.userData.assemblyPart = "cover";
    model.add(mesh);
    meshes.push(mesh);
    const upgrade = () => {
      const thumb = !this.lastCoverImage && getPersistentCover(this.mediaArchive?.coverUrl);
      if (!this.lastCoverImage) {
        if (!thumb) this.paintMediaArtwork(undefined, false);
        this.requestFocusCover();
      }
      texture.image = thumb || this.mediaCoverCanvas;
      texture.needsUpdate = true;
    };
    upgrade();
    this.assemblyUpgrade = upgrade;
    return () => { if (this.assemblyUpgrade === upgrade) this.assemblyUpgrade = undefined; };
  }

  private assemblyUpgrade?: () => void;
  private assemblyTemplate?: Promise<THREE.Group>;
  async createAssemblyModel() {
    this.assemblyTemplate ??= loadCachedGlb(
      publicAsset("assets/archive-assembly.glb"),
    )
      .then((gltf) => {
        gltf.scene.updateMatrixWorld(true);
        return gltf.scene;
      })
      .catch((error) => {
        this.assemblyTemplate = undefined;
        throw error;
      });
    this.requestFocusCover();
    const template = await this.assemblyTemplate;
    if (this.disposed) throw Error("Archive disposed");
    const model = new THREE.Group();
    const meshes: THREE.Mesh[] = [];
    template.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const name = (object.material as THREE.Material).name.replace(
        /\.\d+$/,
        "",
      );
      if (staticOptics.has(name) || object.userData.assemblyPart === "optical-lenses") return;
      const mesh = new THREE.Mesh(
        object.geometry.clone().applyMatrix4(object.matrixWorld),
        object.material,
      );
      mesh.userData.surface = name;
      mesh.userData.assemblyPart = object.userData.assemblyPart;
      model.add(mesh);
      meshes.push(mesh);
    });
    this.appearance.prepare(model);
    this.appearance.apply(model, 1);
    this.appearance.setClarity(model, this.modelClarity());
    this.appearance.setTheme(model, this.themeAmount);
    // The viewer has a separate WebGL context but follows the same file.
    const texture = new THREE.CanvasTexture(this.labelCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const textures = [texture];
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.99, 0.46),
      new THREE.MeshBasicMaterial({
        map: texture,
        toneMapped: false,
        transparent: true,
        depthWrite: false,
      }),
    );
    label.position.set(-1.36, 3.04, 0.255);
    label.userData.assemblyPart = "cover";
    label.userData.themeAmount = themeMaterial(
      label.material,
      "Printed_Canvas",
    );
    label.userData.themeAmount.value = this.themeAmount;
    const refreshLabel = () => {
      label.visible = Boolean(this.mediaArchive?.title);
      if (label.visible) {
        this.drawLabel(this.selectedRecord);
        texture.needsUpdate = true;
      }
    };
    refreshLabel();
    model.add(label);
    meshes.push(label);
    const releaseCover = this.addMediaAssemblyDecals(model, meshes, textures);
    const mechanism = new CassetteMechanism();
    if(this.mechanism)mechanism.syncDrive(this.mechanism);
    model.add(mechanism.root,mechanism.lenses);
    return {
      model,
      mechanism,
      refreshLabel,
      setClarity: (value: number) => this.appearance.setClarity(model, value),
      updateMechanism: (
        dt: number,
        playing: boolean,
        bands: MusicBands,
        dark: number,
        reduced: boolean,
        accentHex?: string,
        optics=false,
        idle=true,
      ) =>
        mechanism.update(dt, {
          active: true,
          playing,
          clarity: 1,
          energy: bands.low,
          bands,
          dark,
          reduced,
          accentHex: accentHex || this.accentHex,
          optics,idle,
        }),
      dispose: () => {
        releaseCover?.();
        mechanism.root.add(mechanism.lenses);
        disposeThreeTree(mechanism.root);
        for (const mesh of meshes) {
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
        textures.forEach((item) => item.dispose());
      },
    };
  }
  setMode(mode: "hidden" | "archive" | "detail") {
    this.cancelPointer();
    this.setHover(null);
    if (mode === "detail")
      this.decryption.enter(
        this.scanBlend > 0.9 && this.decryption.clarity > 0.999,
      );
    else this.decryption.leave();
    if (mode === "hidden") this.decryption.select();
    if (mode !== "archive") this.pendingPulse = null;
    this.looping = mode !== "hidden";
    if (!this.looping) {
      const canonical = this.catalog.fileLocation(this.selectedSlot);
      this.selectedCell = { lane: canonical.lane, row: canonical.row };
      this.coordinateOrigin = { lane: 0, row: 0 };
      this.clearOutgoing();
    }
    this.lastInteraction = this.clock;
    this.targetReveal = mode === "hidden" ? 0 : 1;
    if(mode==="archive" && this.targetDetail && this.profile){
      this.filingPath=this.sectionTime===PROFILE_END;
      // Selection may still have been rising when the user opened it.
      if(this.filingPath)this.sectionStart=SHELF_LIFT;
    }
    if(mode!=="detail" || !this.targetDetail){
      if(mode==="hidden" || !this.profile){
        this.sectionTime=0;
        this.filingPath=false;
        this.sectionStart=this.lift.value;
      }
      this.shotSkipped=mode==="detail" && this.camera.aspect<1.28;
      this.studyPause=0;
      this.film?.release();
      this.mechanism?.resetShot();
    }
    this.targetDetail = mode === "detail" ? 1 : 0;
    this.dragging = false;
    if (mode !== "detail") {
      this.targetRotation = 0;
      // A docked profile stays aloft for the first half of its own orbit.
      // Its small drag angle can settle concurrently without a dead hold.
      if (this.rotation !== 0 && !this.filingPath) this.returnY = this.model.position.y;
    } else this.returnY = null;
  }
  // Legacy review pages use the old whole-scene toggle.
  setReduced(value: boolean) {
    this.setMotion(value ? reducedMotion() : fullMotion());
  }
  setMotion(value: MotionPreferences) {
    if (
      (!value.pointerParallax || !value.dragMomentum) &&
      (this.motion.pointerParallax || this.motion.dragMomentum)
    )
      this.cancelPointer();
    if (!value.dragMomentum) {
      this.archiveMomentum = null;
      this.columnCamera.velocity = 0;
      this.rail.velocity = 0;
    }
    if (!value.pointerParallax) this.pointer.set(0, 0);
    if (!value.selectionWave) this.pulses = [];
    if (!value.idleWave) this.idleGain = 0;
    this.motion = { ...value };
    this.motionReduced = Object.values(value).every(v=>!v);
    if (!value.modelDecryption) {
      this.appearance.setClarity(this.model, this.modelClarity());
      for (const old of this.outgoing) {
        old.clarity = 0;
        this.appearance.setClarity(old.group, 0);
      }
    }
  }
  private get reduced() {
    return this.motionReduced;
  }
  private modelClarity() {
    // Disabling the reveal animation preserves the material state of each mode.
    return this.motion.modelDecryption
      ? this.decryption.clarity
      : this.targetDetail;
  }
  setQuality(value: RenderQuality | boolean) {
    const quality =
      typeof value === "boolean"
        ? normalizeQuality(undefined, value)
        : normalizeQuality(value);
    const key = JSON.stringify(quality);
    if (this.appliedQuality === key) return;
    this.appliedQuality = key;
    this.quality = quality;
    if (quality.aoSamples && quality.aoSamples !== this.aoKernelSize) {
      const old = this.ao;
      this.ao = new SharedDepthAO(
        this.scene,
        this.camera,
        1,
        1,
        quality.aoSamples,
      );
      this.ao.kernelRadius = old.kernelRadius;
      this.ao.minDistance = old.minDistance;
      this.ao.maxDistance = old.maxDistance;
      const index = this.composer.passes.indexOf(old);
      this.composer.removePass(old);
      this.composer.insertPass(this.ao, index);
      old.dispose();
      this.aoKernelSize = quality.aoSamples;
    }
    this.ao.enabled = quality.aoSamples > 0;
    this.bokeh.enabled = quality.depthOfField > 0;
    this.applyAntialiasStyle();
    this.renderer.shadowMap.enabled = quality.shadows > 0;
    const size = Math.min(
      quality.shadows || 1024,
      this.renderer.capabilities.maxTextureSize,
    );
    if (this.light.shadow.mapSize.x !== size) {
      this.light.shadow.map?.dispose();
      this.light.shadow.map = null;
      this.light.shadow.mapSize.set(size, size);
    }
    this.light.shadow.needsUpdate = true;
    applyTextureQuality(this.scene, this.renderer, quality);
    this.resize();
  }
  private selectedPoint = new THREE.Vector3();
  private outgoingPoint = new THREE.Vector3();
  private cellPosition(cell: ArchiveCell) {
    return (cell === this.selectedCell ? this.selectedPoint : this.outgoingPoint).set(
      (cell.lane - 2) * COLUMN_SPACING,
      -4.6,
      (cell.row - 15.5) * ROW_SPACING,
    );
  }
  private rebaseCoordinates() {
    // Periodically reduce the logical coordinates while preserving every
    // relative position, spring velocity, ripple and idle phase.
    const shift = {
      lane:
        Math.abs(this.selectedCell.lane) > 2048
          ? Math.round((this.selectedCell.lane - 2) / this.catalog.laneCount) * this.catalog.laneCount
          : 0,
      // Collections have different row periods; shifting by one fixed period
      // would change the song in another column. Keep the logical row intact.
      row: 0,
    };
    if (!shift.lane && !shift.row) return;
    this.setHover(null);
    this.hoverLifts.clear();
    this.selectedCell.lane -= shift.lane;
    this.selectedCell.row -= shift.row;
    this.coordinateOrigin.lane += shift.lane;
    this.coordinateOrigin.row += shift.row;
    this.laneFocus.value -= shift.lane;
    this.shoulder.value -= shift.row;
    this.columnCamera.value -= shift.lane * COLUMN_SPACING;
    this.rail.value += shift.row * ROW_SPACING;
    for (const old of this.outgoing) {
      old.cell.lane -= shift.lane;
      old.cell.row -= shift.row;
    }
    for (const pulse of this.pulses) {
      pulse.lane -= shift.lane;
      pulse.row -= shift.row;
    }
    if (this.pendingPulse) {
      this.pendingPulse.lane -= shift.lane;
      this.pendingPulse.row -= shift.row;
    }
  }
  select(index: number, navigation?: ArchiveNavigation) {
    if (!this.navigatingDrag) this.cancelPointer(true);
    this.setHover(null);
    this.lastInteraction = this.clock;
    const next = this.catalog.fileLocation(index).slot;
    const canonical = this.catalog.fileLocation(index);
    const cell = this.looping
      ? selectionCell(index, this.selectedCell, navigation, this.catalog)
      : { lane: canonical.lane, row: canonical.row };
    const changed = !sameCell(cell, this.selectedCell);
    if(changed && !this.targetDetail){
      this.sectionTime=0;
      this.filingPath=false;
    }
    if(changed && this.targetDetail){
      this.studyPause=0;
      this.shotSkipped=true;
    }
    const glidingSelect = Boolean(
      this.navigatingDrag || this.dragTrack || this.archiveMomentum || this.wheelBurst || this.keyBurst,
    );
    if (
      this.looping &&
      changed &&
      // Once docked the same pane carries the next record. An outgoing
      // duplicate here would drop through the lower edge of the dossier.
      !(this.profileActive && this.sectionPose.dock>.98) &&
      this.loaded &&
      this.lift.value > (glidingSelect ? 0.08 : 0.0001)
    ) {
      // Cap concurrent returning clones so rapid clicking never snowballs draw calls.
      while (this.outgoing.length >= 2) {
        const oldest = this.outgoing.shift()!;
        this.scene.remove(oldest.group);
        this.appearance.dispose(oldest.group);
      }
      const shellOnly = this.detail < 0.08;
      // Do not allocate a copy of the entire drive just to discard it.
      const group = this.model.clone(false);
      for (const child of this.model.children) {
        if (child === this.mechanism?.root || (shellOnly && child.userData.detailOnly)) continue;
        group.add(child.clone(true));
      }
      this.cloneDynamicDecals(group, shellOnly);
      // Clone carries the selected label material by reference. Replace it
      // before installing appearance shaders, so theme hooks are not appended
      // to the original label a second time on every selection.
      this.appearance.prepare(group,this.resin);
      this.appearance.apply(group, ease(this.lift.value / (this.pv ? SHELF_LIFT : .4)));
      this.appearance.setClarity(group, this.modelClarity());
      this.scene.add(group);
      this.outgoing.push({
        group,
        slot: this.selectedSlot,
        cell: { ...this.selectedCell },
        lift: { ...this.lift },
        returnY: group.rotation.y !== 0 ? group.position.y : null,
        clarity: this.modelClarity(),
      });
      this.lift.value = 0;
      this.lift.velocity = 0;
    } else if (changed && glidingSelect) {
      // Handoff at flush height while gliding so the old and new cells never pop or drop by a step.
      this.lift.value = 0;
      this.lift.velocity = 0;
    }
    this.selectedSlot = next;
    this.selectedCell = cell;
    if (changed) {
      this.decryption.select();
      this.rotation = 0;
      this.returnY = null;
    }
    const returning = this.outgoing.findIndex((o) => sameCell(o.cell, cell));
    if (returning >= 0) {
      const o = this.outgoing[returning];
      this.lift = { ...o.lift };
      this.rotation = o.group.rotation.y;
      this.returnY = o.returnY;
      this.decryption.select(o.clarity);
      this.scene.remove(o.group);
      this.appearance.dispose(o.group);
      this.outgoing.splice(returning, 1);
    }
    if (glidingSelect) {
      this.pendingPulse = this.looping ? { ...cell } : null;
    } else if (this.deferSelectionPulse) {
      this.pendingPulse = this.looping ? { ...cell } : null;
    } else this.emitPulse(cell);
    this.targetRotation = 0;
    this.selectedRecord = index;
    this.syncMediaDossier();
    // A new selection resets the decryption controller. If the parent keeps
    // the close-up open, arm its original reveal again for the new cassette.
    if (this.targetDetail) this.decryption.enter(this.decryption.clarity > 0.999);
  }
  private emitPulse(cell: ArchiveCell) {
    this.pulses.push({ ...cell, time: this.clock });
    this.pulses = this.pulses.slice(-6);
  }
  private drawLabelMarkContained(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    const nw = this.labelMark.naturalWidth || w;
    const nh = this.labelMark.naturalHeight || h;
    if (!nw || !nh) return;
    const scale = Math.min(w / nw, h / nh);
    const dw = nw * scale;
    const dh = nh * scale;
    c.drawImage(this.labelMark, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }
  private drawLabel(index: number) {
    this.selectedRecord = index;
    if (!this.labelTexture) return;
    const painted = Math.round(this.mediaProgressRatio() * 100);
    const media = this.mediaArchive;
    const labelKey = media?.title
      ? `${media.id}|${media.title}|${media.artist}|${media.album}|${this.mediaPlaylist}|${this.mediaQueueCount}|${Number(this.mediaFromLibrary)}|${Number(media.playing)}|${this.mediaFromLibrary ? 0 : painted}`
      : `empty|${this.mediaPlaylist}`;
    if (labelKey === this.lastLabelKey) return;
    this.lastLabelKey = labelKey;
    this.mediaProgressPaint = painted;
    const c = this.labelCanvas.getContext("2d", {willReadFrequently: true})!;
    c.fillStyle = "#e6e2d9";
    c.fillRect(0, 0, 1024, 440);
    c.fillStyle = "#171713";
    c.fillRect(12, 12, 1000, 6);
    c.fillRect(12, 419, 1000, 3);
    if (this.mediaArchive?.title) {
      const media = this.mediaArchive;
      c.font = "600 38px sans-serif";
      c.fillText("RHINE LAB / AUDIO ARCHIVE", 22, 68, 720);
      c.fillStyle = "#878476";
      c.font = "28px sans-serif";
      c.fillText(
        this.mediaFromLibrary
          ? "PLAYLIST ARCHIVE"
          : media.playing
            ? "NOW PLAYING"
            : "PLAYBACK PAUSED",
        24,
        116,
      );
      c.fillStyle = "#171713";
      c.font = "600 68px sans-serif";
      c.fillText(media.title, 22, 210, 730);
      c.font = "36px sans-serif";
      c.fillText(media.artist || "UNKNOWN ARTIST", 24, 278, 730);
      c.fillStyle = "#878476";
      c.font = "27px sans-serif";
      c.fillText(media.album || "FOLIA", 24, 330, 730);
      c.font = "22px sans-serif";
      c.fillText(
        `PLAYLIST / ${this.mediaPlaylist || "FOLIA"}${this.mediaQueueCount ? ` · ${this.mediaQueueCount} TRACKS` : ""}`,
        24,
        368,
        730,
      );
      c.fillStyle = "#171713";
      c.fillRect(782, 32, 221, 39);
      c.fillStyle = "#eee9de";
      c.font = "24px sans-serif";
      c.fillText("F O L I A", 803, 61);
      c.fillStyle = "#171713";
      c.font = "600 52px sans-serif";
      c.fillText("MEDIA", 812, 142);
      this.drawLabelMarkContained(c, 810, 242, 170, 80);
      if (media.duration > 0 && !this.mediaFromLibrary) {
        const progress = this.mediaProgressRatio();
        c.fillStyle = "#9b7247";
        c.fillRect(12, 406, 1000 * progress, 13);
      }
      this.labelTexture.needsUpdate = true;
      this.renderState.invalidate();
      return;
    }
    c.font = "bold 81px sans-serif";
    c.fillText("RHINE LAB, LLC.", 22, 116);
    c.font = "32px sans-serif";
    c.fillStyle = "#878476";
    c.fillText(this.mediaPlaylist || "MUSIC LIBRARY", 25, 174, 720);
    c.fillStyle = "#171713";
    c.font = "bold 96px sans-serif";
    c.fillText("EMPTY", 22, 320);
    c.font = "32px sans-serif";
    c.fillText("暂无歌曲 · 请添加音乐", 25, 382, 720);
    c.fillRect(782, 32, 221, 39);
    c.fillStyle = "#eee9de";
    c.font = "24px sans-serif";
    c.fillText("R L / I S", 809, 61);
    c.fillStyle = "#171713";
    c.font = "bold 64px sans-serif";
    c.fillText("INFO", 830, 143);
    this.drawLabelMarkContained(c, 790, 242, 210, 98);
    this.labelTexture.needsUpdate = true;
  }
  private ensureInstanceCapacity(required: number) {
    if (required <= this.instanceCapacity) return;
    const capacity = Math.max(required, this.instanceCapacity * 2);
    const matrix = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity * 16),
      16,
    ).setUsage(THREE.DynamicDrawUsage);
    matrix.array.set(this.instances[0].instanceMatrix.array);
    for (const inst of this.instances) {
      // Mesh disposal releases instanceMatrix only. Release the old shared
      // archiveTheme buffer while it is still attached to the geometry.
      inst.dispose();
      inst.geometry.dispose();
      inst.instanceMatrix = matrix;
    }
    const previousTheme = this.themeAttribute;
    this.themeAttribute = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity),
      1,
    ).setUsage(THREE.DynamicDrawUsage);
    if (previousTheme) this.themeAttribute.array.set(previousTheme.array);
    for (const inst of this.instances)
      inst.geometry.setAttribute("archiveTheme", this.themeAttribute);
    this.matrixUpdates = new InstanceUpdates(matrix);
    this.themeUpdates = new InstanceUpdates(this.themeAttribute);
    this.instanceCapacity = capacity;
  }
  resize() {
    this.renderState.invalidate();
    const w = this.container.clientWidth,
      h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    const kind =
      this.container.closest<HTMLElement>("[data-layout]")?.dataset.layout ??
      "";
    const displayHeight = this.container.getBoundingClientRect().height || h;
    if (
      this.layoutKind === "cinematic" &&
      kind !== "cinematic" &&
      this.displayHeight > 0
    ) {
      // Removing letterboxing starts from the same apparent model size. The
      // existing camera interpolation then carries it to the responsive anchor.
      this.camera.fov = THREE.MathUtils.radToDeg(
        2 *
          Math.atan(
            (Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) *
              displayHeight) /
              this.displayHeight,
          ),
      );
    }
    this.displayHeight = displayHeight;
    this.layoutKind = kind;
    const dimensions = resizeQuality(
      this.renderer,
      this.composer,
      this.container,
      this.quality,
      this.superPerformance,
    );
    updateFxaaResolution(this.fxaa, dimensions.width, dimensions.height);
    if (!this.smaa.enabled) this.smaa.setSize(1, 1);
    this.ao.setSize(
      this.ao.enabled ? Math.max(1, Math.floor(dimensions.width * this.quality.aoResolution)) : 1,
      this.ao.enabled ? Math.max(1, Math.floor(dimensions.height * this.quality.aoResolution)) : 1,
    );
    if (!this.bokeh.enabled) this.bokeh.setSize(1, 1);
    this.ao.setSharing(
      this.ao.enabled &&
        this.bokeh.enabled &&
        this.quality.aoResolution === 1 &&
        !this.superPerformance,
    );
    this.container.dataset.renderQuality = JSON.stringify({
      ...JSON.parse(this.container.dataset.renderQuality!),
      aoSamples: this.ao.enabled ? this.aoKernelSize : 0,
      aoWidth: this.ao.width,
      aoHeight: this.ao.height,
      shadows: this.renderer.shadowMap.enabled
        ? this.light.shadow.mapSize.x
        : 0,
      depthOfField: this.bokeh.enabled ? this.quality.depthOfField : 0,
    });
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // The first pointer event may arrive after the host's return transform.
    this.cachedRect = null;
  }
  private applyModelSpread(spread: number) {
    if (spread <= 0.0001 && !this.partsExploded) return;
    const value = spread <= 0.0001 ? 0 : spread;
    for (const child of this.model.children) {
      const depth = child.userData.explodeDepth as number | undefined;
      if (depth === undefined) continue;
      const baseZ = (child.userData.baseZ as number | undefined) ?? 0;
      child.position.z = baseZ + layerTravel(value,depth);
    }
    if(this.mechanism)this.mechanism.lenses.position.z=layerTravel(value,.56)-layerTravel(value,.06);
    this.partsExploded = value > 0;
  }

  startLaunchTransition(fromDetail = false) {
    this.cancelPointer();
    this.setHover(null);
    this.launch = {
      elapsed: 0,
      duration: fromDetail ? LAUNCH_DURATION_DETAIL : LAUNCH_DURATION,
      fromDetail,
      start: this.profile && this.sectionTime>0 ? this.sectionPose : profileMotion(0),
      initialLift: this.lift.value,
      cancelling: false,
      done: false,
    };
    this.renderState.invalidate();
  }

  settleLaunchTransition() {
    if (!this.launch) return;
    // An Enter press during filing starts on the moving case. After a
    // completed cue, go straight home rather than replaying that pose.
    if(!this.launch.fromDetail && this.launch.done && this.sectionTime>0){
      this.launch.start=profileMotion(0);
      this.sectionTime=0;
    }
    this.launch.cancelling = true;
    this.launch.done = false;
    if (!this.targetDetail) this.decryption.leave();
    this.renderState.invalidate();
  }

  resetLaunchTransition() {
    this.launch = null;
    this.explodeSpread = 0;
    this.applyModelSpread(0);
    if (!this.targetDetail) this.decryption.leave();
    this.renderState.invalidate();
  }

  getLaunchProgress() {
    if (!this.launch) {
      return { active: false, cancelling: false, progress: 0, veil: 0, done: false };
    }
    const progress = THREE.MathUtils.clamp(
      this.launch.elapsed / this.launch.duration,
      0,
      1,
    );
    const curves = launchTransitionCurves(progress, this.launch.fromDetail);
    return {
      active: true,
      cancelling: this.launch.cancelling,
      progress,
      veil: .075 * curves.veil,
      done: this.launch.done,
    };
  }

  private canBrowse() {
    return (
      this.presenceTarget === 1 &&
      this.looping &&
      !this.launch &&
      !this.targetDetail &&
      this.detail < 0.2 &&
      this.reveal >= 0.8 &&
      this.loaded &&
      !this.container.closest("[inert]")
    );
  }

  get isGliding() {
    return Boolean(
      this.wheelBurst || this.keyBurst || this.dragTrack || this.archiveMomentum?.motion.phase === "coasting",
    );
  }

  noteStep(repeat = false, now = performance.now()) {
    this.keyBurst = repeat || now < this.keyUntil;
    this.keyUntil = now + 220;
  }

  private noteWheel(now: number, steps: number) {
    // Keep the first single step animated. During a burst the shared atlas
    // remains live, but intermediate files need no HD artwork or label upload.
    this.wheelBurst = steps > 1 || now < this.wheelUntil;
    this.wheelUntil = now + WHEEL_QUIET_MS;
  }

  private updateMediaDossier() {
    const media = this.mediaArchive;
    const visible = Boolean(media?.title);
    // The entrance flies past this print. Keep the live HUD running and
    // repaint the progress stripe once the camera has reached the card.
    if (!visible || this.entranceWave || this.isGliding || this.mediaFromLibrary || !this.mediaLabel?.visible) return;
    const painted = Math.round(this.mediaProgressRatio() * 100);
    if (painted !== this.mediaProgressPaint) {
      this.mediaProgressPaint = painted;
      this.drawLabel(this.selectedRecord);
    }
  }
  private setHover(cell: ArchiveCell | null) {
    if (
      (!cell && !this.hoverCell) ||
      (cell && this.hoverCell && sameCell(cell, this.hoverCell))
    )
      return;
    this.hoverCell = cell ? { ...cell } : null;
    this.onHover?.(cell ? fileAtCell(cell, this.catalog) : null);
  }
  private pickCell(x: number, y: number) {
    if (!this.instances[0]) return null;
    if (this.boundsDirty || !this.instances[0].boundingSphere) {
      this.instances[0].computeBoundingSphere();
      this.boundsDirty = false;
    }
    const r = this.cachedRect ?? this.renderer.domElement.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    this.cursor.set(
      ((x - r.left) / r.width) * 2 - 1,
      (-(y - r.top) / r.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.cursor, this.camera);
    // Test only outer 748-tri shells (recursive=false) instead of recursing into 90,000 internal/gear triangles!
    const targets: THREE.Object3D[] = [this.instances[0]];
    if (this.modelShell) targets.push(this.modelShell);
    for (const o of this.outgoing) {
      const shell = o.group.children.find(
        (c) => c instanceof THREE.Mesh && c.userData.surface === "Frosted_Polymer",
      );
      if (shell) targets.push(shell);
    }
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    if (!hit) return null;
    if (hit.instanceId !== undefined)
      return { ...this.drawnCells[hit.instanceId] };
    if (hit.object === this.modelShell) return { ...this.selectedCell };
    let object: THREE.Object3D | null = hit.object;
    while (object) {
      const copy = this.outgoing.find((o) => o.group === object);
      if (copy) return { ...copy.cell };
      object = object.parent;
    }
    return { ...this.selectedCell };
  }
  private trackCoordinate(axis: DragAxis, value: number) {
    return axis === "lane"
      ? value / COLUMN_SPACING + 2
      : (-value - 2.17) / ROW_SPACING + 15.5;
  }
  private dragProjection(): DragProjection {
    this.model.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);
    const center = this.model.localToWorld(new THREE.Vector3(0, 1.85, 0));
    const rect = this.renderer.domElement.getBoundingClientRect();
    const project = (motion: THREE.Vector3) => {
      const from = center
        .clone()
        .addScaledVector(motion, -0.5)
        .project(this.camera);
      const to = center
        .clone()
        .addScaledVector(motion, 0.5)
        .project(this.camera);
      return {
        x: ((to.x - from.x) * rect.width) / 2,
        y: (-(to.y - from.y) * rect.height) / 2,
      };
    };
    // Positive navigation moves the array along -X for columns and -Z for rows.
    return {
      lane: project(new THREE.Vector3(-COLUMN_SPACING, 0, 0)),
      row: project(new THREE.Vector3(0, 0, -ROW_SPACING)),
    };
  }
  private trackPosition(axis: DragAxis, coordinate: number) {
    return axis === "lane"
      ? (coordinate - 2) * COLUMN_SPACING
      : -2.17 - (coordinate - 15.5) * ROW_SPACING;
  }
  private navigatePlane(coordinate: DragPosition) {
    const goal = {
      lane: Math.round(coordinate.lane),
      row: Math.round(coordinate.row),
    };
    if (sameCell(goal, this.selectedCell)) return;
    this.navigatingDrag = true;
    try {
      // Jump straight to the final cell for this frame so fast drags never
      // run dozens of redundant DOM updates inside one pointer/momentum tick.
      this.onSelect?.(fileAtCell(goal, this.catalog), goal);
    } finally {
      this.navigatingDrag = false;
    }
  }
  private stopMomentum() {
    if (this.archiveMomentum) {
      this.columnCamera.velocity = 0;
      this.rail.velocity = 0;
    }
    this.archiveMomentum = null;
  }
  private detailTilt = true;
  private detailPointer = new THREE.Vector2();
  private detailTiltPose = new THREE.Vector2();
  setDetailTilt(enabled: boolean) {
    if (this.detailTilt === enabled) return;
    this.detailTilt = enabled;
    if (!enabled) this.detailPointer.set(0, 0);
    this.invalidate();
  }
  private bindPointer() {
    const canvas = this.renderer.domElement;
    let activePointer: number | null = null;
    let previousX = 0,
      startX = 0,
      startY = 0,
      moved = false;
    let browse = false,
      cancelled = false;
    let startTrack = { lane: 0, row: 0 };
    let wheelTotal = 0,
      wheelTime = 0;
    const pointers = new Set<number>();
    const hover = (e: PointerEvent) => {
      if (
        e.pointerType !== "mouse" ||
        !this.canBrowse() ||
        this.archiveMomentum
      )
        return;
      const r = this.cachedRect ?? canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      this.cachedRect = r;
      this.pointer.set(
        (e.clientX - r.left) / r.width - 0.5,
        (e.clientY - r.top) / r.height - 0.5,
      );
      // Throttle hover raycasts for high-polling-rate (500-1000Hz) gaming mice to keep CPU idle.
      const now = performance.now();
      if (now - this.lastHoverPick < 28) return;
      this.lastHoverPick = now;
      const cell = this.pickCell(e.clientX, e.clientY);
      this.setHover(cell);
      canvas.style.cursor = cell ? "pointer" : "grab";
    };
    const reset = () => {
      const id = activePointer;
      activePointer = null;
      this.dragging = false;
      this.dragTrack = null;
      this.holdingArchive = false;
      browse = false;
      this.setHover(null);
      canvas.style.cursor = this.canBrowse() ? "grab" : "default";
      if (id !== null && canvas.hasPointerCapture(id))
        canvas.releasePointerCapture(id);
    };
    this.cancelPointer = (keepBurst = false) => {
      cancelled = true;
      this.stopMomentum();
      pointers.clear();
      if (!keepBurst) {
        wheelTotal = 0;
        this.wheelUntil = 0;
        this.wheelBurst = false;
        this.keyUntil = 0;
        this.keyBurst = false;
      }
      reset();
    };
    const moveArchive = (e: PointerEvent) => {
      const pending = !this.archiveDrag.active;
      for (const sample of e.getCoalescedEvents?.() ?? []) {
        this.archiveDrag.move(sample.clientX, sample.clientY, sample.timeStamp);
      }
      this.archiveDrag.move(e.clientX, e.clientY, e.timeStamp);
      moved ||= this.archiveDrag.moved;
      if (!this.archiveDrag.active) return;
      if (pending) {
        startTrack = { lane: this.columnCamera.value, row: this.rail.value };
      }
      this.setHover(null);
      this.lastInteraction = this.clock;
      canvas.style.cursor = "grabbing";
      this.dragTrack = {
        lane: startTrack.lane + this.archiveDrag.value.lane * COLUMN_SPACING,
        row: startTrack.row - this.archiveDrag.value.row * ROW_SPACING,
      };
      if (this.reduced || !this.motion.selectionTransition) {
        this.columnCamera.value = this.dragTrack.lane;
        this.rail.value = this.dragTrack.row;
        this.columnCamera.velocity = this.rail.velocity = 0;
        this.navigatePlane({
          lane: this.trackCoordinate("lane", this.columnCamera.value),
          row: this.trackCoordinate("row", this.rail.value),
        });
      }
    };
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (!this.canBrowse() && !this.canInspect) return;
        pointers.add(e.pointerId);
        if (pointers.size > 1) {
          cancelled = true;
          reset();
          return;
        }
        activePointer = e.pointerId;
        cancelled = false;
        moved = this.archiveMomentum !== null;
        startX = previousX = e.clientX;
        startY = e.clientY;
        browse = this.canBrowse();
        this.stopMomentum();
        if (browse) {
          this.columnCamera.velocity = 0;
          this.rail.velocity = 0;
        }
        this.holdingArchive = browse;
        this.dragging = !browse && this.canInspect;
        startTrack = { lane: this.columnCamera.value, row: this.rail.value };
        this.archiveDrag.start(
          e.clientX,
          e.clientY,
          this.dragProjection(),
          e.timeStamp,
        );
        this.setHover(null);
        canvas.setPointerCapture(e.pointerId);
        if (this.relayActive) {
          this.holdingArchive = false;
          this.dragging = false;
        }
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (this.relayActive) {
          if (e.pointerId === activePointer)
            moved ||= Math.hypot(e.clientX - startX, e.clientY - startY) > 7;
          return;
        }
        if (activePointer !== null && e.pointerId !== activePointer) return;
        if (activePointer === null) {
          hover(e);
          return;
        }
        if (cancelled) return;
        moved ||= Math.hypot(e.clientX - startX, e.clientY - startY) > 7;
        if (browse) {
          if (!this.canBrowse()) {
            this.cancelPointer();
            return;
          }
          moveArchive(e);
          return;
        }
        if (this.dragging && this.canInspect) {
          this.targetRotation = THREE.MathUtils.clamp(
            this.targetRotation + (e.clientX - previousX) * 0.0048,
            this.profile ? -.24 : -.92,
            this.profile ? .31 : .92,
          );
          previousX = e.clientX;
        }
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "pointerup",
      (e) => {
        pointers.delete(e.pointerId);
        if (e.pointerId !== activePointer) return;
        if (this.relayActive) {
          if (!cancelled && !moved) {
            const cell = this.pickCell(e.clientX, e.clientY);
            this.onRelayPick?.(cell ? cellKey(cell) : null);
          }
          reset();
          return;
        }
        if (!cancelled && browse && this.canBrowse()) {
          moveArchive(e);
          if (this.archiveDrag.active) {
            if (this.motion.dragMomentum) {
              this.archiveMomentum = {
                time: performance.now() / 1000,
                motion: new ArchivePlaneMomentum(
                  {
                    lane: this.trackCoordinate("lane", this.columnCamera.value),
                    row: this.trackCoordinate("row", this.rail.value),
                  },
                  this.archiveDrag.releaseVelocity(e.timeStamp, false),
                ),
              };
            }
          } else if (!moved) {
            const cell = this.pickCell(e.clientX, e.clientY);
            if (cell) this.onSelect?.(fileAtCell(cell, this.catalog), cell);
          }
        }
        reset();
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "dblclick",
      (event) => {
        if ((!this.canBrowse() && !this.canInspect) || this.archiveMomentum) return;
        const cell = this.pickCell(event.clientX, event.clientY);
        if (cell) this.onPlay?.(fileAtCell(cell, this.catalog), cell);
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "pointercancel",
      (e) => {
        pointers.delete(e.pointerId);
        if (e.pointerId === activePointer) {
          cancelled = true;
          reset();
        }
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "lostpointercapture",
      (e) => {
        pointers.delete(e.pointerId);
        if (e.pointerId === activePointer) {
          cancelled = true;
          reset();
        }
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "pointerleave",
      () => {
        this.pointer.set(0, 0);
        this.setHover(null);
      },
      { signal: this.inputEvents.signal },
    );
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.relayActive) {
          e.preventDefault();
          return;
        }
        if (
          !this.canBrowse() ||
          activePointer !== null ||
          e.ctrlKey ||
          Math.abs(e.deltaX) > Math.abs(e.deltaY)
        )
          return;
        e.preventDefault();
        if (this.archiveMomentum) this.stopMomentum();
        const now = performance.now();
        const delta = THREE.MathUtils.clamp(
          e.deltaY *
            (e.deltaMode === 1
              ? 40
              : e.deltaMode === 2
                ? canvas.clientHeight
                : 1),
          -300,
          300,
        );
        if (now - wheelTime > WHEEL_QUIET_MS || Math.sign(delta) !== Math.sign(wheelTotal))
          wheelTotal = 0;
        wheelTime = now;
        wheelTotal += delta;
        const steps = Math.min(3, Math.floor(Math.abs(wheelTotal) / 100));
        if (!steps) return;
        const direction = Math.sign(wheelTotal);
        wheelTotal -= direction * steps * 100;
        this.noteWheel(now, steps);
        this.navigatingDrag = true;
        try {
          if (steps > 1) this.onNavigate?.("row", direction, steps);
          else this.onNavigate?.("row", direction);
        } finally {
          this.navigatingDrag = false;
        }
      },
      { ...{ passive: false }, signal: this.inputEvents.signal },
    );
    window.addEventListener("blur", () => {
      this.cancelPointer();
      this.detailPointer.set(0, 0);
    }, {
      signal: this.inputEvents.signal,
    });
    window.addEventListener(
      "pointermove",
      (e) => {
        if (!this.detailTilt || e.pointerType !== "mouse" || !this.profile || this.container.closest("[inert]")) return;
        const rect=this.container.getBoundingClientRect();
        const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
        this.detailPointer.set(
          THREE.MathUtils.clamp(((e.clientX-rect.left) / w) * 2 - 1, -1, 1),
          THREE.MathUtils.clamp(((e.clientY-rect.top) / h) * 2 - 1, -1, 1),
        );
      },
      { passive: true, signal: this.inputEvents.signal },
    );
    document.addEventListener(
      "pointerleave",
      () => this.detailPointer.set(0, 0),
      { signal: this.inputEvents.signal },
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.cancelPointer();
      },
      { signal: this.inputEvents.signal },
    );
    window.addEventListener("resize", () => this.cancelPointer(), {
      signal: this.inputEvents.signal,
    });
    // After multi-touch cancels capture, a finger can finish outside the canvas.
    window.addEventListener("pointerup", (e) => pointers.delete(e.pointerId), {
      signal: this.inputEvents.signal,
    });
    window.addEventListener(
      "pointercancel",
      (e) => pointers.delete(e.pointerId),
      { signal: this.inputEvents.signal },
    );
  }
  update(
    time: number,
    cinematic?: { reveal: number; lift: number; zoom: number; time: number },
    spindle?: SpindleShot,
  ) {
    const elapsed = Math.max(0, time - this.last || 0.016);
    const dt = Math.min(elapsed, 0.05);
    this.last = time;
    this.clock = time;
    if (!this.loaded || this.contextLost) return;
    if (this.wheelUntil && performance.now() >= this.wheelUntil) {
      this.wheelUntil = 0;
      this.wheelBurst = false;
    }
    if (this.keyUntil && performance.now() >= this.keyUntil) {
      this.keyUntil = 0;
      this.keyBurst = false;
    }
    this.updateMediaDossier();
    const step = !this.motion.surfaceTransitions
      ? 1
      : Math.min(elapsed, 0.25) / 1.1;
    this.presence +=
      Math.sign(this.presenceTarget - this.presence) *
      Math.min(step, Math.abs(this.presenceTarget - this.presence));
    this.renderer.domElement.style.opacity = String(
      THREE.MathUtils.clamp(this.presence / 0.16, 0, 1),
    );
    this.themeClock += dt;
    this.theme.beginFrame();
    themeEnvironment(this.scene, this.renderer, this.themeAmount);
    const blend =
      1 - Math.exp(-dt * (this.motion.selectionTransition ? 2.8 : 35));
    const detailBlend =
      1 - Math.exp(-dt * (this.motion.detailTransition ? 2.8 : 35));
    this.reveal = cinematic
      ? cinematic.reveal
      : THREE.MathUtils.lerp(this.reveal, this.targetReveal, blend);
    const detailRotationBlend =
      1 -
      Math.exp(
        -dt *
          (this.motion.detailTransition
            ? this.dragging
              ? 9.5
              : 4.2
            : 35),
      );
    this.rotation = this.targetDetail
      ? THREE.MathUtils.lerp(
          this.rotation,
          this.targetRotation,
          detailRotationBlend,
        )
      : returnStep(this.rotation, dt, !this.motion.detailTransition);
    const shot = cinematic?.time ?? 29.1;
    if (cinematic) {
      this.scanTime = shot;
      this.scanBlend = 1;
    } else {
      this.scanTime += dt;
      this.scanBlend *= Math.exp(-dt * 3);
    }
    if (!this.canBrowse()) {
      this.setHover(null);
      if (this.holdingArchive || this.archiveMomentum) this.cancelPointer();
    }
    if (
      this.looping &&
      !cinematic &&
      !this.holdingArchive &&
      !this.archiveMomentum
    )
      this.rebaseCoordinates();
    const prevLaneTrack = this.columnCamera.value;
    const prevRowTrack = this.rail.value;
    const momentum = !cinematic ? this.archiveMomentum : null;
    if (momentum) {
      momentum.motion.step(Math.min(Math.max(time - momentum.time, 0), 0.25));
      momentum.time = time;
      this.navigatePlane(momentum.motion.value);
      this.lastInteraction = time;
    }
    const hoverKey =
      !cinematic && this.hoverCell ? cellKey(this.hoverCell) : null;
    if (hoverKey && !this.hoverLifts.has(hoverKey))
      this.hoverLifts.set(hoverKey, 0);
    for (const [key, value] of this.hoverLifts) {
      const target = key === hoverKey ? 0.28 : 0;
      const next = cinematic
        ? 0
        : !this.motion.selectionTransition
          ? target
          : THREE.MathUtils.lerp(value, target, 1 - Math.exp(-dt * 14));
      if (target === 0 && next < 0.0001) this.hoverLifts.delete(key);
      else this.hoverLifts.set(key, next);
    }
    const hoverLift = (cell: ArchiveCell) =>
      this.hoverLifts.size ? this.hoverLifts.get(cellKey(cell)) ?? 0 : 0;
    // A held or freely coasting plane owns both tracks; selection cannot pull it.
    if (!this.holdingArchive && !momentum) {
      const restChosen = this.cellPosition(this.selectedCell);
      const trackRate = this.launch ? 7.5 : 3.7;
      damp(
        this.columnCamera,
        restChosen.x,
        this.motion.selectionTransition ? trackRate : 35,
        dt,
      );
      damp(
        this.rail,
        cinematic ? 0 : -2.17 - restChosen.z,
        this.motion.selectionTransition ? trackRate : 35,
        dt,
      );
    }
    if (momentum) {
      this.columnCamera.value = this.trackPosition(
        "lane",
        momentum.motion.lane.value,
      );
      this.rail.value = this.trackPosition("row", momentum.motion.row.value);
      this.columnCamera.velocity =
        momentum.motion.lane.velocity * COLUMN_SPACING;
      this.rail.velocity = -momentum.motion.row.velocity * ROW_SPACING;
      if (momentum.motion.phase === "idle") this.archiveMomentum = null;
    }
    if (this.dragTrack && !cinematic) {
      if (!this.reduced && this.motion.selectionTransition) {
        const dragFollow = 1 - Math.exp(-dt * 22);
        this.columnCamera.value = THREE.MathUtils.lerp(
          this.columnCamera.value,
          this.dragTrack.lane,
          dragFollow,
        );
        this.rail.value = THREE.MathUtils.lerp(
          this.rail.value,
          this.dragTrack.row,
          dragFollow,
        );
      } else {
        this.columnCamera.value = this.dragTrack.lane;
        this.rail.value = this.dragTrack.row;
      }
      this.columnCamera.velocity = this.rail.velocity = 0;
      this.navigatePlane({
        lane: this.trackCoordinate("lane", this.columnCamera.value),
        row: this.trackCoordinate("row", this.rail.value),
      });
    }
    // Resolve final selectedCell AFTER drag/momentum navigation so model and instanced visibility match in the exact same frame.
    const chosen = this.cellPosition(this.selectedCell);
    const selectedRow = this.selectedCell.row;
    const selectedLane = this.selectedCell.lane;
    const focusLane = this.trackCoordinate("lane", this.columnCamera.value);
    const focusRow = this.trackCoordinate("row", this.rail.value);
    const activeGlide = !cinematic && this.isGliding;
    const trackMoving = Boolean(!cinematic && (this.dragTrack || momentum));
    damp(
      this.shoulder,
      trackMoving ? focusRow : selectedRow,
      this.motion.selectionTransition ? (trackMoving ? 14 : 5) : 35,
      dt,
    );
    damp(
      this.laneFocus,
      trackMoving ? focusLane : selectedLane,
      this.motion.selectionTransition ? (trackMoving ? 12 : 4) : 35,
      dt,
    );
    if (cinematic || this.reduced) {
      this.glideMix = 0;
      this.glideVelocity.lane = 0;
      this.glideVelocity.row = 0;
    } else {
      this.glideMix = THREE.MathUtils.lerp(
        this.glideMix,
        activeGlide ? 1 : 0,
        1 - Math.exp(-dt * (activeGlide ? 10 : 4.8)),
      );
      if (!activeGlide && this.glideMix < 0.001) this.glideMix = 0;
      const rawLaneVel =
        trackMoving && dt > 1e-4
          ? THREE.MathUtils.clamp(
              (this.columnCamera.value - prevLaneTrack) / (COLUMN_SPACING * dt),
              -24,
              24,
            )
          : 0;
      const rawRowVel =
        trackMoving && dt > 1e-4
          ? THREE.MathUtils.clamp(
              -(this.rail.value - prevRowTrack) / (ROW_SPACING * dt),
              -24,
              24,
            )
          : 0;
      const velBlend = 1 - Math.exp(-dt * (trackMoving ? 10 : 6.5));
      this.glideVelocity.lane = THREE.MathUtils.lerp(
        this.glideVelocity.lane,
        rawLaneVel,
        velBlend,
      );
      this.glideVelocity.row = THREE.MathUtils.lerp(
        this.glideVelocity.row,
        rawRowVel,
        velBlend,
      );
      if (!trackMoving) {
        if (Math.abs(this.glideVelocity.lane) < 0.002)
          this.glideVelocity.lane = 0;
        if (Math.abs(this.glideVelocity.row) < 0.002)
          this.glideVelocity.row = 0;
      }
    }
    if (cinematic) {
      this.rail.value = 0;
      this.rail.velocity = 0;
      this.lift.value = extraction(shot);
      this.lift.velocity = 0;
      this.shoulder.value = selectedRow;
      this.laneFocus.value = selectedLane;
      this.laneFocus.velocity = 0;
      this.columnCamera.value = chosen.x;
      this.columnCamera.velocity = 0;
    }
    // Keep the illuminated set near the origin. Lateral navigation is a track
    // movement of the whole array, just like the existing front/back rail.
    const trackX = cinematic ? 0 : this.columnCamera.value;
    while (this.pulses.length && time - this.pulses[0].time >= 3.2) this.pulses.shift();
    const aligningCopy = this.outgoing.some((o) => o.returnY !== null);
    const idle =
      !cinematic &&
      this.motion.idleWave &&
      this.targetReveal > 0 &&
      !this.targetDetail &&
      this.detail < 0.01 &&
      this.returnY === null &&
      !aligningCopy &&
      (!this.entranceWave || this.entranceWave.seconds > waveDuration - 1.15) &&
      time - this.lastInteraction > 0.55;
    this.idleGain = cinematic
      ? 0
      : THREE.MathUtils.lerp(
          this.idleGain,
          idle && this.playfield.breathing && !this.relayActive
            ? this.idleAmount*(this.playfield.enabled ? 1-.68*this.playfield.bands.activity : 1)
            : 0,
          1 - Math.exp(-dt * (idle && this.idleAmount>0 ? 1.35 : 5.2)),
        );
    this.pulseGain = THREE.MathUtils.lerp(
      this.pulseGain,
      this.targetDetail || this.returnY !== null || aligningCopy || activeGlide
        ? 0
        : 1,
      1 - Math.exp(-dt * 10),
    );
    if (activeGlide && this.pulseGain < 0.02) this.pulses = [];
    const play = this.playfield;
    const activePlay = !cinematic && !this.targetDetail && play.enabled;
    // Keep preference and extraction transitions separate from beat motion.
    const rhythmBlend=1-Math.exp(-dt*14);
    this.rhythmRange+=(this.targetRange-this.rhythmRange)*rhythmBlend;
    this.rhythmGain+=((this.targetDetail?0:play.strength)-this.rhythmGain)*rhythmBlend;
    const rhythm = this.rhythm.update(
      activePlay && !this.reduced ? play.accents : this.silence,
      time,
      dt,
      this.rhythmStyle,
    );
    this.flatMix +=
      ((activePlay ? play.flatten : 0) - this.flatMix) *
      (this.reduced ? 1 : 1 - Math.exp(-dt * 4));
    this.subduedIndex.value = Math.max(
      Number(this.selectedIndexOnly),
      this.flatMix,
    );
    const restingLift=this.pv ? SHELF_LIFT : .4;
    const indexDim = (lift: number) =>
      this.selectedIndexOnly
        ? 1 - ease(lift / restingLift) * (1 - this.flatMix)
        : this.flatMix;
    const gameTarget = activePlay ? play.target : null;
    if (gameTarget && !this.relayLifts.has(gameTarget))
      this.relayLifts.set(gameTarget, 0);
    for (const [key, height] of this.relayLifts) {
      const next =
        height +
        ((key === gameTarget ? 0.95 : 0) - height) *
          (this.reduced ? 1 : 1 - Math.exp(-dt * 8));
      if (next < 0.001 && key !== gameTarget) this.relayLifts.delete(key);
      else this.relayLifts.set(key, next);
    }
    const spectrumPoint = this.spectrumPoint;
    const screenX = (row: number, lane: number) => {
      spectrumPoint
        .set(
          (lane - 2) * COLUMN_SPACING - trackX,
          -4.6,
          (row - 15.5) * ROW_SPACING + this.rail.value,
        )
        .project(this.camera);
      return (spectrumPoint.x + 1) / 2;
    };
    if (this.entranceWave) {
      this.entranceWave.seconds += dt;
      if (this.entranceWave.seconds >= waveDuration) this.entranceWave = undefined;
    }
    const wave = this.entranceWave;
    const travel = wave ? waveTravel(wave.seconds) : 0;
    const hasPulses = !cinematic && this.motion.selectionWave && this.pulses.length > 0 && this.pulseGain > 0.001;
    const hasRelay = this.relayLifts.size > 0;
    const hasHover = this.hoverLifts.size > 0;
    const hasRhythm = !cinematic && play.enabled && !this.reduced && this.rhythmGain>.0001;
    const field = (row: number, lane: number, cachedScreenX?: number) => {
      if (cinematic)
        return cinematicField(
          row,
          lane,
          shot,
          this.shoulder.value,
          this.laneFocus.value,
        );
      const height =
        this.scanBlend > 0.0001
          ? archiveWave(
              row + this.coordinateOrigin.row,
              lane + this.coordinateOrigin.lane,
              this.scanTime,
            ) * this.scanBlend
          : 0;
      const breathing =
        this.idleGain > 0.0001
          ? idleWave(
              row + this.coordinateOrigin.row,
              lane + this.coordinateOrigin.lane,
              time,
            ) * this.idleGain
          : 0;
      let pulseHeight = 0;
      if (hasPulses) {
        let ripple = 0;
        for (const p of this.pulses) {
          const distance = Math.hypot(row - p.row, (lane - p.lane) * 2.2);
          const age = time - p.time;
          ripple +=
            this.selectionPulse(distance, age) *
            (this.deferSelectionPulse ? rippleEnvelope(distance, age) : 1);
        }
        pulseHeight = THREE.MathUtils.clamp(ripple, -0.6, 0.6) * this.pulseGain;
      }
      const distance = row - this.shoulder.value + travel;
      const rawCol = columnStrength(lane, this.laneFocus.value);
      // Soften cross-lane crest contrast while gliding so sliding sideways flows like silk instead of popping lanes.
      const smoothCol =
        this.glideMix > 0.0001
          ? THREE.MathUtils.lerp(rawCol, 0.62 + 0.38 * rawCol, this.glideMix)
          : rawCol;
      const crestScale = 1 - 0.34 * this.glideMix;
      const crest=this.pv ? shelfHeight(distance,smoothCol) : settlingWave(distance,26.56)*smoothCol;
      return (
        (height +
          crest * crestScale) *
          (1 - this.flatMix) +
        breathing +
        pulseHeight +
        (wave ? arrivalWave(wave.seconds, row - wave.row + travel, lane - wave.lane) : 0) +
        (hasRhythm
          ? rhythmFalloff(distance,lane-this.laneFocus.value,this.rhythmRange)*rhythmDisplacement(
              distance,
              lane-this.laneFocus.value,
              time,
              play.bands,
              this.rhythmGain,
              rhythm,
              cachedScreenX ?? screenX(row, lane),
            )
          : 0) +
        (hasRelay ? (this.relayLifts.get(`${lane}:${row}`) ?? 0) : 0)
      );
    };
    const selectedBase = chosen.y + field(selectedRow, selectedLane);
    let launchCurves: ReturnType<typeof launchTransitionCurves> | null = null;
    if (this.launch && !cinematic) {
      const flight=this.launch;
      flight.elapsed=THREE.MathUtils.clamp(flight.elapsed+dt*(flight.cancelling ? -1.12 : 1),0,flight.duration);
      if (flight.cancelling && flight.elapsed===0) {
        this.resetLaunchTransition();
      } else {
        launchCurves=launchTransitionCurves(flight.elapsed/flight.duration,flight.fromDetail);
        flight.done=flight.elapsed===flight.duration;
      }
    }
    const layout=profileFrame(this.container.clientWidth,this.container.clientHeight);
    const useRig=this.pv && this.preferProfile && layout.enabled && !cinematic;
    // The wide layout drives decryption with the profile timeline. Leaving
    // that timeline must not restart the scan and film over an open file.
    if (this.profile && this.targetDetail && !layout.enabled && !cinematic)
      this.finishDecryption();
    const profile=useRig && (!!this.targetDetail || this.sectionTime>0);
    const trackingFile=useRig && (profile || !!launchCurves);
    if(trackingFile && this.launch){
      this.sectionPose=playbackPose(this.launch.start,this.launch.elapsed/this.launch.duration);
    }else if(profile){
      if(!this.profile && this.detail>.8)this.sectionTime=PROFILE_END;
      const rate=this.filingPath ? PROFILE_END/FILE_DURATION : 1;
      if(this.reduced || !this.motion.detailTransition)this.sectionTime=this.targetDetail*PROFILE_END;
      else if(this.targetDetail)this.sectionTime=Math.min(PROFILE_END,this.sectionTime+dt*(this.shotSkipped?12:rate));
      else if(this.returnY===null)this.sectionTime=Math.max(0,this.sectionTime-dt*(this.filingPath?rate:2.65));
      this.sectionPose=this.filingPath ? filingMotion(1-this.sectionTime/PROFILE_END) : profileMotion(this.sectionTime);
      if(this.sectionTime===PROFILE_END && this.targetDetail)this.filingPath=false;
    }else this.sectionTime=0;
    this.profile=profile;
    if(!profile)this.filingPath=false;
    const pose=this.sectionPose;
    const baseLift=this.launch && !this.launch.fromDetail && !profile
      ? THREE.MathUtils.lerp(this.launch.initialLift,restingLift,this.launch.cancelling ? 1-pose.rise : 0)
      : this.sectionStart;
    this.explodeSpread=launchCurves?.spread??0;
    this.applyModelSpread(this.explodeSpread);
    if (!cinematic) {
      if (trackingFile && this.returnY===null) {
        const old=this.lift.value;
        const height=launchCurves ? INSPECTION_LIFT+.08*launchCurves.zoom :
          this.filingPath ? INSPECTION_LIFT : INSPECTION_LIFT+.13*(1-pose.turn)-.18*pose.turn*(1-pose.dock);
        this.lift.value=THREE.MathUtils.lerp(baseLift,height,pose.rise);
        this.lift.velocity=dt>0 ? (this.lift.value-old)/dt : 0;
      } else if (launchCurves && this.launch) {
        damp(this.lift,THREE.MathUtils.lerp(this.launch.initialLift,INSPECTION_LIFT+.08*launchCurves.zoom,launchCurves.rise),9,dt);
      } else if (this.returnY !== null && this.rotation !== 0) {
        this.lift.value = this.returnY - selectedBase;
        this.lift.velocity = 0;
      } else {
        this.returnY = null;
        damp(
          this.lift,
          this.targetDetail
            ? INSPECTION_LIFT
            : this.outgoing.some(
                  (o) =>
                    o.returnY !== null &&
                    o.cell.lane === selectedLane &&
                    Math.abs(o.cell.row - selectedRow) < 5,
                )
              ? 0
              : restingLift *
                  this.targetReveal *
                  (1 - this.flatMix) *
                  (1 - this.glideMix),
          !this.motion.detailTransition
            ? 35
            : activeGlide && !this.targetDetail
              ? 12
              : this.deferSelectionPulse &&
                  !this.targetDetail &&
                  this.lift.value < 0.4
                ? 7.6
                : 4.5,
          dt,
        );
      }
    }
    const cameraTarget = launchCurves
      ? Math.max(launchCurves.rise, ease((this.lift.value - 0.5) / 2.2))
      : this.targetDetail
        ? ease((this.lift.value - 0.8) / 2.4)
        : this.returnY !== null
          ? this.detail
          : ease((this.lift.value - restingLift) / (INSPECTION_LIFT - restingLift));
    this.detail = trackingFile ? pose.rise : cinematic
      ? cinematic.zoom
      : THREE.MathUtils.lerp(
          this.detail,
          cameraTarget,
          launchCurves ? 1 - Math.exp(-dt * 6.5) : detailBlend,
        );
    // Raise only the rendered file. Leave the rack springs and the
    // dossier clock intact so an interrupted shot can travel backwards.
    const detail = spindle ? Math.max(this.detail,spindle.rise) : this.detail;
    const panel=trackingFile ? pose.dock : 0;
    // Scale the complete assembly, including decals and fasteners. Restore
    // the original gap between parts continuously before opening the case.
    this.model.scale.z=THREE.MathUtils.lerp(SHEET_DEPTH_SCALE,1,trackingFile?pose.turn:ease(detail));
    // Keep the physical decryption timeline alive even when its model visuals
    // are disabled; the document mask uses the same timeline independently.
    this.decryption.update(
      dt,
      Boolean(launchCurves) || (detail > 0.78 && this.lift.value > 3.3),
      !this.motion.modelDecryption,
      cinematic ? shot + 5 : trackingFile && this.motion.modelDecryption ? pose.audit : undefined,
    );
    // At 37.72 s the diagonal contracts. Follow it round to a face-on view,
    // then leave a short clean hold before the music controls move in.
    const audit = this.decryption.frame.time;
    const inspection = this.pv && this.targetDetail && !launchCurves && !cinematic;
    if(this.dragging || this.reduced || (launchCurves && !trackingFile))this.shotSkipped=true;
    const clearNow = !this.motion.modelDecryption || !this.pv || Boolean(launchCurves);
    const turn = trackingFile ? pose.turn : clearNow ? 1 : ease((audit-37.65)/1.77);
    this.studyTurn += ((this.targetDetail || launchCurves ? turn : 0)-this.studyTurn) *
      (this.reduced ? 1 : 1-Math.exp(-dt*8));
    this.studyPause = inspection && audit>=39.51 ? this.studyPause+dt : 0;
    const filmActive=!profile && inspection && !clearNow && !this.shotSkipped;
    const cue=filmActive && this.studyPause>.76 && this.studyPause<shotEnd
      ? opticalCue(this.studyPause) : undefined;
    const readout = profile ? pose.readout : clearNow || (inspection && this.shotSkipped) ? 1 : inspection
      ? ease((this.studyPause-(filmActive?shotEnd:.24))/.68) : this.studyReadout;
    this.studyReadout += (readout-this.studyReadout)*(this.reduced || trackingFile ? 1 : 1-Math.exp(-dt*10));
    if(!this.targetDetail && !launchCurves && this.detail<.001)this.studyReadout=0;
    // Let the shell clear under the smoked surface before withdrawing it.
    // The dossier's amber height scan belongs to decryption, not this dolly.
    const effectiveClarity = spindle ? Math.max(this.modelClarity(),spindle.unseal) : launchCurves
      ? Math.max(this.modelClarity(), launchCurves.clarity)
      : this.modelClarity();
    this.appearance.apply(this.model, ease(this.lift.value / restingLift), detail);
    if (this.labelDirty && !activeGlide) {
      this.labelDirty = false;
      if (this.mediaLabel && this.mediaArchive?.title) {
        this.mediaLabel.visible = true;
        this.drawLabel(this.selectedRecord);
      }
    }
    if (this.frontDecalsDirty && !activeGlide &&
        (this.targetDetail > 0 || launchCurves || performance.now() >= this.coverAfter)) {
      this.requestFocusCover();
    }
    this.appearance.setClarity(this.model, effectiveClarity);
    if(this.modelShell){
      const diffuser=trackingFile?pose.diffuser:panel;
      this.modelShell.userData.profile.value=spindle
        ? Math.max(diffuser,spindle.rise*this.themeAmount)*(1-spindle.clear) : diffuser;
      this.modelShell.userData.inspectionFrost.value=trackingFile?detail*(1-panel):0;
    }
    const paper=spindle?.paper??1;
    if(this.mediaLabel)(this.mediaLabel.material as THREE.Material).opacity*=(1-panel)*paper;
    // The selected spine carries two thumbnail quads behind the HD decal.
    // Fade this mesh only. The atlas uniforms also drive every neighbour.
    if(this.mediaTopSpine)(this.mediaTopSpine.material as THREE.Material).opacity=paper;
    const fade=this.reduced ? 1 : 1-Math.exp(-dt*8);
    const printTarget=this.pv ? this.wantPrint*(1-panel) : 1;
    const coverTarget=this.pv ? this.wantCover*(1-panel) : 1;
    this.printLevel+=(printTarget-this.printLevel)*fade;
    if(Math.abs(this.printLevel-printTarget)<.001)this.printLevel=printTarget;
    this.spineInk.visibility.value=this.printLevel;
    const art=this.spineInk.coverVisibility;
    art.value+=(coverTarget-art.value)*fade;
    if(Math.abs(art.value-coverTarget)<.001)art.value=coverTarget;
    if(this.mediaCover)(this.mediaCover.material as THREE.Material).opacity=art.value*(1-panel)*paper;
    const showInterior = Boolean(
      cinematic || launchCurves || this.targetDetail > 0 || detail > 0.03,
    );
    for (const child of this.model.children) {
      // The projected dossier already carries its own print, including
      // when the system supplies only a small thumbnail.
      if (child.userData.detailOnly) child.visible = showInterior &&
        ((!profile && !spindle) || child.userData.surface !== "Printed_Label");
    }
    const mechActive =
      !cinematic &&
      (Boolean(launchCurves) || detail > 0.06 || this.targetDetail > 0);
    const mechEnergy = Math.min(
      1,
      Math.max(
        this.playfield.bands.low * 0.72 + this.playfield.bands.mid * 0.45,
        launchCurves ? 0.55 + launchCurves.mechBoost * 0.45 : 0,
      ),
    );
    if (this.mechanism) {
      this.mechanism.root.visible =
        Boolean(launchCurves) || detail > 0.04 || this.targetDetail > 0;
      if (this.mechanism.root.visible) {
        if(spindle?.mechanism)this.mechanism.syncDrive(spindle.mechanism);
        this.mechanism.update(spindle?.mechanism ? 0 : dt, {
          active: mechActive,
          playing: Boolean(launchCurves) || Boolean(this.playbackMedia?.playing),
          clarity: effectiveClarity,
          energy: mechEnergy,
          bands: launchCurves ? undefined : this.playfield.bands,
          dark: this.themeAmount,
          reduced: this.reduced,
          accentHex: this.accentHex,
        });
      }
    }
    // Reference 26.92–27.76: the array travels horizontally into a white field.
    const entry = cinematic ? ease((shot - 21.9) / 0.86) : this.reveal;
    const entranceTime = THREE.MathUtils.clamp((shot - 21.92) / 0.75, 0, 1);
    const entryZ = cinematic
      ? -23 * (1 - entranceTime) ** 2
      : -28 * (1 - entry) + travel * ROW_SPACING;
    const tiltX =
      !cinematic && !this.reduced
        ? Math.tanh(this.glideVelocity.row * 0.08) * 0.045 * (1 - detail)
        : 0;
    const tiltZ =
      !cinematic && !this.reduced
        ? Math.tanh(-this.glideVelocity.lane * 0.1) * 0.026 * (1 - detail)
        : 0;
    for (let i = this.outgoing.length - 1; i >= 0; i--) {
      const o = this.outgoing[i];
      const p = this.cellPosition(o.cell);
      const baseY = p.y + field(o.cell.row, o.cell.lane);
      o.group.rotation.y = returnStep(
        o.group.rotation.y,
        dt,
        !this.motion.detailTransition,
      );
      if (o.returnY !== null) {
        o.lift.value = o.returnY - baseY;
        o.lift.velocity = 0;
        if (o.group.rotation.y === 0) o.returnY = null;
      } else damp(o.lift, 0, this.motion.detailTransition ? 4.5 : 35, dt);
      o.group.position.set(
        p.x - trackX,
        baseY +
          o.lift.value +
          hoverLift(o.cell) -
          this.presentationDrop(o.cell),
        p.z + entryZ + this.rail.value,
      );
      o.group.scale.z=THREE.MathUtils.lerp(SHEET_DEPTH_SCALE,1,ease((o.lift.value-SHELF_LIFT)/2.6));
      const quality = ease(o.lift.value / restingLift);
      this.appearance.apply(o.group, quality, detail);
      this.appearance.setTheme(
        o.group,
        this.theme.sample(o.cell, this.themeClock),
        indexDim(o.lift.value),
      );
      o.clarity = this.motion.modelDecryption
        ? o.clarity * Math.exp(-dt * 9)
        : 0;
      this.appearance.setClarity(o.group, o.clarity);
      const { row, lane } = o.cell;
      o.group.rotation.x =
        ((field(row + 0.5, lane) - field(row - 0.5, lane)) *
          0.024 *
          (1 - detail) +
          tiltX) *
        (1 - quality);
      o.group.rotation.z = tiltZ * (1 - quality);
      if (o.lift.value < 0.0001 && Math.abs(o.group.rotation.y) < 0.0001) {
        this.scene.remove(o.group);
        this.appearance.dispose(o.group);
        this.outgoing.splice(i, 1);
      }
    }
    if (
      this.pendingPulse &&
      !cinematic &&
      !this.targetDetail &&
      this.targetReveal &&
      !activeGlide
    ) {
      const selectedY = selectedBase + this.lift.value;
      const oldCardsLower = this.outgoing.every(
        (old) =>
          old.cell.lane !== selectedLane ||
          Math.abs(old.cell.row - selectedRow) > 4 ||
          old.group.position.y + 0.015 < selectedY,
      );
      // The new file causes the wave: finish most of its rise and let nearby
      // outgoing files get below it before starting the outward pulse.
      if (this.lift.value >= 0.35 && this.returnY === null && oldCardsLower) {
        if (this.motion.selectionWave) this.emitPulse(this.pendingPulse);
        this.pendingPulse = null;
      }
    }
    this.appearance.setTheme(
      this.model,
      this.theme.sample(this.selectedCell, this.themeClock),
      indexDim(this.lift.value),
    );
    this.model.position.set(
      chosen.x - trackX,
      chosen.y +
        field(selectedRow, selectedLane) +
        this.lift.value +
        hoverLift(this.selectedCell) -
        this.presentationDrop(this.selectedCell),
      chosen.z + entryZ + this.rail.value,
    );
    // Selection changes by whole cells and each new file starts flush.
    // Track the continuous crest instead. Keep the height map on the actual
    // cell lattice so the same neighbours still occlude the moving source.
    const source=this.slotSource.copy(this.model.position);
    let slotLift=this.lift.value;
    if (!cinematic && (detail<1 || trackingFile)) {
      // The moving lamp meets the wave before it reaches the raised
      // file. Cancel the camera rail displacement once, in row units.
      const row=this.shoulder.value-travel, lane=this.laneFocus.value;
      // A small lead allows the glint to sweep across the moving ridge.
      const lead=wave ? 3.2*Math.sin(Math.PI*travel/waveDistance) : 0;
      const crestLift=restingLift*this.reveal*(1-this.flatMix);
      source.set(
        (lane-2)*COLUMN_SPACING-trackX,
        chosen.y+field(row,lane)+crestLift,
        (row+lead-15.5)*ROW_SPACING+entryZ+this.rail.value,
      ).lerp(this.model.position,trackingFile ? 0 : detail);
      slotLift=THREE.MathUtils.lerp(crestLift,this.lift.value,detail);
    }
    const aperture=ease((slotLift-.04)/(this.pv ? restingLift-.04 : .64));
    // Extraction only changes elevation. Reframing belongs to the camera.
    const selectedTiltWeight = 1 - ease(this.lift.value / restingLift);
    const wantTiltX = !cinematic && this.detailTilt && !this.reduced && panel > 0.01 ? this.detailPointer.x : 0;
    const wantTiltY = !cinematic && this.detailTilt && !this.reduced && panel > 0.01 ? this.detailPointer.y : 0;
    const tiltBlend = 1 - Math.exp(-Math.min(dt, 0.05) * 6.5);
    this.detailTiltPose.x += (wantTiltX - this.detailTiltPose.x) * tiltBlend;
    this.detailTiltPose.y += (wantTiltY - this.detailTiltPose.y) * tiltBlend;
    if (Math.abs(this.detailTiltPose.x) < 1e-4 && wantTiltX === 0) this.detailTiltPose.x = 0;
    if (Math.abs(this.detailTiltPose.y) < 1e-4 && wantTiltY === 0) this.detailTiltPose.y = 0;
    const profileYaw = this.detailTiltPose.x * 0.145 * panel;
    const profilePitch = this.detailTiltPose.y * 0.032 * panel;
    if (profilePitch !== 0) {
      // Pivot subtle pitch around the card's vertical centre (y = 1.85) so it never drifts up/down.
      this.model.position.y += 1.85 * (1 - Math.cos(profilePitch));
      this.model.position.z -= 1.85 * Math.sin(profilePitch);
    }
    this.model.rotation.set(
      (field(selectedRow + 0.5, selectedLane) -
        field(selectedRow - 0.5, selectedLane)) *
        0.024 *
        (1 - detail) *
        selectedTiltWeight +
        tiltX * selectedTiltWeight +
        profilePitch,
      (cinematic ? 0 : this.rotation + (launchCurves?.yaw??0) * (trackingFile && !this.launch?.fromDetail ? -1 : 1)) +
        profileYaw,
      tiltZ * selectedTiltWeight,
    );
    if(spindle){
      this.model.position.y+=(INSPECTION_LIFT-this.lift.value)*spindle.rise;
      this.model.rotation.set(this.model.rotation.x*(1-spindle.face),
        this.model.rotation.y*(1-spindle.face),this.model.rotation.z*(1-spindle.face));
    }
    // Measured from frame 787: X edge (382,-204), adjacent row (78,38).
    // The label vertical edge constrains height; the file base is occluded.
    // Do not calibrate field of view from the visible fragment of a file.
    const orbit = ease((shot - 22.6) / 1.6);
    const settle = ease((shot - 24.25) / 2.25);
    // Follow the moving crest from a more lateral viewpoint. Fade both
    // offsets to zero with a flat tangent before the last card stops.
    const tracking = wave ? (1-ease((wave.seconds-.45)/2.65))*(1-detail) : 0;
    // Match both the long edge and the step between rows at the resting
    // position. The tracking shot blends this same pose exactly once.
    const shelfView=this.pv && !cinematic ? settle*(trackingFile ? 1 : 1-detail) : 0;
    const yaw = THREE.MathUtils.degToRad(89 - 22 * orbit - 8 * settle + tracking*22 + (shelfCamera.yaw-59)*shelfView);
    const elevation = THREE.MathUtils.degToRad(
      3 + 40 * ease((shot - 21.96) / 0.22) - 8 * orbit - 16 * settle + tracking*1.25 + (shelfCamera.elevation-19)*shelfView,
    );
    const span = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(10.8, 10.3, orbit),
      THREE.MathUtils.lerp(7.33,shelfCamera.span,shelfView),
      settle,
    );
    const responsiveOpening =
      Boolean(cinematic) &&
      this.container.closest<HTMLElement>("[data-layout]")?.dataset.layout ===
        "opening";
    const openingAspect = responsiveOpening
      ? this.container.clientWidth / this.container.clientHeight / (16 / 9)
      : 1;
    const openingSpan = (value: number) => value / Math.min(1, openingAspect);
    let distance = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(28 + 7 * orbit, this.pv && !cinematic ? shelfCamera.distance : 140, settle),
      trackingFile ? pose.distance : 72,
      trackingFile ? pose.follow : detail,
    );
    const cameraAim = this.aimPoint.set(
      THREE.MathUtils.lerp(-1.091,shelfCamera.x,shelfView),
      THREE.MathUtils.lerp(-2.55 + 0.4 * orbit, this.pv && !cinematic ? .36 : -.045, settle)+(shelfCamera.y-.36)*shelfView,
      THREE.MathUtils.lerp(2.48, shelfCamera.z, settle),
    );
    const viewDirection = this.viewRay.set(
      -Math.sin(yaw) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(yaw) * Math.cos(elevation),
    );
    if (cinematic) {
      const earlyTurn = ease((shot - 27.3) / 1.3);
      const finalTurn = ease((shot - 28.6) / 5.4);
      const shotYaw =
        yaw - THREE.MathUtils.degToRad(9 * earlyTurn + 32 * finalTurn);
      const shotElevation =
        elevation - THREE.MathUtils.degToRad(1.5 * earlyTurn + 3.7 * finalTurn);
      viewDirection.set(
        -Math.sin(shotYaw) * Math.cos(shotElevation),
        Math.sin(shotElevation),
        Math.cos(shotYaw) * Math.cos(shotElevation),
      );
    } else {
      const front = trackingFile ? pose.turn : this.studyTurn;
      const side = this.pv ? 1-front : 0;
      this.detailDirection.set(-.722*side-.012*front, .334*side+.009*front, .631*side+front).normalize();
      // Orbit from the left corner to face-on before the right-hand dolly.
      if(trackingFile){
        const angle=THREE.MathUtils.degToRad(-53.9*(1-front));
        const pitch=THREE.MathUtils.degToRad(pose.pitch);
        this.detailDirection.set(Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),Math.cos(angle)*Math.cos(pitch));
      }
      if(panel)this.detailDirection.lerp(this.viewRayProfile,panel).normalize();
      viewDirection.lerp(this.detailDirection, trackingFile?pose.follow:detail).normalize();
    }
    if (cinematic) {
      const pan = ease((shot - 25.4) / 0.95);
      const right = this.viewRight
        .crossVectors(this.worldUp, viewDirection)
        .normalize();
      cameraAim.addScaledVector(
        right,
        -2.05 * (1 - pan) * ease((shot - 24.2) / 0.8),
      );
    }
    if (cinematic && shot >= 25.05 && shot <= 27.3) {
      // Frames 760–785: the camera carries the same physical column from the
      // right into the selected position while the neighboring crests subside.
      const pan = ease((shot - 25.4) / 1.05);
      const right = this.viewRight
        .crossVectors(this.worldUp, viewDirection)
        .normalize();
      const up = this.viewUp
        .crossVectors(viewDirection, right)
        .normalize();
      const pixelScale = 1080 / openingSpan(span);
      const anchorAim = this.detailPoint.set(-2.5, 3.7, 0).add(this.model.position);
      anchorAim.addScaledVector(
        right,
        (-(THREE.MathUtils.lerp(840, 518, pan) - 960) * openingAspect) /
          pixelScale,
      );
      anchorAim.addScaledVector(
        up,
        -(540 - THREE.MathUtils.lerp(340, 288, pan)) / pixelScale,
      );
      cameraAim.lerp(anchorAim, ease((shot - 25.05) / 0.35));
    }
    if (cinematic && shot > 27.3) {
      const close = ease((shot - 27.3) / 6.7);
      const extractionCamera = ease((shot - 27.3) / 1.25);
      const screenX = THREE.MathUtils.lerp(
        518 - 98 * extractionCamera,
        618,
        close,
      );
      const screenY = THREE.MathUtils.lerp(
        296 + 34 * extractionCamera,
        287,
        close,
      );
      const pixelScale =
        1080 / openingSpan(THREE.MathUtils.lerp(span, 5.9, detail));
      const right = this.viewRight
        .crossVectors(this.worldUp, viewDirection)
        .normalize();
      const up = this.viewUp
        .crossVectors(viewDirection, right)
        .normalize();
      const anchorAim = this.detailPoint.set(-2.5, 3.7, 0).add(this.model.position);
      anchorAim.addScaledVector(
        right,
        (-(screenX - 960) * openingAspect) / pixelScale,
      );
      anchorAim.addScaledVector(up, -(540 - screenY) / pixelScale);
      cameraAim.lerp(anchorAim, ease((shot - 27.3) / 0.5));
    }
    const framing = archiveFraming(
      this.container.clientWidth,
      this.container.clientHeight,
      span,
      detail,
      this.container.closest<HTMLElement>("[data-layout]")?.dataset.layout ===
        "compact",
    );
    if (!cinematic) {
      const right = this.viewRight.crossVectors(this.worldUp,viewDirection).normalize();
      const up = this.viewUp.crossVectors(viewDirection,right).normalize();
      const width = Math.max(1, this.container.clientWidth),
        height = Math.max(1, this.container.clientHeight);
      if (this.pv && !framing.portrait) {
        framing.span += detail*(.76*(1-this.studyTurn)+.2*this.studyTurn);
        if(cue)framing.span=THREE.MathUtils.lerp(framing.span,2.72*Math.max(1,1.65/this.camera.aspect),cue.push);
      }
      if(trackingFile){
        const aspectScale=Math.max(1,(16/9)/this.camera.aspect);
        framing.span=THREE.MathUtils.lerp(span,pose.span,pose.follow)*aspectScale;
        // Offset the shelf aim by the actual vertical travel BEFORE blending
        // the two framings. Otherwise the raised edge outruns the lens.
        cameraAim.y+=this.lift.value-baseLift;
      }
      if(panel)framing.span=THREE.MathUtils.lerp(framing.span,layout.span,panel);
      const pixelScale = Math.max(1e-4, height / framing.span);
      if (framing.portrait) {
        // Keep the preview camera independent of the live lift, wave and rail.
        // Following model.position here would visually cancel those motions.
        const previewAim = this.detailPoint.set(
          0,
          -4.6 + settlingWave(0, 26.56) + 0.4 + 1.85,
          -2.17,
        );
        previewAim.addScaledVector(
          up,
          ((framing.previewY - 0.5) * height) / pixelScale,
        );
        cameraAim.copy(previewAim);
      }
      const detailAim = this.detailPoint.copy(this.model.position);
      detailAim.y += 1.85;
      const launchCenter = launchCurves && !trackingFile ? launchCurves.zoom : 0;
      const framingHold = this.pv && !framing.portrait ? 1-this.studyReadout : 0;
      const center = THREE.MathUtils.lerp(.345,.489,this.studyTurn);
      const fileX = THREE.MathUtils.lerp(framing.detailX,center,framingHold);
      const aimX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(trackingFile?pose.x:fileX,layout.x+this.profileSlide,panel), 0.5, launchCenter);
      const plateY=THREE.MathUtils.lerp(.548,.607,this.studyTurn);
      const filmY=THREE.MathUtils.lerp(plateY,.546,cue?.push??0);
      const aimY = THREE.MathUtils.lerp(THREE.MathUtils.lerp(trackingFile?pose.y:THREE.MathUtils.lerp(framing.detailY,filmY,framingHold),layout.y,panel), .47, launchCenter);
      detailAim.addScaledVector(
        right,
        ((0.5 - aimX) * width) / pixelScale,
      );
      detailAim.addScaledVector(
        up,
        ((aimY - 0.5) * height) / pixelScale,
      );
      cameraAim.lerp(detailAim, trackingFile?pose.follow:this.detail);
    }
    if(spindle){
      const {face,follow}=spindle;
      const center=this.detailPoint.copy(this.model.position);
      center.y+=1.85+spindle.aimY;
      if(!trackingFile)cameraAim.y+=(INSPECTION_LIFT-this.lift.value)*spindle.rise*(1-this.detail);
      cameraAim.lerp(center,follow);
      viewDirection.lerp(this.detailDirection.set(0,0,1),face).normalize();
      framing.span=THREE.MathUtils.lerp(framing.span,spindle.span,follow);
      distance=1/THREE.MathUtils.lerp(1/distance,1/spindle.distance,face);
    }
    const cameraPosition = this.eyePoint.copy(cameraAim)
      .addScaledVector(viewDirection, distance);
    if (!cinematic && this.motion.pointerParallax && !this.uiOnlyParallax && !profile && !spindle) {
      cameraPosition.x += this.pointer.x * 0.12;
      cameraPosition.y -= this.pointer.y * 0.12;
    }
    const cameraTransition =
      this.targetDetail || this.detail > 0.01 || Boolean(launchCurves)
        ? this.motion.detailTransition
        : this.motion.selectionTransition;
    const cameraBlend = cinematic || this.snapCamera || trackingFile || spindle
      ? 1
      : cameraTransition
        ? 1 - Math.exp(-dt * (launchCurves ? 6.4 : 5))
        : 1;
    this.snapCamera = false;
    const previousSpan=2*this.camera.position.distanceTo(this.cameraAim)*Math.tan(THREE.MathUtils.degToRad(this.camera.fov*.5));
    const prevCamX = this.camera.position.x,
      prevCamY = this.camera.position.y,
      prevCamZ = this.camera.position.z;
    this.camera.position.lerp(cameraPosition, cameraBlend);
    this.cameraAim.lerp(cameraAim, cameraBlend);
    this.camera.lookAt(this.cameraAim);
    if(spindle?.bank)this.camera.rotateZ(-spindle.bank);
    const cameraMoving =
      (this.camera.position.x - prevCamX) ** 2 +
        (this.camera.position.y - prevCamY) ** 2 +
        (this.camera.position.z - prevCamZ) ** 2 >
        1e-6 ||
      Math.abs(this.columnCamera.velocity) > 0.02 ||
      Math.abs(this.rail.velocity) > 0.02;
    const liftMoving =
      Math.abs(this.lift.velocity) > 0.02 || this.outgoing.length > 0;
    const activeSpan = framing.span * (1 - .095 * (launchCurves?.zoom??0));
    this.camera.fov = THREE.MathUtils.lerp(
      this.camera.fov,
      THREE.MathUtils.radToDeg(
        2 *
          Math.atan(
            (cinematic
              ? openingSpan(THREE.MathUtils.lerp(span, 5.9, detail))
              : activeSpan) /
              (2 * distance),
          ),
      ),
      cameraBlend,
    );
    const fog = this.scene.fog as THREE.Fog;
    // The camera position is damped after its target distance changes. Anchor
    // fog to the rendered camera, or entry puts the array behind the far plane
    // until the camera catches up (a brief white wash that exit never showed).
    const renderedDistance = this.camera.position.distanceTo(this.cameraAim);
    // Match the span to the moving eye, not its future location: damping a
    // long dolly and its focal length separately makes the plate pulsate.
    if(profile && renderedDistance>0){
      const visibleSpan=THREE.MathUtils.lerp(previousSpan,activeSpan,cameraBlend);
      this.camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(visibleSpan/(2*renderedDistance)));
    }
    const fogTheme = this.themeAmount;
    // The surrounding files remain on the illuminated shelf while
    // the extracted case changes from frosted to clear.
    // The camera sees the tops of both adjacent columns during extraction.
    const rackShoulder=trackingFile ? detail*(1-pose.turn) : 0;
    // Keep the shelf below the exposed reel during the playback close-up.
    const rackDrop=3*panel+1.75*(launchCurves?.zoom??0)+(spindle?.rackDrop??0);
    const rackView=trackingFile?detail*(.18+.82*panel):this.detail;
    const shelfHaze=this.pv ? (1-fogTheme)*(1-detail) : 0;
    const inspectionHaze=trackingFile ? detail*(1-panel)*(1-fogTheme) : 0;
    // Once the camera dips below the shelf horizon, the fogged floor
    // must meet the background without leaving a dark horizontal seam.
    if(shelfHaze)fog.color.lerp(this.shelfFog,shelfHaze*.68);
    if(panel>0 || spindle)fog.color.lerp(this.scene.background as THREE.Color,Math.max(panel,spindle?.rise??0));
    fog.near =
      renderedDistance + THREE.MathUtils.lerp(2 - 3 * fogTheme, -.4, detail)-.23*shelfHaze+.55*inspectionHaze;
    fog.far =
      renderedDistance + THREE.MathUtils.lerp(13.2 - 2.4 * fogTheme, 6.9, detail)-3.47*shelfHaze+(8.5-6.3*pose.turn)*inspectionHaze;

    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const strip=(trackingFile?pose.strip:panel)*(spindle?.paper??1);
    const themeActive = this.theme.active(this.themeClock);
    const themeRippleActive = themeActive && !cinematic && !this.reduced;
    const stripSweep = themeActive ? this.theme.progress(this.themeClock) : 1;
    this.sectionStrip.update(this.camera,strip,this.darkMode?1:0,this.reduced ? 0 : Math.min(elapsed,.15),this.theme.startBackground,stripSweep);
    // Build and compact the instance set only after the actual damped camera
    // is final for this frame. Picking uses the same packed index-to-cell map.
    const fixed = (Boolean(cinematic) || !this.looping) && !responsiveOpening;
    this.cells = fixed
      ? this.fixedCells
      : this.visibility.update(
          this.camera,
          fog.far,
          trackX,
          entryZ + this.rail.value,
          this.extraCoverage,
        );
    // At most two returning cards. Compare their coordinates directly without
    // constructing a string key for every visible instance on every frame.
    const returningA = this.outgoing[0]?.cell, returningB = this.outgoing[1]?.cell;
    const hasPresentationDrop = this.presence < 0.9999;
    this.drawnCells.length = 0;
    if (this.relayActive) this.relayPoints.clear();
    this.drawCoverage.update(this.camera);
    this.shadowCoverage?.begin();
    this.matrixUpdates ??= new InstanceUpdates(
      this.instances[0].instanceMatrix,
    );
    if (this.themeAttribute)
      this.themeUpdates ??= new InstanceUpdates(this.themeAttribute);
    this.films?.begin(this.cells.length);
    // Unfolded cases have a separate interior. Keep their optical layer in
    // the case for decryption, and transfer it back as it crosses the shelf.
    const onShelf=(file:THREE.Group)=>detail<.32 && Math.abs(file.rotation.y)<.001;
    this.films?.setStacked(this.model,onShelf(this.model),detail>.8);
    for(const o of this.outgoing)this.films?.setStacked(o.group,onShelf(o.group),detail>.8);
    for (const cell of this.cells) {
      const { row, lane } = cell;
      const file=lane===selectedLane && row===selectedRow ? this.model :
        returningA && sameCell(cell,returningA) ? this.outgoing[0].group :
        returningB && sameCell(cell,returningB) ? this.outgoing[1].group : null;
      if(file){
        if(this.films && onShelf(file)){
          file.updateMatrix();
          this.films.add(file.matrix,this.theme.sample(cell,this.themeClock));
        }
        continue;
      }
      const x = (lane - 2) * COLUMN_SPACING - trackX;
      const sx = hasRhythm ? screenX(row, lane) : 0;
      const waveRipple = themeRippleActive
        ? this.theme.ripple(cell, this.themeClock) * (1 - detail)
        : 0;
      const y =
        -4.6 +
        field(row, lane, sx) +
        (hasHover ? hoverLift(cell) : 0) -
        (hasPresentationDrop ? this.presentationDrop(cell) : 0) - rackDrop +
        0.36 * waveRipple +
        (lane<selectedLane ? .27 : lane>selectedLane ? .84 : 0)*rackShoulder;
      const z = (row - 15.5) * ROW_SPACING + entryZ + this.rail.value;
      if (!fixed && !this.visibility.intersects(x, y, z)) continue;
      const slope = field(row + 0.5, lane, sx) - field(row - 0.5, lane, sx);
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(
        slope * 0.024 * (1 - detail) +
          tiltX +
          0.045 * waveRipple * (this.darkMode ? 1 : -1),
        0,
        tiltZ,
      );
      this.dummy.scale.set(1,1,SHEET_DEPTH_SCALE);
      this.dummy.updateMatrix();
      if (this.relayActive)
        this.relayPoints.set(cellKey(cell), {
          cell: { ...cell },
          point: new THREE.Vector3(0, 3.5, 0).applyMatrix4(this.dummy.matrix),
        });
      this.shadowCoverage?.add(this.dummy.matrix);
      if (!this.drawCoverage.contains(x, y, z)) continue;
      const i = this.drawnCells.length;
      this.ensureInstanceCapacity(i + 1);
      this.drawnCells.push(cell);
      const tint=this.theme.sample(cell,this.themeClock);
      this.films?.add(this.dummy.matrix,tint);
      this.themeUpdates?.scalar(i,tint);
      this.matrixUpdates!.set(i * 16, this.dummy.matrix.elements);
    }
    const countChanged = this.instances[0].count !== this.drawnCells.length;
    const visibleMatricesChanged = this.matrixUpdates!.commit();
    const shadowMatricesChanged = this.shadowCoverage?.commit() ?? false;
    const filmChanged=this.films?.commit();
    const matricesChanged = visibleMatricesChanged || shadowMatricesChanged;
    for (const inst of this.instances) {
      inst.count = this.drawnCells.length;
    }
    // Defer bounding sphere rebuild lazily until pickCell() actually runs on pointer interaction.
    if (matricesChanged || countChanged) this.boundsDirty = true;
    this.themeUpdates?.commit();
    this.resin.update(this.light,this.model.position,this.instances[0],this.outgoing,
      aperture*(1-.18*this.glideMix)*(1-.74*fogTheme),spindle ? Math.max(this.detail,spindle.clear) : detail,rackView,source,
      trackingFile ? pose.turn : detail);
    this.spines ??= new SpineAtlas(this.scene, this.spineInk);
    // Keep spine tile indices locked to the frustum-compacted instanceMatrix even
    // during launch zoom, while deferring texture uploads cleanly.
    const strictDeferUpload = Boolean(this.launch);
    const deferAtlasUpload = activeGlide || cameraMoving || liftMoving || Boolean(this.entranceWave);
    const outgoingProtected = this.outgoingProtected;
    outgoingProtected.length = 0;
    for (const returning of this.outgoing) {
      const id = this.catalog.records[fileAtCell(returning.cell, this.catalog)]?.track?.id;
      if (id) outgoingProtected.push(id);
    }
    this.spines.update(
      this.drawnCells,
      this.instances[0],
      this.catalog,
      this.selectedCell,
      matricesChanged || countChanged,
      this.renderer,
      deferAtlasUpload,
      outgoingProtected,
      strictDeferUpload,
    );
    let neighborTop = -Infinity;
    const lane = selectedLane,
      row = selectedRow;
    for (let r = row - 5; r <= row + 5; r++) {
      if (r !== row)
        neighborTop = Math.max(neighborTop, -4.6 + field(r, lane) + 3.76);
    }
    for (const o of this.outgoing) {
      if (o.cell.lane === lane && Math.abs(o.cell.row - row) <= 5) {
        neighborTop = Math.max(neighborTop, o.group.position.y + 3.76);
      }
    }
    this.clearance = this.model.position.y - neighborTop;
    this.canInspect =
      !cinematic &&
      Boolean(this.targetDetail) &&
      !this.launch && detail > 0.9 && (!trackingFile || pose.dock>.98) &&
      this.pulseGain < 0.01 &&
      this.clearance > 0.3;
    this.container.dataset.inspection =
      this.returnY !== null
        ? "aligning"
        : this.canInspect
          ? "ready"
          : this.targetDetail
            ? "lifting"
            : "preview";
    const focalPoint = this.detailPoint.copy(this.model.position);
    focalPoint.y += 2;
    focalPoint.applyMatrix4(this.camera.matrixWorldInverse);
    const bokehUniforms = this.bokeh.uniforms as Record<
      string,
      { value: number }
    >;
    const softField=shelfHaze*(1-this.printLevel)*(1-detail);
    bokehUniforms.archiveField.value=softField;
    bokehUniforms.focus.value = -focalPoint.z-.24*softField;
    const filament=(this.bokeh.uniforms as Record<string,{value:THREE.Vector4}>).filament.value;
    const gate=this.detailPoint.copy(source);
    gate.x-=2.19;
    gate.y+=2.13+.29*rackShoulder;
    gate.project(this.camera);
    filament.set(.5+.5*gate.x,.5+.5*gate.y,this.resin.slot.w,shelfHaze+inspectionHaze*(1-pose.turn));
    bokehUniforms.aperture.value =
      (THREE.MathUtils.lerp(0.00018, 0.00052, detail) *
        this.quality.depthOfField * (1-.98*panel) * (1 + (this.pv ? .42*(1-this.printLevel)*(1-detail) : 0))) /
      100;
    this.renderer.info.reset();
    if (!cue || cue.opacity===0)this.film?.release();
    // Keep all simulation and picking current. Reuse the composited canvas only
    // when its actual inputs are identical, including late textures and materials.
    const state = this.renderState;
    this.scene.updateMatrixWorld();
    // A changed instance buffer already proves the image changed. Avoid a
    // material/matrix snapshot on those busy frames; capture when it settles.
    if (
      matricesChanged || filmChanged || themeActive ||
      (this.sectionStrip.strip.visible && !this.reduced) ||
      cinematic ||
      mechActive ||
      Boolean(this.launch) ||
      this.partsExploded ||
      Boolean(this.spines?.hasPendingTexture)
    ) {
      state.invalidate();
    } else {
      state.begin();
      if (this.spines) state.add(this.spines.stateVersion);
      state.add(this.resin.texture.version,this.resin.rack.value);
      const {slot,key,keyColor}=this.resin;
      state.floats(filament.x,filament.y,filament.z,filament.w,softField);
      state.floats(slot.x,slot.y,slot.z,slot.w,key.x,key.y,key.z,key.w,keyColor.r,keyColor.g,keyColor.b);
      state.block(this.camera.projectionMatrix.elements);
      state.block(this.camera.matrixWorldInverse.elements);
      state.floats(
        this.camera.position.x, this.camera.position.y, this.camera.position.z,
        fog.near,
        fog.far,
        fog.color.r, fog.color.g, fog.color.b,
        this.themeAmount,
        this.subduedIndex.value,
        this.printLevel, art.value,
        bokehUniforms.focus.value,
        bokehUniforms.aperture.value,
      );
      this.scene.traverse((object) => {
        state.add(object.id, Number(object.visible));
        if (!(object instanceof THREE.Mesh)) return;
        object.modelViewMatrix.multiplyMatrices(
          this.camera.matrixWorldInverse,
          object.matrixWorld,
        );
        object.normalMatrix.getNormalMatrix(object.modelViewMatrix);
        state.block(object.modelViewMatrix.elements);
        state.block(object.normalMatrix.elements);
        state.block(object.matrixWorld.elements);
        const mat = object.material as THREE.MeshPhysicalMaterial;
        // Three increments material.version for its own double-sided transmission
        // passes. Track application-controlled inputs, not that render-side counter.
        state.add(
          object.geometry.id,
          mat.uuid,
          mat.map?.uuid,
          mat.map?.version ?? 0,
        );
        state.floats(
          mat.opacity,
          mat.roughness,
          mat.metalness,
          mat.transmission,
          mat.thickness,
          mat.attenuationDistance,
          mat.clearcoat,
          mat.clearcoatRoughness,
          // The section strip uses ShaderMaterial, which has no color field.
          mat.color?.r ?? 0,
          mat.color?.g ?? 0,
          mat.color?.b ?? 0,
          mat.attenuationColor?.r ?? 0,
          mat.attenuationColor?.g ?? 0,
          mat.attenuationColor?.b ?? 0,
        );
        for (const name of [
          "appearance",
          "glassClarity",
          "themeAmount",
          "subduedIndex",
        ])
          state.floats(object.userData[name]?.value ?? 0);
        if (object instanceof THREE.InstancedMesh)
          state.add(
            object.count,
            object.instanceMatrix.version,
            this.themeAttribute?.version ?? 0,
          );
      });
      if (!state.end()) {
        this.reusedFrames++;
        return;
      }
    }
    this.renderedFrames++;
    // Maintain consistent full configured quality (AO, soft DOF, transmission, continuous shadows)
    // throughout entrance waves and transitions so there is never a visible quality pop.
    this.ao.setStrength(this.pv ? THREE.MathUtils.lerp(.34-.04*this.themeAmount,.06,ease(detail)) : .42);
    const wantAO = this.quality.aoSamples > 0;
    if (this.ao.enabled !== wantAO) this.ao.enabled = wantAO;
    const wantBokeh = this.quality.depthOfField > 0;
    if (this.bokeh.enabled !== wantBokeh) this.bokeh.enabled = wantBokeh;
    if (this.renderer.transmissionResolutionScale !== this.quality.transmission) {
      this.renderer.transmissionResolutionScale = this.quality.transmission;
    }
    const shadow = this.shadowState;
    shadow.begin();
    shadow.add(
      this.light.shadow.mapSize.x,
      Number(this.renderer.shadowMap.enabled),
    );
    shadow.block(this.light.matrixWorld.elements);
    shadow.block(this.light.target.matrixWorld.elements);
    this.scene.traverseVisible((object) => {
      if (!(object instanceof THREE.Mesh) || !object.castShadow) return;
      shadow.add(object.id, object.geometry.id);
      shadow.block(object.matrixWorld.elements);
      if (object instanceof THREE.InstancedMesh)
        shadow.add(object.count, object.instanceMatrix.version);
    });
    const shadowDirty = shadow.end() || this.light.shadow.needsUpdate;
    if (
      activeGlide &&
      !this.targetDetail &&
      !launchCurves &&
      !cinematic &&
      this.light.shadow.mapSize.x >= 2048 &&
      !this.light.shadow.needsUpdate
    ) {
      this.glideShadowTick = !this.glideShadowTick;
      if (shadowDirty && !this.glideShadowTick) {
        this.shadowSkippedDuringGlide = true;
        this.renderer.shadowMap.needsUpdate = false;
      } else {
        this.shadowSkippedDuringGlide = false;
        this.renderer.shadowMap.needsUpdate = shadowDirty;
      }
    } else {
      this.glideShadowTick = false;
      this.renderer.shadowMap.needsUpdate =
        shadowDirty || this.shadowSkippedDuringGlide;
      this.shadowSkippedDuringGlide = false;
    }
    if(!cue || cue.opacity<1 || !this.mechanism){
      if (this.superPerformance) this.renderer.render(this.scene, this.camera);
      else {
        // Bokeh/AA toggle the parity of swaps. Always start geometry on
        // the multisampled target, including the frame after a preset change.
        this.composer.readBuffer = this.composer.renderTarget2;
        this.composer.writeBuffer = this.composer.renderTarget1;
        this.composer.render();
      }
    }
    if(cue && cue.opacity>0 && this.mechanism){
      this.film??=new FilmShot(this.renderer);
      const actualSpan=2*renderedDistance*Math.tan(THREE.MathUtils.degToRad(this.camera.fov*.5));
      this.film.draw(this.renderer,this.scene,this.mechanism,cue,actualSpan,this.themeAmount,this.camera,this.cameraAim);
    }
    if (this.returnChecks) this.checkReturnFrame();
  }
  projectCard(x: number, y: number) {
    this.model.updateMatrixWorld(true);
    const p = this.model
      .localToWorld(new THREE.Vector3(x, y, 0.255))
      .project(this.camera);
    return [
      ((p.x + 1) * this.container.clientWidth) / 2,
      ((1 - p.y) * this.container.clientHeight) / 2,
    ];
  }
  get decryptionFrame() {
    return this.decryption.frame;
  }
  // A study already shows the exposed mechanism. Join the extraction at
  // the face-on pose, before the glass and section index move into place.
  resumeProfile() {
    if(!this.targetDetail || !profileFrame(this.container.clientWidth,this.container.clientHeight).enabled)return;
    this.sectionTime=2.41;
    this.profile=true;
    this.shotSkipped=false;
    this.filingPath=false;
    this.returnY=null;
    this.invalidate();
  }
  finishDecryption() {
    this.decryption.finish();
    // Accelerate the same shot without teleporting the glass.
    this.shotSkipped = true;
    this.studyPause = 1;
    this.invalidate();
  }
  get detailVisibility() {
    return ease((this.detail - 0.25) / 0.55) * (this.pv ? ease((this.studyReadout-.45)/.55) : 1);
  }
  getStats() {
    this.model.updateMatrixWorld(true);
    const project = (x: number, y: number, z: number) => {
      const p = this.model
        .localToWorld(new THREE.Vector3(x, y, z))
        .project(this.camera);
      return [
        Math.round(((p.x + 1) * this.container.clientWidth) / 2),
        Math.round(((1 - p.y) * this.container.clientHeight) / 2),
      ];
    };
    return {
      decryption: {
        ...this.decryption.frame,
        clarity: this.decryption.clarity,
        modelClarity: this.modelClarity(),
      },
      topLeft: project(-2.5, 3.7, 0),
      topRight: project(2.5, 3.7, 0),
      labelTopLeft: project(-1.855, 3.27, 0.255),
      labelBottomLeft: project(-1.855, 2.81, 0.255),
      modelPosition: this.model.position
        .toArray()
        .map((v) => Math.round(v * 10000) / 10000),
      cameraPosition: this.camera.position
        .toArray()
        .map((v) => Math.round(v * 10000) / 10000),
      fieldOfView: this.camera.fov,
      loaded: this.loaded,
      drawCalls: this.renderer.info.render.calls,
      renderedFrames: this.renderedFrames,
      reusedFrames: this.reusedFrames,
      superPerformance: this.superPerformance,
      presentation: this.presence,
      triangles: this.renderer.info.render.triangles,
      archiveCount: this.drawnCells.length,
      archiveCandidates: this.cells.length,
      archiveCulled: this.cells.length - this.drawnCells.length,
      archiveCapacity: this.instanceCapacity,
      archiveCoverage: this.extraCoverage ? "extra" : "standard",
      returningFiles: this.outgoing.length,
      selectionPhase: this.pendingPulse
        ? "lifting"
        : this.pulses.length
          ? "wave"
          : "settled",
      pendingPulse: this.pendingPulse ? { ...this.pendingPulse } : null,
      pulses: this.pulses.map((pulse) => ({ ...pulse })),
      referenceTime: Math.round((this.scanTime + 5) * 100) / 100,
      selectedSlot: this.selectedSlot,
      selectedLane: this.catalog.fileLocation(this.selectedSlot).lane,
      selectedCell: { ...this.selectedCell },
      hoverCell: this.hoverCell ? { ...this.hoverCell } : null,
      hoverLifts: Object.fromEntries(this.hoverLifts),
      dragTrack: this.dragTrack ? { ...this.dragTrack } : null,
      archiveMomentum: this.archiveMomentum
        ? {
            phase: this.archiveMomentum.motion.phase,
            value: this.archiveMomentum.motion.value,
            velocity: this.archiveMomentum.motion.velocity,
          }
        : null,
      holdingArchive: this.holdingArchive,
      dragProjection: this.dragProjection(),
      dragMapping: this.archiveDrag.active ? "free" : null,
      coordinateOrigin: { ...this.coordinateOrigin },
      poolBounds: {
        minLane: Math.min(...this.cells.map((c) => c.lane)),
        maxLane: Math.max(...this.cells.map((c) => c.lane)),
        minRow: Math.min(...this.cells.map((c) => c.row)),
        maxRow: Math.max(...this.cells.map((c) => c.row)),
      },
      laneFocus: this.laneFocus.value,
      columnCamera: this.columnCamera.value,
      rotation: this.rotation,
      clearance: this.clearance,
      canInspect: this.canInspect,
      returnPhase: this.returnY !== null ? "aligning" : "lowering",
      extraction: Math.round(this.lift.value * 1000) / 1000,
      appearance: Math.round(ease(this.lift.value / (this.pv ? SHELF_LIFT : .4)) * 1000) / 1000,
      cameraDetail: Math.round(this.detail * 1000) / 1000,
      idleGain: this.idleGain,
      flatten: this.flatMix,
      spectrumActivity: this.playfield.bands.activity,
      selectedIndexDim: this.model.children.find(
        (child) => child.userData.surface === "Index_Inlay",
      )?.userData.subduedIndex?.value,
      returningIndexDims: this.outgoing.map((o) => ({
        cell: o.cell,
        dim: o.group.children.find(
          (child) => child.userData.surface === "Index_Inlay",
        )?.userData.subduedIndex?.value,
      })),
      cameraDistance: this.camera.position.distanceTo(this.cameraAim),
      cameraNear: this.camera.near,
      cameraFar: this.camera.far,
      fogNear: (this.scene.fog as THREE.Fog).near,
      fogFar: (this.scene.fog as THREE.Fog).far,
      returningAppearance: this.outgoing.map((o) => ({
        slot: o.slot,
        clarity: o.group.children.find(
          (child) => child.userData.surface === "Frosted_Polymer",
        )?.userData.glassClarity?.value,
        cell: { ...o.cell },
        lift: o.lift.value,
        quality: ease(o.lift.value / (this.pv ? SHELF_LIFT : .4)),
        rotation: o.group.rotation.y,
        worldY: o.group.position.y,
        phase: o.returnY !== null ? "aligning" : "lowering",
      })),
      rail: Math.round(this.rail.value * 1000) / 1000,
    };
  }
}

