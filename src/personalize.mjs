// Folia-RhineLab personalization, AI mood theme adaptation & persistent vault.

export const DEFAULT_LIGHT_ACCENT = '#c9621d'
export const DEFAULT_DARK_ACCENT = '#f2a35e'

export const CURATED_PALETTE = [
  { id: 'auto', label: '莱茵橙', hex: '' },
  { id: 'glacier', label: '冰湖蓝', hex: '#2e7d9b' },
  { id: 'pine', label: '松烟绿', hex: '#3d7a5c' },
  { id: 'dusk', label: '暮霭紫', hex: '#7c5ca8' },
  { id: 'crimson', label: '绯红樱', hex: '#b84a5e' },
]

export const EQ_PRESETS = [
  { id: 'flat', label: '原声' },
  { id: 'vocal', label: '人声' },
  { id: 'bass', label: '低音' },
  { id: 'hall', label: '音乐厅' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'radio', label: '电台' },
]

export const INTENSITY_META = {
  calm: { label: 'CALM · 静谧', waveScale: 0.76, rhythmScale: 0.72 },
  normal: { label: 'BALANCED · 舒展', waveScale: 1.0, rhythmScale: 1.0 },
  chaotic: { label: 'VIVID · 跃动', waveScale: 1.28, rhythmScale: 1.32 },
}

// Stable per-song identity key per Folium spec (source + id, fallback title + artist).
export function songKey(song) {
  if (!song) return ''
  const src = String(song.source || 'local').trim()
  if (song.id != null && String(song.id).trim() !== '') {
    return `${src}:${String(song.id).trim()}`
  }
  const title = String(song.title || '').trim()
  const artist = String(song.artist || '').trim()
  return title || artist ? `${src}::${title}::${artist}` : ''
}

export function parseHex(hex) {
  if (typeof hex !== 'string') return null
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!m) return null
  const raw = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1]
  const n = parseInt(raw, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  let h = 0, s = 0
  const l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
    else if (max === g) h = ((b - r) / d + 2) / 6
    else h = ((r - g) / d + 4) / 6
  }
  return [h, s, l]
}

function hslToHex(h, s, l) {
  const hue = (p, q, t) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  let r, g, b
  if (s === 0) {
    r = g = b = l
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s
    const p = 2 * l - q
    r = hue(p, q, h + 1 / 3)
    g = hue(p, q, h)
    b = hue(p, q, h - 1 / 3)
  }
  const toHex = x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

// Keep any AI/custom accent refined, readable and glare-free on both light paper and dark slate.
export function refineAccent(hex, dark) {
  const rgb = parseHex(hex)
  if (!rgb) return dark ? DEFAULT_DARK_ACCENT : DEFAULT_LIGHT_ACCENT
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2])
  if (s < 0.08) return dark ? DEFAULT_DARK_ACCENT : DEFAULT_LIGHT_ACCENT
  const sat = dark ? Math.min(0.76, Math.max(0.42, s)) : Math.min(0.72, Math.max(0.36, s))
  const light = dark ? Math.min(0.74, Math.max(0.58, l)) : Math.min(0.47, Math.max(0.34, l))
  return hslToHex(h, sat, light)
}

