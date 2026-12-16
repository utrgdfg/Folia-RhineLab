export interface OfficialFanMarkAsset {
  readonly id: "original";
  readonly viewBox: string;
  readonly contour: string;
  readonly staticPaths: string;
  readonly plusPath: string;
  readonly minusPath: string;
  readonly strokeWidth: number;
  readonly symbolStrokeWidth: number;
  readonly attribution: string;
}

// No third-party emblem data in public sources or builds. Old preferences fall back to the default.
export const OFFICIAL_FAN_MARK: OfficialFanMarkAsset | null = null;
