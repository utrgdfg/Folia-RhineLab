// Folia-RhineLab opening sequence driven by RhineLabUI's 25fps keyframe tracks.
// Supports all 4 terminal mark presets: default, original (optional fan preset), minimal, and custom SVG/PNG.
import {
  bootMarkContour,
  minimalBootCross,
  minimalBootInner,
  minimalBootOuter,
  normalizeCustomLogo,
  renderBrandMarkMarkup,
  resolveLogoPreset,
  scopeSvgIds,
  type LogoConfig,
  type LogoPreset,
} from "../scene/brand";
import { OFFICIAL_FAN_MARK } from "../scene/brand-official-fan";
import { bootMotion, BOOT_DURATION } from "./boot-motion";

export { BOOT_DURATION };

const ns = "http://www.w3.org/2000/svg";
const arc = (r: number, start: number, sweep: number, x = 960, y = 540) => {
  if (sweep <= 0.002) return "";
  const point = (a: number) =>
    `${(x + Math.cos(a) * r).toFixed(2)},${(y + Math.sin(a) * r).toFixed(2)}`;
  if (sweep >= Math.PI * 1.999)
    return `M${point(start)}A${r},${r} 0 1 1 ${point(start + Math.PI)}A${r},${r} 0 1 1 ${point(start + Math.PI * 2)}`;
  return `M${point(start)}A${r},${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${point(start + sweep)}`;
};

const EQ_BARS: readonly [number, number, number][] = [
  [117, 57, 30],
  [146, 40, 64],
  [175, 29, 86],
  [204, 56, 33],
];

type CustomSvgShape = {
  el: SVGGeometryElement;
  hasNativeStroke: boolean;
  hasFill: boolean;
  origFillOpacity: string;
  origStrokeOpacity: string;
};

export class BootSequence {
  private nodes: Map<string, HTMLElement> = new Map();
  private logoMode: LogoPreset = "default";
  private contour: SVGPathElement | null = null;
  private letters: SVGTextElement | null = null;
  private eqBars: SVGPathElement[] = [];
  private plus: SVGPathElement | null = null;
  private minus: SVGPathElement | null = null;
  private minimalInner: SVGPathElement | null = null;
  private minimalCross: SVGPathElement | null = null;
  private minimalDot: SVGCircleElement | null = null;
  private customSvgShapes: CustomSvgShape[] = [];
  private customSvgBox: HTMLElement | null = null;
  private customPngImg: HTMLImageElement | null = null;
  private customCaption: HTMLElement | null = null;

  private brandLines: HTMLElement[];
  private scanGroup: SVGGElement;
  private scanPaths: SVGPathElement[];
  private orbitDots: SVGCircleElement[];
  private core: SVGCircleElement;
  private satellites: SVGCircleElement[];
  private caps: SVGCircleElement[];
  private companyInk: HTMLElement[];
  private poweredHTML: string;
  private lastAccess = "";
  private lastAuth = "";
  private lastCoverUrl = "";

  constructor(private stage: HTMLElement, logoConfig: LogoConfig = { preset: "default" }) {
    stage.dataset.bootDurationMs = String(Math.round(BOOT_DURATION * 1000));
    [
      ".access-text",
      ".boot-logo",
      ".auth-status",
      "#auth-message",
      ".scan",
      ".scan-caption",
      ".welcome-panel",
      ".welcome",
      ".welcome-heading",
      ".welcome-company",
      ".welcome-highlight",
      ".welcome-database",
      ".welcome-logo",
      ".welcome-media",
      ".boot-white",
      ".brand",
      ".powered",
    ].forEach((s) => this.nodes.set(s, stage.querySelector<HTMLElement>(s)!));

    this.setupLogo(logoConfig);

    this.brandLines = Array.from(
      stage.querySelector(".brand")!.children,
    ) as HTMLElement[];

    this.scanGroup = stage.querySelector<SVGGElement>(".scan-group")!;
    this.scanPaths = Array.from(
      stage.querySelectorAll<SVGPathElement>(".scan path"),
    );
    this.orbitDots = Array.from(
      stage.querySelectorAll<SVGCircleElement>(".scan .orbit-dot"),
    );
    this.core = stage.querySelector(".scan .scan-core")!;
    this.core.setAttribute("cx", "959.5");
    this.core.setAttribute("cy", "539.5");

    this.satellites = Array.from({ length: 6 }, () => {
      const dot = document.createElementNS(ns, "circle");
      dot.classList.add("satellite-dot");
      dot.setAttribute("fill", "var(--boot-ink)");
      dot.setAttribute("stroke", "none");
      this.core.parentElement!.insertBefore(dot, this.core);
      return dot;
    });
    this.caps = ["var(--boot-ink)", "var(--boot-light-arc)"].map((fill) => {
      const cap = document.createElementNS(ns, "circle");
      cap.setAttribute("fill", fill);
      cap.setAttribute("stroke", "none");
      this.core.parentElement!.appendChild(cap);
      return cap;
    });
    this.companyInk = Array.from(
      stage.querySelectorAll<HTMLElement>(".welcome-company strong"),
    );
    this.poweredHTML = this.el(".powered").innerHTML;
  }

