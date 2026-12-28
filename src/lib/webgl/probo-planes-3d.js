/**
 * ProboPlanes3D - Real 3D planar gradient engine (WebGL2)
 * Paper-thin elementary primitives (rectangle, square, circle + corner radius)
 * positioned and animated in true 3D perspective space (parallel stacks, flows &
 * volumetric slices plus sculptural multi-axis 3D continuous motion) with:
 * - Analytical fwidth anti-aliasing (exact sharp baseline)
 * - Per-plane fade support (seamless horizon entry/exit in endless flows)
 * - 3 shape blur modes: Global optical Gaussian (multi-pass FBO), Per-plane 49-tap analytical
 *   Gaussian convolution, and 3D Depth-of-Field (focus plane + sharp zone)
 * - 2 light-ground tactile grain treatments: Film (Gaussian daylight grain) and Poudre
 *   (stochastic pre-sample dispersion) calibrated to Probo's light palette with zero muddy gray
 * - Exact back-to-front sorting (world Z for parallel planes, view-space Z for 3D-oriented axes)
 *   and deterministic seamless loop clock.
 */

export const PROBO_PALETTE = {
  groundCream: [1.0, 1.0, 251 / 255], // #FFFFFB
  groundSage: [246 / 255, 249 / 255, 245 / 255], // #F6F9F5
  signal: [230 / 255, 1.0, 3 / 255], // #E6FF03
  sprout: [228 / 255, 247 / 255, 199 / 255], // #E4F7C7
  leaf: [147 / 255, 201 / 255, 38 / 255], // #93C926
};

export const COMPOSITION_IDS = [
  "mill",
  "louvers",
  "carousel",
  "flow",
  "kgrid",
  "screw",
  "contra",
  "tunnel",
  "counterflow",
  "cascade",
  "checker",
  "swell",
  "curtain",
  "vault",
  "terraces",
  "astrolabe",
  "hyperboloid",
  "slats",
];

export const BLUR_MODES = ["global", "plane", "dof"];
export const GRAIN_MODES = ["none", "film", "powder"];

export const DEFAULT_CONFIG = {
  composition: "mill",
  shape: "rectangle", // 'rectangle' | 'square' | 'circle'
  radius: 0.0, // 0..0.5 normalized to min(w,h)
  aspect: 0.72, // width/height ratio for rectangles (0.15..6.0)
  count: 7, // 2..24
  scale: 1.55, // plane scale multiplier (0.25..5.0)
  spacing: 0.42, // spatial step / spread (0.04..3.0)
  twist: 14, // degrees of in-plane rz per step (-180..180)
  gradientAngle: 35, // degrees (0..360)
  gradientSoftness: 0.62, // 0.04..1.5 (higher = wider fade to ground)
  overlapMode: "paper", // 'paper' (opaque fade to ground) | 'alpha' (translucent)
  opacity: 0.96, // 0.04..1.0
  ground: "cream", // 'cream' (#FFFFFB) | 'sage' (#F6F9F5)

  // Shape Blur (validated in imagery-lab: Global, Par plan, Profondeur)
  blurMode: "global", // 'global' | 'plane' | 'dof'
  blurIntensity: 0.0, // 0..1 (0 = razor crisp)
  blurFocus: 0.14, // 0..1 (0 = closest front plane, 1 = farthest rear plane)
  blurFocusWidth: 0.14, // 0..1.0 (sharp focal zone width in DoF mode)

  // Tactile Grain (validated in imagery-lab: Aucun, Film, Poudre; static only)
  grainMode: "none", // 'none' | 'film' | 'powder'
  grainIntensity: 0.4, // 0..1
  grainSize: 1.4, // 0.6..8.0 (canonical ref-px @ 1280x720)
  grainOnGround: false, // false = pigmented zones only, true = full frame

  // Camera 3D
  camFov: 38, // degrees (10..110)
  camDistance: 4.4, // units (0.8..16.0)
  camYaw: -18, // degrees (-180..180)
  camPitch: 12, // degrees (-90..90)
  camRoll: -8, // degrees (-180..180)
  camPanX: 0.0, // -6..6
  camPanY: 0.0, // -6..6

  // Motion
  playing: true,
  speed: 1.0, // loop cycles per 10s (0.05..5.0)
  motionAmp: 0.65, // 0..5.0
};

// --- Minimal column-major 4x4 matrix math ---

function mat4Identity() {
  const m = new Float32Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m;
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4],
      b1 = b[c * 4 + 1],
      b2 = b[c * 4 + 2],
      b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1.0 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1.0;
  out[14] = 2.0 * far * near * nf;
  return out;
}

function mat4Translate(x, y, z) {
  const m = mat4Identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

function mat4RotateX(rad) {
  const m = mat4Identity();
  const c = Math.cos(rad),
    s = Math.sin(rad);
  m[5] = c;
  m[6] = s;
  m[9] = -s;
  m[10] = c;
  return m;
}

function mat4RotateY(rad) {
  const m = mat4Identity();
  const c = Math.cos(rad),
    s = Math.sin(rad);
  m[0] = c;
  m[2] = -s;
  m[8] = s;
  m[10] = c;
  return m;
}

function mat4RotateZ(rad) {
  const m = mat4Identity();
  const c = Math.cos(rad),
    s = Math.sin(rad);
  m[0] = c;
  m[1] = s;
  m[4] = -s;
  m[5] = c;
  return m;
}

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

// --- Stage 1: 3D Parallel Planes Shader (crisp 1-tap AA or 49-tap analytical plane-space Gaussian blur) ---

const PLANE_VERT_SRC = `#version 300 es
precision highp float;

in vec2 aQuadPos; // [-0.5, 0.5] x [-0.5, 0.5]

uniform mat4 uMVP;
uniform vec2 uSize;
uniform float uBlurMargin;

out vec2 vMetricPos;

void main() {
  vec2 paddedSize = uSize + vec2(2.0 * uBlurMargin);
  vMetricPos = aQuadPos * paddedSize;
  gl_Position = uMVP * vec4(vMetricPos, 0.0, 1.0);
}
`;

const PLANE_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vMetricPos;

uniform vec2 uSize;
uniform int uShape;          // 0 = rect, 1 = square, 2 = circle
uniform float uRadius;       // 0..0.5 normalized to min(w,h)
uniform vec2 uGradDir;       // unit direction vector
uniform float uSoftness;     // 0.05..1.5
uniform float uOpacity;      // 0.05..1.0
uniform float uFade;         // 0..1 per-plane entrance/exit fade
uniform int uOverlapMode;    // 0 = paper, 1 = alpha
uniform int uDepthPass;      // 0 = single pass, 1 = solid interior depth pass, 2 = AA fringe pass
uniform float uPlaneBlur;    // world-space sigma (0 = exact analytical razor edge)
uniform vec3 uGround;
uniform vec3 uSignal;
uniform vec3 uSprout;

out vec4 outColor;

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - (b - vec2(r));
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float evalShapeSDF(vec2 p) {
  float minSide = min(uSize.x, uSize.y);
  if (uShape == 2) {
    return length(p) - minSide * 0.5;
  }
  float r = clamp(uRadius, 0.0, 0.5) * minSide;
  return sdRoundedBox(p, uSize * 0.5, r);
}

vec4 evalPlaneSample(vec2 metricP, float aaWidth) {
  float d = evalShapeSDF(metricP);
  float edge = 1.0 - smoothstep(-aaWidth, aaWidth, d);
  if (edge <= 0.0005) {
    return vec4(0.0);
  }

  vec2 unitP = metricP / max(uSize, vec2(0.001));
  float projExtent = (uShape == 2)
    ? 0.5
    : 0.5 * (abs(uGradDir.x) + abs(uGradDir.y));
  float tRaw = (dot(unitP, uGradDir) / max(projExtent, 0.001)) * 0.5 + 0.5;
  float t = clamp(tRaw, 0.0, 1.0);

  float expPow = mix(1.05, 3.15, clamp(uSoftness, 0.04, 1.5));
  float strength = pow(t, expPow);

  vec3 cMid = mix(uGround, uSprout, smoothstep(0.0, 0.58, strength));
  vec3 rgb = mix(cMid, uSignal, smoothstep(0.28, 1.0, strength));

  float alpha;
  if (uOverlapMode == 0) {
    rgb = mix(uGround, rgb, uOpacity);
    alpha = edge * uFade;
  } else {
    float aExp = mix(1.35, 3.3, clamp(uSoftness, 0.04, 1.5));
    float aRamp = smoothstep(0.0, 0.88, pow(t, aExp));
    alpha = edge * aRamp * uOpacity * uFade;
    rgb = mix(uSprout, uSignal, smoothstep(0.18, 0.86, strength));
  }

  return vec4(rgb * alpha, alpha);
}

void main() {
  float dCenter = evalShapeSDF(vMetricPos);
  float aa = max(fwidth(dCenter), 1e-4);

  if (uPlaneBlur <= 0.0005) {
    float edge = 1.0 - smoothstep(-0.55 * aa, 0.55 * aa, dCenter);
    bool isFading = (uFade < 0.995);
    if (uDepthPass == 1) {
      if (isFading || edge < 0.98) discard;
    } else if (uDepthPass == 2) {
      if (edge <= 0.001) discard;
      if (!isFading && edge >= 0.98) discard;
    } else {
      if (edge <= 0.001) discard;
    }

    vec2 unitP = vMetricPos / max(uSize, vec2(0.001));
    float projExtent = (uShape == 2)
      ? 0.5
      : 0.5 * (abs(uGradDir.x) + abs(uGradDir.y));
    float tRaw = (dot(unitP, uGradDir) / max(projExtent, 0.001)) * 0.5 + 0.5;
    float t = clamp(tRaw, 0.0, 1.0);

    float expPow = mix(1.05, 3.15, clamp(uSoftness, 0.04, 1.5));
    float strength = pow(t, expPow);

    vec3 cMid = mix(uGround, uSprout, smoothstep(0.0, 0.58, strength));
    vec3 rgb = mix(cMid, uSignal, smoothstep(0.28, 1.0, strength));

    float alpha;
    if (uOverlapMode == 0) {
      rgb = mix(uGround, rgb, uOpacity);
      alpha = (uDepthPass == 1) ? 1.0 : (edge * uFade);
    } else {
      float aExp = mix(1.35, 3.3, clamp(uSoftness, 0.04, 1.5));
      float aRamp = smoothstep(0.0, 0.88, pow(t, aExp));
      alpha = edge * aRamp * uOpacity * uFade;
      rgb = mix(uSprout, uSignal, smoothstep(0.18, 0.86, strength));
    }

    if (alpha <= 0.0008) discard;
    outColor = vec4(rgb * alpha, alpha);
    return;
  }

  // Analytical 2D 7x7 Gaussian plane-space convolution (zero ringing, zero clipping)
  float stepH = uPlaneBlur * 0.72;
  float tapAA = max(0.55 * aa, stepH * 0.96);

  // Farthest tap plus its soft edge: beyond this every tap is fully out or in
  float reach = stepH * 4.2427 + tapAA;
  if (dCenter >= reach) discard;
  bool isSolid = dCenter <= -reach;
  if (uDepthPass == 1 && (uFade < 0.995 || dCenter > 0.0)) discard;
  if (uDepthPass == 2 && isSolid && uFade >= 0.995) discard;
  vec4 acc = vec4(0.0);
  float wSum = 0.0;

  // Inside the shape only the linear gradient varies, so one axis is enough
  if (isSolid) {
    vec2 axis = normalize(uGradDir / uSize);
    for (int i = -3; i <= 3; i++) {
      float f = float(i);
      float w = exp(-0.5 * f * f * (0.72 * 0.72));
      acc += evalPlaneSample(vMetricPos + axis * f * stepH, tapAA) * w;
      wSum += w;
    }
  } else for (int iy = -3; iy <= 3; iy++) {
    float fy = float(iy);
    for (int ix = -3; ix <= 3; ix++) {
      float fx = float(ix);
      float r2 = (fx * fx + fy * fy) * (0.72 * 0.72);
      float w = exp(-0.5 * r2);
      vec2 sp = vMetricPos + vec2(fx, fy) * stepH;
      acc += evalPlaneSample(sp, tapAA) * w;
      wSum += w;
    }
  }

  vec4 res = acc / max(wSum, 1e-5);
  bool isFading = (uFade < 0.995);
  if (uDepthPass == 1) {
    if (isFading || res.a < 0.992) discard;
    outColor = vec4(res.rgb / max(res.a, 0.001), 1.0);
    return;
  } else if (uDepthPass == 2) {
    if (res.a <= 0.0008) discard;
    if (!isFading && res.a >= 0.992) discard;
    outColor = res;
    return;
  }
  if (res.a <= 0.0008) discard;
  outColor = res;
}
`;

// --- Shared Fullscreen Triangle Vertex Shader (Stages 2 & 3) ---

const FULLSCREEN_VERT_SRC = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

// --- Stage 2: 13-Tap Separable Optical Gaussian Blur (Global mode) ---

const BLUR_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uDir;

out vec4 outColor;

void main() {
  const float w0 = 0.153644;
  const float w1 = 0.142661;
  const float w2 = 0.114284;
  const float w3 = 0.078986;
  const float w4 = 0.047093;
  const float w5 = 0.024221;
  const float w6 = 0.010742;
  const float wNorm = w0 + 2.0 * (w1 + w2 + w3 + w4 + w5 + w6);

  vec4 sum = texture(uTex, vUv) * w0;
  sum += (texture(uTex, clamp(vUv + uDir * 1.0, 0.0005, 0.9995)) + texture(uTex, clamp(vUv - uDir * 1.0, 0.0005, 0.9995))) * w1;
  sum += (texture(uTex, clamp(vUv + uDir * 2.0, 0.0005, 0.9995)) + texture(uTex, clamp(vUv - uDir * 2.0, 0.0005, 0.9995))) * w2;
  sum += (texture(uTex, clamp(vUv + uDir * 3.0, 0.0005, 0.9995)) + texture(uTex, clamp(vUv - uDir * 3.0, 0.0005, 0.9995))) * w3;
  sum += (texture(uTex, clamp(vUv + uDir * 4.0, 0.0005, 0.9995)) + texture(uTex, clamp(vUv - uDir * 4.0, 0.0005, 0.9995))) * w4;
  sum += (texture(uTex, clamp(vUv + uDir * 5.0, 0.0005, 0.9995)) + texture(uTex, clamp(vUv - uDir * 5.0, 0.0005, 0.9995))) * w5;
  sum += (texture(uTex, clamp(vUv + uDir * 6.0, 0.0005, 0.9995)) + texture(uTex, clamp(vUv - uDir * 6.0, 0.0005, 0.9995))) * w6;

  outColor = vec4(sum.rgb / wNorm, 1.0);
}
`;

// --- Stage 3: Light-Ground Calibrated Grain Post-Process (Film & Poudre only, static screen space) ---

const POST_FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uSceneTex;
uniform vec3 uGround;
uniform vec3 uSignal;
uniform vec3 uLeaf;

uniform int uGrainMode;        // 0 = none, 1 = film, 2 = powder
uniform float uGrainIntensity; // 0..1
uniform float uGrainSize;      // 0.6..8.0 (canonical ref-px @ 720p frame height)
uniform int uGrainOnGround;    // 0 = pigmented areas only, 1 = full frame
uniform vec2 uRefSize;         // canonical ref-px span across current render target

out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Smooth quintic-interpolated continuous value noise (zero Cartesian block grid)
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Jittered Voronoi nearest-site cell ID for irregular organic mineral flakes (zero square tiles)
vec2 voronoiSite(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float bestD = 8.0;
  vec2 bestId = n;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < bestD) {
        bestD = d;
        bestId = n + g;
      }
    }
  }
  return bestId;
}

