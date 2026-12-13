import * as THREE from 'three'
import {fileAtCell, sameCell, selectionCell, type ArchiveCell} from './archive-loop'
import type {ArchiveCatalog} from './data'

// The text and front inlays share one 3952 x 2048 texture and one instanced draw.
// Both grids hold 512 tracks (covering typical 300-500 track queues with zero eviction).
// Keeps the original 416x32 title and 48x48 cover pixels per model unit intact.
const COLS = 8
const ROWS = 64
export const ATLAS_SLOTS = COLS * ROWS
const SLOTS = ATLAS_SLOTS
const TILE_W = 416
const TILE_H = 32
const ART_COLS = 13
const ART_SIZE = 48
const ART_PAD = 2
const ART_X = COLS * TILE_W
const ATLAS_W = ART_X + ART_COLS * ART_SIZE
const ATLAS_H = ROWS * TILE_H
export const FALLBACK_W = TILE_W + ART_SIZE
export const FALLBACK_H = ART_SIZE
// Both GLBs have a 0.250 x 0.224 index at (-2.159, 3.58805), flush at z = .206.
export const INLAY_SIZE = 0.274
export const INLAY_POS: [number, number, number] = [-2.159, 3.7 - INLAY_SIZE / 2, 0.212]
// Right edge of the former strip, shared by the array, extracted file and viewer.
export const COVER_SIZE = 1.02
export const COVER_POSITION: [number, number, number] = [2.28 - COVER_SIZE / 2, 2.68, 0.258]

// "Cover fill" face style: the frosted front (x -2.5..2.5, y 0..3.7, face z 0.206
// on Frosted_Polymer) is covered edge-to-edge by the song's square artwork,
// center-cropped to the face aspect. The small inlay and top spine stay on top.
export type FaceStyle = 'glass' | 'cover'
export const FACE_FILL_RECT = { left: -2.46, right: 2.46, bottom: 0.04, top: 3.66, z: 0.2085 }
export const FACE_FILL_ASPECT = (FACE_FILL_RECT.right - FACE_FILL_RECT.left) / (FACE_FILL_RECT.top - FACE_FILL_RECT.bottom)
// High-resolution cover atlas for the fill: 384 slots of 128px center-cropped squares.
export const COVER_TILE = 128
export const COVER_COLS = 24
export const COVER_ROWS = 16
export const COVER_SLOTS = COVER_COLS * COVER_ROWS
export const COVER_ATLAS_W = COVER_COLS * COVER_TILE
export const COVER_ATLAS_H = COVER_ROWS * COVER_TILE
// Hero (selected) fill uses its own small texture instead of the shared atlas.
export const FACE_FILL_CANVAS_W = 512
export const FACE_FILL_CANVAS_H = Math.round(FACE_FILL_CANVAS_W / FACE_FILL_ASPECT)
const MAX_CONCURRENT = 8
const UPLOAD_INTERVAL_MS = 320
const GLIDE_VISIBLE_UPLOAD_MS = 220

// Module-level persistent square artwork cache survives Folia unmounting/remounting the home tab
// (e.g. returning from fullscreen lyrics), so covers appear immediately without re-downloading.
const PERSISTENT_COVER_CAP = 640
const persistentCovers = new Map<string, HTMLCanvasElement>()

export function getPersistentCover(url?: string): HTMLCanvasElement | undefined {
  return url ? persistentCovers.get(url) : undefined
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.arcTo(x + w, y, x + w, y + h, rad)
  ctx.arcTo(x + w, y + h, x, y + h, rad)
  ctx.arcTo(x, y + h, x, y, rad)
  ctx.arcTo(x, y, x + w, y, rad)
  ctx.closePath()
}

function drawSquareCoverCrop(ctx: CanvasRenderingContext2D, img: HTMLImageElement, dx: number, dy: number, size: number) {
  const sw = img.naturalWidth || img.width
  const sh = img.naturalHeight || img.height
  if (!sw || !sh) return
  const side = Math.min(sw, sh)
  const sx = (sw - side) / 2
  const sy = (sh - side) / 2
  ctx.drawImage(img, sx, sy, side, side, dx, dy, size, size)
}

