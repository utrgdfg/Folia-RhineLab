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
export const COVER_SIZE = .62
export const COVER_POSITION: [number, number, number] = [2.28 - COVER_SIZE / 2, 1.054, 0.258]
const MAX_CONCURRENT = 8
const COVER_TIMEOUT_MS = 5000
const BACKGROUND_GRACE_MS = 1200
const RETRY_DELAYS_MS = [650, 2000]
const UPLOAD_INTERVAL_MS = 320
const BG_UPLOAD_INTERVAL_MS = 2400
const GLIDE_VISIBLE_UPLOAD_MS = 150
const GLIDE_MAX_TILES_PER_BATCH = 10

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
  const ctx = c.getContext('2d', {willReadFrequently: true})!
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

type CoverSource = HTMLImageElement | HTMLCanvasElement

type SpineTile = {
  id: string
  slot: number
  title: string
  url: string
  textDrawn: boolean
  coverDrawn: boolean
  coverPending: boolean
  failures: number
  retryAt: number
  priority: number
  uploaded: boolean
  coverUploaded: boolean
  touchedFrame?: number
  coverThumb?: HTMLCanvasElement
  loadingImg?: HTMLImageElement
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

// Selected and 360° faces use one HD texture and one draw call. The inlay samples
// the photo inside the frame, above the caption. The original atlas stays behind it.
export function createCoverGeometry() {
  const geo = new THREE.BufferGeometry()
  const r = INLAY_SIZE / 2, h = COVER_SIZE / 2
  const x = INLAY_POS[0]-COVER_POSITION[0], y = INLAY_POS[1]-COVER_POSITION[1]
  const z = INLAY_POS[2]-COVER_POSITION[2]+.001
  geo.setAttribute('position',new THREE.Float32BufferAttribute([
    -h,h,.001,h,h,.001,-h,-h,.001,h,-h,.001,
    x-r,y+r,z,x+r,y+r,z,x-r,y-r,z,x+r,y-r,z,
  ],3))
  geo.setAttribute('uv',new THREE.Float32BufferAttribute([
    0,1,1,1,0,0,1,0, .1,.96,.9,.96,.1,.16,.9,.16,
  ],2))
  geo.setIndex([0,2,1,2,3,1,4,6,5,6,7,5])
  return geo
}

// The square's upper rim remains visible between rows. Reuse the inlay's
// atlas slot for it, even on a returning copy, without an extra draw call.
// tile.x is an atlas slot, -1 hides an unpublished slot, -2 selects the small fallback.
// tile.y is Folia's queue index, or -1 on distant loop copies of the playing card.
export function createSpineGeometry(tiles?: THREE.InstancedBufferAttribute) {
  const geo = new THREE.BufferGeometry()
  const [x, y, z] = INLAY_POS, r = INLAY_SIZE / 2
  const [cx, cy, cz] = COVER_POSITION, half = COVER_SIZE / 2
  const left = -2.22, right = 2.02
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    left,3.722,-0.109, right,3.722,-0.109, left,3.722,0.189, right,3.722,0.189,
    x-r,y+r,z, x+r,y+r,z, x-r,y-r,z, x+r,y-r,z,
    cx-half,cy+half,cz, cx+half,cy+half,cz, cx-half,cy-half,cz, cx+half,cy-half,cz,
  ], 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([
    0,1,0, 0,1,0, 0,1,0, 0,1,0, 0,0,1, 0,0,1, 0,0,1, 0,0,1,
    0,0,1, 0,0,1, 0,0,1, 0,0,1,
  ], 3))
  const quad = [0,1, 1,1, 0,0, 1,0]
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([...quad, ...quad, ...quad], 2))
  geo.setIndex([0,2,1, 2,3,1, 4,6,5, 6,7,5, 8,10,9, 10,11,9])
  geo.setAttribute('tile', tiles ?? new THREE.BufferAttribute(new Float32Array(24).fill(-1), 2))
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
  readonly visibility = {value:1}
  readonly coverVisibility = {value:1}
  private active = {value: -1}
  private stamp = ''

  get activeIndex() { return this.active.value }

  constructor() {
    this.canvas.width = TILE_W * 2
    this.canvas.height = TILE_H * 2
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = 16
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

  dispose() { this.canvas.width = this.canvas.height = 1; this.texture.dispose() }

  material(map: THREE.CanvasTexture) {
    const mat = new THREE.MeshBasicMaterial({
      map, toneMapped: false, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
    })
    mat.onBeforeCompile = shader => {
      shader.uniforms.spineActive = this.active
      shader.uniforms.printLevel = this.visibility
      shader.uniforms.coverLevel = this.coverVisibility
      shader.uniforms.spineLyric = {value: this.texture}
      shader.vertexShader = 'attribute vec2 tile; uniform float spineActive, printLevel, coverLevel; varying float vInkLevel; varying vec2 vLiveUv; varying vec2 vPrintUv;\n' +
        shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
          bool front = normal.z > 0.5;
          // Both front quads carry artwork. The top holds the title or lyric.
          vInkLevel = front ? coverLevel : printLevel;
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
        `).replace('#include <project_vertex>', '#include <project_vertex>\nif (tile.x == -1.0) gl_Position = vec4(2., 2., 2., 1.);')
      shader.fragmentShader = 'varying float vInkLevel; uniform sampler2D spineLyric; varying vec2 vLiveUv; varying vec2 vPrintUv;\n' +
        shader.fragmentShader.replace('#include <map_fragment>', `
          if (vLiveUv.x >= 0.0) diffuseColor *= texture2D(spineLyric, vLiveUv);
          else diffuseColor *= texture2D(map, vMapUv);
          #ifdef USE_INSTANCING
            diffuseColor.a *= vPrintUv.x >= 0.0 ? .84 : .43;
          #endif
          diffuseColor.a *= vInkLevel;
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
  // Keep the source in system memory. Reading a GPU-backed canvas for
  // every small update otherwise serializes the WebGL command queue.
  private ctx = this.canvas.getContext('2d', {willReadFrequently: true})!
  private texture = new THREE.CanvasTexture(this.canvas)
  private paused = false
  private frame = 0
  private resolvedTiles: (SpineTile | undefined)[] = []
  private resolvedIndices = new Int32Array(512)
  setPaused(paused: boolean) {
    this.paused = paused
    if (!paused) this.pump()
  }
  private tiles = new THREE.InstancedBufferAttribute(new Float32Array(512 * 2), 2)
  private mesh: THREE.InstancedMesh
  private cache = new Map<string, SpineTile>()
  private loadQueue = new Set<SpineTile>()
  private priorityQueue: SpineTile[] = []
  private requests = new Map<SpineTile, number>()
  private pendingCovers: Array<{ id: string; tile: SpineTile; img: HTMLImageElement }> = []
  private stamp = ''
  private dirty = false
  private textureDirty = true
  private urgentUpload = false
  private revision = 0
  private lastUpload = 0
  private dark = false
  private visibleIds = new Set<string>()
  private visibleTileBatch = new Set<SpineTile>()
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


    const geo = createSpineGeometry(this.tiles)
    const mat = ink.material(this.texture)
    this.mesh = new THREE.InstancedMesh(geo, mat, 512)
    // The normal/depth override ignores the ink shader's transparent pixels.
    // A decal must never cast an occlusion stripe above the actual card.
    this.mesh.userData.excludeFromAO = true
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.renderOrder = 2
    scene.add(this.mesh)
  }

  private ensureTileCapacity(required: number): boolean {
    if (required <= this.tileCapacity) return false
    const cap = Math.max(required, this.tileCapacity * 2)
    this.tileCapacity = cap
    this.mesh.geometry.dispose()
    this.tiles = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2).fill(-1), 2)
    this.mesh.geometry.setAttribute('tile', this.tiles)
    return true
  }

  get stateVersion() {
    return `${this.revision}:${this.tiles.version}:${this.mesh.count}`
  }

  private uploadChanges(renderer: THREE.WebGLRenderer, maxTiles = Infinity, priorityTiles?: Set<SpineTile>): { ok: boolean; remaining: boolean } {
    // Three r183's copyTextureToTexture queries GL unpack state per patch.
    // Batch once between renders, using the renderer's binding cache. Fall
    // back to the normal Three upload for new, resized or restored textures.
    const props = renderer.properties.get(this.texture)
    if (renderer.capabilities.isWebGL2 === false || !props.__webglTexture || props.__version !== this.texture.version ||
        renderer.capabilities.maxTextureSize < ATLAS_W) return { ok: false, remaining: false }
    const gl = renderer.getContext()
    const copy = (x: number, y: number, w: number, h: number) => {
      const pixels = this.ctx.getImageData(x, y, w, h).data
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, ATLAS_H-y-h, w, h, gl.RGBA, gl.UNSIGNED_BYTE,
        new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength))
    }
    const uploadTile = (tile: SpineTile) => {
      const i = tile.slot
      if (!tile.uploaded) copy(i % COLS * TILE_W, Math.floor(i / COLS) * TILE_H, TILE_W, TILE_H)
      // Clear stale art when a recycled slot has no cover yet.
      if (!tile.uploaded || (tile.coverDrawn && !tile.coverUploaded))
        copy(ART_X + i % ART_COLS * ART_SIZE, Math.floor(i / ART_COLS) * ART_SIZE, ART_SIZE, ART_SIZE)
      if (tile.textDrawn) tile.uploaded = true
      if (tile.coverDrawn) tile.coverUploaded = true
    }
    renderer.state.activeTexture(gl.TEXTURE0)
    renderer.state.bindTexture(gl.TEXTURE_2D, props.__webglTexture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    let copied = 0
    let remaining = false
    try {
      if (priorityTiles && priorityTiles.size > 0) {
        for (const tile of priorityTiles) {
          const needText = tile.textDrawn && !tile.uploaded
          const needCover = tile.coverDrawn && !tile.coverUploaded
          if (!needText && !needCover) continue
          if (copied >= maxTiles) {
            remaining = true
            break
          }
          uploadTile(tile)
          copied++
        }
      }
      if (!remaining) {
        for (const tile of this.cache.values()) {
          const needText = tile.textDrawn && !tile.uploaded
          const needCover = tile.coverDrawn && !tile.coverUploaded
          if (!needText && !needCover) continue
          if (copied >= maxTiles) {
            remaining = true
            break
          }
          uploadTile(tile)
          copied++
        }
      }
      if (copied > 0) gl.generateMipmap(gl.TEXTURE_2D)
      return { ok: true, remaining }
    } catch {
      return { ok: false, remaining: false }
    } finally {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
      renderer.state.unbindTexture()
    }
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
      this.cancelRequest(tile)
      tile.coverThumb = undefined
    }
    this.cache.clear()
    this.resolvedTiles.length = 0
    this.loadQueue.clear()
    this.priorityQueue.length = 0
    this.pendingCovers.length = 0
    this.stamp = ''
    this.dirty = false
    this.textureDirty = true
    this.mesh.count = 0
  }

  dispose() {
    this.clear()
    this.canvas.width = this.canvas.height = 1
    this.texture.dispose()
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
      this.cancelRequest(victimTile)
      this.loadQueue.delete(victimTile)
      slot = victimTile.slot
      this.cache.delete(victimKey)
    }
    const cachedThumb = url ? persistentCovers.get(url) : undefined
    const tile: SpineTile = {
      id,
      slot,
      title,
      url,
      textDrawn: false,
      coverDrawn: Boolean(cachedThumb),
      coverPending: false,
      failures: 0,
      retryAt: 0,
      priority: Infinity,
      uploaded: false,
      coverUploaded: false,
      coverThumb: cachedThumb,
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
    if (url && !cachedThumb) this.loadQueue.add(tile)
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

  private cancelRequest(tile: SpineTile) {
    const img = tile.loadingImg
    if (!img) return
    this.requests.delete(tile)
    tile.loadingImg = undefined
    img.onload = img.onerror = null
    img.removeAttribute('src')
  }

  private failed(tile: SpineTile, now: number) {
    // Retry only on demand while visible. A broken URL must not spin each frame.
    tile.retryAt = now + (RETRY_DELAYS_MS[tile.failures++] ?? Infinity)
  }

  // A successful focus decode can rescue a failed thumbnail. Keep the same
  // slot and let the regular atlas upload batch publish the new pixels.
  supplyCover(id: string, url: string, image: HTMLImageElement) {
    if (!url || !image.naturalWidth) return
    const thumb = cacheThumb(url, image)
    const tile = this.cache.get(id)
    if (!tile || tile.url !== url || tile.coverDrawn) return
    this.cancelRequest(tile)
    this.loadQueue.delete(tile)
    tile.coverThumb = thumb
    tile.coverPending = false
    tile.coverDrawn = true
    tile.coverUploaded = false
    drawInlay(this.ctx, tile.slot, thumb)
    this.dirty = true
    this.textureDirty = true
  }

  /** Draw at most `budget` finished cover images per frame to keep opening and scrolling butter-smooth. */
  stepWork(budget = 12, deferPump = false) {
    const now = performance.now()
    for (const [tile, deadline] of this.requests) {
      if (now < deadline) continue
      this.cancelRequest(tile)
      this.failed(tile, now)
    }
    let drawn = 0
    while (drawn < budget && this.pendingCovers.length > 0) {
      const job = this.pendingCovers.shift()!
      if (this.cache.get(job.id) !== job.tile || job.tile.coverDrawn) continue
      this.supplyCover(job.id, job.tile.url, job.img)
      drawn++
    }
    if (!deferPump) this.pump()
    return drawn
  }

  private pump() {
    if (this.paused) return
    while (this.requests.size < MAX_CONCURRENT && (this.priorityQueue.length || this.loadQueue.size)) {
      const fromPriority = this.priorityQueue.length > 0
      const tile = fromPriority ? this.priorityQueue.pop()! : this.loadQueue.values().next().value!
      tile.priority = Infinity
      this.loadQueue.delete(tile)
      if (this.cache.get(tile.id) !== tile || tile.coverDrawn || tile.coverPending || tile.loadingImg) continue
      const img = new Image()
      tile.loadingImg = img
      this.requests.set(tile, performance.now() + COVER_TIMEOUT_MS)
      img.crossOrigin = 'anonymous'
      img.decoding = 'async'
      const finish = () => {
        if (tile.loadingImg !== img || this.cache.get(tile.id) !== tile) return
        this.requests.delete(tile)
        tile.loadingImg = undefined
        img.onload = img.onerror = null
        if (img.naturalWidth) {
          tile.coverPending = true
          const entry = { id: tile.id, tile, img }
          if (fromPriority) this.pendingCovers.unshift(entry)
          else this.pendingCovers.push(entry)
        } else {
          this.failed(tile, performance.now())
        }
        this.pump()
      }
      img.onload = finish
      img.onerror = finish
      img.src = tile.url
    }
  }

  get hasPendingTexture() {
    return this.mesh.visible && (this.textureDirty || this.pendingCovers.length > 0)
  }

  /**
   * Batch atlas uploads cleanly with full mipmap integrity.
   * - strictDefer (e.g. launch transition): hold all uploads so transitions stay zero-upload.
   * - deferUpload (active glide/camera motion): allow throttled uploads when visible tracks lack uploaded slots so fast scrolling never blanks out.
   * - settled: upload immediately when visible tracks are waiting, otherwise batch incoming covers smoothly.
   */
  flushTexture(
    renderer?: THREE.WebGLRenderer,
    force = false,
    deferUpload = false,
    hasUnuploadedVisible = false,
    strictDefer = false,
    priorityTiles?: Set<SpineTile>,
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
      (this.requests.size > 0 || this.pendingCovers.length > 0) &&
      now - this.lastUpload < BG_UPLOAD_INTERVAL_MS
    ) {
      return false
    }
    const maxTiles = deferUpload && !immediate ? GLIDE_MAX_TILES_PER_BATCH : Infinity
    // Returning from lyrics forces timing, not a full 3952x2048 upload.
    // Theme changes repaint existing slots and still need the whole canvas.
    let usedPartial = false
    let remaining = false
    if (renderer && !this.urgentUpload) {
      const result = this.uploadChanges(renderer, maxTiles, priorityTiles)
      usedPartial = result.ok
      remaining = result.remaining
    }
    if (!usedPartial) {
      this.texture.needsUpdate = true
      for (const tile of this.cache.values()) {
        if (tile.textDrawn) tile.uploaded = true
        if (tile.coverDrawn) tile.coverUploaded = true
      }
    }
    this.revision++
    this.textureDirty = remaining
    this.urgentUpload = false
    this.lastUpload = now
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
    this.mesh.visible = this.ink.visibility.value > 0 || this.ink.coverVisibility.value > 0
    if (!this.mesh.visible) return
    // Share the exact same GPU instanceMatrix buffer with the cassette array:
    // zero matrix copy, zero sorting, and 100% immune to index-shift flicker when cards enter/leave the frustum!
    if (this.mesh.instanceMatrix !== source.instanceMatrix) {
      this.mesh.instanceMatrix = source.instanceMatrix
    }
    this.frame++
    const count = cells.length
    const resized = this.ensureTileCapacity(Math.max(count, source.instanceMatrix.count))

    // Draw decoded covers into the 2D canvas BEFORE deciding whether to upload this frame,
    // and allocate all visible tiles BEFORE flushTexture() so the canvas is never mutated
    // after texture.needsUpdate = true is armed for the upcoming render pass!
    if (!strictDefer) this.stepWork(deferUpload ? 6 : 14, true)

    const records = catalog.records
    const playing = this.ink.activeIndex
    const liveCell = records[playing]?.track ? selectionCell(playing, center, undefined, catalog) : null
    if (this.resolvedIndices.length < count) this.resolvedIndices = new Int32Array(this.tiles.count)
    const resolved = this.resolvedTiles
    let needEvictSet = false
    let hasUnuploadedVisible = false
    const batchTiles = this.visibleTileBatch
    batchTiles.clear()
    // Re-rank from this frame's cells. Previous columns stay in the
    // background queue and repeated copies of a song share one request.
    for (const tile of this.priorityQueue) tile.priority = Infinity
    this.priorityQueue.length = 0
    const now = performance.now()

    for (let i = 0; i < count; i++) {
      const track = records[fileAtCell(cells[i], catalog)]?.track
      let index = track ? Number(track.id) : -1
      if (liveCell && index === playing && !sameCell(cells[i], liveCell)) index = -1
      let tile: SpineTile | undefined
      if (track) {
        tile = this.cache.get(track.id)
        if (tile) {
          // A queued song may have acquired its first cover since preload.
          // Keep the slot. The normal visible queue below handles retries.
          if (!tile.url && track.coverUrl) tile.url = track.coverUrl
          // Repeated loop copies share one slot. Below capacity no eviction is possible.
          if (this.cache.size >= SLOTS && tile.touchedFrame !== this.frame) {
            tile.touchedFrame = this.frame
            this.touchTile(track.id, tile)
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
        }
        if (tile && tile.url && !tile.coverDrawn && !tile.coverPending && !tile.loadingImg && tile.retryAt <= now) {
          const distance = Math.abs(cells[i].lane - center.lane) * 32 + Math.abs(cells[i].row - center.row)
          if (tile.priority === Infinity) this.priorityQueue.push(tile)
          tile.priority = Math.min(tile.priority, distance)
        }
        if (tile && (!tile.uploaded || (tile.coverDrawn && !tile.coverUploaded))) {
          hasUnuploadedVisible = true
          batchTiles.add(tile)
        }
      }
      resolved[i] = tile
      this.resolvedIndices[i] = index
    }

    // Flush texture AFTER all tile allocations/repaints for this frame so GPU pixels and
    // tile.uploaded flags match 100% atomically when the renderer executes texImage2D.
    this.flushTexture(renderer, false, deferUpload, hasUnuploadedVisible, strictDefer, batchTiles)

    const tileArr = this.tiles.array as Float32Array
    let tilesChanged = resized || this.mesh.count !== count
    for (let i = 0; i < count; i++) {
      const tile = resolved[i], index = this.resolvedIndices[i]
      // A freshly recycled slot still holds the previous song on the GPU until flushTexture.
      const slot = tile?.uploaded ? tile.slot : -1
      const o = i * 2
      if (tileArr[o] !== slot || tileArr[o + 1] !== index) {
        tileArr[o] = slot
        tileArr[o + 1] = index
        tilesChanged = true
      }
    }

    this.dirty = false
    this.mesh.count = count
    if (tilesChanged) {
      this.tiles.needsUpdate = true
    }
    this.priorityQueue.sort((a, b) => b.priority - a.priority)
    // If a fast lane change left every loader busy, give the new column a
    // head start. Requeue only stale off-column work, without counting it
    // as a failure or repeatedly cancelling requests during a fling.
    const nearest = this.priorityQueue[this.priorityQueue.length - 1]
    if (nearest && nearest.priority < 32 && this.requests.size === MAX_CONCURRENT && !this.paused) {
      const column = catalog.columnFiles(center.lane)
      let freed = 0
      for (const [tile, deadline] of this.requests) {
        if (deadline - now > COVER_TIMEOUT_MS - BACKGROUND_GRACE_MS) break
        if (column.some(i => records[i]?.track?.id === tile.id)) continue
        this.cancelRequest(tile)
        this.loadQueue.add(tile)
        if (++freed >= Math.min(3, this.priorityQueue.length)) break
      }
    }
    this.pump()
  }
}
