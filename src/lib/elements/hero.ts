import { randomInt } from "../number.ts";
import { distanceSquared, normalVec, type Position } from "../2d.ts";

const FRAME_INTERVAL = 1000 / 15;
// The picture is all blur: draw it small and let the browser upscale it. A CSS
// blur on a full-size canvas is far too expensive to re-run on iOS.
const SCALE = 1 / 8;
const BLUR = 60;
const GROUND = "#F8FAF4";

type Size = { width: number; height: number };

/** Fills only the blurred shadow of a path; the path itself stays off canvas. */
function fillBlurred(
  ctx: CanvasRenderingContext2D,
  color: string,
  addPath: (offsetX: number) => void,
) {
  const offset = ctx.canvas.width * 4;
  ctx.save();
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  // Shadows ignore the transform. Their standard deviation is half shadowBlur.
  ctx.shadowBlur = BLUR * 2 * SCALE;
  ctx.shadowOffsetX = offset;
  ctx.beginPath();
  addPath(-offset / SCALE);
  ctx.fill();
  ctx.restore();
}

export class AnimatedHero extends HTMLElement {
  // @ts-expect-error It is initialized
  private canvas: HTMLCanvasElement;
  // @ts-expect-error It is initialized
  private shapes: Shape[];
  private isInView: boolean = false;
  private rafId: number | null = null;
  private observer: IntersectionObserver | null = null;
  private lastFrameAt = 0;
  private size: Size = { width: 0, height: 0 };

  connectedCallback() {
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("class", "absolute inset-0 -z-1 size-full");
    this.append(this.canvas);

    this.syncSize();
    this.shapes = [];
    for (let i = 0; i < 2; i++) {
      this.shapes.push(new Shape(this.size));
    }
    this.canvas.animate(
      [
        {
          opacity: 0,
        },
        {
          opacity: 1,
        },
      ],
      { duration: 1000 },
    );
    window.addEventListener("resize", this.resize);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        this.isInView = entry.isIntersecting;
        this.syncAnimation();
      });
    });
    this.observer.observe(this);
  }

  private onVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      for (const shape of this.shapes) {
        shape.resetTiming();
      }
    }
    this.syncAnimation();
  };

  private syncAnimation() {
    const shouldRun = this.isInView && document.visibilityState === "visible";

    if (shouldRun) {
      this.startLoop();
    } else {
      this.stopLoop();
    }
  }

  private startLoop() {
    if (this.rafId !== null) {
      return;
    }

    const tick = (now: number) => {
      this.rafId = null;
      if (!this.isInView || document.visibilityState !== "visible") {
        return;
      }
      if (now - this.lastFrameAt >= FRAME_INTERVAL) {
        this.lastFrameAt = now;
        this.drawFrame();
      }
      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private drawFrame() {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const { width, height } = this.size;
    fillBlurred(ctx, GROUND, (x) => ctx.rect(x, 0, width, height));
    ctx.globalCompositeOperation = "source-atop";
    for (const shape of this.shapes) {
      shape.draw(ctx);
    }
    ctx.globalCompositeOperation = "source-over";
  }

  disconnectedCallback() {
    window.removeEventListener("resize", this.resize);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.stopLoop();
    this.observer?.unobserve(this);
    this.observer = null;
  }

  /** Returns false when the size did not change. */
  private syncSize() {
    const { width, height } = this.getBoundingClientRect();
    if (this.size.width === width && this.size.height === height) {
      return false;
    }
    this.size.width = width;
    this.size.height = height;
    this.canvas.width = Math.round(width * SCALE);
    this.canvas.height = Math.round(height * SCALE);
    return true;
  }

  private resize = () => {
    // iOS fires resize whenever the URL bar collapses during scroll.
    if (!this.syncSize()) {
      return;
    }
    for (const shape of this.shapes) {
      shape.updateSize();
    }
  };
}

class Shape {
  private color = "#F3FFDF";
  private width = 360;
  private height = 170;
  private position: Position;
  // @ts-expect-error it is initialized
  private target: Position;
  private lastDrawnAt = 0;
  private speed = 0.1;

  constructor(private bounds: Size) {
    this.updateSize();
    this.position = {
      x: randomInt(0, bounds.width),
      y: randomInt(0, bounds.height),
    };

    this.generateTarget();
  }

  updateSize() {
    this.width = Math.max((360 / 1920) * this.bounds.width, 200);
    this.height = (170 / 1080) * this.bounds.height;
  }

  public resetTiming() {
    this.lastDrawnAt = 0;
  }

  public updatePosition() {
    if (this.lastDrawnAt === 0) {
      return;
    }
    const n = normalVec(this.position, this.target);
    // Capped so shapes do not leap away after a pause off screen.
    const time = Math.min(Date.now() - this.lastDrawnAt, 200);
    this.position = {
      x: this.position.x + n.x * time * this.speed,
      y: this.position.y + n.y * time * this.speed,
    };
    if (distanceSquared(this.position, this.target) < 10) {
      this.generateTarget();
    }
  }

  public draw(ctx: CanvasRenderingContext2D) {
    this.updatePosition();
    const { x, y } = this.position;
    fillBlurred(ctx, this.color, (offsetX) =>
      ctx.ellipse(x + offsetX, y, this.width, this.height, 0, 0, 2 * Math.PI),
    );
    this.lastDrawnAt = Date.now();
  }

  private generateTarget() {
    this.target = {
      x: randomInt(0, this.bounds.width),
      y: randomInt(0, this.bounds.height),
    };
  }
}