  private setupLogo(config: LogoConfig) {
    const safeCustom = config.preset === "custom" ? normalizeCustomLogo(config.custom) : null;
    const safeConfig: LogoConfig = { preset: config.preset, custom: safeCustom };
    const mode = resolveLogoPreset(safeConfig.preset, safeCustom);
    this.logoMode = mode;
    const host = this.el(".boot-logo");
    const welcomeLogo = this.el(".welcome-logo");
    welcomeLogo.innerHTML = renderBrandMarkMarkup(safeConfig, { withCaption: true });

    if (mode === "custom" && safeCustom) {
      if (safeCustom.kind === "png") {
        host.innerHTML = `<div class="boot-logo-custom boot-logo-png"><img alt="Custom Mark" draggable="false"/><span class="boot-custom-cap"></span></div>`;
        this.customPngImg = host.querySelector("img");
        if (this.customPngImg) this.customPngImg.src = safeCustom.data;
        this.customCaption = host.querySelector(".boot-custom-cap");
        return;
      }
      host.innerHTML = `<div class="boot-logo-custom boot-logo-svg">${scopeSvgIds(safeCustom.data)}<span class="boot-custom-cap"></span></div>`;
      this.customSvgBox = host.querySelector(".boot-logo-svg");
      this.customCaption = host.querySelector(".boot-custom-cap");
      const svg = host.querySelector("svg");
      if (svg) {
        const vbParts = (svg.getAttribute("viewBox") || "0 0 310 145")
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        const vbSpan =
          vbParts.length === 4 &&
          Number.isFinite(vbParts[2]) &&
          vbParts[2] > 0 &&
          Number.isFinite(vbParts[3]) &&
          vbParts[3] > 0
            ? Math.max(vbParts[2], vbParts[3])
            : 310;
        const autoStrokeWidth = String(Math.max(0.4, +(vbSpan * 0.015).toFixed(2)));
        const shapes = Array.from(
          svg.querySelectorAll<SVGGeometryElement>(
            "path, circle, rect, ellipse, line, polyline, polygon",
          ),
        ).filter((el) => !el.closest("defs, clipPath"));
        this.customSvgShapes = shapes.map((el) => {
          el.setAttribute("pathLength", "1");
          const stroke = (el.getAttribute("stroke") || "").trim().toLowerCase();
          const fill = (el.getAttribute("fill") || "").trim().toLowerCase();
          const hasNativeStroke = Boolean(stroke && stroke !== "none" && stroke !== "transparent");
          const hasFill = fill !== "none" && fill !== "transparent";
          const origFillOpacity = el.getAttribute("fill-opacity") || "1";
          const origStrokeOpacity = el.getAttribute("stroke-opacity") || "1";
          if (!hasNativeStroke) {
            el.setAttribute("stroke", "currentColor");
            if (!el.getAttribute("stroke-width")) {
              el.setAttribute("stroke-width", autoStrokeWidth);
            }
            if (!el.getAttribute("stroke-linecap")) {
              el.setAttribute("stroke-linecap", "round");
            }
            if (!el.getAttribute("stroke-linejoin")) {
              el.setAttribute("stroke-linejoin", "round");
            }
          }
          return { el, hasNativeStroke, hasFill, origFillOpacity, origStrokeOpacity };
        });
      }
      return;
    }

    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 310 185");
    svg.setAttribute("aria-label", "Folia RhineLab");
    svg.setAttribute("role", "img");

    const contour = document.createElementNS(ns, "path");
    contour.setAttribute("fill", "none");
    contour.setAttribute("stroke", "currentColor");
    contour.setAttribute("pathLength", "1");
    svg.appendChild(contour);
    this.contour = contour;

    if (mode === "original" && OFFICIAL_FAN_MARK) {
      contour.setAttribute("d", OFFICIAL_FAN_MARK.contour);
      contour.setAttribute("stroke-width", String(OFFICIAL_FAN_MARK.strokeWidth));
      this.plus = document.createElementNS(ns, "path");
      this.plus.setAttribute("d", OFFICIAL_FAN_MARK.plusPath);
      this.plus.setAttribute("fill", "none");
      this.plus.setAttribute("stroke", "currentColor");
      this.plus.setAttribute("stroke-width", String(OFFICIAL_FAN_MARK.symbolStrokeWidth));
      this.minus = document.createElementNS(ns, "path");
      this.minus.setAttribute("d", OFFICIAL_FAN_MARK.minusPath);
      this.minus.setAttribute("fill", "none");
      this.minus.setAttribute("stroke", "currentColor");
      this.minus.setAttribute("stroke-width", String(OFFICIAL_FAN_MARK.symbolStrokeWidth));
      svg.append(this.plus, this.minus);
    } else if (mode === "minimal") {
      contour.setAttribute("d", minimalBootOuter);
      contour.setAttribute("stroke-width", "11");
      contour.setAttribute("stroke-linecap", "round");
      this.minimalInner = document.createElementNS(ns, "path");
      this.minimalInner.setAttribute("d", minimalBootInner);
      this.minimalInner.setAttribute("fill", "none");
      this.minimalInner.setAttribute("stroke", "currentColor");
      this.minimalInner.setAttribute("stroke-width", "7");
      this.minimalInner.setAttribute("pathLength", "1");
      this.minimalCross = document.createElementNS(ns, "path");
      this.minimalCross.setAttribute("d", minimalBootCross);
      this.minimalCross.setAttribute("fill", "none");
      this.minimalCross.setAttribute("stroke", "currentColor");
      this.minimalCross.setAttribute("stroke-width", "8");
      this.minimalCross.setAttribute("stroke-linecap", "round");
      this.minimalDot = document.createElementNS(ns, "circle");
      this.minimalDot.setAttribute("cx", "155");
      this.minimalDot.setAttribute("cy", "72");
      this.minimalDot.setAttribute("r", "6");
      this.minimalDot.setAttribute("fill", "currentColor");
      svg.append(this.minimalInner, this.minimalCross, this.minimalDot);
    } else {
      contour.setAttribute("d", bootMarkContour);
      contour.setAttribute("stroke-linecap", "round");
      contour.setAttribute("stroke-linejoin", "round");
      contour.setAttribute("stroke-width", "17");
      this.eqBars = EQ_BARS.map(([x, y, h]) => {
        const bar = document.createElementNS(ns, "path");
        bar.setAttribute("d", `M${x} ${y}v${h}`);
        bar.setAttribute("stroke", "currentColor");
        bar.setAttribute("stroke-width", "15");
        bar.setAttribute("stroke-linecap", "round");
        svg.appendChild(bar);
        return bar;
      });
    }

    const letters = document.createElementNS(ns, "text");
    letters.setAttribute("x", "22");
    letters.setAttribute("y", "175");
    letters.setAttribute("text-anchor", "start");
    letters.setAttribute("font-family", "sans-serif");
    letters.setAttribute("font-size", "16");
    letters.setAttribute("font-weight", "700");
    letters.setAttribute("letter-spacing", "21");
    svg.appendChild(letters);
    this.letters = letters;

    host.replaceChildren(svg);
  }

