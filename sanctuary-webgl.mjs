/** Full-bleed 60fps WebGL2 ambient sanctuary table shader for Mythseal Path A+.
 * Renders layered dark-jade stone grain, drifting FBM mountain ink-mist, breathing warm
 * ferry-lantern light, drifting embers, and dynamic Fury/low-HP mood tension.
 * Falls back gracefully to a painted Canvas2D atmosphere if WebGL2 is unavailable,
 * and pauses animation cleanly under `prefers-reduced-motion`. */

const VERTEX_SRC = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAGMENT_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;
uniform float uFury;
uniform float uDanger;
uniform float uFlash;
uniform float uAura;
uniform vec3 uTint;
uniform sampler2D uMaterialTex;
uniform float uMaterialMix;
uniform vec2 uMaterialTile;
uniform vec3 uBaseColor;
uniform vec3 uMidColor;
uniform vec3 uGoldColor;
uniform vec3 uMistColor;
uniform vec3 uLanternColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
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
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    value += amp * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Subtle parallax shift so the lacquer-and-jade stone table feels physically anchored.
  vec2 par = (uPointer - 0.5) * 0.035;
  vec2 sp = p + par;

  // Base stone/lacquer table tinted dynamically by the equipped cultural Playmat palette.
  float grain = noise(sp * 95.0) * 0.032 + noise(sp * 24.0) * 0.038;
  float centerPool = smoothstep(0.95, 0.08, length(sp * vec2(0.78, 1.08)));
  vec3 col = mix(uBaseColor, uMidColor, centerPool * 0.88) + grain * (uMidColor * 2.2 + vec3(0.22, 0.22, 0.20));

  // Procedural East Asian cultural Playmat texture inlaid beneath lantern light & ink mist.
  if (uMaterialMix > 0.001) {
    vec2 muv = fract(sp * uMaterialTile + 0.5);
    vec3 matCol = texture(uMaterialTex, muv).rgb;
    col = mix(col, col * 0.30 + matCol * 0.86, uMaterialMix * (0.64 + 0.36 * centerPool));
  }

  // Subtle carved concentric duel stone ring in the table center.
  float ringDist = length(sp * vec2(0.92, 1.0));
  float outerRing = exp(-pow((ringDist - 0.34) * 58.0, 2.0)) * 0.16;
  float innerRing = exp(-pow((ringDist - 0.19) * 65.0, 2.0)) * 0.11;
  vec3 goldEngrave = mix(uGoldColor, vec3(0.96, 0.45, 0.24), uFury);
  goldEngrave = mix(goldEngrave, uTint, uAura * 0.72);
  col += goldEngrave * (outerRing + innerRing) * (1.0 + uAura * 1.4);

  // Rarity / ritual sanctuary aura radiating smoothly from the stone center.
  if (uAura > 0.001) {
    float pulse = 0.86 + 0.14 * sin(uTime * 2.6);
    float halo = exp(-ringDist * 2.35) * uAura * pulse;
    col += uTint * halo * 0.42;
  }

  // Layered drifting Mist Gate (霧隱渡口) ink clouds.
  float t = uTime * 0.085;
  float mistA = fbm(sp * 2.4 + vec2(t, -t * 0.35));
  float mistB = fbm(sp * 4.2 + vec2(-t * 0.7, t * 0.45) + mistA * 0.8);
  float mistMask = smoothstep(0.28, 0.82, mistB) * (0.45 + 0.55 * (1.0 - centerPool * 0.5));
  vec3 mistTint = mix(uMistColor, vec3(0.32, 0.16, 0.12), uFury * 0.65);
  col = mix(col, col + mistTint * 0.36, mistMask);

  // Breathing warm ferry-lantern light from upper-right ridge.
  vec2 lanternPos = vec2(0.46 * aspect, 0.36) - par * 1.4;
  float breath = 0.90 + 0.10 * sin(uTime * 1.35) + 0.04 * sin(uTime * 3.1);
  float lanternGlow = exp(-length(p - lanternPos) * 2.05) * breath;
  vec3 lanternCol = mix(uLanternColor, vec3(1.0, 0.38, 0.16), uFury * 0.7);
  col += lanternCol * lanternGlow * (0.28 + 0.20 * uFury);

  // Subtle Fury ember glow rising from the lower offering stone.
  if (uFury > 0.001) {
    vec2 offeringPos = vec2(0.0, -0.34);
    float furyHalo = exp(-length((p - offeringPos) * vec2(0.85, 1.5)) * 2.6);
    col += vec3(0.95, 0.34, 0.14) * furyHalo * uFury * (0.26 + 0.08 * sin(uTime * 5.2));
  }

  // Drifting warm fireflies / lantern embers.
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float seed = hash(vec2(fi * 13.7, 7.1));
    float ex = sin(uTime * (0.18 + seed * 0.14) + fi * 2.1) * 0.48 * aspect;
    float ey = fract(seed + uTime * (0.032 + 0.018 * seed)) - 0.5;
    float d = length(p - vec2(ex, ey));
    float ember = smoothstep(0.016, 0.0, d) * (0.35 + 0.65 * sin(uTime * 2.4 + fi * 4.0) * 0.5 + 0.5);
    col += mix(vec3(0.96, 0.78, 0.44), vec3(1.0, 0.48, 0.22), uFury) * ember * 0.45;
  }

  // Low-life crimson edge pulse (危).
  float edge = smoothstep(0.32, 0.98, length(p * vec2(0.86, 1.05)));
  if (uDanger > 0.001) {
    float pulse = 0.55 + 0.45 * sin(uTime * 3.4);
    col = mix(col, col + vec3(0.42, 0.06, 0.05), edge * uDanger * pulse * 0.55);
  }

  // Clash impact flash.
  col += vec3(0.95, 0.85, 0.62) * uFlash * 0.28;

  // Quiet dark vignette framing the tabletop.
  col *= mix(1.04, 0.52, edge);

  fragColor = vec4(col, 1.0);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`WebGL shader error: ${log}`);
  }
  return shader;
}

