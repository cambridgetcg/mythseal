/**
 * Mythseal Traditional East Asian Material Synthesizer (stage/textures.mjs).
 * Procedurally crafts seamless high-DPI tactile textures rooted in historical
 * Chinese decorative arts:
 *   - sajin-lacquer  : Song/Ming burnished pine-soot lacquer w/ Nashiji gold dust & cut 24k foil (推光灑金黑漆)
 *   - xuan-paper     : Anhui handmade laid bamboo-screen Xuan paper w/ mulberry fibers & gold flecks (古宣簾紋灑金)
 *   - tihong-bronze  : Ming Palace carved cinnabar Tihong Ruyi cloud-scroll lacquer & bronze grain (剔紅如意雲紋雕漆)
 *   - dunhuang-lapis : Mogao mineral lapis-azurite pigment wash, pyrite flecks & mural craquelure (敦煌石青壁畫)
 *   - suzhou-damask  : Nanjing Yunjin / Suzhou satin-silk twill w/ ice-crackle & begonia damask (雲錦冰裂海棠緞)
 *   - ge-celadon     : Song Dynasty Ge-ware Voronoi porcelain glaze w/ iron & golden crackle (宋代哥窯金絲鐵線開片)
 *   - cinnabar-chop  : Authentic hand-stamped Yin-Ni seal-paste scholar's chop (朱砂印泥閒章)
 */
import * as PIXI from './vendor/pixi.min.mjs';

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Wrap-safe draw helper so seamless 384x384 tiles have zero visible seam edges
function drawWrapped(size, x, y, r, drawFn) {
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
      drawFn(x + ox, y + oy);
    }
  }
}