  setMedia(media?: { title: string; artist: string; coverUrl?: string }) {
    const box = this.el(".welcome-media");
    if (!media?.title) {
      box.dataset.active = "false";
      return;
    }
    box.dataset.active = "true";
    box.querySelector("strong")!.textContent = media.title;
    box.querySelector("em")!.textContent = media.artist || "RHINE LAB ARCHIVE";
    const img = box.querySelector<HTMLImageElement>("img")!;
    const fallback = box.querySelector<HTMLElement>(".welcome-media-cover span")!;
    if (media.coverUrl) {
      if (media.coverUrl === this.lastCoverUrl) return;
      this.lastCoverUrl = media.coverUrl;
      img.style.opacity = "0";
      img.hidden = false;
      fallback.hidden = false;
      img.onload = () => {
        img.style.opacity = "1";
        fallback.hidden = true;
      };
      img.onerror = () => {
        img.hidden = true;
        fallback.hidden = false;
      };
      img.src = media.coverUrl;
      if (img.complete && img.naturalWidth) {
        img.style.opacity = "1";
        fallback.hidden = true;
      }
    } else {
      this.lastCoverUrl = "";
      img.hidden = true;
      img.removeAttribute("src");
      fallback.hidden = false;
    }
  }

  private el(selector: string) {
    return this.nodes.get(selector)!;
  }