float energyOf(vec3 c) {
  float denom = max(0.05, uGround.b - uSignal.b);
  return clamp((uGround.b - c.b) / denom, 0.0, 1.0);
}

void main() {
  vec2 refSize = max(uRefSize, vec2(1.0));
  vec2 refPx = (vUv - 0.5) * refSize;
  vec2 sampleUv = vUv;

  // Poudre: organic Voronoi-flake stochastic UV dispersion (zero square pixel blocks at any grainSize)
  if (uGrainMode == 2 && uGrainIntensity > 0.001) {
    float flakeScale = 0.72 + sqrt(max(0.0, uGrainSize - 0.6)) * 0.92;
    vec2 rotP = mat2(0.848, -0.530, 0.530, 0.848) * (refPx / flakeScale);
    vec2 siteId = voronoiSite(rotP);
    vec2 microRnd = hash22(floor(refPx * 0.9) + vec2(7.1, 19.3));
    vec2 rnd = mix(hash22(siteId * 1.17 + vec2(11.3, 29.7)), microRnd, 0.28);
    float angle = rnd.x * 6.2831853;
    float radiusPx = pow(rnd.y, 0.78) * uGrainIntensity * (14.0 + uGrainSize * 9.5);
    vec2 offsetUv = (vec2(cos(angle), sin(angle)) * radiusPx) / refSize;
    sampleUv = clamp(vUv + offsetUv, 0.0005, 0.9995);
  }

  vec3 col = texture(uSceneTex, sampleUv).rgb;

  if (uGrainMode > 0 && uGrainIntensity > 0.001) {
    float energy = energyOf(col);
    float pigmentMask = smoothstep(0.012, 0.24, energy);
    float mask = (uGrainOnGround == 1) ? mix(0.48, 1.0, pigmentMask) : pigmentMask;

    if (uGrainMode == 1) {
      // Film: continuous multi-octave rotated Gaussian analog grain (organic clumps at 0.6..8.0 px)
      float gCell = max(0.6, uGrainSize);
      vec2 pA = (refPx / gCell) + vec2(13.7, 27.1);
      vec2 pB = mat2(0.7986, -0.6018, 0.6018, 0.7986) * (refPx / max(0.65, gCell * 0.58)) + vec2(41.7, 9.2);
      float n1 = vnoise(pA);
      float n2 = vnoise(pB);
      float nFine = hash12(floor(refPx / max(0.6, min(gCell, 1.6))) * 1.37 + vec2(5.3, 19.1));
      float gauss = ((n1 * 0.62 + n2 * 0.38) - 0.5) * 2.25 + (nFine - 0.5) * 0.42;

      float amt = uGrainIntensity * mask;
      vec3 darkTint = mix(vec3(0.84, 0.87, 0.80), uLeaf, clamp(energy * 0.88, 0.0, 0.88));
      vec3 lightTint = vec3(1.0, 1.0, 0.985);
      if (gauss >= 0.0) {
        col = mix(col, lightTint, clamp(gauss * amt * 0.72, 0.0, 0.68));
      } else {
        col = mix(col, darkTint, clamp(-gauss * amt * 0.52, 0.0, 0.52));
      }
    } else if (uGrainMode == 2) {
      // Poudre finishing organic mineral micro-tooth
      float flakeScale = 0.75 + sqrt(max(0.0, uGrainSize - 0.6)) * 0.88;
      vec2 pA = mat2(0.8829, -0.4695, 0.4695, 0.8829) * (refPx / flakeScale) + vec2(15.7, 63.1);
      float n = (vnoise(pA) - 0.5) * 2.2 + (hash12(floor(refPx) + vec2(2.7, 9.4)) - 0.5) * 0.6;
      float amt = uGrainIntensity * mask * 0.36;
      vec3 tint = (n >= 0.0) ? vec3(1.0, 1.0, 0.985) : mix(vec3(0.86, 0.89, 0.83), uLeaf, energy * 0.78);
      col = mix(col, tint, clamp(abs(n) * amt, 0.0, 0.38));
    }
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error("Shader compile failed: " + info);
  }
  return s;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error("Program link failed: " + info);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function smoothstepJS(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Smooth saturation for wide 0..5.0 amplitude range: preserves 0..1 preset feel while keeping 5.0 in-frame
function dampAmp(amp, knee = 2.0) {
  if (amp <= 0) return 0;
  return knee * Math.tanh(amp / knee);
}

/**
 * Compute all 3D plane transforms for the active composition at normalized loop time t in [0, 1).
 * Every periodic or continuous motion uses exact integer cycles over t in [0, 1) so t=0 and t=1 match identically.
 */
export function buildPlanes(cfg, tNorm) {
  const n = Math.max(2, Math.min(24, Math.round(cfg.count)));
  const phase = tNorm * TAU;
  const amp = Math.max(0, cfg.motionAmp);
  const sp = cfg.spacing;
  const twistRad = cfg.twist * DEG;
  const baseScale = cfg.scale;
  const shape = cfg.shape;

  let baseW = baseScale;
  let baseH = baseScale;
  if (shape === "rectangle") {
    const ar = Math.max(0.15, Math.min(6.0, cfg.aspect));
    const areaNorm = Math.sqrt(ar);
    baseW = baseScale * areaNorm;
    baseH = baseScale / areaNorm;
  }

  const planes = [];
  const baseGradRad = cfg.gradientAngle * DEG;

  if (cfg.composition === "mill") {
    // Radial windmill / revolving architectural blades planted around the central Y axis,
    // rotating continuously 360° per loop with automatic inner-hub clearance against blade pitch.
    const w = baseW * 1.12;
    const h = baseH * 1.24;
    const bladePitch = twistRad * 0.75;
    const sinHalfSector = Math.max(0.05, Math.sin(Math.PI / Math.max(3, n)));
    const pitchClearance =
      (h * 0.54 * Math.abs(Math.sin(bladePitch))) / sinHalfSector;
    const baseHub = 0.07 + sp * 0.68;
    const ampM = dampAmp(amp, 2.2);
    const hubPulse = Math.exp(Math.sin(phase) * 0.22 * ampM);
    const rIn = Math.max(
      0.08,
      Math.max(baseHub * hubPulse, pitchClearance + 0.08),
    );
    const rMid = rIn + w * 0.5;
    for (let i = 0; i < n; i++) {
      const theta = (i / n) * TAU - phase;
      planes.push({
        tx: rMid * Math.cos(theta),
        ty: 0,
        tz: -rMid * Math.sin(theta),
        rx: bladePitch,
        ry: theta,
        rz: 0,
        w,
        h,
        gradAngle: baseGradRad,
        fade: 1.0,
      });
    }
  } else if (cfg.composition === "louvers") {
    // Architectural row of vertical blades, each spinning continuously 360° around its own Y axis
    // with a travelling phase wave across the row. Swept cylinders remain strictly disjoint (0 intersections).
    const w = baseW * 1.08;
    const h = baseH * 1.18;
    const stepX = w * (1.06 + sp * 0.52);
    const lagPerBlade = twistRad * 0.55;
    const ampL = dampAmp(amp, 2.2);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) - 0.5 : 0;
      const bladePhase = -phase + i * lagPerBlade;
      planes.push({
        tx: u * (n - 1) * stepX,
        ty: Math.sin(bladePhase) * 0.28 * ampL,
        tz: Math.cos(bladePhase) * 0.18 * ampL,
        rx: 0,
        ry: bladePhase,
        rz: 0,
        w,
        h,
        gradAngle: baseGradRad,
        fade: 1.0,
      });
    }
  } else if (cfg.composition === "carousel") {
    // Tangential architectural planes mounted around a wide 3D cylinder / zoetrope ring,
    // orbiting continuously 360° around the central Y axis with optional crown flare (twist).
    const w = baseW * 1.04;
    const h = baseH * 1.16;
    const leanRx = twistRad * 0.45;
    const tanHalfSector = Math.max(0.05, Math.tan(Math.PI / Math.max(3, n)));
    const minRadius =
      (n <= 2 ? w * 0.65 : (w * 0.56) / tanHalfSector) +
      h * 0.54 * Math.abs(Math.sin(leanRx)) +
      0.08;
    const radius = Math.max(minRadius, 0.72 + sp * 2.35);
    const ampC = dampAmp(amp, 2.2);
    for (let i = 0; i < n; i++) {
      const theta = (i / n) * TAU + phase;
      planes.push({
        tx: radius * Math.sin(theta),
        ty: Math.sin(theta) * 0.34 * ampC,
        tz: radius * Math.cos(theta),
        rx: leanRx,
        ry: theta,
        rz: 0,
        w,
        h,
        gradAngle: baseGradRad,
        fade: 1.0,
      });
    }
  } else if (cfg.composition === "flow") {
    // Endless unidirectional perspective corridor: parallel planes glide continuously forward
    // from far horizon to foreground with seamless smooth fade-in / fade-out and exact slot permutation loop.
    const slotsPerLoop = Math.max(1, Math.min(n, 3));
    const w = baseW * 1.14;
    const h = baseH * 1.2;
    const ampF = dampAmp(amp, 2.2);
    for (let i = 0; i < n; i++) {
      const pRaw = ((i + 0.5 + slotsPerLoop * tNorm) % n) / n;
      const pNorm = ((pRaw % 1) + 1) % 1;
      const u = pNorm - 0.5;
      const fadeIn = smoothstepJS(0.0, 0.16, pNorm);
      const fadeOut = 1.0 - smoothstepJS(0.84, 1.0, pNorm);
      const fade = fadeIn * fadeOut;
      const drift = Math.sin(pNorm * TAU) * 0.28 * ampF;
      const driftY = Math.cos(pNorm * TAU) * 0.18 * ampF;
      planes.push({
        tx: u * sp * 3.5 + drift,
        ty: u * sp * 0.82 + driftY,
        tz: u * (1.2 + sp * 2.65),
        rx: 0,
        ry: 0,
        rz: u * twistRad,
        w,
        h,
        gradAngle: baseGradRad,
        fade,
      });
    }
  } else if (cfg.composition === "kgrid") {
    // 2D kinetic architectural wall: each tile rotates continuously 360° around its own vertical Y axis
    // driven by a continuous diagonal travelling wave. Swept cylinders remain strictly disjoint.
    const cols = Math.max(2, Math.round(Math.sqrt(n * 1.33)));
    const rows = Math.max(1, Math.ceil(n / cols));
    const w = baseW * 0.94;
    const h = baseH * 0.94;
    const stepX = w * (1.08 + sp * 0.48);
    const stepY = h * (1.08 + sp * 0.42);
    const lagScale = twistRad * 0.55;
    const ampK = dampAmp(amp, 2.2);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (idx >= n) break;
        const uc = cols > 1 ? c / (cols - 1) - 0.5 : 0;
        const ur = rows > 1 ? r / (rows - 1) - 0.5 : 0;
        const tilePhase = -phase + (c + r * 0.85) * lagScale;
        planes.push({
          tx: uc * (cols - 1) * stepX,
          ty: -ur * (rows - 1) * stepY,
          tz: Math.sin(tilePhase) * 0.36 * ampK,
          rx: 0,
          ry: tilePhase,
          rz: 0,
          w,
          h,
          gradAngle: baseGradRad,
          fade: 1.0,
        });
        idx++;
      }
    }
  } else if (cfg.composition === "screw") {
    // Endless ascending Archimedes screw / helical turbine: blades climb continuously upward
    // while spiralling 360° around the central vertical axis with seamless bottom/top fade.
    const slotsPerLoop = Math.max(1, Math.min(n, 3));
    const w = baseW * 1.04;
    const h = baseH * 0.82;
    const dir = cfg.twist < 0 ? -1 : 1;
    const bladePitch = twistRad * 0.45;
    const sinHalfSector = Math.max(0.05, Math.sin(Math.PI / Math.max(3, n)));
    const pitchClearance =
      (h * 0.54 * Math.abs(Math.sin(bladePitch))) / sinHalfSector;
    const minRIn = Math.max(0.08, pitchClearance + 0.08);
    const baseHub = Math.max(minRIn, 0.14 + sp * 0.46);
    const totalH = 2.6 + sp * 3.4;
    const ampS = dampAmp(amp, 2.2);
    for (let i = 0; i < n; i++) {
      const pRaw = ((i + 0.5 + slotsPerLoop * tNorm) % n) / n;
      const pNorm = ((pRaw % 1) + 1) % 1;
      const u = pNorm - 0.5;
      const fade =
        smoothstepJS(0.0, 0.14, pNorm) * (1.0 - smoothstepJS(0.86, 1.0, pNorm));
      const theta = dir * pNorm * TAU;
      const rInCur = Math.max(
        minRIn,
        baseHub * Math.exp(Math.sin(pNorm * TAU) * 0.24 * ampS),
      );
      const rCur = rInCur + w * 0.5;
      planes.push({
        tx: rCur * Math.cos(theta),
        ty: u * totalH,
        tz: -rCur * Math.sin(theta),
        rx: bladePitch,
        ry: theta,
        rz: 0,
        w,
        h,
        gradAngle: baseGradRad,
        fade,
      });
    }
  } else if (cfg.composition === "contra") {
    // Counter-rotating double concentric rings: inner ring orbits clockwise while outer ring
    // orbits counter-clockwise with strict radial separation (0 intersections guaranteed).
    const nInner = Math.max(1, Math.floor(n / 2));
    const nOuter = Math.max(1, n - nInner);
    const wIn = baseW * 0.92;
    const hIn = baseH * 1.05;
    const wOut = baseW * 1.08;
    const hOut = baseH * 1.24;
    const leanRx = twistRad * 0.4;
    const leanAbs = Math.abs(Math.sin(leanRx));
    const ampR = dampAmp(amp, 2.2);

    const tanIn = Math.max(0.05, Math.tan(Math.PI / Math.max(3, nInner)));
    const minRIn =
      (nInner <= 2 ? wIn * 0.65 : (wIn * 0.56) / tanIn) +
      hIn * 0.54 * leanAbs +
      0.08;
    const rIn = Math.max(minRIn, 0.65 + sp * 1.25);

    const innerOuterBound = Math.hypot(rIn + hIn * 0.52 * leanAbs, wIn * 0.5);
    const tanOut = Math.max(0.05, Math.tan(Math.PI / Math.max(3, nOuter)));
    const minROutPoly =
      (nOuter <= 2 ? wOut * 0.65 : (wOut * 0.56) / tanOut) +
      hOut * 0.54 * leanAbs +
      0.08;
    const rOut = Math.max(
      minROutPoly,
      innerOuterBound + hOut * 0.54 * leanAbs + 0.24 + sp * 0.72,
    );

    for (let i = 0; i < nInner; i++) {
      const theta = (i / nInner) * TAU - phase;
      planes.push({
        tx: rIn * Math.sin(theta),
        ty: Math.sin(theta) * 0.26 * ampR,
        tz: rIn * Math.cos(theta),
        rx: leanRx,
        ry: theta,
        rz: 0,
        w: wIn,
        h: hIn,
        gradAngle: baseGradRad,
        fade: 1.0,
      });
    }
    for (let i = 0; i < nOuter; i++) {
      const theta = (i / nOuter) * TAU + phase;
      planes.push({
        tx: rOut * Math.sin(theta),
        ty: -Math.sin(theta) * 0.3 * ampR,
        tz: rOut * Math.cos(theta),
        rx: -leanRx,
        ry: theta,
        rz: 0,
        w: wOut,
        h: hOut,
        gradAngle: baseGradRad + Math.PI,
        fade: 1.0,
      });
    }
  } else if (cfg.composition === "tunnel") {
    // Endless concentric perspective expansion tunnel: shapes emerge small at the vanishing point,
    // advance and expand continuously toward the viewer, and dissolve smoothly at the foreground.
    const slotsPerLoop = Math.max(1, Math.min(n, 3));
    const ampT = dampAmp(amp, 2.2);
    for (let i = 0; i < n; i++) {
      const pRaw = ((i + 0.5 + slotsPerLoop * tNorm) % n) / n;
      const pNorm = ((pRaw % 1) + 1) % 1;
      const u = pNorm - 0.5;
      const fade =
        smoothstepJS(0.0, 0.14, pNorm) * (1.0 - smoothstepJS(0.84, 1.0, pNorm));
      const growth = 0.34 + Math.pow(pNorm, 1.32) * 1.12;
      planes.push({
        tx: u * sp * 0.75 + Math.sin(pNorm * TAU) * 0.32 * ampT,
        ty: -u * sp * 0.35 + Math.cos(pNorm * TAU) * 0.22 * ampT,
        tz: u * (2.6 + sp * 3.6),
        rx: 0,
        ry: 0,
        rz: u * twistRad * 1.6,
        w: baseW * growth,
        h: baseH * growth,
        gradAngle: baseGradRad,
        fade,
      });
    }
  } else if (cfg.composition === "counterflow") {
    // Linear counter-flow: two strictly Z-separated parallel banks gliding continuously
    // in opposite horizontal directions with opposing luminous edges and staggered slot phases (never blank at n=2).
    const nFront = Math.max(1, Math.ceil(n / 2));
    const nRear = Math.max(1, n - nFront);
    const slotsF = Math.max(1, Math.min(nFront, 2));
    const slotsR = Math.max(1, Math.min(nRear, 2));
    const spanX = 3.4 + sp * 4.4;
    const bankGap = 0.72 + sp * 1.05;
    const w = baseW * 1.04;
    const h = baseH * 1.12;
    const ampCF = dampAmp(amp, 2.2);
    const frontOffset = 0.5;
    const rearOffset = nRear === 1 ? 0.25 : 0.5;

    for (let i = 0; i < nFront; i++) {
      const pNorm =
        (((i + frontOffset + slotsF * tNorm) % nFront) / nFront + 1) % 1;
      const u = pNorm - 0.5;
      const fade =
        smoothstepJS(0.0, 0.16, pNorm) * (1.0 - smoothstepJS(0.84, 1.0, pNorm));
      planes.push({
        tx: u * spanX,
        ty: -0.28 - sp * 0.16 + Math.sin(pNorm * TAU) * 0.24 * ampCF,
        tz: bankGap * 0.5 + u * 0.36,
        rx: 0,
        ry: 0,
        rz: u * twistRad * 0.35,
        w,
        h,
        gradAngle: baseGradRad,
        fade,
      });
    }
    for (let i = 0; i < nRear; i++) {
      const pNorm =
        (((i + rearOffset - slotsR * tNorm) % nRear) / nRear + 1) % 1;
      const u = pNorm - 0.5;
      const fade =
        smoothstepJS(0.0, 0.16, pNorm) * (1.0 - smoothstepJS(0.84, 1.0, pNorm));
      planes.push({
        tx: u * spanX,
        ty: 0.32 + sp * 0.16 - Math.sin(pNorm * TAU) * 0.24 * ampCF,
        tz: -bankGap * 0.5 + u * 0.36,
        rx: 0,
        ry: 0,
        rz: -u * twistRad * 0.35,
        w: w * 1.06,
        h: h * 1.06,
        gradAngle: baseGradRad + Math.PI,
        fade,
      });
    }
  } else if (cfg.composition === "cascade") {
    // Endless vertical strata waterfall: wide parallel architectural bands descending continuously
    // from the upper horizon toward the foreground with smooth top/bottom dissolve.
    const slotsPerLoop = Math.max(1, Math.min(n, 3));
    const w = baseW * 1.18;
    const h = baseH * 0.74;
    const ampCa = dampAmp(amp, 2.2);
    for (let i = 0; i < n; i++) {
      const pNorm = (((i + 0.5 + slotsPerLoop * tNorm) % n) / n + 1) % 1;
      const u = pNorm - 0.5;
      const fade =
        smoothstepJS(0.0, 0.15, pNorm) * (1.0 - smoothstepJS(0.85, 1.0, pNorm));
      planes.push({
        tx: Math.sin(pNorm * TAU) * (0.22 + sp * 0.46) * (ampCa * 1.1),
        ty: -u * (2.6 + sp * 3.4),
        tz: u * (1.4 + sp * 2.2),
        rx: 0,
        ry: 0,
        rz: u * twistRad * 0.32,
        w,
        h,
        gradAngle: baseGradRad,
        fade,
      });
    }
  } else if (cfg.composition === "checker") {
    // Alternating-row sliding architectural grid: even rows glide continuously right while odd rows
    // glide continuously left in strictly separated Z bands (always >= 2 rows even at n=2..3).
    const rows =
      n <= 3 ? 2 : Math.max(2, Math.min(4, Math.round(Math.sqrt(n * 0.75))));
    const w = baseW * 0.88;
    const h = baseH * 0.88;
    const stepY = h * (1.06 + sp * 0.34);
    const baseCols = Math.floor(n / rows);
    const rem = n % rows;
    const ampCh = dampAmp(amp, 2.2);
    for (let r = 0; r < rows; r++) {
      const cCount = baseCols + (r < rem ? 1 : 0);
      if (cCount <= 0) continue;
      const dir = r % 2 === 0 ? 1 : -1;
      const slots = Math.max(1, Math.min(cCount, 2));
      const ur = rows > 1 ? r / (rows - 1) - 0.5 : 0;
      const rowSpanX = Math.max(
        cCount * w * (1.06 + sp * 0.28),
        3.4 + sp * 2.8,
      );
      const rowOffset = cCount === 1 ? (r % 2 === 0 ? 0.5 : 0.25) : 0.5;
      for (let c = 0; c < cCount; c++) {
        const pNorm =
          (((c + rowOffset + dir * slots * tNorm) % cCount) / cCount + 1) % 1;
        const uc = pNorm - 0.5;
        const fade =
          smoothstepJS(0.0, 0.16, pNorm) *
          (1.0 - smoothstepJS(0.84, 1.0, pNorm));
        planes.push({
          tx: uc * rowSpanX,
          ty: -ur * (rows - 1) * stepY + Math.sin(pNorm * TAU) * 0.2 * ampCh,
          tz: (r - (rows - 1) * 0.5) * 0.38 + uc * 0.22,
          rx: 0,
          ry: 0,
          rz: dir * twistRad * 0.25,
          w,
          h,
          gradAngle: baseGradRad,
          fade,
        });
      }
    }
  } else if (cfg.composition === "swell") {
    // Architectural ribbon of upright parallel planes surfed by a slow continuous depth swell
    // travelling left-to-right. Strictly disjoint horizontal cells guarantee 0 Z-fighting and 0 intersections.
    const w = baseW * 1.04;
    const h = baseH * 1.24;
    const stepX = w * (1.04 + sp * 0.42);
    const waveFreq = 0.85 + (cfg.twist / 60) * 1.15;
    const ampSw = dampAmp(amp, 1.55);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) - 0.5 : 0;
      const waveArg = u * TAU * waveFreq - phase;
      planes.push({
        tx: u * (n - 1) * stepX,
        ty: Math.cos(waveArg) * 0.26 * ampSw,
        tz: Math.sin(waveArg) * (0.68 + sp * 0.88) * (ampSw * 1.12),
        rx: 0,
        ry: 0,
        rz: 0,
        w,
        h,
        gradAngle: baseGradRad,
        fade: 1.0,
      });
    }
  } else if (cfg.composition === "curtain") {
    // Endless monumental diagonal curtain sweep: full-bleed planes glide continuously left-to-right
    // with gentle center-stage cadence modulation and smooth entry/exit fade.
    const slotsPerLoop = Math.max(1, Math.min(n, 2));
    const w = baseW * 1.32;
    const h = baseH * 1.38;
    const ampCu = dampAmp(amp, 2.2);
    const cadence = Math.min(0.135, 0.055 * ampCu);
    for (let i = 0; i < n; i++) {
      const pNorm = (((i + 0.5 + slotsPerLoop * tNorm) % n) / n + 1) % 1;
      const pEased = pNorm - Math.sin(pNorm * TAU) * cadence;
      const u = pEased - 0.5;
      const fade =
        smoothstepJS(0.0, 0.16, pNorm) * (1.0 - smoothstepJS(0.84, 1.0, pNorm));
      planes.push({
        tx: u * (3.6 + sp * 4.4),
        ty: u * (0.55 + sp * 0.85) + Math.sin(pNorm * TAU) * 0.24 * ampCu,
        tz: u * (1.5 + sp * 2.1),
        rx: 0,
        ry: 0,
        rz: -0.26 + u * twistRad * 0.45,
        w,
        h,
        gradAngle: baseGradRad,
        fade,
      });
    }
  } else if (cfg.composition === "vault") {
    // Ribbed architectural barrel vault: tangential panels arching overhead in XY,
    // gliding continuously across the upper hemisphere with smooth springing fade.
    const slotsPerLoop = Math.max(1, Math.min(n, 2));
    const w = baseW * 1.02;
    const h = baseH * 1.24;
    const arcHalf = Math.PI * 0.44;
    const dAlpha = (2.0 * arcHalf) / n;
    const pitchTilt = twistRad * 0.35;
    const dr = h * 0.54 * Math.abs(Math.sin(pitchTilt));
    const tanHalf = Math.max(0.04, Math.tan(dAlpha * 0.5));
    const minR = dr + (w * 0.56) / tanHalf + 0.1;
    const radius = Math.max(minR, 1.15 + sp * 2.15);
    const yShift = radius * 0.62;
    const ampVa = dampAmp(amp, 2.2);
    for (let i = 0; i < n; i++) {
      const pNorm = (((i + 0.5 + slotsPerLoop * tNorm) % n) / n + 1) % 1;
      const alpha = (pNorm - 0.5) * 2.0 * arcHalf;
      const fade =
        smoothstepJS(0.0, 0.15, pNorm) * (1.0 - smoothstepJS(0.85, 1.0, pNorm));
      planes.push({
        tx: radius * Math.sin(alpha),
        ty: radius * Math.cos(alpha) - yShift,
        tz: Math.sin(pNorm * TAU) * 0.34 * ampVa,
        rx: Math.PI * 0.5 + pitchTilt,
        ry: 0,
        rz: -alpha,
        w,
        h,
        gradAngle: baseGradRad,
        fade,
      });
    }
  } else if (cfg.composition === "terraces") {
    // Horizontal architectural slabs lying flat in XZ (rx = 90°), stepped into a terraced deck
    // and lifted by a continuous diagonal travelling elevation wave. Strictly disjoint in XZ.
    const cols = Math.max(2, Math.round(Math.sqrt(n * 1.33)));
    const rows = Math.max(1, Math.ceil(n / cols));
    const w = baseW * 0.94;
    const h = baseH * 0.94;
    const deckYaw = twistRad * 0.35;
    const absC = Math.abs(Math.cos(deckYaw));
    const absS = Math.abs(Math.sin(deckYaw));
    const extX = 0.5 * (w * absC + h * absS);
    const extZ = 0.5 * (w * absS + h * absC);
    const stepX = Math.max(2.0 * extX * 1.06 + 0.04, w * (1.06 + sp * 0.44));
    const stepZ = Math.max(2.0 * extZ * 1.06 + 0.04, h * (1.06 + sp * 0.44));
    const ampTe = dampAmp(amp, 2.0);
    let idx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (idx >= n) break;
        const uc = cols > 1 ? c / (cols - 1) - 0.5 : 0;
        const ur = rows > 1 ? r / (rows - 1) - 0.5 : 0;
        const waveArg = (c * 0.65 + r * 0.85) * 0.85 - phase;
        planes.push({
          tx: uc * (cols - 1) * stepX,
          ty:
            -ur * (rows - 1) * (0.18 + sp * 0.22) +
            Math.sin(waveArg) * (0.28 + sp * 0.24) * ampTe,
          tz: ur * (rows - 1) * stepZ,
          rx: Math.PI * 0.5,
          ry: deckYaw,
          rz: 0,
          w,
          h,
          gradAngle: baseGradRad,
          fade: 1.0,
        });
        idx++;
      }
    }
  } else if (cfg.composition === "astrolabe") {
    // Concentric multi-axis tilted gyroscope rings: 2 or 3 nested orbital shells with strictly
    // disjoint spherical radii [R - d, R + d], gimbaling and counter-orbiting in harmonic loops.
    const ringCount = n >= 9 ? 3 : 2;
    const basePerRing = Math.floor(n / ringCount);
    const rem = n % ringCount;
    const ringCounts = [];
    for (let k = 0; k < ringCount; k++) {
      ringCounts.push(basePerRing + (k < rem ? 1 : 0));
    }
    const ampAs = dampAmp(amp, 2.0);
    const baseTilts = ringCount === 3 ? [0.44, -0.58, 1.08] : [0.46, -0.56];
    const orbitDirs = [1, -1, 2];
    const scaleMults = ringCount === 3 ? [0.78, 0.92, 1.06] : [0.84, 1.04];

    let prevOuterSphere = 0.0;
    for (let k = 0; k < ringCount; k++) {
      const m = ringCounts[k];
      if (m <= 0) continue;
      const wk = baseW * scaleMults[k];
      const hk = baseH * scaleMults[k] * 1.1;
      const tanHalf = Math.max(0.05, Math.tan(Math.PI / Math.max(3, m)));
      const minRPoly = (m <= 2 ? wk * 0.65 : (wk * 0.56) / tanHalf) + 0.08;
      // Tangential panels lie strictly in spherical shell [rk, hypot(rk, wk/2, hk/2)]
      const minRShell = prevOuterSphere > 0 ? prevOuterSphere + 0.14 : 0.45;
      const rk = Math.max(
        minRPoly,
        minRShell,
        0.48 + k * 0.52 + sp * (0.72 + k * 0.55),
      );
      prevOuterSphere = Math.hypot(rk, wk * 0.5, hk * 0.5);

      const tiltSign = k % 2 === 0 ? 1 : -1;
      const tiltZ =
        baseTilts[k] +
        tiltSign * twistRad * 0.35 +
        Math.sin(phase) * 0.2 * ampAs * tiltSign;
      const cT = Math.cos(tiltZ);
      const sT = Math.sin(tiltZ);
      const gradK = k % 2 === 0 ? baseGradRad : baseGradRad + Math.PI;

      for (let i = 0; i < m; i++) {
        const theta = (i / m) * TAU + orbitDirs[k] * phase;
        const lx = rk * Math.sin(theta);
        const lz = rk * Math.cos(theta);
        planes.push({
          tx: lx * cT,
          ty: lx * sT,
          tz: lz,
          rx: 0,
          ry: theta,
          rz: tiltZ,
          w: wk,
          h: hk,
          gradAngle: gradK,
          fade: 1.0,
        });
      }
    }
  } else if (cfg.composition === "hyperboloid") {
    // Ruled architectural hyperboloid / hourglass: slanted straight generators orbiting around
    // the central Z axis with doubly-flared ends and mathematically disjoint angular slices at all Z.
    const w = baseW * 0.92;
    const h = baseH * 1.48;
    const ampHy = dampAmp(amp, 2.0);
    const baseSlant = Math.max(
      0.44,
      Math.min(1.18, 0.76 + (twistRad / Math.PI) * 0.36),
    );
    const slant = Math.max(
      0.38,
      Math.min(1.25, baseSlant + Math.sin(phase) * 0.18 * ampHy),
    );
    const tanHalf = Math.max(0.05, Math.tan(Math.PI / Math.max(3, n)));
    const minRIn = n <= 2 ? 0.14 : (w * 0.58) / tanHalf + 0.1;
    const rIn = Math.max(minRIn, 0.24 + sp * 0.92);
    const rMid = rIn + w * 0.5;
    for (let i = 0; i < n; i++) {
      const theta = (i / n) * TAU + phase;
      planes.push({
        tx: rMid * Math.cos(theta),
        ty: rMid * Math.sin(theta),
        tz: 0,
        rx: slant,
        ry: 0,
        rz: theta,
        w,
        h,
        gradAngle: baseGradRad,
        fade: 1.0,
      });
    }
  } else if (cfg.composition === "slats") {
    // Horizontal Venetian slats: vertical stack of wide horizontal blades spinning continuously 360°
    // around their own horizontal X axis with a top-to-bottom travelling phase wave.
    const w = baseW * 1.24;
    const h = baseH * 0.84;
    const stepY = h * (1.08 + sp * 0.52);
    const lagPerSlat = twistRad * 0.55;
    const ampSl = dampAmp(amp, 2.2);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) - 0.5 : 0;
      const slatPhase = -phase + i * lagPerSlat;
      planes.push({
        tx: Math.sin(slatPhase) * 0.24 * ampSl,
        ty: -u * (n - 1) * stepY,
        tz: Math.cos(slatPhase) * 0.16 * ampSl,
        rx: slatPhase,
        ry: 0,
        rz: 0,
        w,
        h,
        gradAngle: baseGradRad,
        fade: 1.0,
      });
    }
  }

  return planes;
}

