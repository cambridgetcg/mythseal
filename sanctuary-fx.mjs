/** Transparent 60fps Canvas2D FX overlay for Mythseal Path A+.
 * Renders calligraphic ink-brush slashes, vermilion seal bursts, shattering jade HP shards,
 * healing emerald mist, and pill offering sparks synchronized with hitstop & screen shake. */

export function createArenaFX(canvas, { reducedMotion = () => false } = {}) {
  const ctx = canvas.getContext('2d');
  const particles = [];
  const slashes = [];
  const rings = [];
  const floaters = [];
  const arcs = [];

  let width = 1280;
  let height = 800;
  let dpr = 1;
  let shakeTime = 0;
  let shakeMag = 0;
  let shakeOffset = { x: 0, y: 0 };

  function resize(w, h, ratio = 1) {
    width = Math.max(1, Math.floor(w));
    height = Math.max(1, Math.floor(h));
    dpr = Math.min(ratio, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }

  function triggerShake(magnitude = 8, duration = 0.24) {
    if (reducedMotion()) return;
    shakeMag = Math.max(shakeMag, magnitude);
    shakeTime = Math.max(shakeTime, duration);
  }

  function spawnSealBurst({ x, y, glyph = '契', color = '#d6533a' }) {
    rings.push({ x, y, radius: 18, maxRadius: 118, age: 0, life: 0.52, color, glyph });
    if (reducedMotion()) return;
    for (let i = 0; i < 16; i += 1) {
      const a = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.2;
      const speed = 75 + Math.random() * 140;
      particles.push({
        kind: 'spark',
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 2.2 + Math.random() * 2.6,
        age: 0,
        life: 0.36 + Math.random() * 0.24,
        color: i % 3 === 0 ? '#f4d38c' : color,
        gravity: 90,
      });
    }
  }

  function spawnInkSlash({ fromX, fromY, toX, toY, color = '#f0ca78', heavy = false }) {
    const mx = (fromX + toX) * 0.5 + (Math.random() - 0.5) * 44;
    const my = (fromY + toY) * 0.5 - (heavy ? 54 : 32);
    slashes.push({
      fromX, fromY, toX, toY, mx, my,
      age: 0,
      life: heavy ? 0.56 : 0.42,
      width: heavy ? 22 : 13,
      color,
      heavy,
    });
    if (reducedMotion()) return;
    const count = heavy ? 34 : 18;
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const speed = (heavy ? 130 : 85) + Math.random() * (heavy ? 280 : 165);
      particles.push({
        kind: i % 4 === 0 ? 'ink' : 'spark',
        x: toX + (Math.random() - 0.5) * 28,
        y: toY + (Math.random() - 0.5) * 28,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 40,
        size: i % 4 === 0 ? 4 + Math.random() * 5 : 2 + Math.random() * 3.2,
        age: 0,
        life: 0.34 + Math.random() * 0.38,
        color: i % 4 === 0 ? '#111615' : (heavy && i % 2 === 0 ? '#ff7c4c' : color),
        gravity: 240,
      });
    }
  }

  function spawnJadeShatter({ x, y, count = 14 }) {
    if (reducedMotion()) return;
    for (let i = 0; i < count; i += 1) {
      const a = -Math.PI * 0.85 + Math.random() * Math.PI * 0.7;
      const speed = 65 + Math.random() * 170;
      particles.push({
        kind: 'shard',
        x: x + (Math.random() - 0.5) * 32,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 40,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        size: 3.5 + Math.random() * 4.5,
        age: 0,
        life: 0.5 + Math.random() * 0.38,
        color: i % 3 === 0 ? '#c8f5de' : '#69c297',
        gravity: 380,
      });
    }
  }

  function spawnHealMist({ x, y, count = 18 }) {
    if (reducedMotion()) return;
    for (let i = 0; i < count; i += 1) {
      particles.push({
        kind: 'mist',
        x: x + (Math.random() - 0.5) * 76,
        y: y + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 28,
        vy: -(40 + Math.random() * 68),
        size: 3 + Math.random() * 4.5,
        age: 0,
        life: 0.65 + Math.random() * 0.45,
        color: i % 2 === 0 ? '#8ae0b3' : '#f1d48a',
        gravity: -14,
      });
    }
  }

  function spawnPillSpark({ x, y, fury = false }) {
    if (reducedMotion()) return;
    for (let i = 0; i < 6; i += 1) {
      const a = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.4;
      const speed = 35 + Math.random() * 75;
      particles.push({
        kind: 'spark',
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        size: 2 + Math.random() * 2.2,
        age: 0,
        life: 0.28 + Math.random() * 0.22,
        color: fury ? '#ff8b54' : '#9ee5c0',
        gravity: 30,
      });
    }
  }

  function spawnFloater({ x, y, text, color = '#f6dfb0', size = 28 }) {
    floaters.push({ x, y, text, color, size, age: 0, life: 1.05 });
  }

  /** Curved glowing pill wisps flying from the offering bowl/HUD into a staged card. */
  function spawnPillArc({ fromX, fromY, toX, toY, count = 3, fury = false }) {
    if (reducedMotion()) return;
    const total = Math.max(1, Math.min(10, Math.round(count)));
    for (let i = 0; i < total; i += 1) {
      const spread = (i - (total - 1) * 0.5) * 26;
      const mx = (fromX + toX) * 0.5 + spread + (Math.random() - 0.5) * 34;
      const my = Math.min(fromY, toY) - 48 - Math.random() * 44;
      const isFuryOrb = fury && i >= total - Math.min(2, total);
      arcs.push({
        fromX: fromX + (Math.random() - 0.5) * 24,
        fromY,
        mx,
        my,
        toX: toX + (Math.random() - 0.5) * 22,
        toY: toY + (Math.random() - 0.5) * 22,
        delay: i * 0.032,
        age: 0,
        life: 0.34 + Math.random() * 0.08,
        color: isFuryOrb ? '#ff8449' : '#8ef0bc',
        core: isFuryOrb ? '#fff0d8' : '#eafff3',
        size: isFuryOrb ? 6.2 : 5.0,
      });
    }
  }

  /** Golden-vermilion wax sparks along the pack ribbon tear path. */
  function spawnRibbonTear({ x, y, color = '#f4cb74', intensity = 1 }) {
    if (reducedMotion()) return;
    const n = Math.max(2, Math.round(5 * intensity));
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 115 * intensity;
      particles.push({
        kind: i % 3 === 0 ? 'shard' : 'spark',
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 10,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 35,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        size: 2.2 + Math.random() * 3.2,
        age: 0,
        life: 0.3 + Math.random() * 0.28,
        color: i % 2 === 0 ? color : '#ff8c52',
        gravity: 210,
      });
    }
  }

  /** Dramatic rarity reveal halo + floating light shards + calligraphic treatment glyph. */
  function spawnRarityFlourish({ x, y, treatment = 'aa', glyph = '' }) {
    const palettes = {
      base: ['#a5e5c2', '#f3e2b6', 10, 96],
      aa: ['#f4d17c', '#fff3c8', 22, 134],
      leader: ['#ff9d62', '#f6d687', 30, 152],
      ink: ['#7be0b4', '#161f1d', 36, 165],
      treasure: ['#ffd666', '#fff8d4', 48, 190],
    };
    const [primary, secondary, count, maxRadius] = palettes[treatment] || palettes.aa;
    rings.push({ x, y, radius: 20, maxRadius, age: 0, life: 0.72, color: primary, glyph });
    if (treatment === 'treasure' || treatment === 'ink' || treatment === 'leader') {
      rings.push({ x, y, radius: 10, maxRadius: maxRadius * 1.28, age: 0, life: 0.92, color: secondary, glyph: '' });
    }
    if (reducedMotion()) return;
    for (let i = 0; i < count; i += 1) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.28;
      const speed = 75 + Math.random() * (treatment === 'treasure' ? 280 : 200);
      particles.push({
        kind: i % 3 === 0 ? 'shard' : (treatment === 'ink' && i % 4 === 1 ? 'ink' : 'spark'),
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 18,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 40,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
        size: i % 3 === 0 ? 4 + Math.random() * 4.5 : 2.5 + Math.random() * 3.5,
        age: 0,
        life: 0.48 + Math.random() * 0.45,
        color: i % 2 === 0 ? primary : secondary,
        gravity: treatment === 'ink' ? 110 : 180,
      });
    }
  }

  function update(dt) {
    const h = Math.min(dt, 0.05);
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - h);
      const decay = shakeTime > 0 ? shakeMag * (shakeTime / 0.24) : 0;
      shakeOffset.x = (Math.random() - 0.5) * 2 * decay;
      shakeOffset.y = (Math.random() - 0.5) * 2 * decay;
      if (shakeTime === 0) { shakeMag = 0; shakeOffset.x = 0; shakeOffset.y = 0; }
    }

    if (!ctx) return shakeOffset;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Diegetic curved pill wisps arcing into staged cards
    for (let i = arcs.length - 1; i >= 0; i -= 1) {
      const orb = arcs[i];
      if (orb.delay > 0) { orb.delay -= h; continue; }
      orb.age += h;
      if (orb.age >= orb.life) {
        spawnPillSpark({ x: orb.toX, y: orb.toY, fury: orb.color === '#ff8449' });
        arcs.splice(i, 1);
        continue;
      }
      const p = orb.age / orb.life;
      const ease = p * p * (3 - 2 * p);
      const inv = 1 - ease;
      const x = inv * inv * orb.fromX + 2 * inv * ease * orb.mx + ease * ease * orb.toX;
      const y = inv * inv * orb.fromY + 2 * inv * ease * orb.my + ease * ease * orb.toY;
      const prevEase = Math.max(0, ease - 0.14);
      const pinv = 1 - prevEase;
      const px = pinv * pinv * orb.fromX + 2 * pinv * prevEase * orb.mx + prevEase * prevEase * orb.toX;
      const py = pinv * pinv * orb.fromY + 2 * pinv * prevEase * orb.my + prevEase * prevEase * orb.toY;

      ctx.save();
      ctx.strokeStyle = orb.color;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = orb.size * 0.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.shadowColor = orb.color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = orb.core;
      ctx.beginPath();
      ctx.arc(x, y, orb.size * (0.75 + 0.35 * Math.sin(p * Math.PI)), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Expanding seal rings
    for (let i = rings.length - 1; i >= 0; i -= 1) {
      const r = rings[i];
      r.age += h;
      if (r.age >= r.life) { rings.splice(i, 1); continue; }
      const p = r.age / r.life;
      const ease = 1 - Math.pow(1 - p, 3);
      const rad = r.radius + (r.maxRadius - r.radius) * ease;
      const alpha = (1 - p) * 0.85;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1.5, 5 * (1 - p));
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      if (r.glyph && p < 0.72) {
        ctx.fillStyle = r.color;
        ctx.font = `700 ${Math.round(44 + ease * 14)}px "Songti TC", "Noto Serif TC", Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(r.glyph, r.x, r.y);
      }
      ctx.restore();
    }

    // Calligraphic ink-brush slashes
    for (let i = slashes.length - 1; i >= 0; i -= 1) {
      const s = slashes[i];
      s.age += h;
      if (s.age >= s.life) { slashes.splice(i, 1); continue; }
      const p = s.age / s.life;
      const alpha = p < 0.25 ? p / 0.25 : 1 - (p - 0.25) / 0.75;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.lineCap = 'round';
      // Outer dark ink stroke
      ctx.strokeStyle = 'rgba(10, 16, 15, 0.82)';
      ctx.lineWidth = s.width * (1.25 - p * 0.5);
      ctx.beginPath();
      ctx.moveTo(s.fromX, s.fromY);
      ctx.quadraticCurveTo(s.mx, s.my, s.toX, s.toY);
      ctx.stroke();
      // Inner luminous gold/vermilion core
      ctx.strokeStyle = s.heavy ? '#ff9358' : s.color;
      ctx.shadowColor = s.heavy ? '#ff592c' : s.color;
      ctx.shadowBlur = s.heavy ? 24 : 14;
      ctx.lineWidth = Math.max(2, s.width * 0.42 * (1 - p * 0.4));
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const pt = particles[i];
      pt.age += h;
      if (pt.age >= pt.life) { particles.splice(i, 1); continue; }
      pt.vy += pt.gravity * h;
      pt.x += pt.vx * h;
      pt.y += pt.vy * h;
      const alpha = 1 - pt.age / pt.life;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      if (pt.kind === 'shard') {
        pt.rot += pt.vrot * h;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.beginPath();
        ctx.moveTo(0, -pt.size);
        ctx.lineTo(pt.size * 0.75, 0);
        ctx.lineTo(0, pt.size * 0.9);
        ctx.lineTo(-pt.size * 0.65, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (pt.kind === 'mist' ? (1 + (1 - alpha) * 0.8) : alpha), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Kinetic floating damage / heal text
    for (let i = floaters.length - 1; i >= 0; i -= 1) {
      const f = floaters[i];
      f.age += h;
      if (f.age >= f.life) { floaters.splice(i, 1); continue; }
      const p = f.age / f.life;
      const y = f.y - Math.pow(p, 0.7) * 58;
      const scale = p < 0.14 ? 0.7 + (p / 0.14) * 0.45 : 1.15 - (p - 0.14) * 0.15;
      const alpha = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(f.x, y);
      ctx.scale(scale, scale);
      ctx.font = `800 ${f.size}px "Songti TC", "Noto Serif TC", Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(7, 14, 12, 0.92)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }

    return shakeOffset;
  }

  return {
    resize,
    update,
    triggerShake,
    spawnSealBurst,
    spawnInkSlash,
    spawnJadeShatter,
    spawnHealMist,
    spawnPillSpark,
    spawnPillArc,
    spawnRibbonTear,
    spawnRarityFlourish,
    spawnFloater,
  };
}