  private opacity(selector: string, value: number | boolean) {
    this.el(selector).style.opacity = String(Number(value));
  }

  update(elapsed: number) {
    const s = bootMotion(Math.max(0, elapsed));
    this.stage.dataset.bootFrame = String(s.f);

    if (this.lastAccess !== s.access) {
      this.lastAccess = s.access;
      this.el(".access-text").textContent = s.access;
    }
    this.opacity(".access-text", s.accessOpacity);

    this.opacity(".boot-logo", s.logoOpacity);
    this.el(".boot-logo").style.transform =
      `translate3d(${s.logo.offsetX.toFixed(2)}px, 1px, 0)`;

    const len = s.logo.length;
    const start = s.logo.start;
    const symScale = s.logo.symbolScale;

    if (this.logoMode === "original" && this.contour && this.plus && this.minus) {
      this.contour.style.strokeDasharray = `${len} ${Math.max(0, 1 - len)}`;
      this.contour.style.strokeDashoffset = String(-start);
      this.contour.setAttribute("stroke-width", String(s.logo.strokeWidth));
      this.plus.style.opacity = this.minus.style.opacity = symScale > 0 ? "1" : "0";
      this.plus.setAttribute(
        "transform",
        `translate(${s.logo.plusX} 70) rotate(${s.logo.plusAngle}) scale(${symScale}) translate(-69 -70)`,
      );
      this.minus.setAttribute("d", `M${-s.logo.minusWidth / 2} 0h${s.logo.minusWidth}`);
      this.minus.setAttribute(
        "transform",
        `translate(${s.logo.minusX} 70) scale(${symScale})`,
      );
      if (this.letters && this.letters.textContent !== s.logoLetters)
        this.letters.textContent = s.logoLetters;
    } else if (
      this.logoMode === "minimal" &&
      this.contour &&
      this.minimalInner &&
      this.minimalCross &&
      this.minimalDot
    ) {
      const minReveal = Math.max(0, Math.min(1, len / 0.9725));
      this.contour.style.strokeDasharray =
        minReveal >= 0.999 ? "" : `${minReveal.toFixed(4)} ${Math.max(0, 1 - minReveal).toFixed(4)}`;
      this.contour.style.strokeDashoffset = "0";
      this.contour.setAttribute("stroke-width", String(Math.min(11, s.logo.strokeWidth * 0.45)));
      const innerLen = Math.max(0, Math.min(1, minReveal * 1.15 - 0.12));
      this.minimalInner.style.strokeDasharray =
        innerLen >= 0.999 ? "" : `${innerLen.toFixed(4)} ${Math.max(0, 1 - innerLen).toFixed(4)}`;
      this.minimalInner.style.strokeDashoffset = "0";
      this.minimalCross.style.opacity = symScale > 0.01 ? "1" : "0";
      this.minimalCross.setAttribute(
        "transform",
        `translate(155 72) scale(${symScale.toFixed(3)}) translate(-155 -72)`,
      );
      this.minimalDot.style.opacity = symScale > 0.01 ? "1" : "0";
      this.minimalDot.setAttribute("r", (6 * symScale).toFixed(2));
      if (this.letters && this.letters.textContent !== s.logoLetters)
        this.letters.textContent = s.logoLetters;
    } else if (this.logoMode === "custom") {
      // bootLogoTrack's steady length plateaus at 0.9725 (reserved for the infinity-loop gap);
      // normalize to 0..1 so custom SVG strokes close completely and custom PNG fades to full opacity.
      const reveal = Math.max(0, Math.min(1, len / 0.9725));
      if (this.customPngImg) {
        // PNG uses smooth fade-in + subtle gentle scale-up instead of stroke dash.
        const eased = reveal * reveal * (3 - 2 * reveal);
        this.customPngImg.style.opacity = String(eased.toFixed(3));
        this.customPngImg.style.transform = `scale(${(0.92 + 0.08 * eased).toFixed(4)})`;
      } else if (this.customSvgBox) {
        const fillFade = Math.max(0, Math.min(1, (reveal - 0.25) / 0.68));
        const tempStrokeFade = Math.max(0, Math.min(1, 1 - (reveal - 0.45) / 0.55));
        for (const item of this.customSvgShapes) {
          item.el.style.strokeDasharray =
            reveal >= 0.999 ? "" : `${reveal.toFixed(4)} ${Math.max(0, 1 - reveal).toFixed(4)}`;
          item.el.style.strokeDashoffset = "0";
          if (item.hasFill) {
            const baseFill = parseFloat(item.origFillOpacity) || 1;
            item.el.style.fillOpacity = String((baseFill * fillFade).toFixed(3));
          }
          if (!item.hasNativeStroke) {
            item.el.style.strokeOpacity = String(tempStrokeFade.toFixed(3));
          } else {
            item.el.style.strokeOpacity = item.origStrokeOpacity;
          }
        }
      }
      if (this.customCaption && this.customCaption.textContent !== s.logoLetters) {
        this.customCaption.textContent = s.logoLetters;
      }
    } else if (this.contour) {
      this.contour.style.strokeDasharray = `${len} ${Math.max(0, 1 - len)}`;
      this.contour.style.strokeDashoffset = String(-start);
      this.contour.setAttribute(
        "stroke-width",
        String(Math.min(18, s.logo.strokeWidth * 0.72)),
      );
      if (this.letters && this.letters.textContent !== s.logoLetters)
        this.letters.textContent = s.logoLetters;
      this.eqBars.forEach((bar, i) => {
        const [x, y, h] = EQ_BARS[i];
        const cy = y + h / 2;
        const localScale = Math.max(0, Math.min(1, symScale * 1.12 - i * 0.04));
        bar.style.opacity = localScale > 0.01 ? "1" : "0";
        bar.setAttribute(
          "transform",
          `translate(${x} ${cy}) scale(1 ${localScale.toFixed(3)}) translate(${-x} ${-cy})`,
        );
      });
    }

    this.opacity(".auth-status", s.authOpacity);
    if (this.lastAuth !== s.auth) {
      this.lastAuth = s.auth;
      this.el("#auth-message").textContent = s.auth;
    }

    this.opacity(".brand", 1);
    this.el(".brand").style.transform = "none";
    this.brandLines.forEach((node, i) => {
      node.style.opacity = String(s.brand[i].opacity);
      node.style.transform = `translate3d(${s.brand[i].x.toFixed(2)}px, 0, 0)`;
    });

    this.opacity(".powered", s.poweredLetters > 0);
    this.el(".powered").style.clipPath =
      `inset(0 ${(100 * (1 - s.poweredLetters / 19)).toFixed(2)}% 0 0)`;

    this.opacity(".scan", s.scanVisible);
    if (s.scanVisible) this.renderScan(s);

    const welcomeAlpha = s.welcomeVisible ? s.welcomeOpacity : 0;
    this.opacity(".welcome", welcomeAlpha);
    this.el(".welcome").style.transform = `scale(${s.welcomeScale.toFixed(4)})`;
    this.el(".welcome").style.filter =
      s.exit > 0.001 ? `blur(${(s.exitBlur * 0.85).toFixed(2)}px)` : "";
    this.opacity(".welcome-panel", s.welcomePanel);
    this.opacity(".welcome-heading", 1);
    const invertHead = s.welcomePanel > 0.45 && s.welcomeInk < 0.5;
    this.el(".welcome-heading").style.color = invertHead
      ? "var(--boot-wipe-ink, var(--boot-ink-inv))"
      : "var(--boot-ink)";
    this.el(".welcome-heading").style.opacity = String(
      s.welcomePanel > 0
        ? Math.max(0.2, 1 - s.welcomePanel * 0.35 + s.welcomeInk * 0.35)
        : 1,
    );
    this.el(".welcome-company").style.opacity = String(
      s.companyVisible ? (s.companyMask ? 0.65 : 1) : 0,
    );
    const hiSpan = this.companyInk[1]?.querySelector<HTMLElement>("span");
    if (hiSpan) hiSpan.style.opacity = s.companyMask ? "0.06" : "1";
    this.el(".welcome-highlight").style.clipPath =
      `inset(0 ${(100 * (1 - s.highlight)).toFixed(2)}% 0 0)`;
    this.opacity(".welcome-database", s.databaseOpacity);
    this.opacity(".welcome-logo", s.welcomeLogo);
    const mediaBox = this.el(".welcome-media");
    if (mediaBox.dataset.active === "true") {
      mediaBox.style.opacity = String(s.databaseOpacity * (1 - s.exit));
    }
    this.opacity(".boot-white", s.white);
    return s;
  }

