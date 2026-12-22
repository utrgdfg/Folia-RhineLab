// Folia-RhineLab terminal mark presets, SVG/PNG safety sanitizer & renderer.
// Default & minimal presets are original geometric marks; the optional official fan mark
// is isolated in ./brand-official-fan.ts and never enabled by default.
import { OFFICIAL_FAN_MARK } from "./brand-official-fan";

export type LogoPreset = "default" | "original" | "minimal" | "custom";

export interface CustomLogoData {
  kind: "svg" | "png";
  data: string; // sanitized <svg ...>...</svg> for svg, or data:image/png;base64,... for png
  name: string;
  viewBox?: string;
}

export interface LogoConfig {
  preset: LogoPreset;
  custom?: CustomLogoData | null;
}

// Original default oscilloscope / twin hexagon mark.
export const bootMarkContour = "M55 12H255L297 72L255 132H55L13 72Z";
const DEFAULT_PATHS =
  '<path d="' +
  bootMarkContour +
  '" fill="none" stroke="currentColor" stroke-width="17"/><path d="M117 57v30M146 40v64M175 29v86M204 56v33" stroke="currentColor" stroke-width="15"/>';

// Original minimal geometric mark: twin orbital aperture ring + precision crosshair.
export const minimalMarkContour =
  "M155 14A58 58 0 1 1 154.99 14ZM62 72H248";
const MINIMAL_STATIC_PATHS =
  '<circle cx="155" cy="72" r="56" fill="none" stroke="currentColor" stroke-width="11"/>' +
  '<circle cx="155" cy="72" r="24" fill="none" stroke="currentColor" stroke-width="7"/>' +
  '<path d="M36 72h54M220 72h54M155 34v18M155 92v18" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>' +
  '<circle cx="155" cy="72" r="6" fill="currentColor"/>';
export const minimalBootOuter =
  "M155 16A56 56 0 1 1 154.99 16Z";
export const minimalBootInner =
  "M155 48A24 24 0 1 1 154.99 48Z";
export const minimalBootCross =
  "M36 72h54M220 72h54M155 34v18M155 92v18";

export const labelMarkSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 310 145" color="#161711">' +
  DEFAULT_PATHS +
  "</svg>";
export const logo =
  '<svg viewBox="0 0 310 185" aria-label="Folia RhineLab" role="img">' +
  DEFAULT_PATHS +
  '<text x="155" y="175" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" letter-spacing="21">RHINE·LAB</text></svg>';
export const brandHeading =
  "<h1>RHINE LAB</h1><div>ACOUSTIC ARCHIVE</div><p>ANALYSIS <b>OS</b></p>";

export const HAS_OFFICIAL_FAN_MARK = Boolean(OFFICIAL_FAN_MARK);
export const OFFICIAL_FAN_NOTICE = OFFICIAL_FAN_MARK?.attribution || "";

export const MAX_CUSTOM_SVG_BYTES = 256 * 1024;
export const MAX_CUSTOM_PNG_BYTES = 512 * 1024;

const ALLOWED_SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "rect",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "defs",
  "clippath",
  "lineargradient",
  "radialgradient",
  "stop",
  "title",
]);

const ALLOWED_SVG_ATTRS = new Set([
  "viewbox",
  "width",
  "height",
  "preserveaspectratio",
  "d",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "fill",
  "fill-opacity",
  "fill-rule",
  "clip-rule",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-opacity",
  "opacity",
  "transform",
  "id",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientunits",
  "gradienttransform",
  "clip-path",
  "vector-effect",
]);

