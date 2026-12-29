import {localPlaylists,sources,readLibrary,playLibraryItem,replaceLibrary} from './library.mjs'
import {TerminalSound} from './terminal-sound.mjs'
import {VIDEO_START_TIME} from './startup/boot-motion'
import {fillBands,fillPlaybackPulse} from './spectrum.mjs'
import {ArchiveScene} from './scene/scene'
import {ArchiveCatalog} from './scene/data'
import {wrap} from './scene/archive-loop'
import {SpectrumEnvelope,ShelfSpectrum} from './scene/archive-play-motion'
import {profileChange} from './scene/profile'
import {fullMotion,reducedMotion} from './scene/motion-preferences'
import {qualityPresets} from './scene/render-quality'
import {createThemeSweep} from './theme-transition'
import {ModelViewer} from './scene/model-viewer'
import {InspectionOverlay} from './inspection-overlay'
import {DocumentDecryption} from './document-decryption'
import {RollingText} from './rolling-text'
import {welcomeOpacity} from './startup/arrival.mjs'
import {BootSequence,BOOT_DURATION} from './startup/boot'
import {openingMarkup} from './startup/markup'
import {
  logo,
  HAS_OFFICIAL_FAN_MARK,
  OFFICIAL_FAN_NOTICE,
  normalizeCustomLogo,
  resolveLogoPreset,
  renderBrandMarkMarkup,
  renderLabelMarkDataUrl,
  sanitizeCustomSvg,
  validateCustomPngDataUrl,
  isPngMagicBytes,
} from './scene/brand'
import {readQueue,collections,key,playItem,describeSongMeta,probeAudioSignals,safeCover} from './queue.mjs'
import {
  CURATED_PALETTE,
  EQ_PRESETS,
  ArchiveVault,
  songKey,
  resolveMoodAccent,
  intensityInfo,
  renderHighlightedLyric,
} from './personalize.mjs'
import styles from './terminal.css'
import inspectionStyle from './inspection-overlay.css'
import decryptionStyle from './document-decryption.css'
import viewerStyle from './viewer.css'
import bootStyle from './startup/opening.css'

const ico={
  search:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.6"/><path d="M10.7 10.7 13.8 13.8"/></svg>`,
  eq:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><path d="M3.2 12.6V9.2M3.2 6.4V3.4M8 12.6V6.6M8 3.8V3.4M12.8 12.6V8.4M12.8 5.6V3.4"/><circle cx="3.2" cy="7.8" r="1.3"/><circle cx="8" cy="5.2" r="1.3"/><circle cx="12.8" cy="7" r="1.3"/></svg>`,
  moon:`<svg class="ico ico-moon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.9 9.7A5.4 5.4 0 0 1 6.3 3.1a5.5 5.5 0 1 0 6.6 6.6Z"/></svg>`,
  sun:`<svg class="ico ico-sun" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 2.1v1.4M8 12.5v1.4M2.1 8h1.4M12.5 8h1.4M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1"/></svg>`,
  sliders:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.4 4.5h11.2M2.4 8h11.2M2.4 11.5h11.2"/><circle cx="5.6" cy="4.5" r="1.35" fill="var(--bg)"/><circle cx="10.4" cy="8" r="1.35" fill="var(--bg)"/><circle cx="6.8" cy="11.5" r="1.35" fill="var(--bg)"/></svg>`,
  arrowUpRight:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.8 11.2 11.2 4.8M6.2 4.8h5v5"/></svg>`,
  arrowRight:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8h9.6M9.2 4.6 12.8 8l-3.6 3.4"/></svg>`,
  arrowLeft:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.2 8H3.8M7.2 4.6 3.8 8l3.4 3.4"/></svg>`,
  up:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12.4V3.6M4.6 7 8 3.6 11.4 7"/></svg>`,
  down:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.6v8.8M4.6 9 8 12.4 11.4 9"/></svg>`,
  prev:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 3.8v8.4"/><path d="M11.8 4.2 6.5 8l5.3 3.8V4.2Z" fill="currentColor" stroke="none"/></svg>`,
  next:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.8 3.8v8.4"/><path d="M4.2 4.2 9.5 8l-5.3 3.8V4.2Z" fill="currentColor" stroke="none"/></svg>`,
  play:`<svg class="ico ico-play" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5.1 3.6 12.5 8l-7.4 4.4V3.6Z"/></svg>`,
  pause:`<svg class="ico ico-pause" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4.5" y="3.5" width="2.4" height="9" rx=".8"/><rect x="9.1" y="3.5" width="2.4" height="9" rx=".8"/></svg>`,
  heart:`<svg class="ico ico-heart" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.1S2.6 9.8 2.6 6.1A3.1 3.1 0 0 1 8 4.1a3.1 3.1 0 0 1 5.4 2c0 3.7-5.4 7-5.4 7Z"/></svg>`,
  repeat:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 3.2 13.4 5l-1.8 1.8"/><path d="M2.8 7.6V6.4A1.4 1.4 0 0 1 4.2 5h9.2"/><path d="M4.4 12.8 2.6 11l1.8-1.8"/><path d="M13.2 8.4v1.2a1.4 1.4 0 0 1-1.4 1.4H2.6"/></svg>`,
  shuffle:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 3.2 13.5 5l-1.9 1.8"/><path d="M11.6 9.2 13.5 11l-1.9 1.8"/><path d="M2.5 5h2.2c1.2 0 1.9.7 2.8 2.2l1 1.6C9.4 10.3 10.1 11 11.3 11h2.2"/><path d="M2.5 11h2.2c1 0 1.7-.5 2.4-1.6M9.1 6.4C9.8 5.4 10.4 5 11.3 5h2.2"/></svg>`,
  volume:`<svg class="ico ico-vol-on" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.3h2.4L8.6 3.8v8.4L5.4 9.7H3a.8.8 0 0 1-.8-.8V7.1a.8.8 0 0 1 .8-.8Z"/><path d="M11 5.8a3.2 3.2 0 0 1 0 4.4M12.7 4.2a5.4 5.4 0 0 1 0 7.6"/></svg>`,
  mute:`<svg class="ico ico-vol-off" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.3h2.4L8.6 3.8v8.4L5.4 9.7H3a.8.8 0 0 1-.8-.8V7.1a.8.8 0 0 1 .8-.8Z"/><path d="M11.2 6.2 14 9M14 6.2 11.2 9"/></svg>`,
  stage:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.2" y="3.2" width="11.6" height="9.6" rx="1.8"/><path d="M5.2 6.8h5.6M5.2 9.4h3.6"/></svg>`,
  spark:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2 9.4 6.6 13.8 8 9.4 9.4 8 13.8 6.6 9.4 2.2 8 6.6 6.6 8 2.2Z"/></svg>`,
  plus:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M8 3.6v8.8M3.6 8h8.8"/></svg>`,
  close:`<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true"><path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/></svg>`,
}

const swatchMarkup = CURATED_PALETTE.map(c =>
  `<button type="button" class="swatch${c.id==='auto'?' is-auto':''}" data-accent="${c.hex}" title="${c.label}" aria-label="${c.label}">${c.hex?`<i style="background:${c.hex}"></i>`:`<span>AI</span>`}</button>`
).join('')

const eqPresetMarkup = [
  ...EQ_PRESETS.map(p => `<button type="button" data-eq-mode="preset:${p.id}">${p.label}</button>`),
  `<button type="button" data-eq-mode="custom:custom1">自定 1</button>`,
  `<button type="button" data-eq-mode="custom:custom2">自定 2</button>`,
].join('')

