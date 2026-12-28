export type ProboPlanesComposition =
  | "mill"
  | "louvers"
  | "carousel"
  | "flow"
  | "kgrid"
  | "screw"
  | "contra"
  | "tunnel"
  | "counterflow"
  | "cascade"
  | "checker"
  | "swell"
  | "curtain"
  | "vault"
  | "terraces"
  | "astrolabe"
  | "hyperboloid"
  | "slats";

export type ProboPlanesRatio = "16:9" | "4:3" | "1:1" | "4:5" | "9:16";

export interface ProboPlanesConfig {
  composition: ProboPlanesComposition;
  shape: "rectangle" | "square" | "circle";
  radius: number;
  aspect: number;
  count: number;
  scale: number;
  spacing: number;
  twist: number;
  gradientAngle: number;
  gradientSoftness: number;
  overlapMode: "paper" | "alpha";
  opacity: number;
  ground: "cream" | "sage";
  blurMode: "global" | "plane" | "dof";
  blurIntensity: number;
  blurFocus: number;
  blurFocusWidth: number;
  grainMode: "none" | "film" | "powder";
  grainIntensity: number;
  grainSize: number;
  grainOnGround: boolean;
  camFov: number;
  camDistance: number;
  camYaw: number;
  camPitch: number;
  camRoll: number;
  camPanX: number;
  camPanY: number;
  playing: boolean;
  speed: number;
  motionAmp: number;
  ratio?: ProboPlanesRatio;
  fit?: "horizon" | "cover";
  phase?: number;
}

export interface ProboPlanesOptions {
  maxDpr?: number;
  maxFps?: number;
  halfResBlur?: boolean;
  preserveDrawingBuffer?: boolean;
  powerPreference?: WebGLPowerPreference;
  fit?: "horizon" | "cover";
  baseAspect?: number | ProboPlanesRatio;
}

export declare const DEFAULT_CONFIG: ProboPlanesConfig;
export declare const COMPOSITION_IDS: ProboPlanesComposition[];
export declare const BLUR_MODES: Array<ProboPlanesConfig["blurMode"]>;
export declare const GRAIN_MODES: Array<ProboPlanesConfig["grainMode"]>;

export declare class ProboPlanes3D {
  canvas: HTMLCanvasElement;
  config: ProboPlanesConfig;
  timeNorm: number;
  onTimeUpdate: ((tNorm: number) => void) | null;
  constructor(
    canvas: HTMLCanvasElement,
    initialConfig?: Partial<ProboPlanesConfig>,
    options?: ProboPlanesOptions,
  );
  setConfig(partial: Partial<ProboPlanesConfig>): void;
  getConfig(): ProboPlanesConfig;
  setTime(tNorm: number): void;
  setRefHeightRatio(ratio: number): void;
  resize(explicitW?: number | null, explicitH?: number | null): void;
  start(): void;
  stop(): void;
  render(refHeightRatioOverride?: number | null): void;
  destroy(): void;
}