/** Crop once at decode time. The empty state is the actual grey GLB insert. */
export function composeArtworkInlay(img: HTMLImageElement) {
  const c = document.createElement('canvas')
  const size = ART_SIZE - 2 * ART_PAD
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.save()
  roundRectPath(ctx, 0, 0, size, size, 3)
  ctx.clip()
  drawSquareCoverCrop(ctx, img, 0, 0, size)
  const sheen = ctx.createLinearGradient(0, 0, 0, size)
  sheen.addColorStop(0, 'rgba(255,255,255,0.13)')
  sheen.addColorStop(0.35, 'rgba(255,255,255,0)')
  sheen.addColorStop(1, 'rgba(0,0,0,0.09)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, size, size)
  ctx.restore()
  roundRectPath(ctx, 0.5, 0.5, size - 1, size - 1, 3)
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'
  ctx.stroke()
  return c
}

function drawInlay(ctx: CanvasRenderingContext2D, slot: number, image?: CoverSource) {
  const x = slot < 0 ? TILE_W : ART_X + (slot % ART_COLS) * ART_SIZE
  const y = slot < 0 ? 0 : Math.floor(slot / ART_COLS) * ART_SIZE
  ctx.clearRect(x, y, ART_SIZE, ART_SIZE)
  if (!image) return
  const thumb = 'naturalWidth' in image ? composeArtworkInlay(image) : image
  ctx.drawImage(thumb, x + ART_PAD, y + ART_PAD)
}

function cacheThumb(url: string, img: HTMLImageElement): HTMLCanvasElement {
  const existing = persistentCovers.get(url)
  if (existing) return existing
  const thumb = composeArtworkInlay(img)
  if (persistentCovers.size >= PERSISTENT_COVER_CAP) {
    const oldest = persistentCovers.keys().next().value
    if (oldest) persistentCovers.delete(oldest)
  }
  persistentCovers.set(url, thumb)
  return thumb
}

// Persistent 128px center-cropped squares for the cover-fill atlas. Survives
// remounts like persistentCovers so fills reappear without re-downloading.
const PERSISTENT_FILL_CAP = COVER_SLOTS
const persistentFills = new Map<string, HTMLCanvasElement>()

export function composeCoverFill(img: HTMLImageElement) {
  const c = document.createElement('canvas')
  c.width = c.height = COVER_TILE
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  drawSquareCoverCrop(ctx, img, 0, 0, COVER_TILE)
  return c
}

function cacheFillThumb(url: string, img: HTMLImageElement): HTMLCanvasElement {
  const existing = persistentFills.get(url)
  if (existing) return existing
  const thumb = composeCoverFill(img)
  if (persistentFills.size >= PERSISTENT_FILL_CAP) {
    const oldest = persistentFills.keys().next().value
    if (oldest) persistentFills.delete(oldest)
  }
  persistentFills.set(url, thumb)
  return thumb
}

export function getPersistentFill(url?: string): HTMLCanvasElement | undefined {
  return url ? persistentFills.get(url) : undefined
}

type CoverSource = HTMLImageElement | HTMLCanvasElement

// slot 仅寻址 spine 图集（顶边文字 + 小嵌件）；fillSlot 独立寻址封面填充图集，两套槽位编号互不复用，避免串图。
type SpineTile = {
  slot: number
  title: string
  url: string
  textDrawn: boolean
  coverDrawn: boolean
  coverPending: boolean
  coverFailed: boolean
  uploaded: boolean
  coverUploaded: boolean
  coverThumb?: HTMLCanvasElement
  loadingImg?: HTMLImageElement
  // 封面填充图集状态（独立槽位，与上方 slot 无关）
  fillSlot: number
  fillDrawn: boolean
  fillUploaded: boolean
  fillThumb?: HTMLCanvasElement
}

export type SpineAtlasSlot = {
  texture: THREE.CanvasTexture
  slot: number
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (!text || maxWidth <= 0) return ''
  if (ctx.measureText(text).width <= maxWidth) return text
  let lo = 1
  let hi = text.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return text.slice(0, lo) + '…'
}

export function drawTopSpineCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { id: string; title: string; dark: boolean; lyric?: string },
) {
  const scale = h / TILE_H
  ctx.clearRect(x, y, w, h)
  const midY = y + h * 0.52
  const leftPad = x + 12 * scale
  const num = Number(opts.id)
  const indexTag = Number.isFinite(num) ? String(num + 1).padStart(3, '0') : '001'
  ctx.font = `500 ${Math.round(h * 0.36)}px "JetBrains Mono","Consolas",monospace`
  ctx.textBaseline = 'middle'
  ctx.fillStyle = opts.dark ? 'rgba(242,163,94,0.72)' : 'rgba(182,92,32,0.74)'
  ctx.fillText(indexTag, leftPad, midY)

  const sepX = leftPad + Math.max(24 * scale, ctx.measureText(indexTag).width) + 8 * scale
  ctx.fillStyle = opts.dark ? 'rgba(238,235,226,0.22)' : 'rgba(34,38,32,0.18)'
  ctx.fillRect(sepX, y + Math.round(h * 0.32), scale, Math.round(h * 0.36))
  const titleX = sepX + 10 * scale
  let right = x + w - 10 * scale
  const font = '"MiSans","PingFang SC","Noto Sans SC","Microsoft YaHei UI",sans-serif'
  if (opts.lyric) {
    // Leave room for the title. Short lines stay right aligned, long lines shrink before truncation.
    const available = Math.min(w * 0.58, right - titleX - 94 * scale)
    let size = Math.round(h * 0.62)
    ctx.font = `600 ${size}px ${font}`
    const width = ctx.measureText(opts.lyric).width
    if (width > available) {
      size = Math.max(Math.round(h * 0.47), Math.floor(size * available / width))
      ctx.font = `600 ${size}px ${font}`
    }
    const line = fitText(ctx, opts.lyric, available)
    const start = right - ctx.measureText(line).width
    ctx.fillStyle = opts.dark ? '#ffe0b5' : '#512e18'
    ctx.fillText(line, start, midY)
    ctx.fillStyle = opts.dark ? '#f2a35e' : '#bd5d1d'
    for (const [i, height] of [6, 13, 9].entries()) {
      ctx.fillRect(start - (15 - 3 * i) * scale, y + (h - height * scale) / 2, 1.6 * scale, height * scale)
    }
    right = start - 23 * scale
  }
  ctx.font = `450 ${Math.round(h * 0.52)}px ${font}`
  ctx.fillStyle = opts.dark ? 'rgba(238,234,224,0.88)' : 'rgba(42,46,40,0.82)'
  ctx.fillText(fitText(ctx, opts.title || '无标题', right - titleX), titleX, midY)
}