const studyOptions=[
  ['detailNotes','档案袋标注与微型文字','FILE NOTES',false],
  ['detailTilt','档案袋跟随鼠标','FILE TILT',true],
  ['coreFollow','机芯与双环跟随鼠标','CORE FOLLOW',true],
  ['ringIdle','双环待机缓转','RING IDLE',true],
  ['loopLabels','无限环英文标注','SECTION LABELS',false],
  ['loopFollow','无限环跟随鼠标','ORBIT FOLLOW',false],
  ['loopRhythm','无限环音乐律动','ORBIT PULSE',false],
]
const motionRanges=[
  ['rhythmStrength','档案墙律动幅度',0,200,100],
  ['rhythmRange','律动范围',10,100,76],
  ['idleAmount','待机起伏幅度',0,180,100],
]
const template=`
<style>${bootStyle}\n${inspectionStyle}\n${decryptionStyle}\n${viewerStyle}\n${styles}</style>
<section class="lab" style="visibility:hidden" tabindex="-1" aria-label="莱茵生命音乐档案">
<div class="archive-stage">
<div class="rhine-scene" tabindex="0" aria-label="上下翻阅曲目，左右切换专辑，回车播放">
<svg class="rhine-inspection-marks" preserveAspectRatio="none"><path class="rhine-inspection-lines"/><g/><circle class="rhine-inspection-point" r="1.8"/></svg>
<div class="rhine-inspection-text">CONFIDENTIALITY<strong> : BUSINESS USE</strong></div></div>
<div class="mood-veil" aria-hidden="true"></div>
<div class="hud">
<header class="top">
<button id="brand" title="重播启动动画"><span id="brand-mark-slot" class="brand-mark-slot">${logo}</span><span class="brand-card">RHINE LAB<small>ACOUSTIC ARCHIVE</small></span><span class="brand-pv" aria-hidden="true"><strong>RHINE LAB</strong><small>SYNTHESIZE INFORMATION</small><em>ANALYSIS <b>OS</b></em></span></button>
<div class="tools-wrap">
<div class="tools" role="toolbar" aria-label="档案操作">
<button id="find" class="tool-btn" title="检索队列、浏览曲库或全网搜歌 (/)">${ico.search}<span class="tool-copy"><em class="pv-kicker">INDEX</em><span>检索</span></span><kbd>/</kbd></button>
<span class="tool-sep pv-only-tool" aria-hidden="true"></span>
<button id="pv-lyric-btn" class="tool-btn pv-only-tool" title="展开同步歌词">${ico.stage}<span class="tool-copy"><em class="pv-kicker">LYRICS</em><span>歌词</span></span></button>
<span class="tool-sep" aria-hidden="true"></span>
<button id="eq-btn" class="tool-btn" aria-expanded="false" aria-controls="eq-panel" title="声学调音台与单曲音效记忆">${ico.eq}<span class="tool-copy"><em class="pv-kicker">ACOUSTIC</em><span>声学</span></span></button>
<span class="tool-sep" aria-hidden="true"></span>
<button id="theme" class="tool-btn" title="切换明暗外观">${ico.moon}${ico.sun}<span class="tool-copy"><em class="pv-kicker">THEME</em><span class="theme-label">暗色</span></span></button>
<span class="tool-sep" aria-hidden="true"></span>
<button id="settings-btn" class="tool-btn" aria-expanded="false" aria-controls="settings-panel" title="显示与个性化偏好">${ico.sliders}<span class="tool-copy"><em class="pv-kicker">DISPLAY</em><span>显示</span></span></button>
</div>
<div id="eq-panel" class="popover-panel eq-panel" data-open="false" inert role="dialog" aria-label="莱茵声学调音台">
<div class="pref-head"><span>声学调音台</span><small id="eq-state-tag">ACOUSTIC EQ</small></div>
<p class="eq-hint" id="eq-hint" hidden></p>
<div class="pref-seg cols-4" id="eq-presets" role="group" aria-label="音效预设">${eqPresetMarkup}</div>
<div class="eq-sliders" id="eq-sliders" aria-label="10 段频率均衡"></div>
<div class="eq-footer">
<button type="button" id="eq-bind-song" class="eq-action">${ico.spark}<span>为此曲记住音效</span></button>
<button type="button" id="eq-reset" class="eq-action ghost">恢复默认</button>
</div>
</div>
<div id="settings-panel" class="popover-panel settings-panel" data-open="false" inert role="dialog" aria-label="显示与个性化偏好">
<div class="pref-group">
<div class="pref-head"><span>场景直达</span><small>OBJECT STUDY</small></div>
<div class="pref-seg cols-3" role="group" aria-label="场景直达">
<button id="jump-case">机芯拆解</button><button id="jump-optics">双环特写</button><button id="jump-infinity">无限环</button>
</div></div>
<div class="pref-group">
<div class="pref-head"><span>界面风格</span><small>INTERFACE STYLE</small></div>
<div class="pref-seg cols-2" role="group" aria-label="界面风格">
<button type="button" data-pref="uiStyle" data-value="pv">PV 原版</button>
<button type="button" data-pref="uiStyle" data-value="card">音乐卡片</button>
</div>
</div>
<div class="pref-group">

<div class="pref-head"><span>PV 待机封面</span><small>IDLE COVERS</small></div>
<div class="pref-seg cols-2" role="group" aria-label="PV 待机封面">
<button type="button" data-pref="keepIdleCovers" data-value="off">自动隐藏</button>
<button type="button" data-pref="keepIdleCovers" data-value="on">保留封面</button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>PV 抽取镜头</span><small>FILE ACCESS</small></div>
<div class="pref-seg cols-2" role="group" aria-label="PV 抽取镜头">
<button type="button" data-pref="extraction" data-value="profile">分区档案</button>
<button type="button" data-pref="extraction" data-value="optics">双环解密</button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>终端标志</span><small>TERMINAL MARK</small></div>
<div class="pref-seg ${HAS_OFFICIAL_FAN_MARK?'cols-4':'cols-3'}" role="group" aria-label="终端标志">
<button type="button" data-pref="logoPreset" data-value="default">默认</button>
${HAS_OFFICIAL_FAN_MARK?'<button type="button" data-pref="logoPreset" data-value="original">原作风格</button>':''}
<button type="button" data-pref="logoPreset" data-value="minimal">极简风格</button>
<button type="button" data-pref="logoPreset" data-value="custom">自定义</button>
</div>
<div class="logo-card">
<div class="logo-preview" id="logo-preview" aria-label="当前终端标志预览"></div>
<div class="logo-meta">
<div class="logo-meta-title" id="logo-meta-title">默认 · 莱茵示波</div>
<div class="logo-meta-sub" id="logo-meta-sub">原创几何标志 · 深浅色自适应</div>
<div class="logo-custom-bar" id="logo-custom-bar" hidden>
<input type="file" id="logo-file" accept=".svg,.png,image/svg+xml,image/png" hidden>
<button type="button" id="logo-import" class="logo-btn">导入 SVG/PNG</button>
<button type="button" id="logo-reset" class="logo-btn ghost">恢复默认</button>
</div>
<div class="logo-preview-bar">
<button type="button" id="logo-replay" class="logo-link">预览开场绘制 ↗</button>
</div>
</div>
</div>
<p class="logo-notice" id="logo-notice" hidden></p>
</div>
<div class="pref-group">
<div class="pref-head"><span>玻璃折射</span><small>GLASS</small></div>
<div class="pref-seg cols-2" role="group" aria-label="玻璃折射">
<button type="button" data-pref="glass" data-value="classic">经典磨砂</button>
<button type="button" data-pref="glass" data-value="clear">晶莹通透</button>
<button type="button" data-pref="glass" data-value="frost">浓霜冰雕</button>
<button type="button" data-pref="glass" data-value="crystal">高折水晶</button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>交互音效</span><small id="sound-level"></small></div>
<div class="pref-seg cols-2" role="group" aria-label="交互音效">
<button type="button" data-pref="sound" data-value="off">关闭</button>
<button type="button" data-pref="sound" data-value="on">开启</button>
</div>
<input type="range" id="sound-volume" aria-label="交互音量" min="0" max="100" step="1">
</div>
<div class="pref-group">
<div class="pref-head"><span>边缘质感</span><small>ANTIALIASING</small></div>
<div class="pref-seg cols-2" role="group" aria-label="边缘质感">
<button type="button" data-pref="aaStyle" data-value="crisp">高清锐利</button>
<button type="button" data-pref="aaStyle" data-value="soft">柔和抗锯齿</button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>卡片顶边歌词</span><small>SPINE LYRIC</small></div>
<div class="pref-seg cols-2" role="group" aria-label="卡片顶边歌词">
<button type="button" data-pref="spineLyric" data-value="off">仅底栏</button>
<button type="button" data-pref="spineLyric" data-value="on">底栏和卡片顶边</button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>字体风格</span><small>TYPEFACE</small></div>
<div class="pref-seg" role="group" aria-label="字体风格">
<button type="button" data-pref="typeface" data-value="lab">终端黑体</button>
<button type="button" data-pref="typeface" data-value="modern">简约黑体</button>
<button type="button" data-pref="typeface" data-value="book">典藏宋体</button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>渲染画质</span><small>QUALITY</small></div>
<div class="pref-seg cols-4" role="group" aria-label="渲染画质">
<button type="button" data-pref="quality" data-value="performance">流畅<em>1×</em></button>
<button type="button" data-pref="quality" data-value="original">均衡<em>1.5×</em></button>
<button type="button" data-pref="quality" data-value="high">高清<em>2×</em></button>
<button type="button" data-pref="quality" data-value="ultra">极致<em>3×</em></button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>入场方式</span><small>ENTRANCE · 切换即预览</small></div>
<div class="pref-seg cols-2" role="group" aria-label="入场方式">
<button type="button" data-pref="entrance" data-value="sea">卡片海浪</button>
<button type="button" data-pref="entrance" data-value="click">右上点选</button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>音乐律动</span><small>RHYTHM</small></div>
<div class="pref-seg cols-4" role="group" aria-label="音乐律动">
<button type="button" data-pref="rhythm" data-value="wave">波纹</button>
<button type="button" data-pref="rhythm" data-value="lift">分层</button>
<button type="button" data-pref="rhythm" data-value="legacy">经典</button>
<button type="button" data-pref="rhythm" data-value="off">关闭</button>
</div>
</div>
<div class="pref-group">
<div class="pref-head"><span>静置微澜</span><small>AMBIENT SWELL</small></div>
<div class="pref-seg cols-2" role="group" aria-label="静置微澜">
<button type="button" data-pref="ambient" data-value="on">微微起伏</button>
<button type="button" data-pref="ambient" data-value="off">完全静止</button>
</div>
</div>
${motionRanges.map(([key,label,min,max])=>`<div class="pref-group">
<label class="pref-head" for="${key}"><span>${label}</span><small id="${key}-level"></small></label>
<input class="motion-level" type="range" id="${key}" min="${min}" max="${max}"></div>`).join('')}
${studyOptions.map(([key,label,hint])=>`<div class="pref-group">
<div class="pref-head"><span>${label}</span><small>${hint}</small></div>
<div class="pref-seg cols-2" role="group" aria-label="${label}">
<button type="button" data-pref="${key}" data-value="off">关闭</button>
<button type="button" data-pref="${key}" data-value="on">开启</button>
</div></div>`).join('')}
</div>
</div>
</header>
<div class="rail"><span>01</span><i></i>FOLIA　/　RECORDS</div>
<section class="selected"><button id="jacket" title="抽取档案"><img alt="选中歌曲封面" hidden><span>NO ART</span></button><div class="meta">
<div class="index"><b id="number"></b> <span id="total"></span><em id="lane"></em></div>
<h1 id="title"></h1><p id="artist"></p>
<div class="mood-chip" id="mood-chip" hidden><span class="mood-ico" id="mood-ico"></span><strong id="mood-name"></strong><small id="mood-meta"></small></div>
<div class="actions"><button id="detail"><span>抽取档案</span>${ico.arrowUpRight}</button><button class="primary" id="play">${ico.play}<span>播放</span></button><button id="stage-quick" class="icon-btn" title="进入 Folia 全屏歌词舞台" aria-label="进入歌词舞台">${ico.stage}</button></div>
</div></section>
<div class="section-axis" aria-hidden="true"><i></i><small>INTERNAL DATABASE</small>
<div class="axis-ticks" aria-hidden="true" hidden>
  <span class="tick-dash"></span>
  <span class="tick-pill">RHINE LAB AUDIO DB</span>
  <div class="tick-window">
    <div class="tick-roll">
      <span>THE ARCHIVE PRESERVES EACH RECORDING WITH<br>ITS RELEASE NOTES AND ORIGINAL POSITION IN<br>THE ALBUM'S RUNNING ORDER.</span>
      <span>THE INDEX LINKS EACH TRACK TO ITS ALBUM,<br>PERFORMERS AND ORIGINAL RECORDING SESSION.<br>REFER TO THE ATTACHED FILE.</span>
      <span>THE DISPLAY DIVIDES THE SIGNAL INTO THREE<br>FREQUENCY BANDS, FROM THE LOWEST NOTES TO<br>THE HIGHEST AUDIBLE OVERTONES.</span>
    </div>
  </div>
  <span class="tick-pill lower">AUDIO STREAM</span>
  <div class="tick-window stream">
    <div class="tick-roll">
      <span>01   /   RECORD INDEX<br>CATALOGUE ENTRY — RHINE LAB AUDIO ARCHIVE<br>ORIGINAL SEQUENCE NUMBER<br>REFERENCE COPY<br><br>02   /   TRACK INFORMATION<br>RECORDING TITLE AND FEATURED PERFORMERS<br>ALBUM REFERENCE</span>
      <span>03   /   SIGNAL ANALYSIS<br>LOW FREQUENCY<br>MIDRANGE AND UPPER REGISTER<br>LEFT AND RIGHT CHANNEL BALANCE<br><br>04   /   PLAYBACK<br>ELAPSED TIME AND TOTAL RECORDING DURATION<br>END OF RECORD</span>
    </div>
  </div>
  <span class="tick-base"></span>
</div>
<div class="section-badge"><strong id="section-code"></strong><span>MUSIC ARCHIVE</span></div></div>
<section class="dossier" hidden>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <defs>
    <filter id="sleeve-detail" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">
      <feGaussianBlur in="SourceGraphic" stdDeviation="1.25" edgeMode="duplicate" result="soft"/>
      <feComposite in="soft" in2="SourceGraphic" operator="over" result="filled"/>
      <feComposite in="SourceGraphic" in2="filled" operator="arithmetic" k2="1.55" k3="-.55"/>
    </filter>
</defs></svg>
      <div class="sheet-top" aria-hidden="true"><span class="sheet-kicker">SECTION PROFILE</span><span class="sheet-access"><b>GENERAL ACCESS CENTER</b><em></em></span></div>
      <div class="sheet-hatch" aria-hidden="true"></div>
<div class="sheet-mark" aria-hidden="true">■　AUDIO ARCHIVE　│　<span id="sheet-code"></span></div>
<div class="sheet-bars" aria-hidden="true"><i></i><i></i><i></i><b>STANDBY</b></div>
<div class="index"><b id="serial"></b><span id="phase">DECRYPTING</span></div>
<h2 id="name"></h2><p id="by"></p>
<div class="record"><img id="art" alt="专辑封面" hidden><div><small>ALBUM / 专辑</small><strong id="album"></strong><small id="origin"></small></div></div>
<div class="personal-box">
<div class="ai-memo" id="ai-memo" hidden><div class="ai-memo-head">${ico.spark}<strong id="ai-theme-title"></strong><span id="ai-intensity"></span></div><p id="ai-theme-desc"></p></div>
<div class="vault-row">
<span class="vault-label">专属色卡</span>
<div class="swatches" id="swatches" role="group" aria-label="单曲专属色卡">${swatchMarkup}</div>
</div>
<div class="vault-row eq-row" id="dossier-eq-row">
<span class="vault-label">单曲音效</span>
<span class="vault-eq-val" id="dossier-eq-val">跟随全局声学</span>
<button type="button" id="dossier-eq-clear" class="vault-clear" hidden>清除</button>
</div>
</div>
<div class="actions"><button id="collapse">${ico.arrowLeft}<span>归档</span></button><button id="study"><span>360° 拆解</span></button><button id="dossier-stage">${ico.stage}<span>歌词舞台</span></button><button class="primary" id="listen">${ico.play}<span>播放</span></button></div>
</section>
<nav class="step"><button id="up" aria-label="上一份档案">${ico.up}</button><span id="counter"></span><button id="down" aria-label="下一份档案">${ico.down}</button></nav>
<section class="pv-focus" aria-label="档案焦点">
<div class="pv-crumb"><span>INTERNAL DATABASE</span><i>/</i><em id="pv-lane"></em></div>
<div class="pv-file-row"><span class="pv-file-prefix">FILE NUMBER:</span><strong id="pv-number"></strong></div>
<div class="pv-rule" aria-hidden="true"><i class="pv-sq"></i><span></span><small>REFERENCE AREA</small></div>
<div class="pv-meta"><h2 id="pv-title"></h2><p id="pv-artist"></p></div>
<div class="pv-actions">
<button type="button" id="pv-access"><span>ACCESS FILE</span>${ico.arrowRight}</button>
<button type="button" id="pv-model" title="查看机芯、双环与无限环">360°</button>
<button type="button" id="pv-play" class="pv-play-btn">${ico.play}<span>PLAY</span></button>
</div>
</section>
<div class="pv-counter" aria-label="当前档案计数">
<small>ARCHIVE / SELECT</small>
<div class="pv-count-num"><b id="pv-idx"></b><span>/</span><em id="pv-total"></em></div>
</div>
<nav class="pv-nav" aria-label="工作台导航">
<div class="pv-row-nav">
<button type="button" id="pv-up" aria-label="上一首">${ico.up}</button>
<div class="pv-ticks" id="pv-ticks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
<button type="button" id="pv-down" aria-label="下一首">${ico.down}</button>
</div>
<div class="pv-col-nav">
<button type="button" id="pv-col-prev" aria-label="上一列">${ico.arrowLeft}</button>
<div class="pv-col-label"><small id="pv-col-num">COLUMN 01 / 01</small><span id="pv-col-name"></span></div>
<button type="button" id="pv-col-next" aria-label="下一列">${ico.arrowRight}</button>
</div>
</nav>
<div class="pv-powered" aria-hidden="true">POWERED BY <b>RHINE LAB</b><i></i></div>
<button type="button" id="skip-scan">跳过解密 ${ico.arrowRight}</button>
<div class="pv-detail-left" hidden>
<div class="pv-detail-no" id="pv-detail-no">NO.0001</div>
<small>INTERNAL DATABASE</small>
<button type="button" id="pv-study"><span>360° 查看完整模型</span>${ico.arrowUpRight}</button>
</div>
<div class="empty" hidden><small>NO RECORDS　 /　 00</small><h2>播放队列为空</h2><p id="empty-hint">在 Folia 播放一首歌，或按 <kbd>/</kbd> 切换「全网发现」直接搜歌点播。</p></div>
<div class="status" role="status">正在装配三维档案…</div>
<footer class="transport">
<div class="now-wrap"><button id="now" title="定位正在播放的歌曲"></button><div class="eq-viz" id="eq-viz" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
<div class="transport-buttons">
<button id="loop" title="切换循环模式" aria-label="循环模式" data-mode="off">${ico.repeat}<em class="loop-one">1</em></button>
<button id="prev" title="上一曲" aria-label="上一曲">${ico.prev}</button>
<button id="toggle" title="播放或暂停" aria-label="播放或暂停">${ico.play}${ico.pause}</button>
<button id="next" title="下一曲" aria-label="下一曲">${ico.next}</button>
<button id="shuffle" title="随机洗牌当前队列" aria-label="队列洗牌">${ico.shuffle}</button>
<button id="like" title="收藏当前播放的歌曲" aria-label="收藏">${ico.heart}</button>
</div>
<button id="lyric" title="展开同步歌词">同步歌词</button>
<div class="transport-right">
<div class="vol-wrap">
<button id="mute" title="静音或取消静音" aria-label="静音">${ico.volume}${ico.mute}</button>
<div class="vol-slider-box"><input type="range" id="vol" min="0" max="100" step="1" aria-label="音量"></div>
</div>
<button id="stage-btn" class="stage-btn" title="切换到 Folia 全屏歌词舞台" aria-label="歌词舞台">${ico.stage}</button>
<span id="time"></span>
</div>
<div class="bar-hit" id="bar-hit" role="slider" aria-label="播放进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0"><div class="bar"><i id="bar-fill"></i><span class="bar-thumb" id="bar-thumb"></span></div><span class="bar-tip" id="bar-tip" hidden>00:00</span></div>
</footer>
</div>
<div class="drawer-backdrop" data-open="false"></div>
<aside class="drawer" data-open="false" inert>
<div class="drawer-tabs" id="drawer-tabs" hidden>
<button type="button" data-search-tab="queue" aria-pressed="true">当前队列</button>
<button type="button" data-search-tab="library" aria-pressed="false">曲库与歌单</button>
<button type="button" data-search-tab="omni" aria-pressed="false">全网发现</button>
</div>
<div class="omni-providers" id="omni-providers" hidden></div>
<div class="drawer-head">${ico.search}<input type="search" id="drawer-input" placeholder="检索队列中的歌曲 / 歌手 / 专辑" maxlength="200"><strong id="caption"></strong><button id="dismiss" aria-label="关闭">${ico.close}</button></div>
<div id="results"></div>
</aside>
<div class="launch-veil" id="launch-veil" hidden aria-hidden="true">
<div class="launch-glow" id="launch-glow"></div>
<div class="launch-caption" id="launch-caption" data-visible="false"><img id="launch-cover" alt="" hidden><div class="launch-meta"><span class="launch-tag">ARCHIVE UNSEALED · 启封声学舞台</span><strong id="launch-title"></strong><small id="launch-artist"></small></div></div>
</div>
</div>
<div class="opening" hidden><div class="opening-bg" aria-hidden="true"><svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke-width="2.2"><path d="M-210 705C-45 705 182 704 247 567C337 377 99 306 4 435S27 680 169 631C309 584 227 314 279 111S568-113 568-113"/><path d="M1560-80C1374 114 1671 168 1601 323S1371 367 1431 480S1692 666 1559 787S1329 886 1498 1130"/><circle cx="1450" cy="648" r="346"/><circle cx="1450" cy="648" r="348"/></g></svg></div><div class="rhine-startup-stage"></div><button id="skip"><span>跳过　ESC</span>${ico.arrowUpRight}</button></div>
</section>`

const stamp=sec=>{const v=Number.isFinite(sec)&&sec>0?sec:0;return String(Math.floor(v/60)).padStart(2,'0')+':'+String(Math.floor(v%60)).padStart(2,'0')}
const no=i=>String(i+1).padStart(4,'0')
const LOOP_ORDER=['off','all','one']
const LOOP_LABELS={off:'顺序播放',all:'列表循环',one:'单曲循环'}
const EQ_LABELS={flat:'原声',vocal:'人声',bass:'低音',hall:'音乐厅',lofi:'Lo-Fi',radio:'电台',custom1:'自定 1',custom2:'自定 2'}
const fmtHz=hz=>hz>=1000?(hz/1000)+'k':String(hz)