/** 1. Song/Ming Sajin Burnished Black Lacquer w/ Nashiji Gold Mist & Cut Foil (推光灑金黑漆) */
function buildSajinLacquer() {
  const size = 384;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rnd = makeRng(0x5a7101);

  // Silky micro-burnished lacquer depth clouds (犀皮推光暗暈)
  for (let i = 0; i < 32; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 34 + rnd() * 68;
    drawWrapped(size, x, y, r, (wx, wy) => {
      const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, r);
      g.addColorStop(0, i % 2 === 0 ? 'rgba(148, 92, 38, 0.052)' : 'rgba(28, 16, 8, 0.085)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Ultra-subtle hand-rubbed lacquer brush sheen (zero harsh banding)
  for (let i = 0; i < 160; i++) {
    const y = rnd() * size;
    const h = 0.5 + rnd() * 1.1;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 224, 166, 0.011)' : 'rgba(0, 0, 0, 0.028)';
    ctx.fillRect(0, y, size, h);
  }

  // Fine Nashiji suspended gold-powder mist (梨子地金粉) — drifts in organic cloud bands
  for (let i = 0; i < 340; i++) {
    const t = rnd() * Math.PI * 2;
    const band = Math.sin(t) * 58 + (rnd() - 0.5) * 90;
    const x = (rnd() * size + size) % size;
    const y = ((x * 0.45 + band) % size + size) % size;
    const sz = 0.6 + rnd() * 1.1;
    const warm = rnd() > 0.45;
    ctx.fillStyle = warm
      ? `rgba(246, 208, 118, ${0.06 + rnd() * 0.11})`
      : `rgba(196, 142, 62, ${0.05 + rnd() * 0.08})`;
    ctx.fillRect(x, y, sz, sz);
  }

  // Hand-torn irregular 24k gold-leaf flakes (切金箔 / 灑金) in soft organic clusters
  for (let i = 0; i < 54; i++) {
    const cx = rnd() * size;
    const cy = ((cx * 0.45 + (rnd() - 0.5) * 145) % size + size) % size;
    const surface = rnd() > 0.55;
    const r = surface ? (1.1 + rnd() * 2.2) : (0.8 + rnd() * 1.6);
    const rot = rnd() * Math.PI * 2;
    const sides = 4 + Math.floor(rnd() * 3);
    drawWrapped(size, cx, cy, r + 2, (wx, wy) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(rot);
      ctx.beginPath();
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
        const rad = r * (0.55 + rnd() * 0.55);
        if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fillStyle = surface
        ? `rgba(250, 218, 134, ${0.15 + rnd() * 0.17})`
        : `rgba(182, 128, 52, ${0.07 + rnd() * 0.08})`;
      ctx.fill();
      ctx.restore();
    });
  }

  return PIXI.Texture.from(c);
}

/** 2. Anhui Handmade Laid Bamboo-Screen Xuan Paper w/ Mulberry Fibers & Gold Flecks (古宣簾紋灑金) */
function buildXuanPaper() {
  const size = 384;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rnd = makeRng(0x880a02);

  // Warm tea-aged organic paper patina clouds (古宣包漿暈染)
  for (let i = 0; i < 40; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 36 + rnd() * 78;
    drawWrapped(size, x, y, r, (wx, wy) => {
      const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, r);
      g.addColorStop(0, i % 2 === 0 ? 'rgba(134, 102, 62, 0.055)' : 'rgba(255, 251, 240, 0.075)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Authentic Jingxian bamboo-screen laid lines (細密橫向竹簾紋 every 3.5px)
  for (let y = 0; y < size; y += 3.5) {
    const a = 0.022 + (Math.sin(y * 0.7) * 0.5 + 0.5) * 0.016;
    ctx.fillStyle = `rgba(104, 78, 46, ${a.toFixed(4)})`;
    ctx.fillRect(0, y, size, 0.9);
  }
  // Wide-spaced soft vertical silk chain-lines (竹簾縱縫 every 96px — organic, never graph-paper)
  ctx.fillStyle = 'rgba(116, 86, 50, 0.028)';
  for (let x = 48; x < size; x += 96) {
    ctx.fillRect(x, 0, 1.1, size);
  }

  // Rich curved mulberry / pteroceltis bark fibers (青檀長纖維 + 細絨紙筋)
  for (let i = 0; i < 220; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const len = 8 + rnd() * 30;
    const ang = rnd() * Math.PI * 2;
    const curve = (rnd() - 0.5) * 11;
    const ex = Math.cos(ang) * len;
    const ey = Math.sin(ang) * len;
    const cx = ex * 0.5 - Math.sin(ang) * curve;
    const cy = ey * 0.5 + Math.cos(ang) * curve;
    const kind = rnd();
    drawWrapped(size, x, y, len, (wx, wy) => {
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx + cx, wy + cy, wx + ex, wy + ey);
      ctx.strokeStyle = kind > 0.52
        ? 'rgba(255, 252, 244, 0.25)'
        : (kind > 0.18 ? 'rgba(116, 86, 50, 0.095)' : 'rgba(84, 58, 32, 0.14)');
      ctx.lineWidth = 0.45 + rnd() * 0.6;
      ctx.stroke();
    });
  }

  // Subtle botanical bark specks & delicate hand-cut gold-leaf flecks (灑金古宣)
  for (let i = 0; i < 90; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.fillStyle = 'rgba(98, 72, 42, 0.11)';
    ctx.fillRect(x, y, 1 + rnd() * 1.2, 0.8 + rnd() * 1.1);
  }
  for (let i = 0; i < 42; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const sz = 1.4 + rnd() * 2.8;
    const rot = rnd() * Math.PI;
    drawWrapped(size, x, y, sz + 2, (wx, wy) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(rot);
      ctx.fillStyle = `rgba(196, 146, 52, ${0.15 + rnd() * 0.16})`;
      ctx.fillRect(-sz / 2, -sz / 2, sz, sz * (0.65 + rnd() * 0.55));
      ctx.restore();
    });
  }

  return PIXI.Texture.from(c);
}

/** 3. Ming Palace Carved Cinnabar Tihong Ruyi Cloud-Scroll Lacquer & Bronze (剔紅如意雲紋雕漆) */
function buildTihongBronze() {
  const size = 384;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rnd = makeRng(0x710903);

  // Subtle deep cinnabar-lacquer tonal depth clouds
  for (let i = 0; i < 24; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 36 + rnd() * 68;
    drawWrapped(size, x, y, r, (wx, wy) => {
      const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, r);
      g.addColorStop(0, i % 2 === 0 ? 'rgba(176, 46, 30, 0.06)' : 'rgba(18, 2, 4, 0.11)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Authentic Ming Palace Tixi / Tihong interlocking Ruyi cloud-scroll tapestry (明代剔紅如意靈芝雲紋)
  // Dense 96x64 offset brick layout so scrolls interlock like a continuous carved lacquer panel
  const stepX = 96;
  const stepY = 64;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const strokeCarvedPath = (drawPath) => {
    // Layer 1: Deep V-carved dark-lacquer groove (剔紅漆層暗溝)
    ctx.beginPath();
    drawPath(0, 1.4);
    ctx.strokeStyle = 'rgba(10, 1, 2, 0.34)';
    ctx.lineWidth = 3.8;
    ctx.stroke();

    // Layer 2: Rich vermilion lacquer carved shoulder (剔紅漆脊)
    ctx.beginPath();
    drawPath(0, 0);
    ctx.strokeStyle = 'rgba(156, 34, 24, 0.24)';
    ctx.lineWidth = 2.1;
    ctx.stroke();

    // Layer 3: Subtle warm lacquer top catchlight (拋光浮雕高光)
    ctx.beginPath();
    drawPath(0, -1.2);
    ctx.strokeStyle = 'rgba(255, 160, 110, 0.095)';
    ctx.lineWidth = 1.05;
    ctx.stroke();
  };

  for (let row = 0; row < size / stepY; row++) {
    for (let col = 0; col < size / stepX; col++) {
      const cx = (col * stepX + (row % 2 === 0 ? 0 : stepX * 0.5)) % size;
      const cy = row * stepY + stepY * 0.5;
      drawWrapped(size, cx, cy, 56, (wx, wy) => {
        strokeCarvedPath((ox, oy) => {
          const x = wx + ox;
          const y = wy + oy;
          // Central Ruyi cloud crest (如意雲頭) sweeping seamlessly into twin curling volutes
          ctx.moveTo(x - 46, y + 6);
          ctx.bezierCurveTo(x - 36, y - 20, x - 14, y - 22, x, y - 8);
          ctx.bezierCurveTo(x + 14, y - 22, x + 36, y - 20, x + 46, y + 6);
          // Left inward spiral volute (左捲雲)
          ctx.moveTo(x - 26, y - 7);
          ctx.bezierCurveTo(x - 34, y + 6, x - 20, y + 18, x - 12, y + 9);
          ctx.bezierCurveTo(x - 8, y + 4, x - 13, y - 2, x - 18, y + 2);
          // Right mirrored inward spiral volute (右捲雲)
          ctx.moveTo(x + 26, y - 7);
          ctx.bezierCurveTo(x + 34, y + 6, x + 20, y + 18, x + 12, y + 9);
          ctx.bezierCurveTo(x + 8, y + 4, x + 13, y - 2, x + 18, y + 2);
          // Lower connecting cloud tail into next row (承接雲尾)
          ctx.moveTo(x - 10, y + 14);
          ctx.quadraticCurveTo(x, y + 25, x + 10, y + 14);
        });
      });
    }
  }

  // Forged temple bronze micro-pitting & warm ember dust
  for (let i = 0; i < 320; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 0.6 + rnd() * 1.4;
    ctx.fillStyle = i % 4 === 0 ? 'rgba(255, 186, 118, 0.065)' : 'rgba(0, 0, 0, 0.11)';
    ctx.fillRect(x, y, r, r);
  }

  return PIXI.Texture.from(c);
}

/** 4. Dunhuang Mineral Lapis Lazuli Plaster & Sutra Indigo (敦煌石青壁畫) */
function buildDunhuangLapis() {
  const size = 384;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rnd = makeRng(0x40a004);

  // Layered Mogao mineral pigment wash — lapis azurite + whisper of mineral malachite (石青石綠暈染)
  for (let i = 0; i < 38; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 32 + rnd() * 70;
    drawWrapped(size, x, y, r, (wx, wy) => {
      const g = ctx.createRadialGradient(wx, wy, 2, wx, wy, r);
      const tone = i % 5 === 0
        ? 'rgba(72, 168, 178, 0.048)' // subtle mineral malachite-turquoise undertone
        : (i % 2 === 0 ? 'rgba(108, 160, 248, 0.062)' : 'rgba(5, 8, 24, 0.12)');
      g.addColorStop(0, tone);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Crushed mineral lapis & natural gold pyrite flecks (金星石青礦物粒)
  for (let i = 0; i < 480; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const sz = 0.8 + rnd() * 1.6;
    const kind = rnd();
    ctx.fillStyle = kind > 0.85
      ? 'rgba(248, 224, 146, 0.19)' // natural pyrite gold specks in lapis lazuli
      : (kind > 0.42 ? 'rgba(164, 206, 255, 0.072)' : 'rgba(3, 6, 18, 0.15)');
    ctx.fillRect(x, y, sz, sz);
  }

  // Wrap-safe delicate mural plaster craquelure fissures (敦煌壁畫龜裂細紋)
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 24; i++) {
    let x = rnd() * size;
    let y = rnd() * size;
    const pts = [[x, y]];
    const segs = 4 + Math.floor(rnd() * 5);
    for (let s = 0; s < segs; s++) {
      x += (rnd() - 0.5) * 42;
      y += (rnd() - 0.5) * 42;
      pts.push([x, y]);
    }
    drawWrapped(size, pts[0][0], pts[0][1], 110, (wx, wy) => {
      const dx = wx - pts[0][0];
      const dy = wy - pts[0][1];
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let k = 1; k < pts.length; k++) {
        ctx.lineTo(pts[k][0] + dx, pts[k][1] + dy);
      }
      ctx.strokeStyle = 'rgba(190, 220, 255, 0.075)';
      ctx.stroke();
    });
  }

  return PIXI.Texture.from(c);
}

/** 5. Nanjing Yunjin / Suzhou Silk Damask & Ice-Crackle Begonia Brocade (雲錦冰裂海棠緞) */
function buildSuzhouDamask() {
  const size = 384;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rnd = makeRng(0x601005);

  // Luminous diagonal satin-silk twill weave (緞面斜紋絲光)
  ctx.strokeStyle = 'rgba(255, 218, 232, 0.045)';
  ctx.lineWidth = 1;
  for (let d = -size; d < size * 2; d += 5) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + size, size);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.055)';
  for (let d = -size; d < size * 2; d += 10) {
    ctx.beginPath();
    ctx.moveTo(d + 2.5, 0);
    ctx.lineTo(d + size + 2.5, size);
    ctx.stroke();
  }

  // Subtle Suzhou diamond-lattice brocade connecting threads (冰裂斜格暗紋)
  const cell = 96;
  ctx.strokeStyle = 'rgba(244, 184, 206, 0.048)';
  ctx.lineWidth = 0.85;
  for (let gx = 0; gx < size; gx += cell) {
    for (let gy = 0; gy < size; gy += cell) {
      const cx = (gx + ((gy / cell) % 2 === 0 ? cell * 0.5 : 0)) % size;
      const cy = gy + cell * 0.5;
      drawWrapped(size, cx, cy, cell * 0.6, (wx, wy) => {
        ctx.beginPath();
        ctx.moveTo(wx, wy - cell * 0.5);
        ctx.lineTo(wx + cell * 0.5, wy);
        ctx.lineTo(wx, wy + cell * 0.5);
        ctx.lineTo(wx - cell * 0.5, wy);
        ctx.closePath();
        ctx.stroke();
      });
    }
  }

  // Tone-on-tone woven begonia quatrefoil damask medallions (海棠花錦紋 + 織金花蕊)
  for (let gx = 0; gx < size; gx += cell) {
    for (let gy = 0; gy < size; gy += cell) {
      const cx = (gx + ((gy / cell) % 2 === 0 ? cell * 0.5 : 0)) % size;
      const cy = gy + cell * 0.5;
      drawWrapped(size, cx, cy, 28, (wx, wy) => {
        // Outer double-outline 4-lobe begonia flower silhouette (海棠紋)
        ctx.strokeStyle = 'rgba(250, 192, 212, 0.095)';
        ctx.lineWidth = 1.15;
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(wx + Math.cos(a) * 11, wy + Math.sin(a) * 11, 10.5, a - 1.12, a + 1.12);
          ctx.stroke();
        }
        // Inner delicate woven-gold filament ring (妝花金絲)
        ctx.strokeStyle = 'rgba(248, 214, 146, 0.085)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(wx, wy, 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(252, 224, 158, 0.14)';
        ctx.beginPath();
        ctx.arc(wx, wy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  // Subtle metallic gold weft shimmer flecks (雲錦妝花金線)
  for (let i = 0; i < 150; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.fillStyle = 'rgba(250, 218, 154, 0.075)';
    ctx.fillRect(x, y, 4 + rnd() * 6, 0.85);
  }

  return PIXI.Texture.from(c);
}

/** 6. Song Dynasty Ge-Ware Toroidal Voronoi Ice-Crackle Celadon Glaze (宋代哥窯金絲鐵線開片) */
function buildGeCeladon() {
  const size = 384;
  const half = size * 0.5;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rnd = makeRng(0x9e0a06);

  // Stratified toroidal seeds for authentic polygonal kiln-cooled glaze cells (zero crossing lines!)
  const makeStratifiedSeeds = (grid) => {
    const step = size / grid;
    const out = [];
    for (let gy = 0; gy < grid; gy++) {
      for (let gx = 0; gx < grid; gx++) {
        out.push({
          x: (gx + 0.16 + rnd() * 0.68) * step,
          y: (gy + 0.16 + rnd() * 0.68) * step,
          tint: (rnd() - 0.5) * 14, // subtle glaze pooling luminance per porcelain facet
        });
      }
    }
    return out;
  };

  // Primary iron-thread crackle cells (4x4 = 16 large Ge-ware plaques)
  const primarySeeds = makeStratifiedSeeds(4);
  // Secondary golden-thread hairline craze (6x6 = 36 finer inner craze facets)
  const goldSeeds = makeStratifiedSeeds(6);

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const twoPiOverSize = (Math.PI * 2) / size;

  const nearestTwo = (wx, wy, seeds) => {
    let d1 = 1e12;
    let d2 = 1e12;
    let bestTint = 0;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      let dx = Math.abs(wx - s.x);
      if (dx > half) dx = size - dx;
      let dy = Math.abs(wy - s.y);
      if (dy > half) dy = size - dy;
      const d = dx * dx + dy * dy;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        bestTint = s.tint;
      } else if (d < d2) {
        d2 = d;
      }
    }
    return { edge: Math.sqrt(d2) - Math.sqrt(d1), tint: bestTint };
  };

  for (let y = 0; y < size; y++) {
    const ay = y * twoPiOverSize;
    const sinY2 = Math.sin(ay * 2);
    const cosY3 = Math.cos(ay * 3);
    for (let x = 0; x < size; x++) {
      const ax = x * twoPiOverSize;
      // Seamless toroidal domain warp so kiln cracks curve organically like real porcelain
      let wx = x + sinY2 * 4.8 + Math.cos(ax * 2 + ay * 2) * 2.6;
      let wy = y + Math.cos(ax * 2) * 4.8 + Math.sin(ax * 3 - ay * 2) * 2.4 + cosY3 * 1.4;
      wx = ((wx % size) + size) % size;
      wy = ((wy % size) + size) % size;

      const p = nearestTwo(wx, wy, primarySeeds);
      const g = nearestTwo(wx, wy, goldSeeds);

      let r = 0;
      let gr = 0;
      let b = 0;
      let a = 0;

      if (p.edge < 2.15) {
        // Primary dark iron-thread fissure (鐵線)
        const strength = 1 - p.edge / 2.15;
        r = 4;
        gr = 14;
        b = 10;
        a = Math.round(strength * 92);
      } else if (p.edge < 4.2) {
        // Translucent pooled celadon glaze catchlight hugging the crack lip (青釉積釉反光)
        const lip = 1 - (p.edge - 2.15) / 2.05;
        r = 166;
        gr = 232;
        b = 198;
        a = Math.round(lip * 22);
      } else if (g.edge < 1.35) {
        // Secondary gossamer golden-thread hairline craze (金絲)
        const strength = 1 - g.edge / 1.35;
        r = 228;
        gr = 192;
        b = 112;
        a = Math.round(strength * 56);
      } else {
        // Subtle translucent porcelain facet luminance shift
        if (p.tint > 0) {
          r = 140;
          gr = 216;
          b = 178;
          a = Math.round(p.tint * 1.2);
        } else {
          r = 3;
          gr = 12;
          b = 8;
          a = Math.round(-p.tint * 1.4);
        }
      }

      const idx = (y * size + x) * 4;
      data[idx] = r;
      data[idx + 1] = gr;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Translucent Hetian jade internal cloud veining layered softly over the porcelain glaze (和田玉綿絮)
  for (let i = 0; i < 24; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 34 + rnd() * 68;
    drawWrapped(size, x, y, r, (wx, wy) => {
      const grd = ctx.createRadialGradient(wx, wy, 4, wx, wy, r);
      grd.addColorStop(0, i % 2 === 0 ? 'rgba(130, 218, 174, 0.048)' : 'rgba(4, 14, 10, 0.065)');
      grd.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  return PIXI.Texture.from(c);
}

/**
 * 7. Authentic Hand-Stamped Cinnabar Seal-Paste Scholar's Chop (朱砂印泥閒章).
 * 2-character seals stack vertically in traditional oblong scholar's stamp (朱砂條章)
 * so they are both historically authentic and instantaneously readable; 1-character seals
 * carve as classic square seals (方印).
 */
export function buildCinnabarChopTexture(glyph = '西行', { inverted = false } = {}) {
  const isTwoChar = glyph.length >= 2;
  const w = isTwoChar ? 72 : 96;
  const h = isTwoChar ? 116 : 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const rnd = makeRng(glyph.charCodeAt(0) * 977 + (inverted ? 17 : 3));

  // Richer luminous cinnabar on dark lacquer mats; deeper mineral vermilion on Xuan paper
  const vermilion = inverted ? '#b5281c' : '#d94532';

  if (inverted) {
    // 白文印 (carved-white seal text in solid vermilion oblong/square)
    ctx.fillStyle = vermilion;
    ctx.beginPath();
    ctx.roundRect(8, 8, w - 16, h - 16, 7);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.font = `700 ${isTwoChar ? 34 : 44}px "Songti TC", "Noto Serif TC", "STSong", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (isTwoChar) {
      ctx.fillText(glyph[0], w / 2, h * 0.32);
      ctx.fillText(glyph[1], w / 2, h * 0.69);
    } else {
      ctx.fillText(glyph, w / 2, h / 2 + 1);
    }
  } else {
    // 朱文印 (vermilion carved frame & characters on lacquer/brocade/jade)
    ctx.strokeStyle = vermilion;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.roundRect(9, 9, w - 18, h - 18, 7);
    ctx.stroke();
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(15, 15, w - 30, h - 30, 4);
    ctx.stroke();

    ctx.fillStyle = vermilion;
    ctx.font = `700 ${isTwoChar ? 31 : 40}px "Songti TC", "Noto Serif TC", "STSong", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (isTwoChar) {
      ctx.fillText(glyph[0], w / 2, h * 0.33);
      ctx.fillText(glyph[1], w / 2, h * 0.68);
    } else {
      ctx.fillText(glyph, w / 2, h / 2 + 1);
    }
    ctx.globalCompositeOperation = 'destination-out';
  }

  // Organic Yin-Ni seal-paste dry grain voids (真實印泥微粒留白)
  for (let i = 0; i < 150; i++) {
    const x = 8 + rnd() * (w - 16);
    const y = 8 + rnd() * (h - 16);
    const r = 0.6 + rnd() * 1.6;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.14 + rnd() * 0.34})`;
    ctx.fillRect(x, y, r, r);
  }
  ctx.globalCompositeOperation = 'source-over';
  return PIXI.Texture.from(c);
}

const MATERIAL_BUILDERS = {
  'sajin-lacquer': buildSajinLacquer,
  'xuan-paper': buildXuanPaper,
  'tihong-bronze': buildTihongBronze,
  'dunhuang-lapis': buildDunhuangLapis,
  'suzhou-damask': buildSuzhouDamask,
  'ge-celadon': buildGeCeladon,
};

const materialCache = new Map();
const chopCache = new Map();

export function getMaterialTexture(materialKey) {
  const key = MATERIAL_BUILDERS[materialKey] ? materialKey : 'sajin-lacquer';
  if (!materialCache.has(key)) {
    materialCache.set(key, MATERIAL_BUILDERS[key]());
  }
  return materialCache.get(key);
}

export function getChopTexture(glyph, inverted = false) {
  const key = `${glyph}:${inverted ? 1 : 0}`;
  if (!chopCache.has(key)) {
    chopCache.set(key, buildCinnabarChopTexture(glyph, { inverted }));
  }
  return chopCache.get(key);
}