export function drawFallback(ctx: CanvasRenderingContext2D, id: string, title: string, dark: boolean, img?: CoverSource) {
  drawTopSpineCanvas(ctx, 0, 0, TILE_W, TILE_H, {id, title, dark})
  drawInlay(ctx, -1, img)
}

// The square's upper rim remains visible between rows. Reuse the inlay's
// atlas slot for it, even on a returning copy, without an extra draw call.
// tile.x is an atlas slot, -1 hides an unpublished slot, -2 selects the small fallback.
// tile.y is Folia's queue index, or -1 on distant loop copies of the playing card.
/** 构建脊面几何：0 顶边、1 小嵌件、2 方形封面，withFill 时再加 quadKind=3 的整面填充 quad。 */
export function createSpineGeometry(tiles?: THREE.InstancedBufferAttribute, withFill = false, fillTiles?: THREE.InstancedBufferAttribute) {
  const geo = new THREE.BufferGeometry()
  const [x, y, z] = INLAY_POS, r = INLAY_SIZE / 2
  const [cx, cy, cz] = COVER_POSITION, half = COVER_SIZE / 2
  const left = -2.22, right = 2.02
  const positions: number[] = [
    left,3.722,-0.109, right,3.722,-0.109, left,3.722,0.189, right,3.722,0.189,
    x-r,y+r,z, x+r,y+r,z, x-r,y-r,z, x+r,y-r,z,
    cx-half,cy+half,cz, cx+half,cy+half,cz, cx-half,cy-half,cz, cx+half,cy-half,cz,
  ]
  const normals: number[] = [
    0,1,0, 0,1,0, 0,1,0, 0,1,0, 0,0,1, 0,0,1, 0,0,1, 0,0,1,
    0,0,1, 0,0,1, 0,0,1, 0,0,1,
  ]
  const index = [0,2,1, 2,3,1, 4,6,5, 6,7,5, 8,10,9, 10,11,9]
  if (withFill) {
    const f = FACE_FILL_RECT
    positions.push(
      f.left,f.top,f.z, f.right,f.top,f.z, f.left,f.bottom,f.z, f.right,f.bottom,f.z,
    )
    normals.push(0,0,1, 0,0,1, 0,0,1, 0,0,1)
    index.push(12,14,13, 14,15,13)
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  // 每顶点 quadKind 标识所属面（0 顶边 / 1 小嵌件 / 2 方形封面 / 3 整面填充），着色器据此分发采样。
  const quad = [0,1, 1,1, 0,0, 1,0]
  const uvs = [...quad, ...quad, ...quad]
  const kinds: number[] = []
  for (let q = 0; q < 3; q++) kinds.push(q,q,q,q)
  if (withFill) { uvs.push(...quad); kinds.push(3,3,3,3) }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('quadKind', new THREE.Float32BufferAttribute(kinds, 1))
  geo.setIndex(index)
  geo.setAttribute('tile', tiles ?? new THREE.BufferAttribute(new Float32Array(withFill ? 32 : 24).fill(-1), 2))
  if (withFill) geo.setAttribute('fillSlot', fillTiles ?? new THREE.BufferAttribute(new Float32Array(32).fill(-1), 1))
  return geo
}

/** 英雄卡（选中卡）专用：覆盖整个磨砂正面的单 quad 填充几何，quadKind 恒为 3。 */
export function createFaceFillGeometry() {
  const geo = new THREE.BufferGeometry()
  const f = FACE_FILL_RECT
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    f.left,f.top,f.z, f.right,f.top,f.z, f.left,f.bottom,f.z, f.right,f.bottom,f.z,
  ], 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0,0,1, 0,0,1, 0,0,1, 0,0,1], 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0,1, 1,1, 0,0, 1,0], 2))
  geo.setAttribute('quadKind', new THREE.Float32BufferAttribute([3,3,3,3], 1))
  geo.setIndex([0,2,1, 2,3,1])
  return geo
}

export function setSpineSlot(geo: THREE.BufferGeometry, id: string, slot = -2) {
  const attr = geo.getAttribute('tile') as THREE.BufferAttribute
  for (let i = 0; i < attr.count; i++) attr.setXY(i, slot, Number(id))
  attr.needsUpdate = true
}

/** The playback line gets a separate small texture. Never re-upload the atlas on lyric ticks. */
export class SpineInk {
  private canvas = document.createElement('canvas')
  private texture = new THREE.CanvasTexture(this.canvas)
  private active = {value: -1}
  private stamp = ''
  // 封面填充图集与模式：所有 spine 材质共享同一份 uniform（见 SpineAtlas.setFaceStyle），切样式不重编着色器。
  readonly fillTexture = new THREE.CanvasTexture(document.createElement('canvas'))
  readonly fillMode = { value: 0 } // 0 = 磨砂玻璃，1 = 封面填充
  readonly fillExtent = { value: new THREE.Vector2(COVER_ATLAS_W, COVER_ATLAS_H) }

  get activeIndex() { return this.active.value }