export function hexToRgba(hex, alpha) {
  const rgb = parseHex(hex) || [201, 98, 29]
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`
}

export function resolveMoodAccent({ customAccent, aiTheme, adaptive = false, dark }) {
  const raw = customAccent || (adaptive ? aiTheme?.accentColor : '') || ''
  const accent = refineAccent(raw, dark)
  return {
    accent,
    soft: hexToRgba(accent, dark ? 0.16 : 0.12),
    glow: hexToRgba(accent, dark ? 0.11 : 0.06),
  }
}

export function intensityInfo(intensity) {
  return INTENSITY_META[intensity] || INTENSITY_META.normal
}

// Safely render lyric line text with Folia AI wordColors highlights (no innerHTML).
export function renderHighlightedLyric(container, fullText, wordColors, lyricHelpers, dark) {
  container.replaceChildren()
  const text = String(fullText || '')
  if (!text) return
  let ranges = []
  try {
    if (Array.isArray(wordColors) && wordColors.length && typeof lyricHelpers?.buildWordColorRanges === 'function') {
      ranges = lyricHelpers.buildWordColorRanges(text, wordColors) || []
    }
  } catch {
    ranges = []
  }
  if (!ranges.length) {
    container.textContent = text
    return
  }
  let cursor = 0
  for (const r of ranges) {
    const start = Math.max(cursor, Math.min(text.length, r.startOffset | 0))
    const end = Math.max(start, Math.min(text.length, r.endOffset | 0))
    if (start > cursor) container.append(document.createTextNode(text.slice(cursor, start)))
    if (end > start) {
      const span = document.createElement('span')
      span.className = 'kw'
      span.textContent = text.slice(start, end)
      span.style.color = refineAccent(r.color, dark)
      container.append(span)
    }
    cursor = end
  }
  if (cursor < text.length) container.append(document.createTextNode(text.slice(cursor)))
}

const VALID_QUALITIES = ['performance', 'original', 'high', 'ultra']
const VALID_RHYTHMS = ['wave', 'lift', 'legacy', 'off']
const VALID_ENTRANCES = ['sea', 'click']
const VALID_TYPEFACES = ['lab', 'modern', 'book']
const VALID_LOGO_PRESETS = ['default', 'minimal', 'custom']

const UNSAFE_STORED_SVG = /<\s*(?:script|foreignObject|iframe|object|embed|image|use|style|link|a|animate|set)\b|<\?\s*xml-stylesheet\b|<!\s*ENTITY\b|<!\s*DOCTYPE[\s\S]*?\[|\bon[a-z]+\s*=|\b(?:javascript|vbscript|https?:|ftp:|file:|data:)|@import\b|expression\s*\(/i

function sanitizeStoredLogo(raw) {
  if (!raw || typeof raw !== 'object') return null
  const { kind, data } = raw
  if (typeof data !== 'string') return null
  const trimmed = data.trim()
  if (kind === 'png') {
    if (!trimmed || trimmed.length > 512 * 1024 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return null
    return { kind: 'png', data: trimmed, name: String(raw.name || '自定义标志').slice(0, 80) }
  }
  if (kind === 'svg') {
    if (!trimmed || trimmed.length > 256 * 1024 || !/^<\s*svg\b/i.test(trimmed) || !/<\/\s*svg\s*>$/i.test(trimmed)) return null
    const body = trimmed
      .replace(/<!\s*DOCTYPE\s+svg\b[^<>[\]]*>/gi, '')
      .replace(/\bxmlns(?::[a-zA-Z_][\w.-]*)?\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    if (UNSAFE_STORED_SVG.test(body)) return null
    return {
      kind: 'svg',
      data: trimmed,
      name: String(raw.name || '自定义标志').slice(0, 80),
      ...(raw.viewBox ? { viewBox: String(raw.viewBox).slice(0, 80) } : {}),
    }
  }
  return null
}

// Persistent preferences & per-song dossier vault backed by folium.storage (with memory fallback).
function terminalPrefs(input) {
  const percent=(n,min,max,fallback)=>Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):fallback
  return {
    glass: ['clear','frost','crystal'].includes(input?.glass) ? input.glass : 'classic',
    sound: input?.sound === true,
    keepIdleCovers: input?.keepIdleCovers === true,
    detailNotes: input?.detailNotes === true,
    detailTilt: input?.detailTilt !== false,
    coreFollow: input?.coreFollow !== false,
    ringIdle: input?.ringIdle !== false,
    rhythmStrength: percent(input?.rhythmStrength,0,200,100),
    rhythmRange: percent(input?.rhythmRange,10,100,76),
    idleAmount: percent(input?.idleAmount,0,180,100),
    loopLabels: input?.loopLabels === true,
    loopFollow: input?.loopFollow === true,
    loopRhythm: input?.loopRhythm === true,
    soundVolume: Number.isFinite(input?.soundVolume) ? Math.min(1,Math.max(0,input.soundVolume)) : .35,
  }
}
export class ArchiveVault {
  constructor(storage) {
    this.storage = storage
    this.notes = Object.create(null)
    this.customLogo = null
    this.prefsTimer = 0
    this.notesTimer = 0
    this.pendingPrefs = null
    this.pendingNotes = null
  }
  async load(prefs) {
    if (!this.storage?.get) return
    try {
      const savedPrefs = await this.storage.get('prefs')
      if (savedPrefs && typeof savedPrefs === 'object') {
        // Older versions saved floatingLyric=true even for unrelated settings changes.
        // Require an explicit choice for the optional print on the cassette.
        if (typeof savedPrefs.dark === 'boolean') prefs.dark = savedPrefs.dark
        if (VALID_QUALITIES.includes(savedPrefs.quality)) prefs.quality = savedPrefs.quality
        if (savedPrefs.aaStyle !== undefined) prefs.aaStyle = savedPrefs.aaStyle === 'soft' ? 'soft' : 'crisp'
        if (VALID_RHYTHMS.includes(savedPrefs.rhythm)) prefs.rhythm = savedPrefs.rhythm
        if (VALID_ENTRANCES.includes(savedPrefs.entrance)) prefs.entrance = savedPrefs.entrance
        if (VALID_TYPEFACES.includes(savedPrefs.typeface)) prefs.typeface = savedPrefs.typeface
        if (typeof savedPrefs.ambient === 'boolean') prefs.ambient = savedPrefs.ambient
        if ('spineLyric' in savedPrefs) prefs.spineLyric = savedPrefs.spineLyric === true
        if ('uiStyle' in savedPrefs) prefs.uiStyle = savedPrefs.uiStyle === 'card' ? 'card' : 'pv'
        if ('extraction' in savedPrefs) prefs.extraction = savedPrefs.extraction === 'optics' ? 'optics' : 'profile'
        if ('logoPreset' in savedPrefs) {
          prefs.logoPreset = VALID_LOGO_PRESETS.includes(savedPrefs.logoPreset) ? savedPrefs.logoPreset : 'default'
        }
        for (const [key,value] of Object.entries(terminalPrefs(savedPrefs))) {
          if (key in savedPrefs) prefs[key] = value
        }
      }
      const savedNotes = await this.storage.get('songNotes')
      if (savedNotes && typeof savedNotes === 'object') {
        this.notes = Object.assign(Object.create(null), savedNotes)
      }
      const savedLogo = await this.storage.get('customLogo')
      this.customLogo = sanitizeStoredLogo(savedLogo)
    } catch {}
  }
  getCustomLogo() {
    return this.customLogo
  }
  setCustomLogo(logoData) {
    this.customLogo = sanitizeStoredLogo(logoData)
    if (this.storage?.set) {
      Promise.resolve(this.storage.set('customLogo', this.customLogo)).catch(() => {})
    }
  }
  savePrefs(prefs) {
    if (!this.storage?.set) return
    clearTimeout(this.prefsTimer)
    const validPresets = ['default', 'minimal', 'custom']
    const snapshot = {
      dark: !!prefs.dark,
      quality: prefs.quality,
      ...terminalPrefs(prefs),
      aaStyle: prefs.aaStyle === 'soft' ? 'soft' : 'crisp',
      rhythm: prefs.rhythm,
      entrance: prefs.entrance,
      typeface: prefs.typeface,
      ambient: prefs.ambient !== false,
      spineLyric: prefs.spineLyric === true,
      extraction: prefs.extraction === 'optics' ? 'optics' : 'profile',
      uiStyle: prefs.uiStyle === 'card' ? 'card' : 'pv',
      logoPreset: validPresets.includes(prefs.logoPreset) ? prefs.logoPreset : 'default',
    }
    this.pendingPrefs = snapshot
    this.prefsTimer = setTimeout(() => {
      this.prefsTimer = 0
      this.pendingPrefs = null
      Promise.resolve(this.storage.set('prefs', snapshot)).catch(() => {})
    }, 220)
  }
  getSong(key) {
    const raw = (key && this.notes[key]) ? this.notes[key] : null
    return {
      mood: raw?.mood || '',
      accent: raw?.accent || '',
      eqPreset: raw?.eqPreset || '',
    }
  }
  patchSong(key, patch) {
    if (!key) return
    const next = { ...this.getSong(key), ...patch }
    const clean = {
      mood: String(next.mood || '').slice(0, 24),
      accent: parseHex(next.accent) ? next.accent : '',
      eqPreset: String(next.eqPreset || '').slice(0, 24),
    }
    if (!clean.mood && !clean.accent && !clean.eqPreset) delete this.notes[key]
    else this.notes[key] = clean
    if (!this.storage?.set) return
    clearTimeout(this.notesTimer)
    const entries = Object.entries(this.notes).slice(-400)
    const payload = Object.fromEntries(entries)
    this.pendingNotes = payload
    this.notesTimer = setTimeout(() => {
      this.notesTimer = 0
      this.pendingNotes = null
      Promise.resolve(this.storage.set('songNotes', payload)).catch(() => {})
    }, 320)
  }
  dispose() {
    clearTimeout(this.prefsTimer)
    clearTimeout(this.notesTimer)
    this.prefsTimer = 0
    this.notesTimer = 0
    if (this.pendingPrefs && this.storage?.set) {
      const snapshot = this.pendingPrefs
      this.pendingPrefs = null
      Promise.resolve(this.storage.set('prefs', snapshot)).catch(() => {})
    }
    if (this.pendingNotes && this.storage?.set) {
      const payload = this.pendingNotes
      this.pendingNotes = null
      Promise.resolve(this.storage.set('songNotes', payload)).catch(() => {})
    }
  }
}