  private renderScan(s: ReturnType<typeof bootMotion>) {
    const { scan } = s;
    const r = scan.radius;
    this.scanGroup.setAttribute(
      "transform",
      `translate(960 540) scale(${s.ringScale}) translate(-960 -540)`,
    );
    this.scanGroup.style.opacity = String(s.ringOpacity);
    this.scanGroup.style.filter = s.ringBlur > 0 ? `blur(${s.ringBlur}px)` : "";

    this.scanPaths[0].setAttribute("d", arc(r, scan.outerStart, scan.outerSweep));
    this.scanPaths[0].setAttribute("stroke-width", "2.4");
    this.scanPaths[1].setAttribute(
      "d",
      arc(scan.whiteRadius, scan.whiteStart, scan.whiteSweep),
    );
    this.scanPaths[1].setAttribute("stroke-width", "4");
    const inner = scan.innerStart;
    this.scanPaths[2].setAttribute(
      "d",
      arc(scan.innerRadius, inner, scan.innerSweep),
    );
    this.scanPaths[3].setAttribute(
      "d",
      arc(scan.innerRadius, inner + Math.PI, scan.innerSweep),
    );
    s.scanOrbit.sides.forEach((side, i) => {
      this.scanPaths[i + 4].setAttribute(
        "d",
        arc(side.radius, side.start, side.sweep, side.x, side.y),
      );
      this.scanPaths[i + 4].style.opacity = s.scanOrbit.sideVisible ? "1" : "0";
    });
    s.scanOrbit.satellites.forEach((point, i) => {
      const dot = this.satellites[i];
      dot.setAttribute("cx", point.x.toFixed(2));
      dot.setAttribute("cy", point.y.toFixed(2));
      dot.setAttribute("r", point.radius.toFixed(2));
    });
    this.core.style.opacity = s.ornament ? "1" : "0";
    this.core.setAttribute("r", s.coreRadius.toFixed(2));

    const orbit = scan.orbit;
    this.orbitDots.forEach((dot, i) => {
      dot.setAttribute(
        "cx",
        (960 + Math.cos(orbit + i * Math.PI) * scan.orbitRadius).toFixed(2),
      );
      dot.setAttribute(
        "cy",
        (540 + Math.sin(orbit + i * Math.PI) * scan.orbitRadius).toFixed(2),
      );
      dot.setAttribute("r", scan.dotRadius.toFixed(2));
    });
    this.caps.forEach((cap, i) => {
      const angle = i ? scan.whiteStart : scan.outerStart + scan.outerSweep;
      const radius = i ? scan.whiteRadius : r;
      cap.setAttribute("cx", (960 + Math.cos(angle) * radius).toFixed(2));
      cap.setAttribute("cy", (540 + Math.sin(angle) * radius).toFixed(2));
      cap.setAttribute("r", (i ? scan.whiteCap : scan.blackCap).toFixed(2));
    });

    const caption = this.el(".scan-caption");
    caption.style.opacity = String(s.permissionOpacity);
    caption.style.letterSpacing = `${s.scanTracking.toFixed(2)}px`;
    caption.style.fontSize = `${s.scanFont}px`;
  }

  reset() {
    [".brand", ".powered"].forEach((key) =>
      this.el(key).removeAttribute("style"),
    );
    this.brandLines.forEach((node) => node.removeAttribute("style"));
    this.el(".powered").innerHTML = this.poweredHTML;
  }
}