  constructor() {
    this.canvas.width = TILE_W * 2
    this.canvas.height = TILE_H * 2
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = 16
    const fc = this.fillTexture.image as HTMLCanvasElement
    fc.width = COVER_ATLAS_W
    fc.height = COVER_ATLAS_H
    this.fillTexture.colorSpace = THREE.SRGBColorSpace
    this.fillTexture.generateMipmaps = true
    this.fillTexture.minFilter = THREE.LinearMipmapLinearFilter
    this.fillTexture.magFilter = THREE.LinearFilter
    this.fillTexture.anisotropy = 16
  }

  setFaceFillMode(mode: number) {
    const next = mode === 1 ? 1 : 0
    if (this.fillMode.value !== next) this.fillMode.value = next
  }

  setLine(id: string, title: string, lyric: string, dark: boolean) {
    const enabled = Boolean(lyric && title && Number(id) >= 0)
    const stamp = enabled ? JSON.stringify([id, title, lyric, dark]) : ''
    if (stamp === this.stamp) return false
    this.stamp = stamp
    this.active.value = enabled ? Number(id) : -1
    if (enabled) {
      drawTopSpineCanvas(this.canvas.getContext('2d')!, 0, 0, this.canvas.width, this.canvas.height, {id, title, lyric, dark})
      this.texture.needsUpdate = true
    }
    return true
  }

  dispose() { this.texture.dispose() }

