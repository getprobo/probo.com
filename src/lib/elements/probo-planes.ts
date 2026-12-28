import {
  ProboPlanes3D,
  type ProboPlanesConfig,
} from "../webgl/probo-planes-3d.js";
import { isTouchDevice } from "../window.ts";

export class ProboPlanesElement extends HTMLElement {
  private engine: ProboPlanes3D | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private motionQuery: MediaQueryList | null = null;
  private isInView = true;
  private wantsPlay = true;

  connectedCallback() {
    if (this.engine) return;

    const config = this.readConfig();
    if (!config) return;

    const isStill = isTouchDevice();
    this.wantsPlay = config.playing !== false && !isStill;

    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.className =
      "block size-full opacity-0 transition-opacity duration-500";
    this.append(canvas);
    this.canvas = canvas;

    this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = this.motionQuery.matches;

    try {
      this.engine = new ProboPlanes3D(
        canvas,
        { ...config, playing: this.wantsPlay && !reduced },
        {
          maxDpr: isStill ? 1 : 1.5,
          halfResBlur: true,
          preserveDrawingBuffer: false,
          powerPreference: "default",
        },
      );
    } catch {
      canvas.remove();
      this.canvas = null;
      return;
    }

    requestAnimationFrame(() => {
      this.canvas?.classList.remove("opacity-0");
    });

    this.resizeObserver = new ResizeObserver(() => {
      this.engine?.resize();
    });
    this.resizeObserver.observe(this);

    // A still frame has no playback to sync with the viewport, and each sync redraws.
    if (!isStill && "IntersectionObserver" in window) {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            this.isInView = entry.isIntersecting;
          }
          this.syncPlayback();
        },
        { rootMargin: "200px 0px", threshold: 0.01 },
      );
      this.intersectionObserver.observe(this);
    }

    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.motionQuery.addEventListener("change", this.onMotionChange);
    this.syncPlayback();
  }

  private readConfig(): Partial<ProboPlanesConfig> | null {
    const raw =
      this.querySelector<HTMLScriptElement>('script[type="application/json"]')
        ?.textContent ?? this.dataset.config;
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Partial<ProboPlanesConfig>;
    } catch {
      return null;
    }
  }

  private onVisibilityChange = () => {
    this.syncPlayback();
  };

  private onMotionChange = () => {
    this.syncPlayback();
  };

  private syncPlayback() {
    if (!this.engine) return;
    const reduced = this.motionQuery?.matches ?? false;
    const shouldPlay =
      this.wantsPlay &&
      !reduced &&
      this.isInView &&
      document.visibilityState === "visible";

    this.engine.setConfig({ playing: shouldPlay });
    if (shouldPlay) {
      this.engine.start();
    } else {
      this.engine.stop();
    }
  }

  disconnectedCallback() {
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.motionQuery?.removeEventListener("change", this.onMotionChange);
    this.intersectionObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.engine?.destroy();
    this.canvas?.remove();
    this.intersectionObserver = null;
    this.resizeObserver = null;
    this.motionQuery = null;
    this.engine = null;
    this.canvas = null;
  }
}
