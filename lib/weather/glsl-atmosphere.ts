/**
 * Real-time WebGL1 GLSL atmospheric sky & River Thames shader for Ensemble Mode (Route B).
 * Renders:
 * - Multi-octave FBM drifting London cloud & mist volumes
 * - Tate Modern sodium-amber solar aperture behind live clouds
 * - Optical chromatic dispersion & lens halation (Sunshower Prism: Rain + Sun)
 * - 14-step volumetric light scattering through FBM cloud gaps (Golden Mist Rays: Sun + Fog)
 * - Domain-warped silver-gelatin mist strata (Silver Mist Duet: Rain + Fog)
 * - Unison sky tide & Landmark Solo atmospheric swells (Big Ben / Thames Foghorn)
 * - Live rippling River Thames reflections + per-pixel 35mm analog film grain
 *
 * Zero external dependencies; gracefully degrades if WebGL is unavailable.
 */

export interface AtmosphereShaderParams {
  width: number;
  height: number;
  time: number;
  rain: number;
  fog: number;
  sun: number;
  sunPulse: number;
  prism: number;
  rays: number;
  mistDuet: number;
  unison: number;
  bigBen: number;
  foghorn: number;
  sharedWarmth: number;
  focusX: number; // 0..1
  focusY: number; // 0..1 (from top)
  horizonFrac: number; // e.g. 0.62 from top
}