/**
 * Time-invariant depth envelope for smooth, snap-free DoF normalization across continuous flow wraps & orbits.
 */
function computeStaticDepthEnvelope(
  cfg,
  view,
  camWorldZ,
  isParallelScene,
  fallbackMin,
  fallbackMax,
) {
  const n = Math.max(2, Math.min(24, Math.round(cfg.count)));
  const sp = cfg.spacing;
  const amp = Math.max(0, cfg.motionAmp);
  const comp = cfg.composition;

  if (isParallelScene) {
    let zHalf = 0;
    if (comp === "flow") zHalf = 0.5 * (1.2 + sp * 2.65);
    else if (comp === "tunnel") zHalf = 0.5 * (2.6 + sp * 3.6);
    else if (comp === "counterflow") zHalf = (0.72 + sp * 1.05) * 0.5 + 0.18;
    else if (comp === "cascade") zHalf = 0.5 * (1.4 + sp * 2.2);
    else if (comp === "checker") {
      const rows =
        n <= 3 ? 2 : Math.max(2, Math.min(4, Math.round(Math.sqrt(n * 0.75))));
      zHalf = (rows - 1) * 0.5 * 0.38 + 0.11;
    } else if (comp === "curtain") zHalf = 0.5 * (1.5 + sp * 2.1);
    else if (comp === "swell")
      zHalf = Math.max(0.05, (0.68 + sp * 0.88) * (dampAmp(amp, 1.55) * 1.12));
    else return { minDist: fallbackMin, maxDist: fallbackMax };

    const dLo = Math.abs(-zHalf - camWorldZ);
    const dHi = Math.abs(zHalf - camWorldZ);
    const minDist =
      camWorldZ >= -zHalf && camWorldZ <= zHalf ? 0.0 : Math.min(dLo, dHi);
    const maxDist = Math.max(dLo, dHi);
    return { minDist, maxDist: Math.max(minDist + 0.001, maxDist) };
  }

  // Rotary 3D scenes: project fixed static orbital/lattice envelope onto camera view-Z axis
  const baseScale = cfg.scale;
  let baseW = baseScale;
  let baseH = baseScale;
  if (cfg.shape === "rectangle") {
    const ar = Math.max(0.15, Math.min(6.0, cfg.aspect));
    const areaNorm = Math.sqrt(ar);
    baseW = baseScale * areaNorm;
    baseH = baseScale / areaNorm;
  }
  const twistRad = cfg.twist * DEG;
  const ampD = dampAmp(amp, 2.2);
  const centerDepth = -view[14];
  const vx = Math.abs(view[2]);
  const vy = Math.abs(view[6]);
  const vz = Math.abs(view[10]);
  const vHoriz = Math.hypot(view[2], view[10]);

  let halfDepth = 0;
  if (comp === "mill") {
    const w = baseW * 1.12;
    const h = baseH * 1.24;
    const bladePitch = twistRad * 0.75;
    const sinHalf = Math.max(0.05, Math.sin(Math.PI / Math.max(3, n)));
    const minRIn = Math.max(
      0.08,
      (h * 0.54 * Math.abs(Math.sin(bladePitch))) / sinHalf + 0.08,
    );
    const baseHub = 0.07 + sp * 0.68;
    const rMax = Math.max(minRIn, baseHub * Math.exp(0.22 * ampD)) + w * 0.5;
    halfDepth = vHoriz * rMax;
  } else if (comp === "louvers") {
    const w = baseW * 1.08;
    const stepX = w * (1.06 + sp * 0.52);
    halfDepth =
      vx * ((n - 1) * 0.5 * stepX) + vy * (0.28 * ampD) + vz * (0.18 * ampD);
  } else if (comp === "kgrid") {
    const cols = Math.max(2, Math.round(Math.sqrt(n * 1.33)));
    const rows = Math.max(1, Math.ceil(n / cols));
    const stepX = baseW * 0.94 * (1.08 + sp * 0.48);
    const stepY = baseH * 0.94 * (1.08 + sp * 0.42);
    halfDepth =
      vx * ((cols - 1) * 0.5 * stepX) +
      vy * ((rows - 1) * 0.5 * stepY) +
      vz * (0.36 * ampD);
  } else if (comp === "carousel") {
    const w = baseW * 1.04;
    const h = baseH * 1.16;
    const leanRx = twistRad * 0.45;
    const tanHalf = Math.max(0.05, Math.tan(Math.PI / Math.max(3, n)));
    const minR =
      (n <= 2 ? w * 0.65 : (w * 0.56) / tanHalf) +
      h * 0.54 * Math.abs(Math.sin(leanRx)) +
      0.08;
    const radius = Math.max(minR, 0.72 + sp * 2.35);
    halfDepth = vHoriz * radius + vy * (0.34 * ampD);
  } else if (comp === "screw") {
    const w = baseW * 1.04;
    const h = baseH * 0.82;
    const bladePitch = twistRad * 0.45;
    const sinHalf = Math.max(0.05, Math.sin(Math.PI / Math.max(3, n)));
    const minRIn = Math.max(
      0.08,
      (h * 0.54 * Math.abs(Math.sin(bladePitch))) / sinHalf + 0.08,
    );
    const baseHub = Math.max(minRIn, 0.14 + sp * 0.46);
    const rMax = baseHub * Math.exp(0.24 * ampD) + w * 0.5;
    const totalH = 2.6 + sp * 3.4;
    halfDepth = vHoriz * rMax + vy * (totalH * 0.5);
  } else if (comp === "contra") {
    const nInner = Math.max(1, Math.floor(n / 2));
    const nOuter = Math.max(1, n - nInner);
    const wIn = baseW * 0.92,
      hIn = baseH * 1.05;
    const wOut = baseW * 1.08,
      hOut = baseH * 1.24;
    const leanAbs = Math.abs(Math.sin(twistRad * 0.4));
    const tanIn = Math.max(0.05, Math.tan(Math.PI / Math.max(3, nInner)));
    const minRIn =
      (nInner <= 2 ? wIn * 0.65 : (wIn * 0.56) / tanIn) +
      hIn * 0.54 * leanAbs +
      0.08;
    const rIn = Math.max(minRIn, 0.65 + sp * 1.25);
    const innerOuterBound = Math.hypot(rIn + hIn * 0.52 * leanAbs, wIn * 0.5);
    const tanOut = Math.max(0.05, Math.tan(Math.PI / Math.max(3, nOuter)));
    const minROut =
      (nOuter <= 2 ? wOut * 0.65 : (wOut * 0.56) / tanOut) +
      hOut * 0.54 * leanAbs +
      0.08;
    const rOut = Math.max(
      minROut,
      innerOuterBound + hOut * 0.54 * leanAbs + 0.24 + sp * 0.72,
    );
    halfDepth = vHoriz * rOut + vy * (0.3 * ampD);
  } else if (comp === "vault") {
    const w = baseW * 1.02,
      h = baseH * 1.24;
    const dAlpha = (2.0 * Math.PI * 0.44) / n;
    const dr = h * 0.54 * Math.abs(Math.sin(twistRad * 0.35));
    const minR = dr + (w * 0.56) / Math.max(0.04, Math.tan(dAlpha * 0.5)) + 0.1;
    const radius = Math.max(minR, 1.15 + sp * 2.15);
    halfDepth = Math.hypot(view[2], view[6]) * radius + vz * (0.34 * ampD);
  } else if (comp === "terraces") {
    const cols = Math.max(2, Math.round(Math.sqrt(n * 1.33)));
    const rows = Math.max(1, Math.ceil(n / cols));
    const w = baseW * 0.94,
      h = baseH * 0.94;
    const deckYaw = twistRad * 0.35;
    const extX =
      0.5 * (w * Math.abs(Math.cos(deckYaw)) + h * Math.abs(Math.sin(deckYaw)));
    const extZ =
      0.5 * (w * Math.abs(Math.sin(deckYaw)) + h * Math.abs(Math.cos(deckYaw)));
    const stepX = Math.max(2.0 * extX * 1.06 + 0.04, w * (1.06 + sp * 0.44));
    const stepZ = Math.max(2.0 * extZ * 1.06 + 0.04, h * (1.06 + sp * 0.44));
    const maxY =
      (rows - 1) * 0.5 * (0.18 + sp * 0.22) +
      (0.28 + sp * 0.24) * dampAmp(amp, 2.0);
    halfDepth =
      vx * ((cols - 1) * 0.5 * stepX) +
      vy * maxY +
      vz * ((rows - 1) * 0.5 * stepZ);
  } else if (comp === "astrolabe") {
    const ringCount = n >= 9 ? 3 : 2;
    const basePerRing = Math.floor(n / ringCount);
    const rem = n % ringCount;
    const scaleMults = ringCount === 3 ? [0.78, 0.92, 1.06] : [0.84, 1.04];
    let prevOuter = 0;
    let rMax = 0;
    for (let k = 0; k < ringCount; k++) {
      const m = basePerRing + (k < rem ? 1 : 0);
      const wk = baseW * scaleMults[k],
        hk = baseH * scaleMults[k] * 1.1;
      const tanHalf = Math.max(0.05, Math.tan(Math.PI / Math.max(3, m)));
      const minRPoly = (m <= 2 ? wk * 0.65 : (wk * 0.56) / tanHalf) + 0.08;
      const minRShell = prevOuter > 0 ? prevOuter + 0.14 : 0.45;
      rMax = Math.max(
        minRPoly,
        minRShell,
        0.48 + k * 0.52 + sp * (0.72 + k * 0.55),
      );
      prevOuter = Math.hypot(rMax, wk * 0.5, hk * 0.5);
    }
    halfDepth = rMax;
  } else if (comp === "hyperboloid") {
    const w = baseW * 0.92;
    const tanHalf = Math.max(0.05, Math.tan(Math.PI / Math.max(3, n)));
    const minRIn = n <= 2 ? 0.14 : (w * 0.58) / tanHalf + 0.1;
    const rMid = Math.max(minRIn, 0.24 + sp * 0.92) + w * 0.5;
    halfDepth = Math.hypot(view[2], view[6]) * rMid;
  } else if (comp === "slats") {
    const h = baseH * 0.84;
    const stepY = h * (1.08 + sp * 0.52);
    halfDepth =
      vx * (0.24 * ampD) + vy * ((n - 1) * 0.5 * stepY) + vz * (0.16 * ampD);
  } else {
    return { minDist: fallbackMin, maxDist: fallbackMax };
  }

  const minDist = Math.max(0.1, centerDepth - halfDepth);
  const maxDist = centerDepth + halfDepth;
  return { minDist, maxDist: Math.max(minDist + 0.001, maxDist) };
}

