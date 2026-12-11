/**
 * Mythseal Stage VFX Engine — ambient motes, ink/gold/ember particle bursts,
 * radial shockwaves, arcing jade pill projectiles, and spring-stamped calligraphy callouts.
 */
import * as PIXI from './vendor/pixi.min.mjs';

const SERIF = '"Songti TC", "Noto Serif TC", "STSong", Georgia, serif';

let softDotTexture = null;
function getDotTexture() {
  if (softDotTexture) return softDotTexture;
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(24, 24, 2, 24, 24, 22);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 48, 48);
  softDotTexture = PIXI.Texture.from(c);
  return softDotTexture;
}

let petalTexture = null;
function getPetalTexture() {
  if (petalTexture) return petalTexture;
  const c = document.createElement('canvas');
  c.width = 36;
  c.height = 36;
  const ctx = c.getContext('2d');
  ctx.translate(18, 18);
  ctx.rotate(-0.4);
  const g = ctx.createRadialGradient(-2, -3, 1, 0, 0, 14);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.65)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -13);
  ctx.bezierCurveTo(10, -8, 11, 6, 0, 13);
  ctx.bezierCurveTo(-11, 6, -10, -8, 0, -13);
  ctx.fill();
  petalTexture = PIXI.Texture.from(c);
  return petalTexture;
}

export class StageVfx {
  constructor() {
    this.ambientLayer = new PIXI.Container();
    this.fxLayer = new PIXI.Container();
    this.stampLayer = new PIXI.Container();

    this.width = 1280;
    this.height = 720;
    this.ambient = [];
    this.particles = [];
    this.rings = [];
    this.orbs = [];
    this.stamps = [];
    this.beams = [];
    this.sweeps = [];
    this.sunbursts = [];
    this.reducedMotion = false;

    this._initAmbient();
  }

  setReducedMotion(reduced) {
    const next = Boolean(reduced);
    this.reducedMotion = next;
    this.ambientLayer.visible = !next;
    if (next) this.clearTransientFx();
  }

  /** Clears bursts, shockwaves, sunbursts, sweeps, beams, and settles in-flight orb callbacks. */
  clearTransientFx() {
    for (const p of this.particles) p.sp.destroy();
    this.particles.length = 0;
    for (const r of this.rings) r.g.destroy();
    this.rings.length = 0;
    for (const sb of this.sunbursts) sb.g.destroy({ children: true });
    this.sunbursts.length = 0;
    for (const sw of this.sweeps) sw.g.destroy();
    this.sweeps.length = 0;
    for (const b of this.beams) b.g.destroy();
    this.beams.length = 0;
    const pendingOrbs = this.orbs.splice(0, this.orbs.length);
    for (const o of pendingOrbs) {
      o.sp.destroy();
      if (o.onArrive) o.onArrive();
    }
  }