const VERT_SRC = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FRAG_SRC = `
  precision highp float;
  varying vec2 v_uv;

  uniform vec2 u_res;
  uniform float u_time;
  uniform vec3 u_weather;     // x=rain, y=fog, z=sun
  uniform float u_sunPulse;
  uniform vec4 u_phen;        // x=prism, y=rays, z=mistDuet, w=unison
  uniform vec3 u_landmark;    // x=bigBen, y=foghorn, z=sharedWarmth
  uniform vec2 u_focus;       // 0..1 from bottom-left
  uniform float u_horizon;    // from bottom (1.0 - horizonFrac)

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = rot * p * 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = v_uv;
    float aspect = u_res.x / max(1.0, u_res.y);
    float horizon = u_horizon;
    bool isRiver = uv.y < horizon;

    float rainP = u_weather.x;
    float fogP = u_weather.y;
    float sunP = u_weather.z;

    float prismP = u_phen.x;
    float raysP = u_phen.y;
    float mistDuetP = u_phen.z;
    float unisonP = u_phen.w;

    float bigBenP = u_landmark.x;
    float foghornP = u_landmark.y;
    float warmthP = u_landmark.z;

    vec2 sampleUv = uv;
    float riverDepth = 0.0;
    if (isRiver) {
      riverDepth = clamp((horizon - uv.y) / max(0.001, horizon), 0.0, 1.0);
      float flowNoise = fbm(vec2(uv.x * 7.0, u_time * 0.25 + riverDepth * 3.0));
      float ripple = sin(uv.y * 165.0 - u_time * (2.2 + rainP * 1.4) + flowNoise * 5.2);
      sampleUv.y = horizon + (horizon - uv.y) * 1.18;
      sampleUv.x += ripple * (0.003 + riverDepth * (0.012 + rainP * 0.006));
    }

    float skyGrad = smoothstep(horizon, 1.0, sampleUv.y);

    // 1. Tate Modern monochrome sodium-amber obsidian sky base
    float skyBright = 0.22 + sunP * 0.45 + fogP * 0.22 - rainP * 0.16 + warmthP * 0.08;
    vec3 lowSky = vec3(0.24, 0.145, 0.055) * (0.65 + skyBright * 1.05);
    vec3 highSky = vec3(0.032, 0.024, 0.015) * (0.75 + sunP * 0.45 + fogP * 0.55);
    vec3 col = mix(lowSky, highSky, pow(skyGrad, 0.85));

    // Slightly cooler moody overcast tint during heavy rain or silver mist duet
    vec3 overcastTint = vec3(0.075, 0.078, 0.082);
    col = mix(col, mix(col, overcastTint, 0.42), clamp(rainP * 0.45 + mistDuetP * 0.52, 0.0, 0.65));

    // 2. Organic multi-octave FBM drifting London cloud & fog deck
    float driftSpeed = 0.022 + rainP * 0.025 + fogP * 0.012;
    vec2 cloudP = vec2(sampleUv.x * aspect * 1.25 + u_time * driftSpeed, sampleUv.y * 2.05);
    float c1 = fbm(cloudP);
    float c2 = fbm(cloudP * 1.95 - vec2(u_time * 0.036, -u_time * 0.01));
    float cloudDensity = smoothstep(0.24, 0.86, c1 * 0.64 + c2 * 0.36);

    float mistFloor = smoothstep(horizon + 0.34, horizon - 0.02, sampleUv.y);
    float fogAmt = clamp(0.22 + fogP * 0.72 + rainP * 0.25, 0.0, 1.0);
    vec3 mistTint = mix(vec3(0.42, 0.30, 0.16), vec3(0.56, 0.53, 0.48), clamp(mistDuetP * 0.75 + rainP * 0.2, 0.0, 1.0));
    col += mistTint * cloudDensity * (0.22 + fogAmt * 0.30) * (1.0 - skyGrad * 0.35);
    col += mistTint * mistFloor * (0.12 + fogP * 0.28 + foghornP * 0.18);

    // 3. Tate Modern Solar Disc & Corona softly veiled behind live FBM clouds
    vec2 sunPos = vec2(0.5, horizon + 0.16 + sunP * 0.05);
    vec2 dSun = (sampleUv - sunPos) * vec2(aspect, 1.0);
    float distSun = length(dSun);

    float discRadius = 0.095 + sunP * 0.045 + u_sunPulse * 0.012 + fogP * 0.025;
    float sunDisc = smoothstep(discRadius * (1.42 + fogP * 0.5), discRadius * 0.35, distSun);
    float sunCorona = exp(-distSun * (2.6 - sunP * 0.65));
    float cloudVeil = mix(1.0, 0.55 + 0.45 * (1.0 - cloudDensity), clamp(fogP * 0.65 + rainP * 0.5, 0.0, 0.85));

    vec3 sodiumCore = vec3(1.0, 0.88, 0.64);
    vec3 sodiumGlow = vec3(1.0, 0.68, 0.26);
    // Gently soften central sun glare during co-created wonders so optical phenomena shine cleanly
    float wonderDim = mix(1.0, 0.68, clamp(prismP * 0.85 + raysP * 0.45 + mistDuetP * 0.8, 0.0, 0.85));
    float sunStrength = (0.42 + sunP * 0.68 + u_sunPulse * 0.22) * cloudVeil * wonderDim;
    col += sodiumGlow * sunCorona * sunStrength * 0.56;
    col += sodiumCore * sunDisc * (0.44 + sunP * 0.38) * cloudVeil * wonderDim;

    // 4A. SUNSHOWER PRISM (Rain + Sun): Luminous painterly chromatic dispersion & lens halation through wet FBM mist
    if (prismP > 0.005) {
      vec2 focusCenter = vec2(mix(0.5, u_focus.x, 0.35), horizon - 0.14);
      vec2 pOff = vec2(0.032, 0.012) * (0.9 + prismP * 0.5);
      float mR = fbm(cloudP + pOff);
      float mG = fbm(cloudP);
      float mB = fbm(cloudP - pOff * 1.3);

      float arcR = length((sampleUv - focusCenter) * vec2(aspect * 0.66, 1.02));
      float haloBand = exp(-pow((arcR - 0.62) * 4.4, 2.0)) * smoothstep(horizon - 0.02, horizon + 0.12, sampleUv.y);
      float innerCaustic = exp(-pow((arcR - 0.57) * 11.0, 2.0)) * smoothstep(horizon, horizon + 0.14, sampleUv.y);

      // Subtle atmospheric twilight-rose & mist-teal tint across the cloud deck
      vec3 dispersed = vec3(
        smoothstep(0.24, 0.76, mR) * 1.15,
        smoothstep(0.26, 0.76, mG) * 0.90,
        smoothstep(0.22, 0.74, mB) * 0.98
      );
      float arcPhase = clamp((arcR - 0.46) / 0.34, 0.0, 1.0);
      vec3 warmEdge = vec3(1.0, 0.64, 0.44);
      vec3 goldMid = vec3(0.98, 0.88, 0.62);
      vec3 coolEdge = vec3(0.46, 0.78, 0.88);
      vec3 spectrum = arcPhase < 0.5
        ? mix(coolEdge, goldMid, arcPhase * 2.0)
        : mix(goldMid, warmEdge, (arcPhase - 0.5) * 2.0);
      vec3 prismCol = mix(dispersed, spectrum, 0.68);

      col += prismCol * haloBand * (0.55 + cloudDensity * 0.95) * prismP * 0.92;
      col += vec3(1.0, 0.90, 0.74) * innerCaustic * prismP * 0.36;
      col += mix(vec3(0.92, 0.64, 0.48), vec3(0.48, 0.72, 0.84), sampleUv.x) * cloudDensity * prismP * 0.16;
    }

    // 4B. GOLDEN MIST RAYS (Sun + Fog): Dramatic 14-step volumetric scattering through moving FBM cloud gaps
    if (raysP > 0.005) {
      vec2 rayOrigin = vec2(mix(0.5, u_focus.x, 0.4), max(horizon + 0.32, u_focus.y + 0.12));
      vec2 dOrigin = (sampleUv - rayOrigin) * vec2(aspect, 1.0);
      float distOrigin = length(dOrigin);
      float scatter = 0.0;
      vec2 rayPos = sampleUv;
      vec2 stepVec = (rayOrigin - sampleUv) / 14.0;
      float decay = 1.0;

      for (int i = 0; i < 14; i++) {
        rayPos += stepVec;
        float occ = fbm(vec2(rayPos.x * aspect * 2.35 + u_time * 0.028, rayPos.y * 2.65));
        float gap = smoothstep(0.52, 0.24, occ);
        scatter += gap * decay * 0.105;
        decay *= 0.915;
      }

      float cone = smoothstep(1.35, 0.04, distOrigin) * smoothstep(horizon - 0.10, horizon + 0.38, sampleUv.y);
      vec3 rayColor = mix(vec3(1.0, 0.72, 0.30), vec3(1.0, 0.92, 0.68), clamp(scatter, 0.0, 1.0));
      col *= mix(1.0, 0.84, raysP * skyGrad); // gently deepen upper sky so volumetric beams pop!
      col += rayColor * scatter * cone * raysP * 1.95;
    }

    // 4C. SILVER MIST DUET (Rain + Fog): Domain-warped monochrome silver-gelatin flowing mist strata
    if (mistDuetP > 0.005) {
      vec2 flowP = vec2(sampleUv.x * aspect * 1.45 - u_time * 0.052, sampleUv.y * 4.2);
      float warp = fbm(flowP * 0.78 + vec2(0.0, u_time * 0.02));
      float strata = fbm(flowP + vec2(warp * 1.2, warp * 0.35));
      float silverBand = smoothstep(0.28, 0.76, strata);
      vec3 silver = vec3(0.86, 0.89, 0.92);
      col = mix(col, vec3(dot(col, vec3(0.32, 0.52, 0.16))) * vec3(0.95, 0.98, 1.04), mistDuetP * 0.55);
      col += silver * silverBand * mistDuetP * 0.44 * (1.0 - skyGrad * 0.28);
    }

    // 4D. UNISON BLOOM (Same voice): Calm luminous tide expanding through clouds
    if (unisonP > 0.005) {
      vec2 dFocus = (sampleUv - u_focus) * vec2(aspect, 1.0);
      float df = length(dFocus);
      float swell = exp(-df * 2.2) * (0.55 + cloudDensity * 0.55);
      col += vec3(1.0, 0.82, 0.50) * swell * unisonP * 0.44;
    }

    // 5. RARE LONDON LANDMARK SOLOS (Big Ben Chime / Thames Foghorn) — organic atmospheric swells
    if (bigBenP > 0.005) {
      vec2 towerPos = vec2(0.145, horizon + 0.19);
      float dTower = length((sampleUv - towerPos) * vec2(aspect, 1.0));
      float bellSwell = exp(-dTower * 2.2) * (0.65 + cloudDensity * 0.45);
      float diffusedWave = pow(0.5 + 0.5 * sin(dTower * 16.0 - u_time * 2.4), 5.0) * exp(-dTower * 3.4);
      col += vec3(1.0, 0.78, 0.40) * bellSwell * bigBenP * 0.56;
      col += vec3(1.0, 0.88, 0.62) * diffusedWave * bigBenP * 0.22;
    }

    if (foghornP > 0.005) {
      float lowWave = exp(-pow((sampleUv.y - (horizon + 0.05)) * 7.5, 2.0));
      float horizFlow = 0.65 + 0.35 * fbm(vec2(sampleUv.x * 3.5 - u_time * 0.14, sampleUv.y * 5.0));
      col += vec3(0.92, 0.86, 0.74) * lowWave * horizFlow * foghornP * 0.42;
    }

    // Collective warmth lingering along the Embankment
    if (warmthP > 0.005) {
      float emb = exp(-pow((sampleUv.y - horizon) * 6.5, 2.0)) * exp(-pow((sampleUv.x - 0.5) * 1.4, 2.0));
      col += vec3(1.0, 0.76, 0.38) * emb * warmthP * 0.18;
    }

    // 6. River Thames shading & long-exposure water shimmer
    if (isRiver) {
      col *= mix(0.76, 0.20, riverDepth);
      float shimmer = pow(max(0.0, sin(uv.x * 24.0 + u_time * 1.45) * sin(uv.y * 195.0 - u_time * 2.9)), 4.0);
      float centerBeam = exp(-pow((uv.x - 0.5) * (3.6 - sunP * 1.4 - raysP * 0.8), 2.0));
      vec3 waterGlow = mix(vec3(1.0, 0.78, 0.42), vec3(0.88, 0.88, 0.86), mistDuetP * 0.65);
      col += waterGlow * shimmer * (0.14 + centerBeam * 0.28 + raysP * 0.18) * (1.0 - riverDepth * 0.85);
    }

    // 7. Real-time 35mm analog film grain (prevents flat digital banding)
    float grain = (hash(gl_FragCoord.xy + fract(u_time * 19.7)) - 0.5) * 0.048;
    col += grain;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

export class GlslAtmosphereRenderer {
  public readonly canvas: HTMLCanvasElement;
  public readonly ready: boolean;

  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  constructor() {
    this.canvas = document.createElement("canvas");
    const gl = this.canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "low-power",
    });

    if (!gl) {
      this.ready = false;
      return;
    }

    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      this.ready = false;
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      this.ready = false;
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      this.ready = false;
      return;
    }

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const posLoc = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    this.gl = gl;
    this.program = program;
    this.uniforms = {
      u_res: gl.getUniformLocation(program, "u_res"),
      u_time: gl.getUniformLocation(program, "u_time"),
      u_weather: gl.getUniformLocation(program, "u_weather"),
      u_sunPulse: gl.getUniformLocation(program, "u_sunPulse"),
      u_phen: gl.getUniformLocation(program, "u_phen"),
      u_landmark: gl.getUniformLocation(program, "u_landmark"),
      u_focus: gl.getUniformLocation(program, "u_focus"),
      u_horizon: gl.getUniformLocation(program, "u_horizon"),
    };
    this.ready = true;
  }

  public render(params: AtmosphereShaderParams): HTMLCanvasElement | null {
    if (!this.ready || !this.gl || !this.program) return null;
    const gl = this.gl;

    // Render atmospheric shader at smooth ~0.68x resolution (max 960px wide) for silky 60fps everywhere
    const scale = Math.min(0.68, 960 / Math.max(1, params.width));
    const rw = Math.max(240, Math.round(params.width * scale));
    const rh = Math.max(160, Math.round(params.height * scale));
    if (this.canvas.width !== rw || this.canvas.height !== rh) {
      this.canvas.width = rw;
      this.canvas.height = rh;
      gl.viewport(0, 0, rw, rh);
    }

    gl.useProgram(this.program);
    gl.uniform2f(this.uniforms.u_res, rw, rh);
    gl.uniform1f(this.uniforms.u_time, params.time);
    gl.uniform3f(this.uniforms.u_weather, params.rain, params.fog, params.sun);
    gl.uniform1f(this.uniforms.u_sunPulse, params.sunPulse);
    gl.uniform4f(
      this.uniforms.u_phen,
      params.prism,
      params.rays,
      params.mistDuet,
      params.unison,
    );
    gl.uniform3f(
      this.uniforms.u_landmark,
      params.bigBen,
      params.foghorn,
      params.sharedWarmth,
    );
    gl.uniform2f(
      this.uniforms.u_focus,
      params.focusX,
      Math.max(0.05, Math.min(0.95, 1.0 - params.focusY)),
    );
    gl.uniform1f(this.uniforms.u_horizon, 1.0 - params.horizonFrac);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return this.canvas;
  }

  public dispose(): void {
    if (this.gl && this.program) {
      this.gl.deleteProgram(this.program);
    }
    this.gl = null;
    this.program = null;
  }
}