export function createSanctuaryBackdrop(canvas, { reducedMotion = () => false } = {}) {
  const state = {
    pointerX: 0.5,
    pointerY: 0.5,
    targetPointerX: 0.5,
    targetPointerY: 0.5,
    fury: 0,
    targetFury: 0,
    danger: 0,
    targetDanger: 0,
    aura: 0,
    targetAura: 0,
    tint: [0.90, 0.72, 0.36],
    targetTint: [0.90, 0.72, 0.36],
    baseColor: [0.032, 0.072, 0.062],
    targetBaseColor: [0.032, 0.072, 0.062],
    midColor: [0.068, 0.132, 0.112],
    targetMidColor: [0.068, 0.132, 0.112],
    goldColor: [0.78, 0.64, 0.36],
    targetGoldColor: [0.78, 0.64, 0.36],
    mistColor: [0.16, 0.28, 0.25],
    targetMistColor: [0.16, 0.28, 0.25],
    lanternColor: [0.92, 0.62, 0.28],
    targetLanternColor: [0.92, 0.62, 0.28],
    materialMix: 0,
    targetMaterialMix: 0,
    materialTile: [1.6, 1.6],
    flash: 0,
    time: 0,
    mode: 'none',
  };

  let gl = null;
  let program = null;
  let uniforms = null;
  let materialTex = null;
  let ctx2d = null;
  let playmatPattern = null;

  try {
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SRC);
      program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program));
      }
      gl.useProgram(program);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(program, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      uniforms = {
        res: gl.getUniformLocation(program, 'uRes'),
        time: gl.getUniformLocation(program, 'uTime'),
        pointer: gl.getUniformLocation(program, 'uPointer'),
        fury: gl.getUniformLocation(program, 'uFury'),
        danger: gl.getUniformLocation(program, 'uDanger'),
        flash: gl.getUniformLocation(program, 'uFlash'),
        aura: gl.getUniformLocation(program, 'uAura'),
        tint: gl.getUniformLocation(program, 'uTint'),
        materialTex: gl.getUniformLocation(program, 'uMaterialTex'),
        materialMix: gl.getUniformLocation(program, 'uMaterialMix'),
        materialTile: gl.getUniformLocation(program, 'uMaterialTile'),
        baseColor: gl.getUniformLocation(program, 'uBaseColor'),
        midColor: gl.getUniformLocation(program, 'uMidColor'),
        goldColor: gl.getUniformLocation(program, 'uGoldColor'),
        mistColor: gl.getUniformLocation(program, 'uMistColor'),
        lanternColor: gl.getUniformLocation(program, 'uLanternColor'),
      };
      materialTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, materialTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([16, 36, 30, 255]));
      gl.uniform1i(uniforms.materialTex, 0);
      state.mode = 'webgl2';
    }
  } catch {
    gl = null;
  }

  if (!gl) {
    ctx2d = canvas.getContext('2d');
    state.mode = ctx2d ? 'canvas2d' : 'none';
  }

  let width = 1280;
  let height = 800;

  function resize(w, h, dpr = 1) {
    width = Math.max(1, Math.floor(w));
    height = Math.max(1, Math.floor(h));
    // Cap backdrop pixel density at 1.5x for smooth 60fps on Retina & Steam Deck.
    const scale = Math.min(dpr, 1.5);
    canvas.width = Math.max(1, Math.floor(width * scale));
    canvas.height = Math.max(1, Math.floor(height * scale));
    if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function render(dt) {
    const calm = reducedMotion();
    if (!calm) state.time += Math.min(dt, 0.05);
    const lerp = calm ? 1 : 1 - Math.exp(-dt * 6);
    state.pointerX += (state.targetPointerX - state.pointerX) * lerp;
    state.pointerY += (state.targetPointerY - state.pointerY) * lerp;
    state.fury += (state.targetFury - state.fury) * lerp;
    state.danger += (state.targetDanger - state.danger) * lerp;
    state.aura += (state.targetAura - state.aura) * lerp;
    state.materialMix += (state.targetMaterialMix - state.materialMix) * lerp;
    for (let i = 0; i < 3; i += 1) {
      state.tint[i] += (state.targetTint[i] - state.tint[i]) * lerp;
      state.baseColor[i] += (state.targetBaseColor[i] - state.baseColor[i]) * lerp;
      state.midColor[i] += (state.targetMidColor[i] - state.midColor[i]) * lerp;
      state.goldColor[i] += (state.targetGoldColor[i] - state.goldColor[i]) * lerp;
      state.mistColor[i] += (state.targetMistColor[i] - state.mistColor[i]) * lerp;
      state.lanternColor[i] += (state.targetLanternColor[i] - state.lanternColor[i]) * lerp;
    }
    state.flash = calm ? 0 : Math.max(0, state.flash - dt * 2.8);

    if (gl && uniforms) {
      gl.uniform2f(uniforms.res, canvas.width, canvas.height);
      gl.uniform1f(uniforms.time, state.time);
      gl.uniform2f(uniforms.pointer, state.pointerX, 1 - state.pointerY);
      gl.uniform1f(uniforms.fury, state.fury);
      gl.uniform1f(uniforms.danger, state.danger);
      gl.uniform1f(uniforms.flash, state.flash);
      gl.uniform1f(uniforms.aura, state.aura);
      gl.uniform3f(uniforms.tint, state.tint[0], state.tint[1], state.tint[2]);
      gl.uniform1f(uniforms.materialMix, state.materialMix);
      gl.uniform2f(uniforms.materialTile, state.materialTile[0], state.materialTile[1]);
      gl.uniform3f(uniforms.baseColor, state.baseColor[0], state.baseColor[1], state.baseColor[2]);
      gl.uniform3f(uniforms.midColor, state.midColor[0], state.midColor[1], state.midColor[2]);
      gl.uniform3f(uniforms.goldColor, state.goldColor[0], state.goldColor[1], state.goldColor[2]);
      gl.uniform3f(uniforms.mistColor, state.mistColor[0], state.mistColor[1], state.mistColor[2]);
      gl.uniform3f(uniforms.lanternColor, state.lanternColor[0], state.lanternColor[1], state.lanternColor[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }

    if (ctx2d) {
      const cw = canvas.width;
      const ch = canvas.height;
      const toRgb = v => `rgb(${Math.round(v[0] * 255)}, ${Math.round(v[1] * 255)}, ${Math.round(v[2] * 255)})`;
      const grad = ctx2d.createRadialGradient(cw * 0.5, ch * 0.46, ch * 0.05, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.72);
      grad.addColorStop(0, state.fury > 0.4 ? '#251a14' : toRgb(state.midColor));
      grad.addColorStop(1, toRgb(state.baseColor));
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(0, 0, cw, ch);
      if (playmatPattern && state.materialMix > 0.01) {
        ctx2d.save();
        ctx2d.globalAlpha = Math.min(0.62, state.materialMix);
        ctx2d.fillStyle = playmatPattern;
        ctx2d.fillRect(0, 0, cw, ch);
        ctx2d.restore();
      }
    }
  }

  return {
    get mode() { return state.mode; },
    resize,
    render,
    setPointer(nx, ny) { state.targetPointerX = nx; state.targetPointerY = ny; },
    setFury(active) { state.targetFury = active ? 1 : 0; },
    setDanger(level) { state.targetDanger = Math.max(0, Math.min(1, level)); },
    setAura(level, tint = null) {
      state.targetAura = Math.max(0, Math.min(1, level));
      if (Array.isArray(tint) && tint.length === 3) state.targetTint = [tint[0], tint[1], tint[2]];
    },
    flash(strength = 1) {
      if (reducedMotion()) {
        state.flash = 0;
        return;
      }
      state.flash = Math.max(state.flash, strength);
    },
    setPlaymatTexture(source, { mix = 0.36, tile = 1.6 } = {}) {
      if (!source) {
        state.targetMaterialMix = 0;
        playmatPattern = null;
        return false;
      }
      const clampedMix = Math.max(0, Math.min(0.85, Number.isFinite(mix) ? mix : 0.36));
      const tilePair = Array.isArray(tile) && tile.length === 2
        ? [Math.max(0.25, Number(tile[0]) || 1.6), Math.max(0.25, Number(tile[1]) || 1.6)]
        : [Math.max(0.25, Number(tile) || 1.6), Math.max(0.25, Number(tile) || 1.6)];
      state.materialTile = tilePair;
      state.targetMaterialMix = clampedMix;
      if (gl && materialTex) {
        try {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, materialTex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
          return true;
        } catch {
          state.targetMaterialMix = 0;
          return false;
        }
      }
      if (ctx2d && typeof ctx2d.createPattern === 'function') {
        try {
          playmatPattern = ctx2d.createPattern(source, 'repeat');
          return Boolean(playmatPattern);
        } catch {
          playmatPattern = null;
          state.targetMaterialMix = 0;
          return false;
        }
      }
      return false;
    },
    setPlaymatMix(mix = 0) {
      state.targetMaterialMix = Math.max(0, Math.min(0.85, Number.isFinite(mix) ? mix : 0));
      if (reducedMotion()) state.materialMix = state.targetMaterialMix;
    },
    setPlaymatPalette({ baseColor, midColor, goldColor, mistColor, lanternColor, instant = false } = {}) {
      const applyVec = (key, targetKey, vec) => {
        if (!Array.isArray(vec) || vec.length !== 3) return;
        const copy = [Number(vec[0]) || 0, Number(vec[1]) || 0, Number(vec[2]) || 0];
        state[targetKey] = copy;
        if (instant || reducedMotion()) state[key] = [...copy];
      };
      applyVec('baseColor', 'targetBaseColor', baseColor);
      applyVec('midColor', 'targetMidColor', midColor);
      applyVec('goldColor', 'targetGoldColor', goldColor);
      applyVec('mistColor', 'targetMistColor', mistColor);
      applyVec('lanternColor', 'targetLanternColor', lanternColor);
    },
    clearPlaymatTexture() {
      state.targetMaterialMix = 0;
      playmatPattern = null;
    },
  };
}