  _initAmbient() {
    const tex = getDotTexture();
    for (let i = 0; i < 36; i++) {
      const sp = new PIXI.Sprite(tex);
      sp.anchor.set(0.5);
      sp.blendMode = 'add';
      const isJade = i % 3 === 0;
      sp.tint = isJade ? 0x6de3b3 : 0xf0d692;
      const size = 6 + Math.random() * 14;
      sp.width = size;
      sp.height = size;
      this.ambientLayer.addChild(sp);
      this.ambient.push({
        sp,
        x: Math.random(),
        y: Math.random(),
        vy: -(0.008 + Math.random() * 0.016),
        vx: 0,
        spin: (Math.random() - 0.5) * 1.4,
        drift: 0.006 + Math.random() * 0.012,
        phase: Math.random() * Math.PI * 2,
        baseAlpha: 0.08 + Math.random() * 0.16,
      });
    }
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  setPalette(palette) {
    if (!palette) return;
    const colors = palette.moteColors || [0xf7cf78, 0xff9852, 0xffeec2];
    const blend = palette.moteBlend || 'add';
    const isPetal = palette.moteShape === 'petal';
    const tex = isPetal ? getPetalTexture() : getDotTexture();
    this.ambient.forEach((m, i) => {
      m.sp.texture = tex;
      m.sp.tint = colors[i % colors.length];
      m.sp.blendMode = isPetal ? 'normal' : blend;
      if (isPetal) {
        // Gentle downward-drifting Honglou peach blossoms!
        m.vy = 0.018 + (i % 5) * 0.005;
        m.vx = 0.007 + (i % 3) * 0.004;
        const sz = 11 + (i % 5) * 3;
        m.sp.width = sz;
        m.sp.height = sz;
        m.baseAlpha = 0.22 + (i % 4) * 0.08;
      } else {
        m.vy = -(0.008 + (i % 6) * 0.003);
        m.vx = 0;
        const sz = 6 + (i % 5) * 3;
        m.sp.width = sz;
        m.sp.height = sz;
        m.sp.rotation = 0;
        m.baseAlpha = palette.lightMode ? (0.06 + (i % 4) * 0.025) : (0.08 + (i % 5) * 0.032);
      }
    });
  }

  unrollSweep(color = 0xf2d17c, lightMode = false) {
    if (this.reducedMotion) return;
    const g = new PIXI.Graphics();
    if (!lightMode) g.blendMode = 'add';
    this.fxLayer.addChild(g);
    this.sweeps.push({ g, color, age: 0, duration: 0.56 });
  }

  clearStamps() {
    for (const st of this.stamps) st.group.destroy({ children: true });
    this.stamps.length = 0;
  }

  burst(x, y, {
    count = 26,
    colors = [0xf6dc96, 0xff8b59, 0xffffff],
    speedMin = 90,
    speedMax = 380,
    sizeMin = 6,
    sizeMax = 18,
    lifeMin = 0.32,
    lifeMax = 0.78,
    gravity = 180,
    add = true,
  } = {}) {
    if (this.reducedMotion) return;
    const tex = getDotTexture();
    for (let i = 0; i < count; i++) {
      const sp = new PIXI.Sprite(tex);
      sp.anchor.set(0.5);
      if (add) sp.blendMode = 'add';
      sp.tint = colors[i % colors.length];
      const size = sizeMin + Math.random() * (sizeMax - sizeMin);
      sp.width = size;
      sp.height = size;
      sp.position.set(x, y);
      this.fxLayer.addChild(sp);
      const angle = Math.random() * Math.PI * 2;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const life = lifeMin + Math.random() * (lifeMax - lifeMin);
      this.particles.push({
        sp,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        gravity,
        drag: 0.92,
        age: 0,
        life,
        startSize: size,
      });
    }
  }

  inkSplatter(x, y, count = 18) {
    if (this.reducedMotion) return;
    // Rich dark calligraphic ink droplets mixed with crimson sparks
    for (let i = 0; i < count; i++) {
      const g = new PIXI.Graphics();
      const r = 3 + Math.random() * 7;
      const isCrimson = i % 3 === 0;
      g.circle(0, 0, r).fill({ color: isCrimson ? 0xd94330 : 0x09110d, alpha: isCrimson ? 0.92 : 0.85 });
      g.position.set(x, y);
      this.fxLayer.addChild(g);
      const angle = Math.random() * Math.PI * 2;
      const speed = 120 + Math.random() * 340;
      this.particles.push({
        sp: g,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        gravity: 280,
        drag: 0.9,
        age: 0,
        life: 0.42 + Math.random() * 0.36,
        startSize: 0, // Graphics scales uniformly from 1 -> 0.2
      });
    }
  }

  shockwave(x, y, { color = 0xf6de9b, maxRadius = 190, lineWidth = 4, duration = 0.46 } = {}) {
    if (this.reducedMotion) return;
    const g = new PIXI.Graphics();
    g.position.set(x, y);
    g.blendMode = 'add';
    this.fxLayer.addChild(g);
    this.rings.push({ g, color, maxRadius, lineWidth, age: 0, duration });
  }

  sunburst(x, y, {
    color = 0xffe48f,
    rays = 12,
    maxRadius = 250,
    duration = 0.72,
    spin = 0.9,
  } = {}) {
    if (this.reducedMotion) return;
    // Rotating Supercell-style volumetric light-beam flare for Mythic pulls & Form shifts!
    const container = new PIXI.Container();
    container.position.set(x, y);

    const g = new PIXI.Graphics();
    g.blendMode = 'add';
    const step = (Math.PI * 2) / rays;
    for (let i = 0; i < rays; i++) {
      const a0 = i * step - step * 0.17;
      const a1 = i * step + step * 0.17;
      const r = i % 2 === 0 ? maxRadius : maxRadius * 0.72;
      g.moveTo(0, 0)
        .lineTo(Math.cos(a0) * r, Math.sin(a0) * r)
        .lineTo(Math.cos(a1) * r, Math.sin(a1) * r)
        .closePath()
        .fill({ color, alpha: i % 2 === 0 ? 0.28 : 0.16 });
    }
    container.addChild(g);

    // Soft radial core glow (zero hard-edged disc!)
    const core = new PIXI.Sprite(getDotTexture());
    core.anchor.set(0.5);
    core.blendMode = 'add';
    core.tint = color;
    core.width = maxRadius * 0.9;
    core.height = maxRadius * 0.9;
    core.alpha = 0.55;
    container.addChild(core);

    container.scale.set(0.15);
    this.fxLayer.addChild(container);
    this.sunbursts.push({ g: container, age: 0, duration, spin });
  }

  flyOrb(x0, y0, x1, y1, { color = 0x79f2be, size = 16, duration = 0.34, arc = -58, onArrive = null } = {}) {
    if (this.reducedMotion) {
      if (onArrive) onArrive();
      return;
    }
    const sp = new PIXI.Sprite(getDotTexture());
    sp.anchor.set(0.5);
    sp.tint = color;
    sp.width = size * 2;
    sp.height = size * 2;
    sp.blendMode = 'add';
    sp.position.set(x0, y0);
    this.fxLayer.addChild(sp);
    this.orbs.push({ sp, x0, y0, x1, y1, color, arc, age: 0, duration, onArrive, trailTick: 0 });
  }

  clashArc(x0, y0, x1, y1, { color = 0xf5da90, duration = 0.48 } = {}) {
    if (this.reducedMotion) return;
    const g = new PIXI.Graphics();
    g.blendMode = 'add';
    this.fxLayer.addChild(g);
    this.beams.push({ g, x0, y0, x1, y1, color, age: 0, duration });
  }

  floatingStamp(x, y, text, {
    color = '#ff6b52',
    strokeColor = '#1c0704',
    size = 54,
    subtext = '',
    duration = 1.25,
    rise = 48,
  } = {}) {
    const group = new PIXI.Container();
    group.position.set(x, y);

    const main = new PIXI.Text({
      text: String(text),
      style: {
        fontFamily: SERIF,
        fontSize: size,
        fontWeight: '800',
        fill: color,
        stroke: { color: strokeColor, width: Math.max(3, Math.round(size * 0.1)) },
        dropShadow: { color: 0x000000, blur: 12, distance: 3, alpha: 0.9 },
      },
    });
    main.anchor.set(0.5);
    group.addChild(main);

    if (subtext) {
      const sub = new PIXI.Text({
        text: subtext,
        style: {
          fontFamily: SERIF,
          fontSize: Math.max(13, Math.round(size * 0.34)),
          letterSpacing: 1.5,
          fill: '#f7ead0',
          stroke: { color: '#07110d', width: 3 },
        },
      });
      sub.anchor.set(0.5, 0);
      sub.position.set(0, size * 0.54);
      group.addChild(sub);
    }

    this.stampLayer.addChild(group);
    this.stamps.push({ group, y0: y, rise, age: 0, duration });
  }

  update(dt, time) {
    // 1. Ambient drifting motes / falling petals (disabled under reduced motion)
    if (!this.reducedMotion) {
      for (const m of this.ambient) {
        m.y += m.vy * dt;
        m.x += (m.vx || 0) * dt;
        if (m.vy < 0 && m.y < -0.05) {
          m.y = 1.05;
          m.x = Math.random();
        } else if (m.vy > 0 && m.y > 1.06) {
          m.y = -0.05;
          m.x = Math.random();
        }
        if (m.x > 1.06) m.x = -0.05;
        const px = (m.x + Math.sin(time * 0.7 + m.phase) * m.drift) * this.width;
        const py = m.y * this.height;
        m.sp.position.set(px, py);
        if (m.vy > 0) m.sp.rotation += (m.spin || 0.8) * dt;
        m.sp.alpha = m.baseAlpha * (0.58 + 0.42 * Math.sin(time * 1.9 + m.phase));
      }
    }

    // 1b. Playmat scroll-unroll shimmer sweep
    for (let i = this.sweeps.length - 1; i >= 0; i--) {
      const sw = this.sweeps[i];
      sw.age += dt;
      if (sw.age >= sw.duration) {
        sw.g.destroy();
        this.sweeps.splice(i, 1);
        continue;
      }
      const t = sw.age / sw.duration;
      const ease = 1 - Math.pow(1 - t, 3);
      const x = -120 + (this.width + 240) * ease;
      const alpha = Math.sin(t * Math.PI) * 0.32;
      sw.g.clear();
      sw.g.rect(x - 64, 0, 128, this.height).fill({ color: sw.color, alpha: alpha * 0.45 });
      sw.g.rect(x - 6, 0, 12, this.height).fill({ color: 0xffffff, alpha: alpha * 0.7 });
    }

    // 2. Burst particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        p.sp.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.age / p.life;
      p.vy += p.gravity * dt;
      const dragPow = Math.pow(p.drag, dt * 60);
      p.vx *= dragPow;
      p.vy *= dragPow;
      p.sp.x += p.vx * dt;
      p.sp.y += p.vy * dt;
      p.sp.alpha = (1 - t) * (1 - t);
      if (p.startSize > 0) {
        const sz = p.startSize * (1 - t * 0.72);
        p.sp.width = sz;
        p.sp.height = sz;
      } else {
        p.sp.scale.set(1 - t * 0.65);
      }
    }

    // 3. Expanding shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.duration) {
        r.g.destroy();
        this.rings.splice(i, 1);
        continue;
      }
      const t = r.age / r.duration;
      const ease = 1 - Math.pow(1 - t, 3);
      const radius = 14 + r.maxRadius * ease;
      r.g.clear();
      r.g.circle(0, 0, radius).stroke({
        width: Math.max(0.8, r.lineWidth * (1 - t)),
        color: r.color,
        alpha: (1 - t) * 0.9,
      });
    }

    // 3b. Rotating radiant sunburst flares
    for (let i = this.sunbursts.length - 1; i >= 0; i--) {
      const sb = this.sunbursts[i];
      sb.age += dt;
      if (sb.age >= sb.duration) {
        sb.g.destroy({ children: true });
        this.sunbursts.splice(i, 1);
        continue;
      }
      const t = sb.age / sb.duration;
      const pop = t < 0.22 ? 0.15 + 1.05 * Math.sin((t / 0.22) * Math.PI * 0.5) : 1.2 - 0.18 * (t - 0.22);
      sb.g.scale.set(pop);
      sb.g.rotation += sb.spin * dt;
      sb.g.alpha = t < 0.18 ? t / 0.18 : Math.pow(1 - (t - 0.18) / 0.82, 1.45);
    }

    // 4. Flying jade bead projectiles
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.age += dt;
      const t = Math.min(1, o.age / o.duration);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const mx = (o.x0 + o.x1) * 0.5;
      const my = (o.y0 + o.y1) * 0.5 + o.arc;
      const inv = 1 - ease;
      const px = inv * inv * o.x0 + 2 * inv * ease * mx + ease * ease * o.x1;
      const py = inv * inv * o.y0 + 2 * inv * ease * my + ease * ease * o.y1;
      o.sp.position.set(px, py);

      o.trailTick += dt;
      if (o.trailTick > 0.025) {
        o.trailTick = 0;
        this.burst(px, py, {
          count: 1,
          colors: [o.color, 0xffffff],
          speedMin: 5,
          speedMax: 24,
          sizeMin: 5,
          sizeMax: 10,
          lifeMin: 0.14,
          lifeMax: 0.24,
          gravity: 0,
        });
      }

      if (t >= 1) {
        const cb = o.onArrive;
        o.sp.destroy();
        this.orbs.splice(i, 1);
        if (cb) cb();
      }
    }

    // 5. Electric clash beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += dt;
      if (b.age >= b.duration) {
        b.g.destroy();
        this.beams.splice(i, 1);
        continue;
      }
      const t = b.age / b.duration;
      const alpha = Math.sin(t * Math.PI) * 0.92;
      b.g.clear();
      const segs = 10;
      for (let strand = 0; strand < 2; strand++) {
        b.g.moveTo(b.x0, b.y0);
        for (let s = 1; s < segs; s++) {
          const u = s / segs;
          const jitter = Math.sin(u * Math.PI) * (strand === 0 ? 18 : 28);
          const px = b.x0 + (b.x1 - b.x0) * u + (Math.random() - 0.5) * jitter;
          const py = b.y0 + (b.y1 - b.y0) * u + (Math.random() - 0.5) * jitter;
          b.g.lineTo(px, py);
        }
        b.g.lineTo(b.x1, b.y1);
        b.g.stroke({ width: strand === 0 ? 3.2 : 1.5, color: strand === 0 ? b.color : 0xffffff, alpha });
      }
    }

    // 6. Spring-stamped calligraphy damage/effect numbers (calm & static under reduced motion)
    for (let i = this.stamps.length - 1; i >= 0; i--) {
      const st = this.stamps[i];
      st.age += dt;
      if (st.age >= st.duration) {
        st.group.destroy({ children: true });
        this.stamps.splice(i, 1);
        continue;
      }
      const t = st.age / st.duration;
      if (this.reducedMotion) {
        st.group.scale.set(1);
        st.group.y = st.y0;
        st.group.alpha = t > 0.78 ? 1 - (t - 0.78) / 0.22 : 1;
        continue;
      }
      // Snappy overshoot pop in first 16%
      let s = 1;
      if (t < 0.14) {
        const u = t / 0.14;
        s = 0.25 + 1.12 * Math.sin(u * Math.PI * 0.65);
      } else if (t < 0.24) {
        const u = (t - 0.14) / 0.1;
        s = 1.24 - 0.24 * u;
      }
      st.group.scale.set(s);
      st.group.y = st.y0 - st.rise * Math.pow(t, 0.72);
      st.group.alpha = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1;
    }
  }
}