export async function start(root,f,signal,prefs){
  const pb=f.playback, $=s=>root.querySelector(s), $$=s=>root.querySelectorAll(s)
  root.innerHTML=template
  const lab=$('.lab'),host=$('.rhine-scene'), drawer=$('.drawer'), backdrop=$('.drawer-backdrop'), input=$('#drawer-input'), results=$('#results')
  const settingsPanel=$('#settings-panel'), settingsBtn=$('#settings-btn'), eqPanel=$('#eq-panel'), eqBtn=$('#eq-btn'), toolsWrap=$('.tools-wrap')
  const eqVizBars=[...$$('#eq-viz i')], barHit=$('#bar-hit'), barFill=$('#bar-fill'), barThumb=$('#bar-thumb'), barTip=$('#bar-tip')
  const volInput=$('#vol'), muteBtn=$('#mute'), loopBtn=$('#loop')
  const launchVeil=$('#launch-veil'), launchGlow=$('#launch-glow'), launchCaption=$('#launch-caption'), launchCover=$('#launch-cover')
  const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal})
  const click=(id,fn)=>listen($('#'+id),'click',fn)
  const text=(s,value)=>{const el=$(s);if(el&&el.textContent!==value) el.textContent=value}
  const motionQuery=matchMedia('(prefers-reduced-motion: reduce)')
  let reduced=motionQuery.matches

  const vault=new ArchiveVault(f.storage)
  await vault.load(prefs)
  for(const [key,,,initial] of studyOptions)prefs[key]??=initial
  for(const [key,,,,initial] of motionRanges)prefs[key]??=initial
  if(signal.aborted)return
  root.host.style.background=prefs.dark?'#0d151f':'#eeebe6'
  lab.classList.toggle('night',prefs.dark)
  for(const roll of $$('.tick-roll'))roll.after(roll.cloneNode(true))
  const sound=new TerminalSound(prefs,pb,reduced)
  let scanPlayed=false,decryptPending=false
  if(signal.aborted) return

  const themeSweep=createThemeSweep(lab)
  let frame=0,last=0,tick=0,ready=false,viewer,observer,scene,timeout,refreshTimer,hudTimer,omniTimer,omniAbort,omniReqId=0,artTimer
  let selected=0,snapshot={items:[],currentIndex:-1},detail=false,mode='',searchTab='queue',omniProvider=''
  let openPopover='',lines=[],line=-1,boot,bootStart=0,arrivalTime=-1,entryTarget=null,previousSong,nowIndex=-1,stageScale=1
  let currentDuration=0,seeking=false,seekRatio=0,aiTheme=null,eqState=null,eqDraft=null,volTimer=0,lastAutoEqKey=''
  let launchState=null,lastMoodCss='',glideUiDirty=false,leftForPlayer=false,wasHiddenBox=false,playerFlagTimer=0,returnFrame=0,recoverTimer=0,recovering=false,recoverCount=0,suspended=false,queueDirtyWhileSuspended=false
  let store,libraryRequest,playRequest
  // The original framing is unobstructed until the user reaches for controls.
  let activeUntil=0,cleanFrame=false
  function showTools(){
    activeUntil=performance.now()+2350
    lab.classList.remove('study-clean','study-still')
    if(cleanFrame){
      cleanFrame=false
      lab.classList.remove('film-frame')
      scene?.setShowMusic(!lab.classList.contains('scanning'))
    }
  }
  for(const event of ['pointermove','pointerdown','wheel','keydown','focusin'])listen(lab,event,showTools)
  try {store=f.internals?.stores?.playback} catch {}
  const raw=()=>store?.getState?.()??{}
  const catalog=new ArchiveCatalog(), envelope=new SpectrumEnvelope(), shelf=new ShelfSpectrum(), samples=new Float32Array(128)
  const track=()=>catalog.records[selected]?.track
  const songCover=song=>safeCover(describeSongMeta(f.omni,song)?.coverUrl||song?.coverUrl)
  const trackCover=t=>t?.coverUrl || (t?.item?.song?songCover(t.item.song):'') || (t?.item.index===nowIndex?safeCover(raw().cachedCoverUrl):'') || ''
  if(!f.omni?.searchSongs) text('#empty-hint','在 Folia 播放或添加歌曲到当前队列后，档案阵列会自动展开。')
  const activeKey=()=>songKey(track()?.item?.song||track())
  const playingKey=()=>{
    const s=pb.getState()?.song
    return s?songKey(s):''
  }
  const scan=new InspectionOverlay({host,marks:$('svg.rhine-inspection-marks'),lines:$('.rhine-inspection-lines'),corners:$('.rhine-inspection-marks g'),point:$('.rhine-inspection-point'),label:$('.rhine-inspection-text'),labelValue:$('.rhine-inspection-text strong')})
  const docDecrypt=new DocumentDecryption()
  const rollers={
    number:new RollingText($('#number')),
    counter:new RollingText($('#counter')),
    title:new RollingText($('#title')),
    artist:new RollingText($('#artist')),
    pvNumber:new RollingText($('#pv-number')),
    pvTitle:new RollingText($('#pv-title')),
    pvArtist:new RollingText($('#pv-artist')),
    pvIdx:new RollingText($('#pv-idx')),
  }
  const emptyEl=$('.empty'),selectedEl=$('.selected'),stepEl=$('.step')
  const pvFocusEl=$('.pv-focus'),pvCounterEl=$('.pv-counter'),pvNavEl=$('.pv-nav'),pvDetailLeftEl=$('.pv-detail-left')
  const pvColPrevBtn=$('#pv-col-prev'),pvColNextBtn=$('#pv-col-next'),pvTickEls=$$('#pv-ticks i')
  const clean=[]
  signal.addEventListener('abort',()=>{
    clearTimeout(timeout);clearTimeout(refreshTimer);clearTimeout(hudTimer);clearTimeout(omniTimer);clearTimeout(volTimer);clearTimeout(artTimer);clearTimeout(playerFlagTimer);clearTimeout(recoverTimer)
    cancelAnimationFrame(returnFrame)
    omniAbort?.abort();vault.dispose();cancelAnimationFrame(frame)
    observer?.disconnect()
    for(const off of clean) off?.()
    Object.values(rollers).forEach(r=>r.dispose())
    docDecrypt.clear()
    sound.close()
    cancelLibraryRead()
    playRequest?.abort()
    themeSweep.dispose();viewer?.dispose();scan.dispose();scene?.dispose()
  },{once:true})
  const signals=await probeAudioSignals(f)
  if(signal.aborted) return

  function message(s,ms=3000){
    clearTimeout(timeout)
    $('.status').hidden=!s
    text('.status',s)
    if(ms) timeout=setTimeout(()=>{$('.status').hidden=true},ms)
  }
  function action(fn){
    return async()=>{try {await fn()}catch(e){if(!signal.aborted)message('Folia 操作失败 · '+e.message)}}
  }
  function setPopover(kind){
    openPopover=kind||''
    for(const [name,panel,btn] of [['settings',settingsPanel,settingsBtn],['eq',eqPanel,eqBtn]]){
      const on=openPopover===name
      panel.dataset.open=String(on)
      panel.inert=!on
      btn.setAttribute('aria-expanded',String(on))
      btn.classList.toggle('is-active',on)
    }
    if(openPopover) lab.dataset.popover=openPopover
    else delete lab.dataset.popover
    if(openPopover==='eq') renderEq()
  }
  function currentLogoConfig(){
    const custom=normalizeCustomLogo(vault.getCustomLogo())
    const preset=resolveLogoPreset(prefs.logoPreset,custom)
    return {preset,custom}
  }
  function applyLogoUI(){
    const cfg=currentLogoConfig()
    const markSlot=$('#brand-mark-slot')
    if(markSlot) markSlot.innerHTML=renderBrandMarkMarkup(cfg,{withCaption:true})
    const preview=$('#logo-preview')
    if(preview) preview.innerHTML=renderBrandMarkMarkup(cfg,{withCaption:false,ariaLabel:'终端标志预览'})
    const customBar=$('#logo-custom-bar')
    const notice=$('#logo-notice')
    const importBtn=$('#logo-import')
    const isCustomTab=prefs.logoPreset==='custom'
    if(customBar) customBar.hidden=!isCustomTab
    if(importBtn) importBtn.textContent=cfg.custom?'替换 SVG/PNG':'导入 SVG/PNG'
    const titles={
      default:'默认 · 莱茵示波',
      original:'原作风格 · 莱茵生命',
      minimal:'极简风格 · 光学双环',
      custom:cfg.custom?('自定义 · '+cfg.custom.name):'自定义 · 尚未导入素材',
    }
    const subs={
      default:'原创双六边形示波器 · 笔画绘制动画',
      original:'非官方同人预设 · 还原 PV 笔画绘制',
      minimal:'原创几何双环十字 · 笔画绘制动画',
      custom:cfg.custom
        ?(cfg.custom.kind==='svg'?'本地安全 SVG · 笔画绘制动画':'本地安全 PNG · 柔和渐显动画')
        :'仅本地保存 · 自动剥离脚本与外部引用',
    }
    const shownKey=isCustomTab?'custom':cfg.preset
    text('#logo-meta-title',titles[shownKey]||titles.default)
    text('#logo-meta-sub',subs[shownKey]||subs.default)
    if(notice){
      if(cfg.preset==='original'&&OFFICIAL_FAN_NOTICE){
        notice.hidden=false
        notice.textContent=OFFICIAL_FAN_NOTICE
      }else if(isCustomTab&&!cfg.custom){
        notice.hidden=false
        notice.textContent='请点击上方按钮导入本地 SVG 或 PNG，未导入前暂显示默认标志。'
      }else{
        notice.hidden=true
        notice.textContent=''
      }
    }
    scene?.setLogoMark(renderLabelMarkDataUrl(cfg))
  }
  async function importLogoFile(file){
    if(!file) return
    const name=String(file.name||'custom-logo').slice(0,80)
    const lower=name.toLowerCase()
    const isSvg=file.type==='image/svg+xml'||lower.endsWith('.svg')
    const isPng=file.type==='image/png'||lower.endsWith('.png')
    if(!isSvg&&!isPng){
      message('仅支持导入本地 SVG 或 PNG 文件',2800)
      return
    }
    try{
      if(isSvg){
        if(file.size>256*1024){
          message('SVG 导入失败 · SVG 文件超过 256 KB 上限',3600)
          return
        }
        const raw=await file.text()
        if(signal.aborted) return
        const cleaned=sanitizeCustomSvg(raw)
        if(!cleaned.ok){
          message('SVG 导入失败 · '+cleaned.reason,3600)
          return
        }
        vault.setCustomLogo({kind:'svg',data:cleaned.svg,name,viewBox:cleaned.viewBox})
        prefs.logoPreset='custom'
        vault.savePrefs(prefs)
        syncPrefButtons()
        applyLogoUI()
        message('已导入自定义 SVG 标志 · '+name,2400)
        return
      }
      if(file.size>10*1024*1024){
        message('PNG 导入失败 · 图片文件超过 10 MB 上限',3400)
        return
      }
      const buf=new Uint8Array(await file.arrayBuffer())
      if(signal.aborted) return
      if(!isPngMagicBytes(buf)){
        message('PNG 文件头校验失败，请确认是有效的 PNG 图片',3200)
        return
      }
      const blob=new Blob([buf],{type:'image/png'})
      const objUrl=URL.createObjectURL(blob)
      try{
        const img=await new Promise((resolve,reject)=>{
          const el=new Image()
          el.onload=()=>resolve(el)
          el.onerror=()=>reject(new Error('图片解码失败'))
          el.src=objUrl
        })
        if(signal.aborted) return
        const maxSide=512
        const scale=Math.min(1,maxSide/Math.max(1,img.naturalWidth,img.naturalHeight))
        const w=Math.max(1,Math.round(img.naturalWidth*scale))
        const h=Math.max(1,Math.round(img.naturalHeight*scale))
        const canvas=document.createElement('canvas')
        canvas.width=w;canvas.height=h
        const ctx=canvas.getContext('2d')
        if(!ctx) throw new Error('画布初始化失败')
        ctx.clearRect(0,0,w,h)
        ctx.drawImage(img,0,0,w,h)
        const encoded=canvas.toDataURL('image/png')
        const checked=validateCustomPngDataUrl(encoded)
        if(!checked.ok){
          message('PNG 导入失败 · '+checked.reason,3400)
          return
        }
        vault.setCustomLogo({kind:'png',data:checked.dataUrl,name})
        prefs.logoPreset='custom'
        vault.savePrefs(prefs)
        syncPrefButtons()
        applyLogoUI()
        message('已导入自定义 PNG 标志 · '+name,2400)
      }finally{
        URL.revokeObjectURL(objUrl)
      }
    }catch(err){
      if(signal.aborted) return
      message('自定义标志导入失败 · '+(err?.message||'读取异常'),3200)
    }
  }
  function syncPrefButtons(){
    $('.axis-ticks').hidden=!prefs.detailNotes
    const values={
      ...Object.fromEntries(studyOptions.map(([key])=>[key,prefs[key]?'on':'off'])),
      keepIdleCovers:prefs.keepIdleCovers===true?'on':'off',
      extraction:prefs.extraction==='optics'?'optics':'profile',
      uiStyle:prefs.uiStyle==='card'?'card':'pv',
      logoPreset:['default','original','minimal','custom'].includes(prefs.logoPreset)?prefs.logoPreset:'default',
      typeface:prefs.typeface||'lab',
      quality:prefs.quality||'high',
      glass:prefs.glass||'classic',
      sound:prefs.sound?'on':'off',
      aaStyle:prefs.aaStyle==='soft'?'soft':'crisp',
      entrance:prefs.entrance||'sea',
      rhythm:prefs.rhythm||'wave',
      ambient:prefs.ambient===false?'off':'on',
      spineLyric:prefs.spineLyric===true?'on':'off',
    }
    for(const [key] of motionRanges){
      const input=$('#'+key)
      input.value=prefs[key]
      input.disabled=reduced||(key==='idleAmount'?prefs.ambient===false:prefs.rhythm==='off')
      text('#'+key+'-level',input.value+'%')
    }
    const slider=$('#sound-volume')
    slider.value=Math.round((prefs.soundVolume??.35)*100)
    slider.disabled=reduced||!prefs.sound
    text('#sound-level',reduced?'已遵循减弱动效':slider.value+'%')
    for(const btn of $$('[data-pref]')){
      const active=values[btn.dataset.pref]===btn.dataset.value
      btn.setAttribute('aria-pressed',String(active))
    }
  }
  function applyMotion(){
    const ambient=prefs.ambient!==false
    const motion=reduced?reducedMotion():{...fullMotion(),idleWave:ambient,pointerParallax:ambient}
    scene?.setMotion(motion)
    scene?.setRhythmRange(prefs.rhythmRange/100)
    scene?.setIdleAmount(ambient?prefs.idleAmount/100:0)
    scene?.setDetailTilt(prefs.detailTilt)
    viewer?.setMotion(motion)
  }
  listen(motionQuery,'change',event=>{
    reduced=sound.reduced=event.matches
    sound.sync()
    applyMotion()
    syncPrefButtons()
    if(reduced&&boot)skip(false)
  })

  // ---- Classic Rhine Blue Accent & Per-Song Vault ----
  function readHostTheme(){
    try { aiTheme=f.theme?.getCurrent?.()||null } catch { aiTheme=null }
    applyMoodAndVaultUI()
  }
  function applyMoodAndVaultUI(){
    const t=track()
    const k=activeKey()
    const saved=vault.getSong(k)
    const isPlayingSelected=!!(k && k===playingKey())
    const liveTheme=isPlayingSelected?aiTheme:null
    const mood=resolveMoodAccent({
      customAccent:saved.accent,
      aiTheme:liveTheme||aiTheme,
      adaptive:false,
      dark:!!prefs.dark,
    })
    const moodCss=mood.accent+'|'+mood.soft+'|'+mood.glow
    if(moodCss!==lastMoodCss){
      lastMoodCss=moodCss
      lab.style.setProperty('--accent',mood.accent)
      lab.style.setProperty('--accent-soft',mood.soft)
      lab.style.setProperty('--mood-glow',mood.glow)
      scene?.setAccentColor(mood.accent)
      viewer?.setAccentColor(mood.accent)
    }

    // Selected card compact mood chip (AI theme name or per-song EQ badge)
    const chip=$('#mood-chip')
    const hasAi=!!(liveTheme?.name && liveTheme.name!=='Default')
    const hasPersonal=!!saved.eqPreset
    if(t && (hasAi || hasPersonal)){
      chip.hidden=false
      const info=intensityInfo(liveTheme?.animationIntensity)
      const label=hasAi?liveTheme.name:(EQ_LABELS[saved.eqPreset]||saved.eqPreset)
      const meta=hasAi?(liveTheme.provider?'AI · '+info.label.split(' · ')[0]:info.label.split(' · ')[0]):'单曲音效'
      text('#mood-name',label)
      text('#mood-meta',meta)
      chip.title=liveTheme?.description||label
      const icoSlot=$('#mood-ico')
      const iconName=liveTheme?.lyricsIcons?.[0]
      if(iconName && f.ui?.icon && icoSlot.dataset.icon!==iconName){
        icoSlot.dataset.icon=iconName
        f.ui.icon(iconName,{size:13,strokeWidth:1.6}).then(svg=>{
          if(signal.aborted || icoSlot.dataset.icon!==iconName) return
          if(svg){
            icoSlot.replaceChildren()
            icoSlot.append(svg)
          }else{
            icoSlot.dataset.icon=''
            icoSlot.innerHTML=ico.spark
          }
        }).catch(()=>{
          if(!signal.aborted && icoSlot.dataset.icon===iconName){
            icoSlot.dataset.icon=''
            icoSlot.innerHTML=ico.spark
          }
        })
      }else if(!iconName){
        icoSlot.dataset.icon=''
        icoSlot.innerHTML=ico.spark
      }
    }else chip.hidden=true

    // Dossier AI memo + personal vault controls
    const aiMemo=$('#ai-memo')
    if(hasAi){
      aiMemo.hidden=false
      const info=intensityInfo(liveTheme.animationIntensity)
      text('#ai-theme-title',liveTheme.name+(liveTheme.provider?' · AI':''))
      text('#ai-intensity',info.label)
      text('#ai-theme-desc',liveTheme.description||'由 Folia 根据歌曲氛围生成的专属色彩与意境。')
    }else aiMemo.hidden=true

    for(const sw of $$('#swatches .swatch')){
      sw.setAttribute('aria-pressed',String((sw.dataset.accent||'')===(saved.accent||'')))
    }
    const eqVal=saved.eqPreset?(EQ_LABELS[saved.eqPreset]||saved.eqPreset):'跟随全局声学'
    text('#dossier-eq-val',eqVal)
    $('#dossier-eq-clear').hidden=!saved.eqPreset
    updateLyricPlacement()
  }

  // ---- Folia 10-Band Equalizer Panel ----
  function readEq(){
    try { eqState=f.equalizer?.getState?.()||null } catch { eqState=null }
    if(!eqDraft && eqState?.gains) eqDraft=[...eqState.gains]
    if(openPopover==='eq') renderEq()
  }
  function buildEqSliders(){
    const hostEl=$('#eq-sliders')
    const bands=eqState?.bands?.length?eqState.bands:[32,64,125,250,500,1000,2000,4000,8000,16000].map(frequency=>({frequency}))
    const min=eqState?.minGain??-12, max=eqState?.maxGain??12
    hostEl.replaceChildren()
    bands.forEach((b,idx)=>{
      const col=document.createElement('div')
      col.className='eq-band'
      const val=document.createElement('span')
      val.className='eq-db'
      const trackEl=document.createElement('div')
      trackEl.className='eq-track'
      const fill=document.createElement('i')
      fill.className='eq-bar-fill'
      const knob=document.createElement('span')
      knob.className='eq-knob'
      trackEl.append(fill,knob)
      const hz=document.createElement('small')
      hz.textContent=fmtHz(b.frequency)
      col.append(val,trackEl,hz)

      const updateFromY=clientY=>{
        const r=trackEl.getBoundingClientRect()
        const ratio=Math.max(0,Math.min(1,1-(clientY-r.top)/Math.max(1,r.height)))
        const db=Math.round((min+ratio*(max-min))*2)/2
        if(!eqDraft) eqDraft=Array(bands.length).fill(0)
        eqDraft[idx]=db
        paintEqBand(col,db,min,max)
      }
      listen(trackEl,'pointerdown',e=>{
        e.preventDefault()
        trackEl.setPointerCapture(e.pointerId)
        updateFromY(e.clientY)
        let active=true
        const onMove=ev=>{if(active)updateFromY(ev.clientY)}
        const onUp=()=>{
          if(!active) return
          active=false
          trackEl.removeEventListener('pointermove',onMove)
          trackEl.removeEventListener('pointerup',onUp)
          trackEl.removeEventListener('pointercancel',onUp)
          trackEl.removeEventListener('lostpointercapture',onUp)
          commitEqCurve()
        }
        trackEl.addEventListener('pointermove',onMove,{signal})
        trackEl.addEventListener('pointerup',onUp,{signal})
        trackEl.addEventListener('pointercancel',onUp,{signal})
        trackEl.addEventListener('lostpointercapture',onUp,{signal})
      })
      hostEl.append(col)
    })
  }
  function paintEqBand(col,db,min,max){
    const pct=((db-min)/(max-min))*100
    const zeroPct=((0-min)/(max-min))*100
    const low=Math.min(pct,zeroPct), high=Math.max(pct,zeroPct)
    const fill=col.querySelector('.eq-bar-fill')
    const knob=col.querySelector('.eq-knob')
    fill.style.bottom=low+'%'
    fill.style.height=Math.max(1.5,high-low)+'%'
    knob.style.bottom=pct+'%'
    const formatted=Number.isInteger(db)?db.toFixed(0):db.toFixed(1)
    col.querySelector('.eq-db').textContent=(db>0?'+':'')+formatted
  }
  function commitEqCurve(){
    if(!eqDraft||!f.equalizer?.applyCurve) return
    try {
      const res=f.equalizer.applyCurve(eqDraft)
      if(res?.ok){
        eqState=res.state
        renderEq()
      }else if(res?.reason==='panel-open') message('宿主音效窗口正打开，关闭后可调整')
      else if(res?.reason==='rate-limited') message('调音过快，请稍候片刻')
    }catch(e){ message('音效调节不可用 · '+e.message) }
  }
  function renderEq(){
    if(!eqState) readEq()
    if(!$('#eq-sliders').children.length) buildEqSliders()
    const min=eqState?.minGain??-12, max=eqState?.maxGain??12
    const gains=eqState?.gains||eqDraft||Array(10).fill(0)
    eqDraft=[...gains]
    const cols=[...$$('#eq-sliders .eq-band')]
    cols.forEach((col,i)=>paintEqBand(col,gains[i]??0,min,max))
    const modeTag=eqState?.mode?.kind==='mod'?'CUSTOM CURVE':(eqState?.mode?.id?String(eqState.mode.id).toUpperCase():'ACOUSTIC EQ')
    text('#eq-state-tag',eqState?.enabled===false?'HOST EQ OFF':modeTag)
    const hint=$('#eq-hint')
    if(eqState && !eqState.enabled){
      hint.hidden=false
      hint.textContent='Folia 音效未开启，调整已保存，开启宿主音效后生效。'
    }else if(eqState && !eqState.hostPlaysAudio){
      hint.hidden=false
      hint.textContent='当前为外部播放源，音效将在宿主播放时生效。'
    }else hint.hidden=true

    const activeMode=eqState?.mode?.kind==='preset'?'preset:'+eqState.mode.id:eqState?.mode?.kind==='custom'?'custom:'+eqState.mode.id:''
    for(const btn of $$('#eq-presets button')){
      btn.setAttribute('aria-pressed',String(btn.dataset.eqMode===activeMode))
    }
    const saved=vault.getSong(activeKey())
    const bindBtn=$('#eq-bind-song')
    const resetBtn=$('#eq-reset')
    const hasEqApi=Boolean(f.equalizer?.setMode)
    const isModCurve=eqState?.mode?.kind==='mod'
    bindBtn.disabled=!activeKey()||!hasEqApi
    resetBtn.disabled=!hasEqApi
    text('#eq-bind-song span',isModCurve?'选择预设后可为此曲记忆':(saved.eqPreset?`已记忆 · ${EQ_LABELS[saved.eqPreset]||saved.eqPreset}`:'为此曲记住当前预设'))
  }
  function applySavedSongEq(k){
    if(!k || k===lastAutoEqKey || !f.equalizer?.setMode) return
    lastAutoEqKey=k
    const saved=vault.getSong(k)
    if(!saved.eqPreset) return
    const kind=saved.eqPreset.startsWith('custom')?'custom':'preset'
    try {
      const res=f.equalizer.setMode({kind,id:saved.eqPreset})
      if(res?.ok) eqState=res.state
    }catch{}
  }

  // ---- Selection, Navigation & Detail Dossier ----
  let exchange
  function printFile(){
    const t=track()
    if(!t)return
    const n=no(t.item.index)
    const code='X'+n.replace(/^0(?=\d{3}$)/,'')
    text('#pv-detail-no','NO.'+n)
    $('#name').title=t.title||''
    $('#by').title=t.artist||''
    text('#section-code',code)
    text('#sheet-code','RL-OS // X-'+code.slice(1))
    $('#section-code').style.fontSize=Math.min(5.38,21/code.length)+'cqw'
    text('#serial','RL / '+n)
    text('#name',t.title);text('#by',t.artist);text('#album',t.album||'未标注专辑')
    text('#origin',t.source.toUpperCase()+(t.duration?'　/　'+stamp(t.duration):''))
    artwork()
    applyMoodAndVaultUI()
  }
  function endExchange(){
    if(!exchange)return
    if(scene)scene.profileSlide=0
    lab.style.removeProperty('--slide')
    const pending=!exchange.pose.incoming
    exchange=null
    if(pending)printFile()
  }
  function advanceExchange(dt){
    if(!exchange)return
    if(!scene.profileActive||reduced||launchState){endExchange();return}
    const {pane,badge,index,pose}=exchange
    const next=profileChange(exchange.time+=dt,.14,pane,badge,index)
    if(next.done){endExchange();return}
    exchange.pose=next
    scene.profileSlide=next.pane
    lab.style.setProperty('--slide',next.badge*100+'cqw')
    if(next.incoming&&!pose.incoming){
      printFile()
      docDecrypt.reset($('.dossier'),false)
    }
  }
  function choose(index,nav){
    if(index<0||index>=catalog.records.length)return
    const prevSelected=selected
    const changed=index!==prevSelected
    selected=index
    scene?.select(index,nav)
    if(ready && changed && nav && !boot && !suspended)sound.play('tick')
    if(detail && changed)decryptPending=true
    if(boot){
      scene.snapToArchive()
      entryTarget=null
    }
    const t=track(),loc=catalog.fileLocation(index)
    const empty=!t
    emptyEl.hidden=!empty
    selectedEl.hidden=empty||detail
    stepEl.hidden=empty
    pvFocusEl.hidden=empty||detail
    pvCounterEl.hidden=empty||detail
    pvNavEl.hidden=empty||detail
    pvDetailLeftEl.hidden=empty||!detail
    if(empty){
      viewer?.dispose();viewer=null
      expand(false);artwork();applyMoodAndVaultUI();return
    }
    const n=no(t.item.index)
    if(viewer?.isOpen)viewer.setFile(n,t.title)
    const totalStr=String(snapshot.items.length).padStart(4,'0')
    const colFiles=catalog.columnFiles(loc.lane)
    const colPos=Math.max(0,colFiles.indexOf(index))
    const colName=catalog.collections[loc.lane].name
    const gliding=Boolean(scene?.isGliding)
    const animateRoll=ready&&!boot&&!reduced&&!gliding&&changed
    const isPv=prefs.uiStyle!=='card'
    const cardRoll=animateRoll&&!isPv
    const pvRoll=animateRoll&&isPv
    const rollDir=nav?.direction??(index>=prevSelected?1:-1)
    rollers.number.setText('RL / '+n,cardRoll,rollDir)
    text('#total','OF '+totalStr)
    text('#lane',colName)
    rollers.counter.setText(n,cardRoll,rollDir)
    rollers.title.setText(t.title,cardRoll,rollDir)
    rollers.artist.setText(t.artist,cardRoll,rollDir)
    text('#pv-lane',colName)
    rollers.pvNumber.setText('X-'+String(t.item.index+1).padStart(3,'0'),pvRoll,rollDir)
    rollers.pvTitle.setText(t.title,pvRoll,rollDir)
    rollers.pvArtist.setText(t.artist,pvRoll,rollDir)
    rollers.pvIdx.setText(String(t.item.index+1).padStart(2,'0'),pvRoll,rollDir)
    text('#pv-total',String(snapshot.items.length).padStart(2,'0'))
    text('#pv-col-num','COLUMN '+String(loc.lane+1).padStart(2,'0')+' / '+String(catalog.laneCount).padStart(2,'0'))
    text('#pv-col-name',colName)
    pvColPrevBtn.disabled=catalog.laneCount<=1
    pvColNextBtn.disabled=catalog.laneCount<=1
    if(changed && ready && detail && !viewer?.isOpen && !reduced && !launchState &&
       scene?.profileActive && scene.profileCue.readout>.99 && (!exchange||exchange.pose.incoming)){
      const pose=exchange?.pose??{pane:0,badge:0,index:1}
      exchange={time:0,...pose,pose:{...pose,incoming:false}}
    }
    const activeTick=colFiles.length<=1?0:Math.round((colPos/(colFiles.length-1))*(pvTickEls.length-1))
    pvTickEls.forEach((el,ti)=>el.classList.toggle('is-active',ti===activeTick))
    if(gliding){
      glideUiDirty=true
      clearTimeout(artTimer)
      artTimer=setTimeout(()=>{if(!signal.aborted && !scene?.isGliding) artwork()},120)
      return
    }
    glideUiDirty=false
    clearTimeout(artTimer)
    // Only the outgoing pane must retain its old print. A queue refresh can
    // replace a song at the same index after the incoming pane was printed.
    if(exchange && !exchange.pose.incoming)return
    printFile()
    if(detail && changed && ready) docDecrypt.reset($('.dossier'),reduced)
  }
  function artwork(){
    const t=track()
    const url=trackCover(t)
    for(const img of [$('#art'),$('#jacket img')]){
      const hd=img.id==='art'&&detail&&url.startsWith('folia-cover://asset/')
        ? url.replace(/([?&]size=)[0-9]+/,(_,key)=>key+'1024') : url
      if(img.dataset.request===hd)continue
      img.dataset.request=hd
      img.hidden=true
      img.classList.remove('thumbnail')
      if(url)img.src=hd
      else img.removeAttribute('src')
    }
  }
  click('jacket',()=>expand(true))
  function sizeSleeve(){
    const art=$('#art'),px=Math.min(art.naturalWidth,art.naturalHeight)
    if(!px||art.hidden)return
    art.classList.toggle('thumbnail',px<360)
    if(px<360){
      const scale=Math.max(1,Math.min(host.clientHeight,host.clientWidth/1.76))
      art.style.setProperty('--sleeve',Math.min(42,Math.max(34+px*.03,220*px/scale))+'%')
    }
  }
  for(const img of [$('#art'),$('#jacket img')]){
    listen(img,'load',()=>{
      if(!img.naturalWidth)return
      img.hidden=false
      if(img.id==='art')sizeSleeve()
    })
    listen(img,'error',()=>{
      img.hidden=true
      const url=trackCover(track())
      if(img.id==='art'&&url&&img.getAttribute('src')!==url&&img.dataset.request===img.getAttribute('src'))img.src=url
    })
  }
  function navigate(axis,direction,steps=1){
    if(!track()||boot||viewer?.isOpen)return
    if(axis==='lane'&&catalog.laneCount<=1)return
    const stepCount=Math.max(1,Number(steps)||1)
    const {lane,row}=catalog.fileLocation(selected)
    const files=catalog.columnFiles(axis==='row'?lane:lane+direction*stepCount)
    const i=axis==='row'?wrap(row-12+direction*stepCount,files.length):0
    choose(files[i],{axis,direction})
  }
  function expand(show){
    endExchange()
    if(show)setPopover('')
    detail=!!(show&&track())
    decryptPending=detail
    if(detail)sound.play('extract')
    const has=!!track()
    $('.selected').hidden=!has||detail
    $('.pv-focus').hidden=!has||detail
    $('.pv-focus').inert=detail
    $('.pv-counter').hidden=!has||detail
    $('.pv-nav').hidden=!has||detail
    $('.pv-detail-left').hidden=!has||!detail
    const dossierEl=$('.dossier')
    const filing=!detail && has && !reduced && ready && scene?.profileActive && !dossierEl.hidden && !dossierEl.inert
    dossierEl.hidden=!detail&&!filing
    dossierEl.classList.remove('printing')
    lab.classList.toggle('filing',!!filing)
    lab.classList.toggle('detail',detail)
    if(!detail&&!filing)lab.classList.remove('profile')
    lab.classList.toggle('scanning',!!(detail&&ready&&!reduced&&prefs.uiStyle==='pv'))
    dossierEl.inert=!!filing||lab.classList.contains('scanning')
    scene?.setMode(detail?'detail':'archive')
    updateLyricPlacement()
    $('#study').disabled=!ready
    $('#pv-study').disabled=!ready
    if(detail){
      dossierEl.style.opacity=ready?'0':'1'
      artwork();applyMoodAndVaultUI()
      if(ready) docDecrypt.reset(dossierEl,reduced)
      else {
        docDecrypt.clear()
        text('#phase','ARCHIVE　/　就绪')
      }
    }else{
      if(!filing)dossierEl.style.opacity=''
      scan.clear()
      docDecrypt.clear()
    }
    host.focus({preventScroll:true})
    if(detail)activeUntil=0
  }
  function displaySnapshot(next,keep=false){
    const before=keep?track():null
    playRequest?.abort()
    snapshot=next
    const library=next.kind==='library'
    const lists=collections(next.items)
    if(library)for(const list of lists)list.name=next.name
    text('[data-search-tab=queue]',library?'当前歌单':'当前队列')
    if(scene)scene.setCollections(lists)
    else catalog.update(lists)
    nowIndex=library?libraryPosition(next,pb.getState().song):next.currentIndex
    const kept=before&&next.items[before.item.index]
    choose(kept && key(kept.song)===key(before.item.song)?before.item.index:Math.max(0,nowIndex))
    tick=0
    updateLyricPlacement()
    if(mode==='search'&&searchTab==='queue')searchQueue()
  }
  function refresh(returnToQueue=false){
    if(signal.aborted||suspended||(!returnToQueue&&snapshot.kind==='library'))return
    clearTimeout(refreshTimer)
    let next
    try {next=readQueue(pb,f.omni,raw())}catch{
      if(!catalog.collections.length)catalog.update(collections([]))
      refreshTimer=setTimeout(()=>refresh(returnToQueue),500);return
    }
    displaySnapshot(next,snapshot.kind!=='library')
  }
  async function dispatchPlay(view,item){
    if(view!==snapshot||suspended||signal.aborted)return false
    if(view.kind!=='library')return playItem(f,view,item)
    playRequest?.abort()
    const ctrl=playRequest=new AbortController()
    try{return await playLibraryItem(f,view,item,ctrl.signal)}
    catch{return false}
    finally{if(playRequest===ctrl)playRequest=null}
  }
  const play=action(async()=>{
    const item=track()?.item
    if(!item)return
    if(snapshot.kind==='stage')return message('外部 Stage 播放期间暂不支持队列点播')
    if(!await dispatchPlay(snapshot,item)&&!signal.aborted&&!suspended){
      message('暂时无法点播，请检查队列或当前播放模式');refresh()
    }
  })
  function finishLaunchCleanup(){
    launchState=null
    $('.hud').inert=false
    delete lab.dataset.launching
    launchVeil.hidden=true
    launchGlow.style.opacity='0'
    launchCaption.dataset.visible='false'
    scene?.resetLaunchTransition()
    if(!suspended&&!signal.aborted)showTools()
    updateLyricPlacement()
  }
  function cancelLaunch(){
    if(!launchState||launchState.dispatched)return
    launchState.cancelling=true
    launchCaption.dataset.visible='false'
    scene?.settleLaunchTransition()
  }
  const launchPlay=action(async()=>{
    if(boot||viewer?.isOpen||launchState)return
    const cur=track()
    const item=cur?.item
    if(!item)return
    if(snapshot.kind==='stage')return message('外部 Stage 播放期间暂不支持队列点播')
    if(reduced||!scene||!ready) return play()
    setPopover('')
    if(mode)showDrawer('')
    scan.clear()
    launchState={item,snapshot,dispatched:false,cancelling:false}
    text('#launch-title',cur.title||'无标题')
    text('#launch-artist',cur.artist||'未知艺术家')
    const cover=trackCover(cur)
    launchCover.hidden=!cover
    if(cover)launchCover.src=cover
    else launchCover.removeAttribute('src')
    launchGlow.style.opacity='0'
    launchCaption.dataset.visible='false'
    launchVeil.hidden=false
    lab.dataset.launching='true'
    $('.hud').inert=true
    host.focus({preventScroll:true})
    updateLyricPlacement()
    sound.play('launch')
    scene.startLaunchTransition(detail)
  })

  // ---- Drawer: Queue Search + Cross-Source Omni Discovery + Synced Lyrics ----
  function refreshOmniProviders(){
    const box=$('#omni-providers')
    let providers=[]
    try { providers=(f.omni?.listProviders?.()||[]).filter(p=>p.supports?.search!==false) } catch {}
    box.replaceChildren()
    if(!providers.length){
      omniProvider=''
      return false
    }
    if(!providers.some(p=>p.providerId===omniProvider)){
      omniProvider=(providers.find(p=>p.selected)||providers[0]).providerId
    }
    for(const p of providers){
      const b=document.createElement('button')
      b.type='button'
      b.textContent=p.shortName||p.displayName||p.providerId
      b.title=p.displayName||p.providerId
      b.setAttribute('aria-pressed',String(p.providerId===omniProvider))
      b.onclick=()=>{
        omniProvider=p.providerId
        for(const x of box.children) x.setAttribute('aria-pressed',String(x===b))
        searchOmni()
      }
      box.append(b)
    }
    return true
  }
  function cancelOmniSearch(){
    clearTimeout(omniTimer)
    omniAbort?.abort()
    omniAbort=null
    omniReqId++
  }
  function cancelLibraryRead(){
    libraryRequest?.abort()
    libraryRequest=null
  }
  function libraryNote(container,value){
    const el=document.createElement('p')
    el.className='library-note'
    el.textContent=value
    container.append(el)
  }
  function libraryButton(container,title,tag,handler,active=false){
    const button=document.createElement('button')
    button.type='button'
    button.className='library-entry'
    button.classList.toggle('active',active)
    const name=document.createElement('span'),label=document.createElement('small')
    name.textContent=title
    label.textContent=tag
    button.append(name,label)
    button.onclick=handler
    container.append(button)
    return button
  }
  function openLibrary(){
    cancelLibraryRead()
    const ctrl=libraryRequest=new AbortController()
    const token=ctrl.signal
    const preview=snapshot.kind==='library'
    results.replaceChildren()
    libraryButton(results,'当前播放队列',preview?'返回队列 ↗':'浏览中',()=>{
      if(preview){expand(false);refresh(true)}
      showDrawer('')
    },!preview)
    const status=document.createElement('div')
    status.setAttribute('role','status')
    if(preview){
      libraryNote(results,'正在浏览 · '+snapshot.name+'　/　'+snapshot.items.length+' 首')
      if(pb.replaceQueue && snapshot.items.length<=5000){
        const button=libraryButton(results,'用这张歌单替换队列','保留当前播放',()=>{
          const head=pb.getQueue({limit:1})
          if(head.kind!=='queue'){status.textContent='请先退出电台或外部播放模式';return}
          button.hidden=true
          status.textContent='将用 '+snapshot.items.length+' 首替换当前 '+head.length+' 首。原歌单不变。'
          const confirm=libraryButton(status,'确认替换','Folia 可撤销',async()=>{
            if(confirm.disabled||token.aborted)return
            confirm.disabled=true
            try{
              await replaceLibrary(f,snapshot,head.version,token)
              if(token.aborted)return
              expand(false);refresh(true);showDrawer('');message('已切换播放队列')
            }catch(e){
              if(token.aborted)return
              status.textContent=e.message||'替换未完成，请检查队列权限'
              button.hidden=false
            }
          })
          libraryButton(status,'取消','保持原队列',()=>openLibrary())
        })
      }
    }
    status.className='library-status'
    results.append(status)
    libraryNote(results,'选择歌单只切换档案视图。点播本地曲目时会将缺少的单曲追加到队列。')
    const chooseSource=async source=>{
      if(token.aborted)return
      cancelLibraryRead()
      const load=libraryRequest=new AbortController()
      results.replaceChildren()
      libraryNote(results,'正在读取 · '+source.name)
      libraryButton(results,'取消','返回曲库',openLibrary)
      try{
        const next=await readLibrary(f,source,load.signal)
        if(load.signal.aborted)return
        expand(false)
        displaySnapshot(next)
        showDrawer('')
        message('正在浏览 · '+source.name+'　/　'+next.items.length+' 首',2200)
      }catch(e){
        if(load.signal.aborted)return
        results.replaceChildren()
        libraryNote(results,e.message?.startsWith('暂无')?e.message:'歌单暂不可用，请检查音源或登录状态。当前队列未变。')
        libraryButton(results,'返回曲库','↗',openLibrary)
        libraryButton(results,'当前播放队列','↗',()=>{refresh(true);showDrawer('')})
      }
    }
    const group=async(title,request,empty)=>{
      const section=document.createElement('section')
      section.className='library-group'
      results.append(section)
      libraryNote(section,title)
      const loading=document.createElement('small')
      loading.textContent='正在读取…'
      section.append(loading)
      try{
        const list=await request
        if(token.aborted)return
        if(!list.length){loading.textContent=empty;return}
        loading.remove()
        for(const source of list){
          const tag=source.kind==='daily'?'DAILY':source.kind==='user'?'ONLINE':(source.entryCount??'—')+' 首'
          const active=preview && source.kind===snapshot.source.kind &&
            (source.id??source.collection?.id)===(snapshot.source.id??snapshot.source.collection?.id)
          libraryButton(section,source.name,tag,()=>chooseSource(source),active)
        }
      }catch{if(!token.aborted)loading.textContent=empty}
    }
    void group('FOLIA　/　本地与聚合歌单',localPlaylists(token).then(lists=>lists.map(p=>({...p,kind:'local'}))),'暂无可读取的 Folia 歌单')
    void group('OMNI　/　账号歌单与推荐',sources(f,token),'请在 Folia 登录支持歌单的音源')
  }
  function setSearchTab(tab){
    cancelOmniSearch()
    cancelLibraryRead()
    input.hidden=tab==='library'
    text('#caption',tab==='library'?'曲库与歌单':'')
    searchTab=tab
    for(const b of $$('#drawer-tabs button')) b.setAttribute('aria-pressed',String(b.dataset.searchTab===tab))
    const hasProviders=tab==='omni'?refreshOmniProviders():false
    $('#omni-providers').hidden=!(tab==='omni'&&hasProviders)
    input.placeholder=tab==='omni'?'全网发现：输入歌名或歌手，即搜即播':'检索当前档案 / 歌手 / 专辑'
    if(tab==='library'){openLibrary();return}
    if(tab==='queue') searchQueue()
    else searchOmni()
    input.focus()
  }
  function showDrawer(kind){
    cancelOmniSearch()
    cancelLibraryRead()
    if(kind)setPopover('')
    mode=kind
    const open=!!kind
    drawer.dataset.open=String(open)
    drawer.dataset.mode=kind||''
    drawer.inert=!open
    backdrop.dataset.open=String(open)
    if(open) lab.dataset.drawer=kind
    else delete lab.dataset.drawer
    input.hidden=kind!=='search'
    const hasOmni=!!f.omni?.searchSongs
    $('#drawer-tabs').hidden=kind!=='search'
    $('[data-search-tab=omni]').hidden=!hasOmni
    $('#omni-providers').hidden=true
    text('#caption',kind==='lyrics'?'同步歌词':'')
    results.replaceChildren()
    updateLyricPlacement()
    if(kind==='search'){
      input.value=''
      setSearchTab(searchTab==='omni'&&hasOmni?'omni':'queue')
    }else if(kind==='lyrics'){
      line=-1;displayLyrics(pb.getState().position,true)
    }else host.focus({preventScroll:true})
  }
  function row(label,fn,active=false,colorize=false){
    const el=document.createElement('button')
    el.className='lyric-row'
    if(colorize) renderHighlightedLyric(el,label,aiTheme?.wordColors,f.lyrics,!!prefs.dark)
    else el.textContent=label
    el.classList.toggle('active',active)
    el.onclick=fn
    results.append(el)
    return el
  }
  function trackRow(t,fn,active=false){
    const el=document.createElement('button')
    el.className='result-row'
    el.classList.toggle('active',active)
    const num=document.createElement('span')
    num.className='r-num'
    num.textContent=no(t.item.index)
    const main=document.createElement('span')
    main.className='r-main'
    const title=document.createElement('span')
    title.className='r-title'
    title.textContent=t.title
    const artist=document.createElement('span')
    artist.className='r-artist'
    artist.textContent=t.artist||t.album||''
    main.append(title,artist)
    el.append(num,main)
    el.onclick=fn
    results.append(el)
    return el
  }
  function searchQueue(){
    results.replaceChildren()
    const query=input.value.trim().toLowerCase()
    const allTracks=catalog.records.map(r=>r.track).filter(Boolean)
    const hits=allTracks.filter(t=>[t.title,t.artist,t.album,no(t.item.index)].some(v=>v.toLowerCase().includes(query)))
    let count=0
    function more(){
      for(const t of hits.slice(count,count+80)) trackRow(t,()=>{choose(t.item.index);showDrawer('');expand(true)},t.item.index===nowIndex)
      count+=80
      if(count<hits.length){const load=row('展开更多结果 ↓',()=>{load.remove();more()})}
    }
    more()
    if(!hits.length){
      const empty=document.createElement('div')
      empty.className='drawer-empty'
      empty.textContent=f.omni?.searchSongs?'当前队列未找到匹配档案，可切到「全网发现」搜歌':'当前队列未找到匹配档案'
      results.append(empty)
    }
  }
  function searchOmni(){
    cancelOmniSearch()
    const reqId=omniReqId
    const q=input.value.trim()
    results.replaceChildren()
    if(!q){
      const tip=document.createElement('div')
      tip.className='drawer-empty'
      tip.textContent='输入歌名或歌手，直接搜索在线音源并点播或插队'
      results.append(tip)
      return
    }
    const loading=document.createElement('div')
    loading.className='drawer-empty'
    loading.textContent='正在检索在线曲库…'
    results.append(loading)
    omniTimer=setTimeout(async()=>{
      if(reqId!==omniReqId||signal.aborted||mode!=='search'||searchTab!=='omni') return
      const ctrl=new AbortController()
      omniAbort=ctrl
      try{
        const page=await f.omni.searchSongs(q,{providerId:omniProvider||undefined,limit:24,signal:ctrl.signal})
        if(reqId!==omniReqId||ctrl.signal.aborted||signal.aborted||mode!=='search'||searchTab!=='omni') return
        results.replaceChildren()
        const items=page?.items||[]
        if(!items.length){
          const empty=document.createElement('div')
          empty.className='drawer-empty'
          empty.textContent='未搜索到相关曲目'
          results.append(empty)
          return
        }
        for(const s of items){
          const wrapEl=document.createElement('div')
          wrapEl.className='omni-row'
          const info=document.createElement('button')
          info.type='button'
          info.className='omni-info'
          const title=document.createElement('span')
          title.className='r-title'
          title.textContent=s.title||'未知歌曲'
          const sub=document.createElement('span')
          sub.className='r-artist'
          sub.textContent=[s.artist,s.album].filter(Boolean).join(' · ')
          info.append(title,sub)
          info.onclick=action(async()=>{
            const ok=await pb.playSong(s)
            if(signal.aborted) return
            if(ok){message('正在播放 · '+s.title);showDrawer('')}
            else message('暂时无法播放该曲目')
          })
          const addBtn=document.createElement('button')
          addBtn.type='button'
          addBtn.className='omni-add'
          addBtn.title='加入播放队列'
          addBtn.innerHTML=ico.plus
          addBtn.onclick=action(()=>{
            const ok=pb.enqueue(s)
            message(ok?('已加入队列 · '+s.title):'无法加入队列')
          })
          const cover=songCover(s)
          if(cover){
            const image=new Image()
            image.alt=''
            image.loading='lazy'
            image.referrerPolicy='no-referrer'
            image.onerror=()=>image.remove()
            image.src=cover
            wrapEl.append(image)
          }
          wrapEl.append(info,addBtn)
          results.append(wrapEl)
        }
      }catch(e){
        if(reqId!==omniReqId||ctrl.signal.aborted||signal.aborted||mode!=='search'||searchTab!=='omni'||e?.name==='AbortError'||e?.code==='aborted') return
        results.replaceChildren()
        const err=document.createElement('div')
        err.className='drawer-empty'
        err.textContent='在线检索暂时不可用，请确认 Folia 音源已开启'
        results.append(err)
      }
    },300)
  }

  function updateLyricPlacement(){
    const cur=lines[line]
    const lyric=cur?.fullText?.trim()||''
    const onSpine=prefs.spineLyric===true && nowIndex>=0 && !!scene &&
      key(snapshot.items[nowIndex]?.song)===previousSong
    scene?.setSpineLyric(onSpine?lyric:'')
    const lyricBtn=$('#lyric')
    lyricBtn.classList.toggle('has-line',!!lyric)
    lyricBtn.title=cur?.translation || '点击查看完整歌词'
    if(lyric)renderHighlightedLyric(lyricBtn,lyric,aiTheme?.wordColors,f.lyrics,!!prefs.dark)
    else lyricBtn.textContent='同步歌词'
  }
  function displayLyrics(pos,force=false){
    let lo=0,hi=lines.length
    while(lo<hi){const m=(lo+hi)>>1;if(lines[m].startTime<=pos)lo=m+1;else hi=m}
    const i=lo-1
    if(!force&&i===line)return
    line=i
    updateLyricPlacement()

    if(mode!=='lyrics')return
    if(force){
      results.replaceChildren()
      for(const l of lines){
        const btn=document.createElement('button')
        btn.className='lyric-row'
        const mainSpan=document.createElement('span')
        mainSpan.className='l-main'
        renderHighlightedLyric(mainSpan,l.fullText,aiTheme?.wordColors,f.lyrics,!!prefs.dark)
        btn.append(mainSpan)
        if(l.translation){
          const subSpan=document.createElement('span')
          subSpan.className='l-trans'
          subSpan.textContent=l.translation
          btn.append(subSpan)
        }
        btn.onclick=action(()=>pb.seekToLyricTime(l.startTime))
        results.append(btn)
      }
      if(!lines.length){
        const empty=document.createElement('div')
        empty.className='drawer-empty'
        empty.textContent='Folia 暂无当前歌曲的歌词'
        results.append(empty)
      }
    }
    results.querySelector('.active')?.classList.remove('active')
    const el=results.children[line]
    el?.classList.add('active')
    if(el)results.scrollTo({top:el.offsetTop-results.clientHeight*.38,behavior:reduced?'instant':'smooth'})
  }

  // ---- Volume, Loop Mode & Interactive Progress Scrubbing ----
  function syncVolumeUI(v){
    const st=v||pb.getVolume?.()||{volume:1,muted:false}
    sound.sync(st)
    const vol=Number.isFinite(st.volume)?st.volume:1
    const pct=Math.round(Math.max(0,Math.min(1,vol))*100)
    if(root.activeElement!==volInput) volInput.value=String(pct)
    muteBtn.classList.toggle('is-muted',!!st.muted||pct===0)
    volInput.style.setProperty('--vol-pct',pct+'%')
  }
  function syncLoopUI(m){
    const cur=m||pb.getLoopMode?.()||'off'
    loopBtn.dataset.mode=cur
    loopBtn.title='循环模式：'+(LOOP_LABELS[cur]||cur)
    loopBtn.classList.toggle('is-on',cur!=='off')
  }
  function setBarVisual(ratio){
    const p=(Number.isFinite(ratio)?Math.max(0,Math.min(1,ratio)):0)*100
    barFill.style.width=p+'%'
    barThumb.style.left=p+'%'
    barHit.setAttribute('aria-valuenow',String(Math.round(p)))
  }

  function libraryPosition(view,song){
    const index=view.positions.get(key(song))
    if(index!=null||song?.source!=='local')return index??-1
    const current=pb.getQueue({limit:1}).currentIndex
    const id=raw().playQueue?.[current]?.localRef?.songId
    return id?view.positions.get('file:'+id)??-1:-1
  }
  let lastLyricIndex=-1
  function sync(refreshLyrics=false){
    const s=pb.getState(),current=key(s.song),changed=previousSong!==current
    if(changed){
      previousSong=current
      nowIndex=snapshot.kind==='library'?libraryPosition(snapshot,s.song):pb.getQueue({limit:1}).currentIndex
      if(!(boot && arrivalTime>=0) && nowIndex>=0 && nowIndex<snapshot.items.length)choose(nowIndex)
      readHostTheme()
      applySavedSongEq(playingKey())
    }
    // A lyrics.loaded notification can arrive while the tab is suspended.
    // Refresh only the lyrics on resume, without reapplying EQ or selection.
    if(changed||refreshLyrics){
      lines=f.lyrics.getLines()
      line=-1
    }
    const playing=s.state==='playing'
    currentDuration=Number.isFinite(s.duration)&&s.duration>0?s.duration:0
    const currentTrack=catalog.records[nowIndex]?.track
    const inLane=track()?.item.index===nowIndex
    // Folia may resolve artwork after publishing the queue. Only enrich our
    // local record for the matching song, never cache an unkeyed store image.
    const resolved=currentTrack?.coverUrl||songCover(s.song)
    if(resolved && currentTrack && !currentTrack.coverUrl && s.song && key(currentTrack.item.song)===current){
      currentTrack.coverUrl=resolved
    }
    scene?.setNowPlaying({id:String(nowIndex),listId:inLane?track().listId:(currentTrack?.listId||'queue'),title:s.song?.title||'',artist:s.song?.artist||'',album:s.song?.album||'',coverUrl:resolved||safeCover(raw().cachedCoverUrl)||'',playing,progress:s.position,duration:currentDuration})
    if(inLane && (!exchange || exchange.pose.incoming))artwork()
    if(boot && inLane && track() && (changed || !$('#art').hidden)){
      const t=track()
      boot.setMedia({title:t.title,artist:t.artist,coverUrl:trackCover(t)})
    }
    text('#now',s.song?.title||'未播放')
    $('#toggle').classList.toggle('is-playing',playing)
    $('#eq-viz').classList.toggle('is-playing',playing)
    text('#time',stamp(seeking?seekRatio*currentDuration:s.position)+' / '+stamp(currentDuration))
    const likeBtn=$('#like')
    likeBtn.classList.toggle('is-liked',!!s.liked)
    likeBtn.disabled=!s.canLike
    if(!seeking) setBarVisual(currentDuration?s.position/currentDuration:0)
    displayLyrics(signals.lyricTime?.()??s.position,changed||refreshLyrics||lastLyricIndex!==nowIndex)
    lastLyricIndex=nowIndex
    return playing
  }

  refresh()
  syncVolumeUI()
  syncLoopUI()
  readHostTheme()
  readEq()

  clean.push(f.events.on('account.changed',event=>{
    const session=snapshot.source?.session
    if(event?.providerId && session && event.providerId!==session.provider)return
    if(libraryRequest)showDrawer('')
    if(!session)return
    playRequest?.abort()
    if(suspended)queueDirtyWhileSuspended=true
    else refresh(true)
  }))
  clean.push(f.events.on('playback.queueChanged',e=>{
    if(snapshot.kind==='library'){tick=0;return}
    if(suspended){
      if(!e.version || e.version!==snapshot.version) queueDirtyWhileSuspended=true
      else nowIndex=e.currentIndex
      return
    }
    if(e.version && e.version===snapshot.version){nowIndex=e.currentIndex;tick=0;return}
    refresh()
  }))
  clean.push(f.events.on('lyrics.loaded',e=>{
    if(suspended)return
    const state=pb.getState()
    if(e.song && key(e.song)!==key(state.song))return
    // Folia may deliver lyrics between songChanged and the next playback tick.
    if(key(state.song)!==previousSong){tick=0;return}
    lines=e.lines??[]
    displayLyrics(signals.lyricTime?.()??state.position,true)
  }))
  clean.push(f.events.on('playback.songChanged',()=>{tick=0}))
  clean.push(f.events.on('playback.failed',()=>{if(!suspended)message('Folia 无法播放这首歌，请检查音源')}))
  clean.push(f.events.on('playback.volumeChanged',e=>{if(!suspended)syncVolumeUI(e)}))
  clean.push(f.events.on('playback.loopModeChanged',e=>{if(!suspended)syncLoopUI(e?.mode)}))
  clean.push(f.events.on('theme.changed',e=>{aiTheme=e?.theme||null;if(suspended)return;applyMoodAndVaultUI();if(line>=0||mode==='lyrics')displayLyrics(pb.getState().position,true)}))
  clean.push(f.events.on('equalizer.changed',e=>{
    if(e?.state){eqState=e.state;if(Array.isArray(eqState.gains))eqDraft=[...eqState.gains];if(!suspended&&openPopover==='eq')renderEq()}
  }))

  // ---- Interactive Controls Wiring ----
  click('play',launchPlay);click('listen',launchPlay);click('detail',()=>expand(true));click('collapse',()=>expand(false))
  click('pv-access',()=>expand(true));click('pv-play',launchPlay)
  click('skip-scan',()=>{
    if(!detail || !ready || launchState)return
    scene.finishDecryption()
    host.focus({preventScroll:true})
  })
  click('pv-up',()=>navigate('row',-1));click('pv-down',()=>navigate('row',1))
  click('pv-col-prev',()=>navigate('lane',-1));click('pv-col-next',()=>navigate('lane',1))
  click('up',()=>navigate('row',-1));click('down',()=>navigate('row',1))
  click('prev',action(()=>pb.previous()));click('next',action(()=>pb.next()))
  click('toggle',action(()=>pb.toggle()));click('like',action(()=>{if(pb.getState().canLike)pb.toggleLike()}))
  click('loop',action(()=>{
    const cur=pb.getLoopMode?.()||'off'
    const next=LOOP_ORDER[(LOOP_ORDER.indexOf(cur)+1)%LOOP_ORDER.length]
    pb.setLoopMode(next)
    syncLoopUI(next)
    message('循环模式 · '+LOOP_LABELS[next],1800)
  }))
  click('shuffle',action(()=>{
    const ok=pb.shuffleQueue()
    message(ok?'已随机打乱当前播放队列':'当前模式暂不支持洗牌',2000)
  }))
  const markLeftForPlayer=()=>{
    leftForPlayer=true
    clearTimeout(playerFlagTimer)
    // Auto-clear if the host stayed on the same page without unmounting or hiding.
    playerFlagTimer=setTimeout(()=>{leftForPlayer=false},3500)
  }
  const openPlayerStage=action(()=>{markLeftForPlayer();f.ui.navigate('player')})
  click('stage-btn',openPlayerStage);click('stage-quick',openPlayerStage);click('dossier-stage',openPlayerStage)
  click('now',()=>{
    if(snapshot.kind==='library' && nowIndex<0)refresh(true)
    if(nowIndex>=0&&nowIndex<snapshot.items.length)choose(nowIndex)
  })
  click('find',()=>showDrawer('search'));click('lyric',()=>showDrawer('lyrics'));click('pv-lyric-btn',()=>showDrawer('lyrics'))
  click('dismiss',()=>showDrawer(''));listen(backdrop,'click',()=>showDrawer(''))
  listen(input,'input',()=>searchTab==='omni'?searchOmni():searchQueue())
  for(const b of $$('#drawer-tabs button')) listen(b,'click',()=>setSearchTab(b.dataset.searchTab))

  // Volume controls
  click('mute',action(()=>{
    const cur=pb.getVolume()
    pb.setMuted(!cur.muted)
  }))
  listen(volInput,'input',()=>{
    const v=Number(volInput.value)/100
    volInput.style.setProperty('--vol-pct',volInput.value+'%')
    muteBtn.classList.toggle('is-muted',v===0)
    clearTimeout(volTimer)
    volTimer=setTimeout(()=>{try{pb.setVolume(v)}catch{}},110)
  })
  listen(volInput,'change',action(()=>{
    clearTimeout(volTimer)
    pb.setVolume(Number(volInput.value)/100)
  }))

  // Interactive seek bar
  const ratioOf=clientX=>{
    const r=barHit.getBoundingClientRect()
    return Math.max(0,Math.min(1,(clientX-r.left)/Math.max(1,r.width)))
  }
  listen(barHit,'pointermove',e=>{
    if(!currentDuration) return
    const ratio=ratioOf(e.clientX)
    barTip.hidden=false
    barTip.textContent=stamp(ratio*currentDuration)
    barTip.style.left=(ratio*100)+'%'
    if(seeking){
      seekRatio=ratio
      setBarVisual(ratio)
      text('#time',stamp(ratio*currentDuration)+' / '+stamp(currentDuration))
    }
  })
  listen(barHit,'pointerleave',()=>{if(!seeking)barTip.hidden=true})
  listen(barHit,'pointerdown',e=>{
    if(!currentDuration) return
    e.preventDefault()
    seeking=true
    barHit.setPointerCapture(e.pointerId)
    seekRatio=ratioOf(e.clientX)
    setBarVisual(seekRatio)
    barTip.hidden=false
    barTip.textContent=stamp(seekRatio*currentDuration)
    barTip.style.left=(seekRatio*100)+'%'
  })
  const finishSeek=e=>{
    if(!seeking) return
    seeking=false
    barTip.hidden=true
    const target=ratioOf(e.clientX)*currentDuration
    try {pb.seek(target)}catch(err){message('进度跳转失败 · '+err.message)}
    tick=0
  }
  listen(barHit,'pointerup',finishSeek)
  listen(barHit,'pointercancel',()=>{seeking=false;barTip.hidden=true})
  listen(barHit,'lostpointercapture',()=>{seeking=false;barTip.hidden=true})
  listen(barHit,'keydown',e=>{
    if(!currentDuration||(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')) return
    e.preventDefault();e.stopPropagation()
    const curPos=pb.getState().position||0
    const nextPos=Math.max(0,Math.min(currentDuration,curPos+(e.key==='ArrowRight'?5:-5)))
    try{pb.seek(nextPos);tick=0}catch(err){message('进度跳转失败 · '+err.message)}
  })

  // Popovers (EQ & Settings)
  click('settings-btn',()=>setPopover(openPopover==='settings'?'':'settings'))
  click('eq-btn',()=>setPopover(openPopover==='eq'?'':'eq'))
  listen(lab,'pointerdown',e=>{
    if(openPopover&&!toolsWrap.contains(e.target))setPopover('')
  })
  listen($('#eq-presets'),'click',e=>{
    const btn=e.target.closest('[data-eq-mode]')
    if(!btn||!f.equalizer?.setMode) return
    const [kind,id]=btn.dataset.eqMode.split(':')
    try{
      const res=f.equalizer.setMode({kind,id})
      if(res?.ok){eqState=res.state;if(Array.isArray(eqState?.gains))eqDraft=[...eqState.gains];renderEq()}
      else if(res?.reason==='panel-open') message('请先关闭宿主音效窗口')
      else if(res?.reason==='rate-limited') message('切换过快，请稍候')
    }catch(err){message('音效切换失败 · '+err.message)}
  })
  click('eq-reset',()=>{
    if(!f.equalizer?.setMode) return message('当前版本暂不支持声学均衡控制',2000)
    try{
      f.equalizer.releaseCurve?.()
      f.equalizer.setMode({kind:'preset',id:'flat'})
      readEq()
      renderEq()
      message('已恢复原声均衡',1600)
    }catch(err){message('恢复原声失败 · '+err.message)}
  })
  click('eq-bind-song',()=>{
    const k=activeKey()
    if(!k) return
    if(eqState?.mode?.kind==='mod'){
      message('手调曲线无法直接绑定单曲，请先选择一个预设后再记忆',2400)
      return
    }
    const curId=eqState?.mode?.kind==='preset'||eqState?.mode?.kind==='custom'?eqState.mode.id:'flat'
    vault.patchSong(k,{eqPreset:curId})
    applyMoodAndVaultUI()
    renderEq()
    message(`已为「${track()?.title}」记住音效：${EQ_LABELS[curId]||curId}`,2200)
  })
  listen($('#swatches'),'click',e=>{
    const sw=e.target.closest('.swatch')
    if(!sw) return
    const k=activeKey()
    if(!k) return
    vault.patchSong(k,{accent:sw.dataset.accent||''})
    applyMoodAndVaultUI()
  })
  click('dossier-eq-clear',()=>{
    const k=activeKey()
    if(!k) return
    vault.patchSong(k,{eqPreset:''})
    applyMoodAndVaultUI()
    message('已取消此曲的专属音效记忆',1800)
  })

  function theme(animate=false){
    if(animate && !reduced && ready && !boot)themeSweep.trigger(prefs.dark,viewer?.isOpen && viewer.activeStudy==='infinity' ? .62 : .94)
    else themeSweep.clear()
    root.host.style.background=prefs.dark?'#0d151f':'#eeebe6'
    lab.classList.toggle('night',prefs.dark);host.classList.toggle('is-dark',prefs.dark)
    text('#theme .theme-label',prefs.dark?'亮色':'暗色');scene?.setTheme(prefs.dark,reduced);viewer?.setTheme(+prefs.dark)
    applyMoodAndVaultUI()
  }
  click('theme',()=>{prefs.dark=!prefs.dark;vault.savePrefs(prefs);theme(true)})
  lab.dataset.font=prefs.typeface||'lab'
  lab.dataset.ui=prefs.uiStyle==='card'?'card':'pv'
  syncPrefButtons()
  applyLogoUI()
  click('logo-import',()=>$('#logo-file')?.click())
  listen($('#logo-file'),'change',e=>{
    const file=e.target.files?.[0]
    e.target.value=''
    if(file) void importLogoFile(file)
  })
  click('logo-reset',()=>{
    vault.setCustomLogo(null)
    prefs.logoPreset='default'
    vault.savePrefs(prefs)
    syncPrefButtons()
    applyLogoUI()
    message('已恢复默认终端标志',2000)
  })
  click('logo-replay',()=>{
    setPopover('')
    if(ready) intro()
  })
  for(const [key] of motionRanges)listen($('#'+key),'input',e=>{
    prefs[key]=e.target.valueAsNumber
    text('#'+key+'-level',prefs[key]+'%')
    if(key==='rhythmRange')scene?.setRhythmRange(prefs[key]/100)
    if(key==='idleAmount')scene?.setIdleAmount(prefs[key]/100)
    vault.savePrefs(prefs)
  })
  listen($('#sound-volume'),'input',e=>{
    prefs.soundVolume=Number(e.target.value)/100
    sound.sync()
    text('#sound-level',e.target.value+'%')
    vault.savePrefs(prefs)
  })
  listen($('#sound-volume'),'change',()=>sound.play('tick'))
  listen(settingsPanel,'click',e=>{
    const btn=e.target.closest('[data-pref]')
    if(!btn)return
    const {pref,value}=btn.dataset
    if(pref==='uiStyle'){
      prefs.uiStyle=value==='card'?'card':'pv'
      scene?.setFilmLayout(prefs.uiStyle==='pv')
      lab.dataset.ui=prefs.uiStyle
      if(detail) requestAnimationFrame(()=>docDecrypt.refresh())
    }else if(pref==='keepIdleCovers'||studyOptions.some(([key])=>key===pref)){
      prefs[pref]=value==='on'
      if(pref==='detailTilt')scene?.setDetailTilt(prefs.detailTilt)
    }else if(pref==='extraction'){
      prefs.extraction=value
      scene?.setProfile(value==='profile')
      if(detail) requestAnimationFrame(()=>docDecrypt.refresh())
    }else if(pref==='logoPreset'){
      prefs.logoPreset=value
      applyLogoUI()
    }else if(pref==='typeface'){
      lab.dataset.font=prefs.typeface=value
    }else if(pref==='sound'){
      prefs.sound=value==='on'
      if(prefs.sound)sound.play('decrypt')
      else sound.close()
    }else if(pref==='glass'){
      prefs.glass=value
      scene?.setGlass(value)
      sound.play('tick')
    }else if(pref==='quality'){
      prefs.quality=value
      scene?.setQuality(qualityPresets[prefs.quality]);viewer?.setQuality(qualityPresets[prefs.quality])
    }else if(pref==='aaStyle'){
      prefs.aaStyle=value==='soft'?'soft':'crisp'
      scene?.setAntialiasStyle(prefs.aaStyle);viewer?.setAntialiasStyle(prefs.aaStyle)
    }else if(pref==='rhythm'){
      prefs.rhythm=value
      if(prefs.rhythm!=='off')scene?.setRhythmStyle(prefs.rhythm)
    }else if(pref==='ambient'){
      prefs.ambient=value==='on'
      applyMotion()
    }else if(pref==='spineLyric'){
      prefs.spineLyric=value==='on'
      updateLyricPlacement()
    }else if(pref==='entrance'){
      prefs.entrance=value
      vault.savePrefs(prefs)
      syncPrefButtons()
      setPopover('')
      if(ready&&!reduced&&track())intro()
      return
    }
    vault.savePrefs(prefs)
    syncPrefButtons()
  })
  let lastViewerRecovery=-Infinity, lostScene=false
  const openMode=mode=>action(()=>{
    if(!ready||!track()||launchState||boot)return
    endExchange()
    if(viewer?.needsReplacement){viewer.dispose();viewer=null}
    setPopover('')
    if(detail)scene.finishDecryption()
    viewer??=new ModelViewer(lab,()=>{scene?.invalidate();host.focus({preventScroll:true})},name=>sound.play(name))
    viewer.setQuality(qualityPresets[prefs.quality]);viewer.setAntialiasStyle(prefs.aaStyle==='soft'?'soft':'crisp');viewer.setTheme(+prefs.dark)
    viewer.setAccentColor(getComputedStyle(lab).getPropertyValue('--accent').trim())
    viewer.loopLabels=prefs.loopLabels
    viewer.setCoreFollow(prefs.coreFollow)
    viewer.setInfinityFollow(prefs.loopFollow===true)
    viewer.onReturn=destination=>{
      if(!scene||!ready)return
      if((destination==='detail')!==detail){
        expand(destination==='detail')
        if(detail){
          if(prefs.uiStyle==='pv'&&prefs.extraction!=='optics'&&!reduced)scene.resumeProfile()
          else scene.finishDecryption()
        }
        else scene.snapToArchive()
      }
      scene.invalidate()
    }
    viewer.open(no(track().item.index),track().title,()=>scene.createAssemblyModel(),reduced,detail?'detail':'archive')
    viewer.showStudy(mode)
  })
  const openStudy=openMode('case')
  for(const mode of ['case','optics','infinity'])click('jump-'+mode,openMode(mode))
  click('study',openStudy);click('pv-study',openStudy);click('pv-model',openStudy)

  const opening=$('.opening'),openingBg=$('.opening-bg svg'),stage=$('.rhine-startup-stage')
  function focusPlayingTrack(){
    try{
      const curIdx=snapshot.kind==='library'?nowIndex:pb.getQueue({limit:1})?.currentIndex
      if(typeof curIdx==='number' && curIdx>=0 && curIdx<snapshot.items.length) nowIndex=curIdx
    }catch{}
    const targetIdx=nowIndex>=0 && nowIndex<snapshot.items.length ? nowIndex : selected
    if(targetIdx>=0 && targetIdx<snapshot.items.length) choose(targetIdx)
  }
  function playReturnEntrance(){
    if(!ready||!scene||boot)return
    clearTimeout(hudTimer)
    cancelAnimationFrame(returnFrame)
    if(launchState) finishLaunchCleanup()
    setPopover('')
    if(mode) showDrawer('')
    if(detail) expand(false)
    scene.prepareArrival()
    focusPlayingTrack()
    scene.snapToArchive()
    scene.flushSpines()
    if(reduced||!track()){
      delete lab.dataset.intro
      updateLyricPlacement()
      return
    }
    if(prefs.entrance==='click'){
      const target=scene.stageUpperRightClick()
      if(target){
        lab.dataset.intro='arrive'
        updateLyricPlacement()
        returnFrame=requestAnimationFrame(()=>{
          if(signal.aborted||!scene)return
          scene.onSelect(selected,target)
          hudTimer=setTimeout(()=>{delete lab.dataset.intro;updateLyricPlacement()},900)
        })
        return
      }
    }
    scene.startArrivalWave()
    lab.dataset.intro='arrive'
    updateLyricPlacement()
    hudTimer=setTimeout(()=>{delete lab.dataset.intro;updateLyricPlacement()},1150)
  }
  function resize(){
    if(suspended||signal.aborted)return
    if(!host.clientWidth||!host.clientHeight){
      if(ready) wasHiddenBox=true
      return
    }
    const returningFromHidden=wasHiddenBox
    wasHiddenBox=false
    if(returningFromHidden){
      leftForPlayer=false
      clearTimeout(playerFlagTimer)
      if(lostScene||scene?.isContextLost){
        scheduleRecover(0)
        return
      }
      scene?.checkAfterReturn()
    }
    scene?.resize();scene?.invalidate();viewer?.resize()
    if(detail)sizeSleeve()
    if(detail) docDecrypt.refresh()
    stageScale=Math.min(host.clientWidth/1920,host.clientHeight/1080)
    stage.style.transform='translate(-50%,-50%) scale('+stageScale+')'
    if(returningFromHidden&&ready&&!boot&&!viewer?.isOpen){
      playReturnEntrance()
    }
    if(!signal.aborted&&!document.hidden){
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(animate)
    }
  }
  function intro(){
    if(!ready)return
    clearTimeout(hudTimer)
    if(launchState) finishLaunchCleanup()
    setPopover('');showDrawer('');expand(false);opening.hidden=false;stage.innerHTML=openingMarkup
    scanPlayed=false
    boot=new BootSequence(stage,currentLogoConfig());bootStart=performance.now()/1000
    const t=track()
    if(t){
      const coverUrl=trackCover(t)
      boot.setMedia({title:t.title,artist:t.artist,coverUrl})
    }
    arrivalTime=-1;entryTarget=null
    lab.dataset.intro='boot'
    opening.style.opacity='1'
    opening.style.filter=''
    stage.style.transform='translate(-50%,-50%) scale('+stageScale+')'
    host.inert=true;scene.snapToArchive();boot.update(0);$('#skip').focus();prefs.boot=false
    updateLyricPlacement()
  }
  function skip(seamless=false){
    if(!boot)return
    clearTimeout(hudTimer)
    scene?.flushSpines()
    boot.reset()
    boot=null;opening.hidden=true;opening.style.filter='';stage.replaceChildren();host.inert=false
    const target=entryTarget
    entryTarget=null
    if(target)scene.onSelect(selected,target)
    if(seamless&&prefs.entrance==='sea'&&track()){
      lab.dataset.intro='arrive'
      hudTimer=setTimeout(()=>{delete lab.dataset.intro;updateLyricPlacement()},1750)
    }else{
      delete lab.dataset.intro
      updateLyricPlacement()
    }
    host.focus({preventScroll:true})
  }
  click('brand',intro);click('skip',()=>skip(false))
  const togglePlayback=action(()=>pb.toggle())
  listen(lab,'keydown',e=>{
    if(viewer?.isOpen||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return
    const inField=e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA'
    if(e.key==='Escape'){
      if(boot)skip(false);else if(launchState)cancelLaunch();else if(openPopover)setPopover('');else if(mode)showDrawer('');else if(detail)expand(false);else return
    } else if(boot||launchState||openPopover||mode||inField||e.target===barHit)return
    else if(e.key==='/' )showDrawer('search')
    else if(e.key.startsWith('Arrow')){
      scene?.noteStep(Boolean(e.repeat))
      navigate(['ArrowLeft','ArrowRight'].includes(e.key)?'lane':'row',['ArrowUp','ArrowLeft'].includes(e.key)?-1:1)
    }
    else if(e.target.tagName==='BUTTON')return
    else if(e.key==='Enter'&&!e.repeat)launchPlay()
    else if(e.key===' '&&!e.repeat)togglePlayback()
    else return
    e.preventDefault();e.stopPropagation()
  })

  let playing=false
  let lastAudioCheck=0
  const vizSmooth=new Float32Array(8)
  function readMusic(t,dt,active){
    if(active){
      const fft=signals.spectrum?.()
      const bands=signals.bands?.()
      const measured=bands && Number.isFinite(bands.bass) && Number.isFinite(bands.mid) && Number.isFinite(bands.treble)
      if(fft?.length)fillBands(fft,samples)
      if(measured && (!fft?.length || !samples.some(v=>v>0))){
        samples.fill(bands.bass,0,8)
        samples.fill(bands.mid,8,32)
        samples.fill(bands.treble,32,64)
        samples.copyWithin(64,0,64)
      }else if(!fft?.length)fillPlaybackPulse(t,samples)
      if(measured && (!fft?.length || bands.bass || bands.mid || bands.treble)){
        envelope.ingestBands(bands.bass,bands.mid,bands.treble,t)
      }else envelope.ingest(samples,t)
      shelf.ingest(samples,t)
    }
    shelf.update(dt,t,active)
    return envelope.update(dt,t,active)
  }
  function moveSection(cue){
    lab.style.setProperty('--section-axis',String(cue.axis))
    lab.style.setProperty('--section-travel',String(1-cue.badge))
    lab.style.setProperty('--section-index',String(exchange?.pose.index??cue.index))
    lab.style.setProperty('--focus-out',String(cue.focus))
  }
  function animate(ms){
    if(signal.aborted||document.hidden||suspended)return
    if(host.clientWidth<=0||host.clientHeight<=0){
      if(ready) wasHiddenBox=true
      return
    }
    const t=ms/1000,dt=Math.max(0,Math.min(.1,last?t-last:.016))
    last=t
    themeSweep.update(dt)
    if(ms>tick){
      try{playing=sync()}catch(e){f.log.error('RhineLab sync',String(e))}
      tick=ms+180
    }
    try{
      let sampled=false
      if(boot){
        const elapsed=t-bootStart
        if(!scanPlayed && elapsed+VIDEO_START_TIME>=19.48){
          scanPlayed=true
          if(elapsed+VIDEO_START_TIME<22.76)sound.play('scan')
        }
        if(arrivalTime<0){
          // Gently paint at most 2 finished cover thumbnails per frame (<0.4ms) behind the opening veil.
          scene.stepPreload(2)
        }
        if(arrivalTime<0&&elapsed>=BOOT_DURATION){
          arrivalTime=0
          sound.play('arrive')
          scene.flushSpines()
          if(track()&&prefs.entrance==='click')entryTarget=scene.stageUpperRightClick()
          if(track()&&prefs.entrance==='sea')scene.startArrivalWave()
        }else if(arrivalTime>=0)arrivalTime+=Math.max(0,Math.min(dt,.05))
        const opacity=welcomeOpacity(arrivalTime)
        const dissolve=1-opacity
        boot.update(Math.min(elapsed,BOOT_DURATION))
        openingBg.style.transform=`translate3d(${Math.sin(elapsed*.32)*14}px,${-elapsed*3.8}px,0) scale(${1.04+dissolve*.03})`
        stage.style.transform=`translate3d(-50%,-50%,0) scale(${stageScale*(1+dissolve*.028)})`
        opening.style.opacity=String(opacity)
        if(opacity===0)skip(true)
        // Only render the underlying 3D archive once the opaque opening veil actually begins dissolving.
        if(arrivalTime>=0) scene.update(t)
      }else if(viewer?.isOpen){
        if(viewer.needsReplacement){
          const retry=viewer.canReopen && ms-lastViewerRecovery>5000 && track()
          const mode=viewer.activeStudy
          viewer.dispose();viewer=null
          if(retry){
            lastViewerRecovery=ms
            void openMode(mode)()
          }else{
            host.focus({preventScroll:true})
            message('三维查看器已关闭，可重新打开')
          }
          frame=requestAnimationFrame(animate)
          return
        }
        const active=playing&&!reduced&&prefs.rhythm!=='off'
        const bands=readMusic(t,dt,active)
        sampled=true
        lab.classList.toggle('study-clean',!reduced && ms>activeUntil && !root.activeElement?.matches?.('button:focus-visible'))
        viewer.setPlaybackState(active,bands,shelf.bands,prefs.loopRhythm&&!reduced,prefs.ringIdle)
        viewer.update(t)
      }
      if(!boot && ready && (!viewer?.isOpen || viewer.spindleShot || viewer.root.dataset.transition!=='open')){
        if(lostScene||scene?.isContextLost){
          scheduleRecover(0)
          frame=requestAnimationFrame(animate)
          return
        }
        const active=playing&&!reduced&&prefs.rhythm!=='off'
        const bands=sampled?envelope.bands:readMusic(t,dt,active)
        if(t-lastAudioCheck>.5){
          lastAudioCheck=t
          host.dataset.spectrum=String(Math.round(bands.activity*100))
        }
        // Subtle live 8-bar oscilloscope in transport bar
        for(let i=0;i<8;i++){
          const target=active?Math.min(1,(samples[i*6]||0)*1.35+.12):.12
          vizSmooth[i]+=(target-vizSmooth[i])*(1-Math.exp(-dt*14))
          eqVizBars[i].style.transform=`scaleY(${Math.max(.12,vizSmooth[i]).toFixed(3)})`
        }
        const moodScale=intensityInfo(aiTheme?.animationIntensity).rhythmScale
        scene.setPlayfield(active,bands,moodScale*prefs.rhythmStrength/100,0,null,true,shelf.bands)
        const scanning=lab.classList.contains('scanning')
        const film=prefs.uiStyle==='pv' && !reduced && !openPopover && !mode && !!track() &&
          !launchState && (!detail || scanning) && ms>activeUntil &&
          !root.activeElement?.matches?.('button:focus-visible')
        if(cleanFrame!==film){
          cleanFrame=film
          lab.classList.toggle('film-frame',film)
        }
        const showPrint=!scanning&&(!scene.profileReturning||scene.profileCue.focus>.01)
        const keepArt=film&&!detail&&prefs.keepIdleCovers===true
        scene.setShowMusic(showPrint&&!film,showPrint&&(!film||keepArt))
        advanceExchange(dt)
        scene.update(t,undefined,viewer?.spindleShot)
        const returning=!detail && scene.profileReturning
        if(returning){
          const cue=scene.profileCue
          moveSection(cue)
          if(!$('.dossier').hidden){
            lab.style.setProperty('--profile-plane',scene.profileTransform)
            const sheet=$('.dossier')
            sheet.style.opacity=String(Math.min(Number(sheet.style.opacity||1),cue.readout))
          }
          if(cue.readout===0){
            $('.dossier').hidden=true
            lab.classList.remove('profile')
          }
        }else if(!detail && lab.classList.contains('filing')){
          $('.dossier').hidden=true
          lab.classList.remove('profile','study-still')
        }
        lab.classList.toggle('filing',returning)
        if(glideUiDirty && !scene.isGliding){
          glideUiDirty=false
          clearTimeout(artTimer)
          if(!exchange||exchange.pose.incoming)printFile()
        }
        if(launchState){
          const lp=scene.getLaunchProgress()
          if(!lp.active){
            finishLaunchCleanup()
          }else{
            launchGlow.style.opacity=String(lp.veil)
            launchCaption.dataset.visible=String(lp.progress>.38 && !launchState.cancelling)
            if(detail){
              const cue=scene.profileCue
              if(scene.profileActive){
                lab.style.setProperty('--profile-plane',scene.profileTransform)
                moveSection(cue)
              }
              $('.dossier').style.opacity=String(scene.profileActive ? cue.readout : Math.max(0,1-lp.progress*4))
            }
            if(lp.done && !launchState.dispatched){
              launchState.dispatched=true
              const pending=launchState
              void dispatchPlay(pending.snapshot,pending.item).catch(()=>false).then(ok=>{
                if(signal.aborted||suspended||launchState!==pending)return
                if(ok)markLeftForPlayer()
                else{
                  message('暂时无法点播，请检查队列或当前播放模式')
                  refresh()
                }
                // Folia may keep this tab visible. Close the layers on the
                // same camera path instead of cutting back after a timer.
                scene?.settleLaunchTransition()
              })
            }
          }
        }
        if(detail && !launchState){
          const d=scene.decryptionFrame
          if(decryptPending && d.clarity>.99){decryptPending=false;sound.play('decrypt')}
          const profile=scene.profileActive
          if(profile){
            const bars=$('.sheet-bars')
            for(const key of ['low','mid','high'])bars.style.setProperty('--v-'+key,(active?bands[key]*moodScale:0).toFixed(3))
            text('.sheet-bars b',active?'VISUALIZED':'STANDBY')
          }
          lab.classList.toggle('study-still',profile && ms>activeUntil && !openPopover && !mode &&
            !reduced && !root.activeElement?.matches?.('button:focus-visible'))
          lab.classList.toggle('profile',profile)
          const focus=$('.pv-focus')
          const pulling=profile && scene.profileCue.focus>0
          if(focus.hidden===pulling)focus.hidden=!pulling
          if(profile){
            const cue=scene.profileCue
            lab.style.setProperty('--profile-plane',scene.profileTransform)
            moveSection(cue)
          }
          scan.render(d,(x,y)=>scene.projectCard(x,y),prefs.uiStyle==='pv',!reduced)
          docDecrypt.update(t,d,reduced)
          text('#phase',d.clarity>.99?'DECRYPTED　/　已解密':'DECRYPTING　/　'+Math.round(d.clarity*100)+'%')
          const dossier=$('.dossier'), waiting=scene.detailVisibility<.1
          dossier.classList.toggle('printing',profile&&!waiting&&(!exchange||exchange.time>=.79))
          const locked=waiting || !!exchange
          if(dossier.inert!==locked)dossier.inert=locked
          lab.classList.toggle('scanning',waiting)
          dossier.style.opacity=String(scene.detailVisibility)
        }
      }
    }catch(error){
      if(boot)skip(false)
      ready=false;viewer?.dispose();viewer=null;scene?.dispose();scene=null
      if(launchState)finishLaunchCleanup()
      $('#study').disabled=true;$('#pv-study').disabled=true
      lab.classList.remove('scanning','profile','filing')
      $('.dossier').inert=false
      if(detail){docDecrypt.clear();$('.dossier').style.opacity='1';text('#phase','ARCHIVE　/　就绪')}
      message('三维渲染异常，仍可检索和点歌',0);f.log.error('RhineLab',String(error))
    }
    frame=requestAnimationFrame(animate)
  }
  async function mountScene(isRecovery){
    endExchange()
    const next=new ArchiveScene(host,undefined,false,'baseline',catalog)
    scene=next
    lostScene=false
    applyMotion()
    next.setTheme(prefs.dark,true);theme()
    applyLogoUI()
    next.onSelect=(i,cell)=>choose(i,cell?{cell}:undefined)
    next.onNavigate=(axis,direction,steps)=>navigate(axis,direction,steps)
    next.onPlay=(i,cell)=>{choose(i,{cell});launchPlay()}
    next.onContextLost=()=>{
      if(scene!==next||signal.aborted)return
      // The secondary scene samples canvases owned by this archive.
      viewer?.dispose();viewer=null
      // Release old Three.js objects while their own context is lost.
      // Reusing them after restore can delete handles in a different context.
      if(boot)skip(false)
      if(launchState)finishLaunchCleanup()
      ready=false
      lostScene=true
      scene=null
      next.dispose()
      scheduleRecover(0)
    }
    next.onBlankReturn=()=>{
      if(scene===next&&!suspended&&!document.hidden) scheduleRecover(0,true)
    }
    next.setMode(detail?'detail':'archive')
    if(prefs.rhythm!=='off')next.setRhythmStyle(prefs.rhythm)
    choose(selected);playing=sync()
    await next.load()
    if(signal.aborted||scene!==next){next.dispose();return}
    next.setFilmLayout(prefs.uiStyle==='pv')
    next.setProfile(prefs.extraction!=='optics')
    next.setGlass(prefs.glass||'classic')
    next.setQuality(qualityPresets[prefs.quality])
    next.setAntialiasStyle(prefs.aaStyle==='soft'?'soft':'crisp')
    if(!observer){observer=new ResizeObserver(resize);observer.observe(host)}
    if(host.clientWidth>0&&host.clientHeight>0){
      next.resize()
      next.warmUp()
      ready=true;message('')
      if(isRecovery){
        next.snapToArchive()
        if(detail) next.setMode('detail')
        next.flushSpines()
        next.invalidate()
      }else{
        if(prefs.boot&&!reduced)intro()
        else playReturnEntrance()
      }
      next.update(performance.now()/1000)
    }else{
      ready=true;wasHiddenBox=true;message('')
      next.snapToArchive()
    }
  }
  function scheduleRecover(delay=700,blank=false){
    if(signal.aborted||suspended||recovering||recoverCount>=3) return
    clearTimeout(recoverTimer)
    recoverTimer=setTimeout(()=>void recoverScene(blank),delay)
  }
  async function recoverScene(blank){
    if(signal.aborted||suspended||recovering||recoverCount>=3) return
    if(scene&&!scene.isContextLost&&!blank){scene.invalidate();return}
    if(document.hidden||host.clientWidth<=0||host.clientHeight<=0){
      wasHiddenBox=true
      return
    }
    recovering=true
    recoverCount++
    ready=false
    try{
      // A blank framebuffer can trigger a rebuild without a contextlost
      // event. Detach the secondary renderer before its source canvases.
      viewer?.dispose();viewer=null
      scene?.dispose()
      scene=null
      await mountScene(true)
      if(!signal.aborted&&!suspended&&scene&&!scene.isContextLost){
        recoverCount=0
        cancelAnimationFrame(frame)
        frame=requestAnimationFrame(animate)
      }
    }catch(error){
      if(!signal.aborted) f.log.error('RhineLab recover',String(error))
    }finally{
      recovering=false
      if(lostScene)scheduleRecover(700)
    }
  }
  function wakeScene(){
    if(signal.aborted||document.hidden||suspended) return
    if(launchState?.dispatched && wasHiddenBox)finishLaunchCleanup()
    if(lostScene||scene?.isContextLost){
      scheduleRecover(0)
      return
    }
    if(wasHiddenBox&&host.clientWidth>0&&host.clientHeight>0){
      resize()
      return
    }
    scene?.invalidate()
    if(leftForPlayer&&!launchState&&ready&&!boot&&!viewer?.isOpen&&host.clientWidth>0&&host.clientHeight>0){
      leftForPlayer=false
      clearTimeout(playerFlagTimer)
      playReturnEntrance()
    }
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(animate)
  }
  listen(document,'visibilitychange',()=>{
    if(document.hidden)sound.suspend()
    scene?.setPaused(document.hidden||suspended)
    cancelAnimationFrame(frame)
    if(!document.hidden) wakeScene()
  })
  listen(window,'focus',()=>{
    if(!document.hidden) wakeScene()
  })
  host.focus()
  try{
    await mountScene(false)
  }catch(error){
    if(signal.aborted)return
    f.log.error('RhineLab',String(error));scene?.dispose();scene=null;ready=false
    message('三维场景不可用 · '+error.message,0)
  }
  if(signal.aborted)return
  function suspend(){
    if(signal.aborted||suspended) return
    suspended=true
    themeSweep.clear()
    endExchange()
    playRequest?.abort()
    cancelLibraryRead()
    sound.paused=true
    sound.suspend()
    scene?.setPaused(true)
    cancelAnimationFrame(frame);frame=0
    cancelAnimationFrame(returnFrame);returnFrame=0
    clearTimeout(timeout);clearTimeout(refreshTimer);clearTimeout(hudTimer);clearTimeout(omniTimer);clearTimeout(volTimer);clearTimeout(artTimer);clearTimeout(playerFlagTimer);clearTimeout(recoverTimer)
    omniAbort?.abort()
    if(boot) skip(false)
    if(launchState) finishLaunchCleanup()
    if(viewer){viewer.dispose();viewer=null}
    setPopover('')
    if(mode) showDrawer('')
    vault.dispose()
  }
  function resume(){
    if(signal.aborted) return
    suspended=false
    sound.paused=false
    scene?.setPaused(document.hidden)
    wasHiddenBox=false
    leftForPlayer=false
    clearTimeout(playerFlagTimer)
    let needsRefresh=queueDirtyWhileSuspended
    queueDirtyWhileSuspended=false
    if(!needsRefresh && snapshot.kind!=='library'){
      try{
        const head=pb.getQueue({limit:1})
        if(head.version!==snapshot.version || head.length!==snapshot.items.length) needsRefresh=true
        else nowIndex=head.currentIndex
      }catch{needsRefresh=true}
    }
    // The song or queue may have changed while fullscreen lyrics covered the wall.
    if(ready && !lostScene && scene && !scene.isContextLost) scene.prepareArrival()
    if(needsRefresh) refresh(true)
    syncVolumeUI()
    syncLoopUI()
    readHostTheme()
    readEq()
    tick=0
    playing=sync(true)
    if(lostScene||scene?.isContextLost){
      scheduleRecover(0)
      return
    }
    if(host.clientWidth>0&&host.clientHeight>0){
      scene?.resize()
      scene?.invalidate()
      stageScale=Math.min(host.clientWidth/1920,host.clientHeight/1080)
      stage.style.transform='translate(-50%,-50%) scale('+stageScale+')'
      playReturnEntrance()
      scene?.update(performance.now()/1000)
    }else if(ready){
      wasHiddenBox=true
    }
    host.focus({preventScroll:true})
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(animate)
  }
  lab.style.visibility=''
  ;(boot?$('#skip'):host).focus({preventScroll:true})
  cancelAnimationFrame(frame)
  frame=requestAnimationFrame(animate)
  return {suspend,resume}
}