const FORBIDDEN_RAW_PATTERNS = [
  /<\s*script\b/i,
  /<\s*foreignObject\b/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /<\s*image\b/i,
  /<\s*use\b/i,
  /<\s*style\b/i,
  /<\s*link\b/i,
  /<\s*a\b/i,
  /<\s*animate/i,
  /<\s*set\b/i,
  /<\?\s*xml-stylesheet\b/i,
  /<!\s*ENTITY\b/i,
  /<!\s*DOCTYPE[\s\S]*?\[/i,
  /\bon[a-z]+\s*=/i,
  /\b(?:javascript|vbscript)\s*:/i,
  /\b(?:https?:|ftp:|file:|data:)/i,
  /@import\b/i,
  /expression\s*\(/i,
];

const CANONICAL_SVG_TAGS: Record<string, string> = {
  clippath: "clipPath",
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
};

const CANONICAL_SVG_ATTRS: Record<string, string> = {
  viewbox: "viewBox",
  preserveaspectratio: "preserveAspectRatio",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
};

const SVG_ID_PREFIX = "rl-svg-";
let svgScopeSeq = 0;

function decodeXmlEntities(val: string): string {
  return val
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&(lt|gt|quot|apos|amp);/gi, (_, name) => {
      switch (name.toLowerCase()) {
        case "lt": return "<";
        case "gt": return ">";
        case "quot": return '"';
        case "apos": return "'";
        default: return "&";
      }
    });
}

function prefixSvgIdRef(name: string, value: string): string {
  if (name === "id") {
    return value.startsWith(SVG_ID_PREFIX) ? value : SVG_ID_PREFIX + value;
  }
  const urlMatch = value.match(/^url\(\s*#([a-zA-Z_][\w-]*)\s*\)$/);
  if (urlMatch) {
    const id = urlMatch[1];
    return `url(#${id.startsWith(SVG_ID_PREFIX) ? id : SVG_ID_PREFIX + id})`;
  }
  return value;
}

export function scopeSvgIds(svg: string): string {
  if (!svg || !/\bid\s*=/.test(svg)) return svg;
  const scope = `rl-m${++svgScopeSeq}-`;
  return svg
    .replace(/\bid="([a-zA-Z_][\w-]*)"/g, (_, id: string) => `id="${scope}${id}"`)
    .replace(/url\(\s*#([a-zA-Z_][\w-]*)\s*\)/g, (_, id: string) => `url(#${scope}${id})`);
}

function isSafeAttrValue(name: string, value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  const compact = v.replace(/[\u0000-\u0020]+/g, "");
  if (/(?:javascript|vbscript|https?:|ftp:|file:|data:)/i.test(compact)) return false;
  if (/expression\(/i.test(compact)) return false;
  if (/url\s*\(/i.test(v)) {
    // Only allow internal fragment references like url(#grad1)
    if (!/^url\(\s*#[a-zA-Z_][\w-]*\s*\)$/.test(v)) return false;
  }
  if (name === "id" && !/^[a-zA-Z_][\w-]*$/.test(v)) return false;
  return true;
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isDarkNeutralRgb(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max <= 58 && max - min <= 14;
}

function normalizeDarkInk(val: string): string {
  const s = val.trim().toLowerCase();
  if (s === "black") return "currentColor";
  const hex3 = s.match(/^#([0-9a-f]{3})$/);
  if (hex3) {
    const [r, g, b] = hex3[1].split("").map((c) => parseInt(c + c, 16));
    if (isDarkNeutralRgb(r, g, b)) return "currentColor";
    return val;
  }
  const hex6 = s.match(/^#([0-9a-f]{6})$/);
  if (hex6) {
    const n = parseInt(hex6[1], 16);
    if (isDarkNeutralRgb((n >> 16) & 255, (n >> 8) & 255, n & 255)) {
      return "currentColor";
    }
    return val;
  }
  const rgb = s.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/);
  if (rgb) {
    if (isDarkNeutralRgb(Number(rgb[1]), Number(rgb[2]), Number(rgb[3]))) {
      return "currentColor";
    }
  }
  return val;
}

function isMonochromeSvg(colors: Set<string>): boolean {
  const meaningful = [...colors].filter(
    (c) => c && c !== "none" && c !== "transparent" && c !== "currentcolor",
  );
  return meaningful.length <= 1;
}

function extractViewBox(attrs: Map<string, string>): string {
  const vb = attrs.get("viewbox");
  if (vb && /^-?\d+(?:\.\d+)?[\s,]+-?\d+(?:\.\d+)?[\s,]+\d+(?:\.\d+)?[\s,]+\d+(?:\.\d+)?$/.test(vb.trim())) {
    return vb.trim().replace(/,/g, " ");
  }
  const w = parseFloat(attrs.get("width") || "");
  const h = parseFloat(attrs.get("height") || "");
  if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
    return `0 0 ${w} ${h}`;
  }
  return "0 0 310 145";
}

function parseViewBoxSize(viewBox: string): [number, number] {
  const nums = viewBox
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (nums.length === 4 && Number.isFinite(nums[2]) && nums[2] > 0 && Number.isFinite(nums[3]) && nums[3] > 0) {
    return [nums[2], nums[3]];
  }
  return [310, 145];
}

function sanitizeSvgWithDom(raw: string): { ok: true; svg: string; viewBox: string } | { ok: false; reason: string } {
  const doc = new DOMParser().parseFromString(raw, "image/svg+xml");
  if (doc.querySelector("parsererror")) {
    return { ok: false, reason: "SVG 语法解析失败，请确认文件完整有效" };
  }
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") {
    return { ok: false, reason: "根节点必须是 <svg>" };
  }

  const foundColors = new Set<string>();
  const collectColors = (el: Element) => {
    for (const a of ["fill", "stroke"]) {
      const v = el.getAttribute(a)?.trim().toLowerCase();
      if (v) foundColors.add(v);
    }
    for (const child of Array.from(el.children)) collectColors(child);
  };
  collectColors(root);
  const adaptMono = isMonochromeSvg(foundColors);

  const rootAttrs = new Map<string, string>();
  for (const attr of Array.from(root.attributes)) {
    rootAttrs.set(attr.name.toLowerCase(), attr.value);
  }
  const viewBox = extractViewBox(rootAttrs);

  let shapeCount = 0;
  const SHAPE_TAGS = new Set(["path", "circle", "rect", "ellipse", "line", "polyline", "polygon"]);

  const serialize = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    if (!ALLOWED_SVG_TAGS.has(tag)) return "";
    const outTag = CANONICAL_SVG_TAGS[tag] || tag;
    if (SHAPE_TAGS.has(tag)) shapeCount++;

    const parts: string[] = [];
    let hasRootFill = false;
    let hasPreserveAspect = false;
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name === "xmlns" || name.startsWith("xmlns:")) continue;
      if (!ALLOWED_SVG_ATTRS.has(name)) continue;
      if (tag === "svg" && (name === "width" || name === "height" || name === "viewbox")) continue;
      if (!isSafeAttrValue(name, attr.value)) continue;
      let val = prefixSvgIdRef(name, attr.value.trim());
      if (adaptMono && (name === "fill" || name === "stroke")) {
        val = normalizeDarkInk(val);
      }
      if (tag === "svg" && name === "fill") hasRootFill = true;
      if (tag === "svg" && name === "preserveaspectratio") hasPreserveAspect = true;
      const outAttr = CANONICAL_SVG_ATTRS[name] || name;
      parts.push(`${outAttr}="${escapeAttr(val)}"`);
    }

    if (tag === "svg") {
      if (adaptMono && !hasRootFill) parts.push('fill="currentColor"');
      if (!hasPreserveAspect) parts.push('preserveAspectRatio="xMidYMid meet"');
      parts.unshift(`viewBox="${escapeAttr(viewBox)}"`);
      parts.unshift('xmlns="http://www.w3.org/2000/svg"');
    }

    if (tag === "title") {
      const txt = (el.textContent || "").trim().slice(0, 80);
      return txt ? `<title>${escapeAttr(txt)}</title>` : "";
    }

    const inner = Array.from(el.children).map(serialize).join("");
    const attrStr = parts.length ? " " + parts.join(" ") : "";
    return inner ? `<${outTag}${attrStr}>${inner}</${outTag}>` : `<${outTag}${attrStr}/>`;
  };

  const cleaned = serialize(root);
  if (!cleaned || shapeCount === 0) {
    return { ok: false, reason: "SVG 中未检测到可绘制的安全矢量图形" };
  }
  return { ok: true, svg: cleaned, viewBox };
}

function sanitizeSvgFallback(raw: string): { ok: true; svg: string; viewBox: string } | { ok: false; reason: string } {
  // Node / non-DOM strict sanitizer fallback: parse opening/closing tags and whitelist everything.
  const stripped = raw
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!\s*DOCTYPE\s+svg\b[^<>[\]]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
  if (!/^<\s*svg\b/i.test(stripped) || !/<\/\s*svg\s*>$/i.test(stripped)) {
    return { ok: false, reason: "根节点必须是完整 <svg> 文档" };
  }

  const foundColors = new Set<string>();
  const colorAttrRegex = /\b(?:fill|stroke)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let cm: RegExpExecArray | null;
  while ((cm = colorAttrRegex.exec(stripped))) {
    const v = (cm[1] ?? cm[2] ?? "").trim().toLowerCase();
    if (v) foundColors.add(v);
  }
  const adaptMono = isMonochromeSvg(foundColors);

  const tagRegex = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^<>]*?)?)(\/?)>/g;
  let match: RegExpExecArray | null;
  let shapeCount = 0;
  let viewBox = "0 0 310 145";
  const SHAPE_TAGS = new Set(["path", "circle", "rect", "ellipse", "line", "polyline", "polygon"]);
  const out: string[] = [];
  const stack: string[] = [];
  let rootClosed = false;

  while ((match = tagRegex.exec(stripped))) {
    const [, closing, rawName, rawAttrStr, selfClose] = match;
    if (rootClosed) {
      return { ok: false, reason: "SVG 根节点后存在多余标签" };
    }
    const tag = rawName.toLowerCase();
    if (!ALLOWED_SVG_TAGS.has(tag)) {
      return { ok: false, reason: `包含不允许的 SVG 标签 <${rawName}>` };
    }
    const outTag = CANONICAL_SVG_TAGS[tag] || tag;
    if (closing) {
      if (selfClose || stack.pop() !== outTag) {
        return { ok: false, reason: `SVG 标签 <${rawName}> 闭合不匹配` };
      }
      out.push(`</${outTag}>`);
      if (stack.length === 0) rootClosed = true;
      continue;
    }
    if (stack.length === 0 && tag !== "svg") {
      return { ok: false, reason: "根节点必须是 <svg>" };
    }
    if (SHAPE_TAGS.has(tag)) shapeCount++;
    const attrs = new Map<string, string>();
    const attrRegex = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am: RegExpExecArray | null;
    while ((am = attrRegex.exec(rawAttrStr || ""))) {
      const aName = am[1].toLowerCase();
      const aVal = decodeXmlEntities(am[2] ?? am[3] ?? "");
      if (aName === "xmlns" || aName.startsWith("xmlns:")) continue;
      if (!ALLOWED_SVG_ATTRS.has(aName)) continue;
      if (!isSafeAttrValue(aName, aVal)) {
        return { ok: false, reason: `属性 ${am[1]} 包含不安全内容` };
      }
      attrs.set(aName, prefixSvgIdRef(aName, aVal.trim()));
    }
    if (tag === "svg") {
      viewBox = extractViewBox(attrs);
      attrs.delete("width");
      attrs.delete("height");
      attrs.delete("viewbox");
    }
    const serializedAttrs: string[] = [];
    if (tag === "svg") {
      serializedAttrs.push('xmlns="http://www.w3.org/2000/svg"');
      serializedAttrs.push(`viewBox="${escapeAttr(viewBox)}"`);
      if (!attrs.has("preserveaspectratio")) {
        serializedAttrs.push('preserveAspectRatio="xMidYMid meet"');
      }
      if (adaptMono && !attrs.has("fill")) {
        serializedAttrs.push('fill="currentColor"');
      }
    }
    for (const [k, v] of attrs) {
      const val = adaptMono && (k === "fill" || k === "stroke") ? normalizeDarkInk(v) : v;
      const outAttr = CANONICAL_SVG_ATTRS[k] || k;
      serializedAttrs.push(`${outAttr}="${escapeAttr(val)}"`);
    }
    const attrJoined = serializedAttrs.length ? " " + serializedAttrs.join(" ") : "";
    out.push(`<${outTag}${attrJoined}${selfClose ? "/" : ""}>`);
    if (!selfClose) stack.push(outTag);
    else if (stack.length === 0) rootClosed = true;
  }

  if (stack.length !== 0 || !rootClosed) {
    return { ok: false, reason: "SVG 标签未正确闭合" };
  }
  if (shapeCount === 0) {
    return { ok: false, reason: "SVG 中未检测到可绘制的安全矢量图形" };
  }
  return { ok: true, svg: out.join(""), viewBox };
}

export function sanitizeCustomSvg(
  raw: string,
): { ok: true; svg: string; viewBox: string } | { ok: false; reason: string } {
  if (typeof raw !== "string" || !raw.trim()) {
    return { ok: false, reason: "SVG 内容为空" };
  }
  if (raw.length > MAX_CUSTOM_SVG_BYTES) {
    return { ok: false, reason: "SVG 文件超过 256 KB 上限" };
  }
  // Reject dangerous processing instructions and DTD entity declarations before stripping headers.
  if (/<\?\s*xml-stylesheet\b/i.test(raw) || /<!\s*ENTITY\b/i.test(raw) || /<!\s*DOCTYPE[\s\S]*?\[/i.test(raw)) {
    return { ok: false, reason: "检测到脚本、事件处理器或外部资源引用，已拒绝导入" };
  }
  // Strip harmless XML namespace declarations & subset-free SVG DOCTYPE before URL checks;
  // all xmlns:* and DOCTYPE headers are discarded during whitelist serialization anyway.
  const withoutStdHeaders = raw
    .replace(/<!\s*DOCTYPE\s+svg\b[^<>[\]]*>/gi, "")
    .replace(/\bxmlns(?::[a-zA-Z_][\w.-]*)?\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
  for (const pat of FORBIDDEN_RAW_PATTERNS) {
    if (pat.test(withoutStdHeaders)) {
      return { ok: false, reason: "检测到脚本、事件处理器或外部资源引用，已拒绝导入" };
    }
  }
  if (typeof DOMParser === "function") {
    return sanitizeSvgWithDom(raw);
  }
  return sanitizeSvgFallback(raw);
}

export function validateCustomPngDataUrl(
  dataUrl: string,
): { ok: true; dataUrl: string } | { ok: false; reason: string } {
  if (typeof dataUrl !== "string") {
    return { ok: false, reason: "PNG 数据无效" };
  }
  const trimmed = dataUrl.trim();
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return { ok: false, reason: "仅支持安全的 PNG 图像数据" };
  }
  if (trimmed.length > MAX_CUSTOM_PNG_BYTES) {
    return { ok: false, reason: "PNG 编码体积超过 512 KB 上限" };
  }
  return { ok: true, dataUrl: trimmed };
}

export function isPngMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

export function normalizeCustomLogo(raw: unknown): CustomLogoData | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = String(obj.name || "自定义标志").slice(0, 80);
  if (obj.kind === "svg" && typeof obj.data === "string") {
    const res = sanitizeCustomSvg(obj.data);
    if (!res.ok) return null;
    return { kind: "svg", data: res.svg, name, viewBox: res.viewBox };
  }
  if (obj.kind === "png" && typeof obj.data === "string") {
    const res = validateCustomPngDataUrl(obj.data);
    if (!res.ok) return null;
    return { kind: "png", data: res.dataUrl, name };
  }
  return null;
}

export function resolveLogoPreset(
  preset: unknown,
  custom?: CustomLogoData | null,
): LogoPreset {
  if (preset === "original") return OFFICIAL_FAN_MARK ? "original" : "default";
  if (preset === "minimal") return "minimal";
  if (preset === "custom") return custom ? "custom" : "default";
  return "default";
}

export function renderBrandMarkMarkup(
  config: LogoConfig,
  options: { withCaption?: boolean; ariaLabel?: string } = {},
): string {
  const safeCustom = config.preset === "custom" ? normalizeCustomLogo(config.custom) : null;
  const effective = resolveLogoPreset(config.preset, safeCustom);
  const label = escapeAttr(options.ariaLabel || "Folia RhineLab");
  const withCaption = options.withCaption !== false;

  if (effective === "custom" && safeCustom) {
    if (safeCustom.kind === "png") {
      return (
        `<span class="custom-logo-wrap custom-logo-png" role="img" aria-label="${label}">` +
        `<img src="${escapeAttr(safeCustom.data)}" alt="${label}" draggable="false"/>` +
        (withCaption ? `<span class="custom-logo-cap">RHINE·LAB</span>` : "") +
        `</span>`
      );
    }
    return (
      `<span class="custom-logo-wrap custom-logo-svg" role="img" aria-label="${label}">` +
      scopeSvgIds(safeCustom.data) +
      (withCaption ? `<span class="custom-logo-cap">RHINE·LAB</span>` : "") +
      `</span>`
    );
  }

  const innerPaths =
    effective === "original" && OFFICIAL_FAN_MARK
      ? OFFICIAL_FAN_MARK.staticPaths
      : effective === "minimal"
        ? MINIMAL_STATIC_PATHS
        : DEFAULT_PATHS;

  const vb = withCaption ? "0 0 310 185" : "0 0 310 145";
  const caption = withCaption
    ? '<text x="155" y="175" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" letter-spacing="21">RHINE·LAB</text>'
    : "";

  return `<svg viewBox="${vb}" aria-label="${label}" role="img">${innerPaths}${caption}</svg>`;
}

export function renderLabelMarkDataUrl(config: LogoConfig): string {
  const safeCustom = config.preset === "custom" ? normalizeCustomLogo(config.custom) : null;
  const effective = resolveLogoPreset(config.preset, safeCustom);
  if (effective === "custom" && safeCustom) {
    if (safeCustom.kind === "png") return safeCustom.data;
    const [vw, vh] = parseViewBoxSize(safeCustom.viewBox || "0 0 310 145");
    const scale = 310 / Math.max(vw, vh, 1);
    const rw = Math.max(1, Math.round(vw * scale));
    const rh = Math.max(1, Math.round(vh * scale));
    const inkSvg = safeCustom.data.replace(
      /<svg\b([^>]*)>/i,
      `<svg$1 width="${rw}" height="${rh}" color="#161711">`,
    );
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(inkSvg)}`;
  }
  const innerPaths =
    effective === "original" && OFFICIAL_FAN_MARK
      ? OFFICIAL_FAN_MARK.staticPaths
      : effective === "minimal"
        ? MINIMAL_STATIC_PATHS
        : DEFAULT_PATHS;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 310 145" width="310" height="145" color="#161711">${innerPaths}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