const GRAIN_MODE_INDEX = {
  none: 0,
  film: 1,
  powder: 2,
};

const RATIO_ASPECTS = {
  "16:9": 16 / 9,
  "4:3": 4 / 3,
  "1:1": 1,
  "4:5": 4 / 5,
  "9:16": 9 / 16,
};

function parseBaseAspect(ratioOrAspect) {
  if (
    typeof ratioOrAspect === "number" &&
    Number.isFinite(ratioOrAspect) &&
    ratioOrAspect > 0
  ) {
    return ratioOrAspect;
  }
  if (typeof ratioOrAspect === "string" && RATIO_ASPECTS[ratioOrAspect]) {
    return RATIO_ASPECTS[ratioOrAspect];
  }
  return null;
}

export class ProboPlanes3D {
  constructor(canvas, initialConfig = {}, options = {}) {
    this.canvas = canvas;
    this.config = { ...DEFAULT_CONFIG, ...initialConfig };
    this.maxDpr = Math.max(0.5, Math.min(3, Number(options.maxDpr) || 2));
    this.halfResBlur = Boolean(options.halfResBlur);
    this.minFrameMs = options.maxFps ? 1000 / options.maxFps - 4 : 0;
    this.fit = options.fit || initialConfig.fit || "cover";
    this.baseAspect = parseBaseAspect(
      options.baseAspect ?? initialConfig.ratio,
    );
    this._destroyed = false;
    this._contextLost = false;

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: options.preserveDrawingBuffer ?? true,
      powerPreference: options.powerPreference || "high-performance",
    });
    if (!gl) {
      throw new Error("WebGL2 is required to run ProboPlanes3D.");
    }
    this.gl = gl;

    this._onContextLost = (event) => {
      event.preventDefault();
      this._contextLost = true;
      this.stop();
    };
    canvas.addEventListener("webglcontextlost", this._onContextLost, false);

    // Detect float FBO support for banding-free wide optical blur
    this.hasHalfFloatFBO = Boolean(gl.getExtension("EXT_color_buffer_float"));

    // Compile all 3 stage programs
    this.planeProg = createProgram(gl, PLANE_VERT_SRC, PLANE_FRAG_SRC);
    this.blurProg = createProgram(gl, FULLSCREEN_VERT_SRC, BLUR_FRAG_SRC);
    this.postProg = createProgram(gl, FULLSCREEN_VERT_SRC, POST_FRAG_SRC);

    this.planeLoc = {
      aQuadPos: gl.getAttribLocation(this.planeProg, "aQuadPos"),
      uMVP: gl.getUniformLocation(this.planeProg, "uMVP"),
      uSize: gl.getUniformLocation(this.planeProg, "uSize"),
      uBlurMargin: gl.getUniformLocation(this.planeProg, "uBlurMargin"),
      uShape: gl.getUniformLocation(this.planeProg, "uShape"),
      uRadius: gl.getUniformLocation(this.planeProg, "uRadius"),
      uGradDir: gl.getUniformLocation(this.planeProg, "uGradDir"),
      uSoftness: gl.getUniformLocation(this.planeProg, "uSoftness"),
      uOpacity: gl.getUniformLocation(this.planeProg, "uOpacity"),
      uFade: gl.getUniformLocation(this.planeProg, "uFade"),
      uOverlapMode: gl.getUniformLocation(this.planeProg, "uOverlapMode"),
      uDepthPass: gl.getUniformLocation(this.planeProg, "uDepthPass"),
      uPlaneBlur: gl.getUniformLocation(this.planeProg, "uPlaneBlur"),
      uGround: gl.getUniformLocation(this.planeProg, "uGround"),
      uSignal: gl.getUniformLocation(this.planeProg, "uSignal"),
      uSprout: gl.getUniformLocation(this.planeProg, "uSprout"),
    };

    this.blurLoc = {
      uTex: gl.getUniformLocation(this.blurProg, "uTex"),
      uDir: gl.getUniformLocation(this.blurProg, "uDir"),
    };

    this.postLoc = {
      uSceneTex: gl.getUniformLocation(this.postProg, "uSceneTex"),
      uGround: gl.getUniformLocation(this.postProg, "uGround"),
      uSignal: gl.getUniformLocation(this.postProg, "uSignal"),
      uLeaf: gl.getUniformLocation(this.postProg, "uLeaf"),
      uGrainMode: gl.getUniformLocation(this.postProg, "uGrainMode"),
      uGrainIntensity: gl.getUniformLocation(this.postProg, "uGrainIntensity"),
      uGrainSize: gl.getUniformLocation(this.postProg, "uGrainSize"),
      uGrainOnGround: gl.getUniformLocation(this.postProg, "uGrainOnGround"),
      uRefSize: gl.getUniformLocation(this.postProg, "uRefSize"),
    };

    // Unit quad VAO [-0.5, 0.5] dynamically padded via uBlurMargin in vertex shader
    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([
        -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
      ]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(this.planeLoc.aQuadPos);
    gl.vertexAttribPointer(this.planeLoc.aQuadPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.fsVao = gl.createVertexArray();

    this.fboWidth = 0;
    this.fboHeight = 0;
    this.blurWidth = 0;
    this.blurHeight = 0;
    this.sceneTarget = null;
    this.pingTarget = null;
    this.pongTarget = null;

    // Full-bleed stage vs centered capture viewfinder ratio (1.0 = canvas equals capture frame)
    this.refHeightRatio = 1.0;

    // Runtime clock state (parallax removed per user lock)
    const initPhase = Number(initialConfig.phase);
    this.timeNorm = Number.isFinite(initPhase)
      ? ((initPhase % 1) + 1) % 1
      : 0.0;
    this.loopSeconds = 10.0;
    this.lastFrameMs = null;
    this.rafId = null;
    this.onTimeUpdate = null;

    this.resize();
  }

  _createTarget(w, h, withDepth) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const internalFmt = this.hasHalfFloatFBO ? gl.RGBA16F : gl.RGBA8;
    const texType = this.hasHalfFloatFBO ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      internalFmt,
      w,
      h,
      0,
      gl.RGBA,
      texType,
      null,
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );

    let depthRb = null;
    if (withDepth) {
      depthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.framebufferRenderbuffer(
        gl.FRAMEBUFFER,
        gl.DEPTH_ATTACHMENT,
        gl.RENDERBUFFER,
        depthRb,
      );
    }

    let status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE && this.hasHalfFloatFBO) {
      this.hasHalfFloatFBO = false;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        w,
        h,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
      status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);

    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("Framebuffer incomplete: status " + status);
    }
    return { fbo, tex, depthRb };
  }

  _disposeTarget(t) {
    if (!t) return;
    const gl = this.gl;
    if (t.fbo) gl.deleteFramebuffer(t.fbo);
    if (t.tex) gl.deleteTexture(t.tex);
    if (t.depthRb) gl.deleteRenderbuffer(t.depthRb);
  }

  _ensureTargets(w, h) {
    const bw = this.halfResBlur ? Math.max(1, Math.round(w * 0.5)) : w;
    const bh = this.halfResBlur ? Math.max(1, Math.round(h * 0.5)) : h;
    if (
      this.fboWidth === w &&
      this.fboHeight === h &&
      this.blurWidth === bw &&
      this.blurHeight === bh &&
      this.sceneTarget
    ) {
      return;
    }
    this._disposeTarget(this.sceneTarget);
    this._disposeTarget(this.pingTarget);
    this._disposeTarget(this.pongTarget);
    this.sceneTarget = this._createTarget(w, h, true);
    this.pingTarget = this._createTarget(bw, bh, false);
    this.pongTarget = this._createTarget(bw, bh, false);
    this.fboWidth = w;
    this.fboHeight = h;
    this.blurWidth = bw;
    this.blurHeight = bh;
  }

  setRefHeightRatio(ratio) {
    const next = Math.max(0.15, Math.min(4.0, Number(ratio) || 1.0));
    if (Math.abs(next - this.refHeightRatio) > 1e-4) {
      this.refHeightRatio = next;
      if (!this.config.playing) {
        this.render();
      }
    }
  }

  setConfig(partial) {
    if (this._destroyed) return;
    Object.assign(this.config, partial);
    if (
      partial &&
      typeof partial.phase === "number" &&
      Number.isFinite(partial.phase)
    ) {
      this.timeNorm = ((partial.phase % 1) + 1) % 1;
    }
    if (partial && "ratio" in partial) {
      const parsed = parseBaseAspect(partial.ratio);
      if (parsed) this.baseAspect = parsed;
    }
    if (partial && (partial.fit === "horizon" || partial.fit === "cover")) {
      this.fit = partial.fit;
    }
    if (!this.config.playing) {
      this.render();
    }
  }

  getConfig() {
    return { ...this.config };
  }

  setTime(tNorm) {
    if (this._destroyed) return;
    this.timeNorm = ((tNorm % 1) + 1) % 1;
    this.render();
    if (this.onTimeUpdate) this.onTimeUpdate(this.timeNorm);
  }

  resize(explicitW = null, explicitH = null) {
    if (this._destroyed || this._contextLost) return;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const w =
      explicitW || Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h =
      explicitH || Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.render();
  }

  start() {
    if (this._destroyed || this._contextLost || this.rafId != null) return;
    this.lastFrameMs = performance.now();
    const tick = (now) => {
      if (this._destroyed || this._contextLost) {
        this.rafId = null;
        return;
      }
      if (now - this.lastFrameMs < this.minFrameMs) {
        this.rafId = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;

      if (this.config.playing) {
        const step = (dt * this.config.speed) / this.loopSeconds;
        this.timeNorm = (this.timeNorm + step) % 1.0;
        if (this.onTimeUpdate) this.onTimeUpdate(this.timeNorm);
        this.render();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    if (this.rafId != null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.stop();
    if (this.canvas && this._onContextLost) {
      this.canvas.removeEventListener(
        "webglcontextlost",
        this._onContextLost,
        false,
      );
    }
    const gl = this.gl;
    if (gl && !this._contextLost) {
      this._disposeTarget(this.sceneTarget);
      this._disposeTarget(this.pingTarget);
      this._disposeTarget(this.pongTarget);
      if (this.quadVao) gl.deleteVertexArray(this.quadVao);
      if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
      if (this.fsVao) gl.deleteVertexArray(this.fsVao);
      if (this.planeProg) gl.deleteProgram(this.planeProg);
      if (this.blurProg) gl.deleteProgram(this.blurProg);
      if (this.postProg) gl.deleteProgram(this.postProg);
    }
    this.sceneTarget = null;
    this.pingTarget = null;
    this.pongTarget = null;
    this.onTimeUpdate = null;
  }

  _computeCameraMatrices(w, h, refHeightRatioOverride = null) {
    const cfg = this.config;
    const aspect = Math.max(1, w) / Math.max(1, h);
    let activeRefRatio =
      refHeightRatioOverride != null
        ? refHeightRatioOverride
        : this.refHeightRatio;
    if (
      refHeightRatioOverride == null &&
      this.fit === "horizon" &&
      this.baseAspect &&
      aspect < this.baseAspect
    ) {
      activeRefRatio *= Math.max(
        0.45,
        Math.pow(aspect / this.baseAspect, 0.72),
      );
    }
    const fRef = 1.0 / Math.tan(cfg.camFov * DEG * 0.5);
    const fActive = fRef * activeRefRatio;
    const activeFovRad = 2.0 * Math.atan(1.0 / fActive);
    const proj = mat4Perspective(activeFovRad, aspect, 0.1, 100.0);
    const rot = mat4Multiply(
      mat4RotateZ(cfg.camRoll * DEG),
      mat4Multiply(
        mat4RotateX(cfg.camPitch * DEG),
        mat4RotateY(cfg.camYaw * DEG),
      ),
    );
    const view = mat4Multiply(
      mat4Translate(cfg.camPanX, cfg.camPanY, -cfg.camDistance),
      rot,
    );
    return { view, proj, rot, aspect, activeRefRatio };
  }

  getCameraMatrices() {
    const w = this.canvas.width || Math.max(1, this.canvas.clientWidth);
    const h = this.canvas.height || Math.max(1, this.canvas.clientHeight);
    return this._computeCameraMatrices(w, h, null);
  }

  render(refHeightRatioOverride = null) {
    if (this._destroyed || this._contextLost) return;
    const gl = this.gl;
    const cfg = this.config;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w <= 0 || h <= 0) return;

    const ground =
      cfg.ground === "sage"
        ? PROBO_PALETTE.groundSage
        : PROBO_PALETTE.groundCream;
    const blurAmt = Math.max(0.0, Math.min(1.0, cfg.blurIntensity ?? 0));
    const usePerPlaneBlur =
      blurAmt > 0.001 && (cfg.blurMode === "plane" || cfg.blurMode === "dof");
    const useGlobalBlur = blurAmt > 0.001 && cfg.blurMode === "global";
    const grainModeIdx = GRAIN_MODE_INDEX[cfg.grainMode] ?? 0;
    const grainAmt = Math.max(0.0, Math.min(1.0, cfg.grainIntensity ?? 0));
    const needsPost = useGlobalBlur || (grainModeIdx > 0 && grainAmt > 0.001);

    // Camera view + perspective projection anchored to reference capture height (full-bleed WYSIWYG viewfinder)
    const { view, proj, aspect, activeRefRatio } = this._computeCameraMatrices(
      w,
      h,
      refHeightRatioOverride,
    );

    const planes = buildPlanes(cfg, this.timeNorm);
    const camWorldZ = -(
      view[8] * view[12] +
      view[9] * view[13] +
      view[10] * view[14]
    );
    const isParallelScene = planes.every(
      (p) => Math.abs(p.rx) < 1e-6 && Math.abs(p.ry) < 1e-6,
    );

    const drawList = planes.map((p) => {
      const model = mat4Multiply(
        mat4Translate(p.tx, p.ty, p.tz),
        mat4Multiply(
          mat4RotateZ(p.rz),
          mat4Multiply(mat4RotateY(p.ry), mat4RotateX(p.rx)),
        ),
      );
      const mv = mat4Multiply(view, model);
      const mvp = mat4Multiply(proj, mv);
      // Parallel planes sort by exact world-Z separation; 3D-oriented axes sort by exact view-space depth
      const distZ = isParallelScene ? Math.abs(p.tz - camWorldZ) : -mv[14];
      return { p, mvp, distZ };
    });

    // Strictly back-to-front sort (index 0 = farthest rear plane, last index = closest front plane)
    drawList.sort((a, b) => b.distZ - a.distZ);

    // =========================================================================
    // STAGE 1: Render 3D Parallel Planes (directly to canvas if no post-pass needed, or to FBO)
    // =========================================================================
    if (needsPost) {
      this._ensureTargets(w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneTarget.fbo);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    gl.viewport(0, 0, w, h);
    gl.clearColor(ground[0], ground[1], ground[2], 1.0);
    gl.clearDepth(1.0);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(this.planeProg);
    gl.bindVertexArray(this.quadVao);

    const shapeId = cfg.shape === "circle" ? 2 : cfg.shape === "square" ? 1 : 0;
    const overlapId = cfg.overlapMode === "alpha" ? 1 : 0;

    gl.uniform1i(this.planeLoc.uShape, shapeId);
    gl.uniform1f(this.planeLoc.uRadius, cfg.radius);
    gl.uniform1f(this.planeLoc.uSoftness, cfg.gradientSoftness);
    gl.uniform1f(this.planeLoc.uOpacity, cfg.opacity);
    gl.uniform1i(this.planeLoc.uOverlapMode, overlapId);
    gl.uniform3fv(this.planeLoc.uGround, ground);
    gl.uniform3fv(this.planeLoc.uSignal, PROBO_PALETTE.signal);
    gl.uniform3fv(this.planeLoc.uSprout, PROBO_PALETTE.sprout);

    if (usePerPlaneBlur) {
      const curvedBlur = Math.pow(blurAmt, 1.15);
      const total = drawList.length;
      const focusPos = Math.max(0.0, Math.min(1.0, cfg.blurFocus ?? 0.14));
      const focusHalf =
        Math.max(0.0, Math.min(1.0, cfg.blurFocusWidth ?? 0.14)) * 0.5;
      const useContinuousDepth =
        !isParallelScene ||
        [
          "flow",
          "tunnel",
          "counterflow",
          "cascade",
          "checker",
          "swell",
          "curtain",
        ].includes(cfg.composition);
      const fallbackMax = total > 0 ? drawList[0].distZ : 1.0;
      const fallbackMin = total > 0 ? drawList[total - 1].distZ : 0.0;
      const env = useContinuousDepth
        ? computeStaticDepthEnvelope(
            cfg,
            view,
            camWorldZ,
            isParallelScene,
            fallbackMin,
            fallbackMax,
          )
        : { minDist: fallbackMin, maxDist: fallbackMax };
      const distSpan = Math.max(0.001, env.maxDist - env.minDist);

      const blurSpecs = drawList.map((item, i) => {
        const { p, distZ } = item;
        const sizeFactor = Math.min(
          2.2,
          Math.max(0.22, Math.min(p.w, p.h) / 1.8),
        );
        let sigma = 0.0;
        if (cfg.blurMode === "plane") {
          sigma = curvedBlur * 0.24 * sizeFactor;
        } else {
          // frontRank: 0 = closest front plane, 1 = farthest rear plane (time-invariant envelope)
          const frontRank = useContinuousDepth
            ? Math.max(0.0, Math.min(1.0, (distZ - env.minDist) / distSpan))
            : total > 1
              ? 1.0 - i / (total - 1)
              : 0.0;
          const excess = Math.max(
            0.0,
            Math.abs(frontRank - focusPos) - focusHalf,
          );
          const normDist = Math.min(
            1.0,
            excess / Math.max(0.15, 1.0 - focusHalf),
          );
          sigma = Math.pow(normDist, 1.05) * curvedBlur * 0.34 * sizeFactor;
        }
        return {
          ...item,
          sigma,
          margin: Math.max(0.08, sigma * 3.4),
        };
      });

      const drawBlurred = () => {
        for (const item of blurSpecs) {
          const { p, mvp, sigma, margin } = item;
          const fade = p.fade ?? 1.0;
          if (fade <= 0.001) continue;
          gl.uniformMatrix4fv(this.planeLoc.uMVP, false, mvp);
          gl.uniform2f(this.planeLoc.uSize, p.w, p.h);
          gl.uniform1f(this.planeLoc.uBlurMargin, margin);
          gl.uniform1f(this.planeLoc.uPlaneBlur, sigma);
          gl.uniform1f(this.planeLoc.uFade, fade);
          gl.uniform2f(
            this.planeLoc.uGradDir,
            Math.cos(p.gradAngle),
            Math.sin(p.gradAngle),
          );
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
      };

      if (overlapId === 0) {
        // 2-pass hardware depth test: opaque blurred interiors write exact Z, soft fringes blend depth-tested
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.uniform1i(this.planeLoc.uDepthPass, 1);
        drawBlurred();

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.uniform1i(this.planeLoc.uDepthPass, 2);
        drawBlurred();
        gl.depthMask(true);
      } else {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        gl.uniform1i(this.planeLoc.uDepthPass, 0);
        drawBlurred();
        gl.depthMask(true);
      }
    } else {
      const drawCrisp = () => {
        gl.uniform1f(this.planeLoc.uPlaneBlur, 0.0);
        for (const item of drawList) {
          const { p, mvp } = item;
          const fade = p.fade ?? 1.0;
          if (fade <= 0.001) continue;
          gl.uniformMatrix4fv(this.planeLoc.uMVP, false, mvp);
          gl.uniform2f(this.planeLoc.uSize, p.w, p.h);
          gl.uniform1f(this.planeLoc.uBlurMargin, 0.08);
          gl.uniform1f(this.planeLoc.uFade, fade);
          gl.uniform2f(
            this.planeLoc.uGradDir,
            Math.cos(p.gradAngle),
            Math.sin(p.gradAngle),
          );
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
      };

      if (overlapId === 0) {
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.uniform1i(this.planeLoc.uDepthPass, 1);
        drawCrisp();

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.uniform1i(this.planeLoc.uDepthPass, 2);
        drawCrisp();
        gl.depthMask(true);
      } else {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.DEPTH_TEST);
        gl.uniform1i(this.planeLoc.uDepthPass, 0);
        drawCrisp();
      }
    }

    if (!needsPost) {
      gl.bindVertexArray(null);
      return;
    }

    // =========================================================================
    // STAGE 2: Optional Multi-Pass Separable Optical Gaussian Blur (Global mode)
    // =========================================================================
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.fsVao);

    let activeTex = this.sceneTarget.tex;
    const refHeightPx = h * activeRefRatio;

    if (useGlobalBlur) {
      gl.useProgram(this.blurProg);
      gl.uniform1i(this.blurLoc.uTex, 0);
      gl.activeTexture(gl.TEXTURE0);

      const resScale = refHeightPx / 720.0;
      const baseStepPx = Math.pow(blurAmt, 1.32) * 14.0 * resScale;
      const cascadeScales = [0.35, 0.72, 1.15];

      for (const sc of cascadeScales) {
        const stepX = (baseStepPx * sc) / w;
        const stepY = (baseStepPx * sc) / h;

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.pingTarget.fbo);
        gl.viewport(0, 0, this.blurWidth, this.blurHeight);
        gl.bindTexture(gl.TEXTURE_2D, activeTex);
        gl.uniform2f(this.blurLoc.uDir, stepX, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.pongTarget.fbo);
        gl.viewport(0, 0, this.blurWidth, this.blurHeight);
        gl.bindTexture(gl.TEXTURE_2D, this.pingTarget.tex);
        gl.uniform2f(this.blurLoc.uDir, 0.0, stepY);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        activeTex = this.pongTarget.tex;
      }
    }

    // =========================================================================
    // STAGE 3: Tactile Grain Post-Process (Film / Poudre) -> Screen Canvas
    // =========================================================================
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.postProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, activeTex);
    gl.uniform1i(this.postLoc.uSceneTex, 0);

    gl.uniform3fv(this.postLoc.uGround, ground);
    gl.uniform3fv(this.postLoc.uSignal, PROBO_PALETTE.signal);
    gl.uniform3fv(this.postLoc.uLeaf, PROBO_PALETTE.leaf);

    gl.uniform1i(this.postLoc.uGrainMode, grainModeIdx);
    gl.uniform1f(this.postLoc.uGrainIntensity, grainAmt);
    gl.uniform1f(this.postLoc.uGrainSize, Math.max(0.6, cfg.grainSize ?? 1.4));
    gl.uniform1i(this.postLoc.uGrainOnGround, cfg.grainOnGround ? 1 : 0);
    const refH = 720.0 / Math.max(0.15, activeRefRatio);
    gl.uniform2f(this.postLoc.uRefSize, refH * aspect, refH);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  /**
   * Render a crisp high-resolution PNG data URL at target width x height matching the centered
   * capture frame 1:1 (refRatioOverride = refH / frameH) with identical blur & grain proportions.
   */
  captureDataURL(targetW = 2880, targetH = 1620, refRatioOverride = 1.0) {
    const prevW = this.canvas.width;
    const prevH = this.canvas.height;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    this.render(refRatioOverride);
    const url = this.canvas.toDataURL("image/png");
    this.canvas.width = prevW;
    this.canvas.height = prevH;
    this.render();
    return url;
  }
}