  material(map: THREE.CanvasTexture) {
    const mat = new THREE.MeshBasicMaterial({
      map, toneMapped: false, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
    })
    mat.onBeforeCompile = shader => {
      shader.uniforms.spineActive = this.active
      shader.uniforms.spineLyric = {value: this.texture}
      shader.uniforms.coverFill = {value: this.fillTexture}
      shader.uniforms.coverFillMode = this.fillMode
      shader.uniforms.coverFillExtent = this.fillExtent
      // quadKind: 0=top spine, 1=inlay, 2=square cover, 3=full-face fill. fillSlot: instanced fill-atlas slot (-1 = not uploaded yet).
      shader.vertexShader = 'attribute vec2 tile; attribute float quadKind; attribute float fillSlot; uniform float spineActive; uniform float coverFillMode; varying vec2 vLiveUv; varying vec2 vPrintUv; varying vec2 vFillUv; varying float vFillQuad; varying float vFillValid;\n' +
        shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
          bool front = normal.z > 0.5;
          vPrintUv = front && position.x > 0.0 ? uv : vec2(-1.);
          bool single = tile.x == -2.0;
          float slot = max(tile.x, 0.0);
          vec2 extent = single ? vec2(${FALLBACK_W}.0, ${FALLBACK_H}.0) : vec2(${ATLAS_W}.0, ${ATLAS_H}.0);
          vec2 origin = front
            ? vec2(single ? ${TILE_W}.0 : ${ART_X}.0, 0.) + vec2(mod(slot, ${ART_COLS}.0), floor(slot / ${ART_COLS}.0)) * ${ART_SIZE}.0
            : vec2(mod(slot, ${COLS}.0), floor(slot / ${COLS}.0)) * vec2(${TILE_W}.0, ${TILE_H}.0);
          vec2 local = vec2(uv.x, 1.0 - uv.y);
          vec2 pixel = front
            ? vec2(${ART_PAD}.0) + local * ${ART_SIZE - ART_PAD * 2}.0
            : vec2(2., 1.25) + local * vec2(${TILE_W - 4}.0, ${TILE_H - 2.5});
          vMapUv = (origin + pixel) / extent;
          vMapUv.y = 1.0 - vMapUv.y;
          vLiveUv = !front && spineActive >= 0.0 && tile.y == spineActive
            ? vec2(pixel.x / ${TILE_W}.0, 1.0 - pixel.y / ${TILE_H}.0) : vec2(-1.);
          vFillQuad = (quadKind > 2.5) ? 1.0 : 0.0;
          vFillValid = (quadKind > 2.5 && fillSlot >= 0.0) ? 1.0 : 0.0; // -1 未上传时不得采样 0 号槽位（会串到别首歌的封面）
          vec2 fillLocal = vec2(uv.x, 1.0 - uv.y);
          float fillAspect = 1.35912;
          vec2 fillInset = vec2(max(0.0, (1.0 - 1.0 / fillAspect) * 0.5), 0.0);
          vec2 fillSlotUv = mix(fillLocal, mix(fillInset, 1.0 - fillInset, fillLocal), step(0.5, vFillQuad));
          float fslot = max(fillSlot, 0.0);
          vec2 fillOrigin = vec2(mod(fslot, 24.0), floor(fslot / 24.0)) * 128.0;
          vec2 fillPixel = fillOrigin + fillSlotUv * 128.0;
          vec2 fillExtent = vec2(3072.0, 2048.0);
          vFillUv = vec2(fillPixel.x / fillExtent.x, 1.0 - fillPixel.y / fillExtent.y);
        `).replace('#include <project_vertex>', '#include <project_vertex>\nif (tile.x == -1.0) gl_Position = vec4(2., 2., 2., 1.);')
      shader.fragmentShader = 'uniform sampler2D spineLyric; uniform sampler2D coverFill; uniform float coverFillMode; varying vec2 vLiveUv; varying vec2 vPrintUv; varying vec2 vFillUv; varying float vFillQuad; varying float vFillValid;\n' +
        shader.fragmentShader.replace('#include <map_fragment>', `
          if (vLiveUv.x >= 0.0) diffuseColor *= texture2D(spineLyric, vLiveUv);
          else if (vFillQuad > 0.5) {
            // 玻璃模式或填充尚未上传：输出全透明，让后面的磨砂玻璃正面透出来
            if (coverFillMode > 0.5 && vFillValid > 0.5) diffuseColor *= texture2D(coverFill, vFillUv);
            else diffuseColor.a = 0.0;
          }
          else diffuseColor *= texture2D(map, vMapUv);
          if (vPrintUv.x >= 0.0) {
            vec2 edge = min(vPrintUv, 1.0 - vPrintUv);
            float d = min(edge.x, edge.y);
            float aa = max(0.001, fwidth(d) * 0.5);
            float rim = 1.0 - smoothstep(0.021 - aa, 0.021 + aa, d);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.81, 0.73), rim);
          }
        `)
    }
    mat.customProgramCacheKey = () => 'rhine-spine-ink-v2'
    return mat
  }
}

export class SpineAtlas {
  private canvas = document.createElement('canvas')
  private ctx = this.canvas.getContext('2d')!
  private texture = new THREE.CanvasTexture(this.canvas)
  private tiles = new THREE.InstancedBufferAttribute(new Float32Array(512 * 2), 2)
  private fillTiles = new THREE.InstancedBufferAttribute(new Float32Array(512).fill(-1), 1)
  private fillSlots = new Map<string, number>() // track.id -> 填充槽位
  private fillFree: number[] = [] // 已释放槽位回收栈（优先复用，避免新分配顶穿图集上限）
  private faceStyle: FaceStyle = 'glass' // 当前档案面样式，默认磨砂玻璃
  private mesh: THREE.InstancedMesh
  private cache = new Map<string, SpineTile>()
  private loadQueue: Array<{ id: string; url: string }> = []
  private priorityQueue: Array<{ id: string; url: string }> = []
  private queuedIds = new Set<string>()
  private prioritizedIds = new Set<string>()
  private pendingCovers: Array<{ id: string; tile: SpineTile; img: HTMLImageElement }> = []
  private stamp = ''
  private loading = 0
  private dirty = false
  private textureDirty = true
  private urgentUpload = false
  private lastUpload = 0
  private dark = false
  private visibleIds = new Set<string>()
  private tileCapacity = 512

  constructor(scene: THREE.Scene, private ink: SpineInk) {
    this.canvas.width = ATLAS_W
    this.canvas.height = ATLAS_H
    this.texture.colorSpace = THREE.SRGBColorSpace
    // Full mipmaps + 16x anisotropy keep oblique text and artwork rock-solid with zero shimmer while moving.
    this.texture.generateMipmaps = true
    this.texture.minFilter = THREE.LinearMipmapLinearFilter
    this.texture.magFilter = THREE.LinearFilter
    this.texture.anisotropy = 16

    const geo = createSpineGeometry(this.tiles, true, this.fillTiles)
    const mat = ink.material(this.texture)
    this.mesh = new THREE.InstancedMesh(geo, mat, 512)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.renderOrder = 2
    scene.add(this.mesh)
  }

  private ensureTileCapacity(required: number): boolean {
    if (required <= this.tileCapacity) return false
    const cap = Math.max(required, this.tileCapacity * 2)
    this.tileCapacity = cap
    this.tiles = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2).fill(-1), 2)
    this.mesh.geometry.setAttribute('tile', this.tiles)
    this.fillTiles = new THREE.InstancedBufferAttribute(new Float32Array(cap).fill(-1), 1)
    this.mesh.geometry.setAttribute('fillSlot', this.fillTiles)
    return true
  }

  /** 分配填充槽位：优先复用本曲已有槽位，其次回收已释放槽位，最后取新槽位；图集满返回 -1（该卡回退玻璃面）。 */
  private allocFillSlot(id: string): number {
    const reused = this.fillSlots.get(id)
    if (reused !== undefined) return reused
    let slot = this.fillFree.pop()
    if (slot === undefined) slot = this.fillSlots.size
    if (slot >= COVER_SLOTS) return -1
    this.fillSlots.set(id, slot)
    return slot
  }

  /** 释放曲目的填充槽位并回收；槽位像素等待新曲目覆盖，无需清空（fillSlot=-1 时仅输出透明）。 */
  private releaseFillSlot(id: string) {
    const slot = this.fillSlots.get(id)
    if (slot === undefined) return
    this.fillSlots.delete(id)
    this.fillFree.push(slot)
  }

  /** 把 128px 方形缩略图画入填充图集指定槽位；无图参数时清空该槽位。 */
  private drawFillSlot(slot: number, thumb?: HTMLCanvasElement) {
    const ctx = (this.ink.fillTexture.image as HTMLCanvasElement).getContext('2d')!
    const x = (slot % COVER_COLS) * COVER_TILE
    const y = Math.floor(slot / COVER_COLS) * COVER_TILE
    ctx.clearRect(x, y, COVER_TILE, COVER_TILE)
    if (thumb) ctx.drawImage(thumb, x, y)
  }

  /** 在磨砂玻璃与封面填充间切换阵列档案面：只切换 uniform，零重绘、零贴图上传。 */
  setFaceStyle(style: FaceStyle) {
    if (this.faceStyle === style) return
    this.faceStyle = style
    this.ink.setFaceFillMode(style === 'cover' ? 1 : 0)
  }

  /** 当前是否封面填充样式（供 update 判断可见区尚未上传的填充曲目）。 */
  fillStyleActive() { return this.faceStyle === 'cover' }

  get stateVersion() {
    return `${this.texture.version}:${this.tiles.version}:${this.mesh.count}`
  }

  private touchTile(id: string, tile: SpineTile) {
    // True O(1) LRU: move recently visible tiles to Map tail so off-screen neighbors stay resident.
    this.cache.delete(id)
    this.cache.set(id, tile)
  }

  /** Only re-paint atlas on light/dark theme toggle (never on every song selection!). */
  setDark(dark: boolean) {
    if (this.dark === dark) return
    this.dark = dark
    if (!this.cache.size) return
    for (const [id, tile] of this.cache) {
      if (!tile.textDrawn) continue
      const col = tile.slot % COLS
      const rowIdx = Math.floor(tile.slot / COLS)
      drawTopSpineCanvas(this.ctx, col * TILE_W, rowIdx * TILE_H, TILE_W, TILE_H, {
        id,
        title: tile.title,
        dark: this.dark,
      })
    }
    this.textureDirty = true
    this.urgentUpload = true
    this.dirty = true
  }

  clear() {
    for (const tile of this.cache.values()) {
      if (tile.loadingImg) {
        tile.loadingImg.onload = tile.loadingImg.onerror = null
        tile.loadingImg.removeAttribute('src')
      }
      tile.coverThumb = undefined
      tile.fillThumb = undefined
      tile.fillDrawn = false
      tile.fillUploaded = false
    }
    this.cache.clear()
    this.fillSlots.clear()
    this.fillFree.length = 0
    this.loadQueue.length = 0
    this.priorityQueue.length = 0
    this.queuedIds.clear()
    this.prioritizedIds.clear()
    this.pendingCovers.length = 0
    this.loading = 0
    this.stamp = ''
    this.dirty = false
    this.textureDirty = true
    this.mesh.count = 0
  }

  private ensureTile(id: string, title: string, url: string, protectedIds?: Set<string>): SpineTile | null {
    const existing = this.cache.get(id)
    if (existing) {
      this.touchTile(id, existing)
      return existing
    }
    let slot = this.cache.size
    if (slot >= SLOTS) {
      if (!protectedIds) return null
      let victimKey: string | null = null
      let victimTile: SpineTile | null = null
      // Prefer evicting the oldest non-protected idle tile; fall back to oldest non-protected tile if all are loading.
      for (const [k, t] of this.cache) {
        if (protectedIds.has(k)) continue
        if (!t.loadingImg) {
          victimKey = k
          victimTile = t
          break
        }
        if (victimKey === null) {
          victimKey = k
          victimTile = t
        }
      }
      if (victimKey === null || !victimTile) return null
      if (victimTile.loadingImg) {
        victimTile.loadingImg.onload = victimTile.loadingImg.onerror = null
        victimTile.loadingImg.removeAttribute('src')
        victimTile.loadingImg = undefined
        this.loading = Math.max(0, this.loading - 1)
      }
      slot = victimTile.slot
      this.releaseFillSlot(victimKey)
      this.cache.delete(victimKey)
    }
    const cachedThumb = url ? persistentCovers.get(url) : undefined
    const cachedFill = url ? persistentFills.get(url) : undefined
    const tile: SpineTile = {
      slot,
      title,
      url,
      textDrawn: false,
      coverDrawn: Boolean(cachedThumb),
      coverPending: false,
      coverFailed: false,
      uploaded: false,
      coverUploaded: false,
      coverThumb: cachedThumb,
      fillSlot: -1,
      fillDrawn: Boolean(cachedFill),
      fillUploaded: false,
      fillThumb: cachedFill,
    }
    if (cachedFill) {
      tile.fillSlot = this.allocFillSlot(id)
      if (tile.fillSlot >= 0) this.drawFillSlot(tile.fillSlot, cachedFill)
    }
    this.cache.set(id, tile)
    const col = slot % COLS
    const rowIdx = Math.floor(slot / COLS)
    drawTopSpineCanvas(this.ctx, col * TILE_W, rowIdx * TILE_H, TILE_W, TILE_H, {
      id,
      title,
      dark: this.dark,
    })
    drawInlay(this.ctx, slot, cachedThumb)
    tile.textDrawn = true
    this.dirty = true
    this.textureDirty = true
    if (url && !cachedThumb && !this.queuedIds.has(id)) {
      this.queuedIds.add(id)
      this.loadQueue.push({ id, url })
    }
    return tile
  }

  /** Preload visible neighborhood covers; cached thumbnails blit instantaneously with zero network delay. */
  preload(catalog: ArchiveCatalog, centerIndex = 0, limit = SLOTS) {
    const records = catalog.records
    const total = records.length
    if (!total) return
    const cap = Math.min(limit, SLOTS, total)
    const center = Math.max(0, Math.min(total - 1, centerIndex))
    const seen = new Set<string>()
    for (let step = 0; step < total * 2 && seen.size < cap; step++) {
      const idx = step === 0 ? center : step % 2 === 1 ? center + Math.ceil(step / 2) : center - step / 2
      if (idx < 0 || idx >= total) continue
      const track = records[idx]?.track
      if (!track || seen.has(track.id)) continue
      seen.add(track.id)
      this.ensureTile(track.id, track.title, track.coverUrl || '')
    }
    this.pump()
  }

  /** Draw at most `budget` finished cover images per frame to keep opening and scrolling butter-smooth. */
  stepWork(budget = 12) {
    let drawn = 0
    while (drawn < budget && this.pendingCovers.length > 0) {
      const job = this.pendingCovers.shift()!
      if (this.cache.get(job.id) !== job.tile) continue
      const thumb = cacheThumb(job.tile.url, job.img)
      job.tile.coverThumb = thumb
      job.tile.coverPending = false
      job.tile.coverDrawn = true
      job.tile.coverUploaded = false
      drawInlay(this.ctx, job.tile.slot, thumb)
      // 同一次解码结果顺带生成 128px 填充缩略图写入填充图集，无额外网络下载。
      if (!job.tile.fillDrawn) {
        const fillThumb = cacheFillThumb(job.tile.url, job.img)
        if (job.tile.fillSlot < 0) job.tile.fillSlot = this.allocFillSlot(job.id)
        if (job.tile.fillSlot >= 0) this.drawFillSlot(job.tile.fillSlot, fillThumb)
        job.tile.fillThumb = fillThumb
        job.tile.fillDrawn = true
        job.tile.fillUploaded = false
        this.ink.fillTexture.needsUpdate = true
      }
      this.dirty = true
      this.textureDirty = true
      drawn++
    }
    if ((this.priorityQueue.length > 0 || this.loadQueue.length > 0) && this.loading < MAX_CONCURRENT) this.pump()
    return drawn
  }

  private prioritizeCover(id: string, url: string) {
    if (!url || this.prioritizedIds.has(id)) return
    this.prioritizedIds.add(id)
    this.queuedIds.add(id)
    this.priorityQueue.push({ id, url })
  }

  private pump() {
    while (this.loading < MAX_CONCURRENT && (this.priorityQueue.length > 0 || this.loadQueue.length > 0)) {
      const fromPriority = this.priorityQueue.length > 0
      const next = fromPriority ? this.priorityQueue.shift()! : this.loadQueue.shift()!
      if (fromPriority) this.prioritizedIds.delete(next.id)
      this.queuedIds.delete(next.id)
      const tile = this.cache.get(next.id)
      if (!tile || tile.coverDrawn || tile.coverPending || tile.coverFailed || tile.loadingImg) continue
      const img = new Image()
      tile.loadingImg = img
      this.loading++
      img.crossOrigin = 'anonymous'
      img.decoding = 'async'
      const finish = () => {
        if (this.cache.get(next.id) !== tile) return
        this.loading--
        tile.loadingImg = undefined
        img.onload = img.onerror = null
        if (img.naturalWidth) {
          tile.coverPending = true
          const entry = { id: next.id, tile, img }
          if (fromPriority) this.pendingCovers.unshift(entry)
          else this.pendingCovers.push(entry)
        } else {
          tile.coverFailed = true
        }
        this.pump()
      }
      img.onload = finish
      img.onerror = finish
      img.src = next.url
    }
  }

  get hasPendingTexture() {
    return this.textureDirty || this.pendingCovers.length > 0 || this.ink.fillTexture.version >= 0 && this.needsFillUpload()
  }

  /** 是否还有已画好但未上传 GPU 的填充槽位（hasPendingTexture 用，避免静态帧复用旧画面）。 */
  private needsFillUpload() {
    for (const tile of this.cache.values()) {
      if (tile.fillDrawn && !tile.fillUploaded) return true
    }
    return false
  }

  /**
   * Batch atlas uploads cleanly with full mipmap integrity.
   * - strictDefer (e.g. launch transition): hold all uploads so transitions stay zero-upload.
   * - deferUpload (active glide/camera motion): allow throttled uploads when visible tracks lack uploaded slots so fast scrolling never blanks out.
   * - settled: upload immediately when visible tracks are waiting, otherwise batch incoming covers smoothly.
   */
  flushTexture(
    _renderer?: THREE.WebGLRenderer,
    force = false,
    deferUpload = false,
    hasUnuploadedVisible = false,
    strictDefer = false,
  ) {
    if (force) this.stepWork(48)
    if (!this.textureDirty) return false
    const immediate = force || this.urgentUpload
    if (strictDefer && !immediate) return false
    const now = performance.now()
    if (deferUpload && !immediate) {
      if (!hasUnuploadedVisible) return false
      if (now - this.lastUpload < GLIDE_VISIBLE_UPLOAD_MS) return false
    } else if (
      !immediate &&
      !hasUnuploadedVisible &&
      (this.loading > 0 || this.pendingCovers.length > 0) &&
      now - this.lastUpload < UPLOAD_INTERVAL_MS
    ) {
      return false
    }
    this.textureDirty = false
    this.urgentUpload = false
    this.lastUpload = now
    for (const tile of this.cache.values()) {
      if (tile.textDrawn) tile.uploaded = true
      if (tile.coverDrawn) tile.coverUploaded = true
      if (tile.fillDrawn) tile.fillUploaded = true
    }
    this.texture.needsUpdate = true
    this.ink.fillTexture.needsUpdate = true
    return true
  }

  /** Return shared atlas texture + slot for a track already uploaded to the GPU (zero texSubImage2D!). */
  getUploadedSlot(id: string, url?: string): SpineAtlasSlot | null {
    const tile = this.cache.get(id)
    if (!tile || !tile.textDrawn || !tile.uploaded || (url && tile.url !== url)) return null
    this.touchTile(id, tile)
    return {texture: this.texture, slot: tile.slot}
  }

  update(
    cells: ArchiveCell[],
    source: THREE.InstancedMesh,
    catalog: ArchiveCatalog,
    center: ArchiveCell,
    _moved: boolean,
    renderer?: THREE.WebGLRenderer,
    deferUpload = false,
    extraProtectedIds?: Iterable<string>,
    strictDefer = false,
  ) {
    // Share the exact same GPU instanceMatrix buffer with the cassette array:
    // zero matrix copy, zero sorting, and 100% immune to index-shift flicker when cards enter/leave the frustum!
    if (this.mesh.instanceMatrix !== source.instanceMatrix) {
      this.mesh.instanceMatrix = source.instanceMatrix
    }
    const count = cells.length
    const resized = this.ensureTileCapacity(Math.max(count, source.instanceMatrix.count))

    // Draw decoded covers into the 2D canvas BEFORE deciding whether to upload this frame,
    // and allocate all visible tiles BEFORE flushTexture() so the canvas is never mutated
    // after texture.needsUpdate = true is armed for the upcoming render pass!
    if (!strictDefer) this.stepWork(deferUpload ? 6 : 14)

    const records = catalog.records
    const playing = this.ink.activeIndex
    const liveCell = records[playing]?.track ? selectionCell(playing, center, undefined, catalog) : null
    const resolved: Array<{ tile?: SpineTile; index: number }> = new Array(count)
    let needEvictSet = false
    let hasUnuploadedVisible = false

    for (let i = 0; i < count; i++) {
      const track = records[fileAtCell(cells[i], catalog)]?.track
      let index = track ? Number(track.id) : -1
      if (liveCell && index === playing && !sameCell(cells[i], liveCell)) index = -1
      let tile: SpineTile | undefined
      if (track) {
        tile = this.cache.get(track.id)
        if (tile) {
          this.touchTile(track.id, tile)
          if (!tile.coverDrawn && !tile.coverPending && !tile.coverFailed && !tile.loadingImg && tile.url) {
            this.prioritizeCover(track.id, tile.url)
          }
        } else {
          if (!needEvictSet && this.cache.size >= SLOTS) {
            needEvictSet = true
            this.visibleIds.clear()
            // Protect the lifted card, every visible instanced card, and any returning outgoing cards.
            const selected = records[fileAtCell(center, catalog)]?.track
            if (selected) this.visibleIds.add(selected.id)
            if (extraProtectedIds) {
              for (const pid of extraProtectedIds) this.visibleIds.add(pid)
            }
            for (let k = 0; k < count; k++) {
              const t2 = records[fileAtCell(cells[k], catalog)]?.track
              if (t2) this.visibleIds.add(t2.id)
            }
          }
          tile = this.ensureTile(track.id, track.title, track.coverUrl || '', needEvictSet ? this.visibleIds : undefined) ?? undefined
          if (tile && !tile.coverDrawn && !tile.coverPending && !tile.coverFailed && !tile.loadingImg && tile.url) {
            this.prioritizeCover(track.id, tile.url)
          }
        }
        if (tile && (!tile.uploaded || (tile.coverDrawn && !tile.coverUploaded) || (this.faceStyle === 'cover' && tile.fillDrawn && !tile.fillUploaded))) {
          hasUnuploadedVisible = true
        }
      }
      resolved[i] = { tile, index }
    }

    // Flush texture AFTER all tile allocations/repaints for this frame so GPU pixels and
    // tile.uploaded flags match 100% atomically when the renderer executes texImage2D.
    this.flushTexture(renderer, false, deferUpload, hasUnuploadedVisible, strictDefer)

    const tileArr = this.tiles.array as Float32Array
    const fillArr = this.fillTiles.array as Float32Array
    let tilesChanged = resized || this.mesh.count !== count
    let fillChanged = resized
    for (let i = 0; i < count; i++) {
      const { tile, index } = resolved[i]
      // A freshly recycled slot still holds the previous song on the GPU until flushTexture.
      const slot = tile?.uploaded ? tile.slot : -1
      const o = i * 2
      if (tileArr[o] !== slot || tileArr[o + 1] !== index) {
        tileArr[o] = slot
        tileArr[o + 1] = index
        tilesChanged = true
      }
      // 填充槽位须等像素上传 GPU 后才显示；-1 在着色器中输出全透明（露出玻璃面），绝不采样 0 号槽位串图。
      const fslot = tile && tile.fillUploaded ? tile.fillSlot : -1
      if (fillArr[i] !== fslot) {
        fillArr[i] = fslot
        fillChanged = true
      }
    }

    this.dirty = false
    this.mesh.count = count
    if (tilesChanged) {
      this.tiles.needsUpdate = true
    }
    if (fillChanged) {
      this.fillTiles.needsUpdate = true // 仅槽位表变化时上传，不触碰填充像素贴图
    }
    this.pump()
  }
}
