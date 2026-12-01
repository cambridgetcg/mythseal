/**
 * Card artwork prompt & provenance generator for Mythseal (tooling only; never served).
 *
 * Encodes Mythseal's evolved "Mineral Pigment, Ink & Lacquer Chiaroscuro" art direction,
 * explicit card-frame safe zones, treatment recipes (BASE/AA/LAA/INK/TR), faction palettes,
 * and the 2026-10-20 own-art reference rule (only files under assets/ may be referenced).
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCard, FACTIONS } from '../engine.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

export const ART_DIRECTION = freeze({
  version: '2026-12-01',
  name: 'Mineral Pigment, Ink & Lacquer Chiaroscuro',
  foundation: [
    'Original hand-painted Eastern mythic trading-card illustration for Mythseal (萬象契).',
    'Tactile mineral-pigment silk painting (岩彩重彩) and fine Song-Ming brushwork with lived-in brushwork grain, subtle matte silk or aged paper tooth, sculptural chiaroscuro rim light, and grounded expressive faces.',
    'Reject glossy plastic 3D/mobile-game airbrushing, neon bloom, and generic anime doll symmetry; favor museum-grade pigment texture, weathered metal, woven silk, and poetic stillness.',
    'Fully clothed historical-inspired original designs; zero modern film, TV, anime, or copyrighted franchise motifs; no gore.',
    'STRICTLY NO text, calligraphy, Chinese characters, Latin letters, numerals, seal stamps, watermarks, signatures, borders, card frames, or UI elements anywhere in the artwork.',
  ].join(' '),
});

export const SAFE_ZONES = freeze({
  topBar: 'Keep the top 14% corners (upper-left faction seal and upper-right star cost) calm atmospheric negative space—mist, sky, shadow, or open paper—never a face or cluttered high-contrast detail.',
  focalBand: 'Place the character face and primary gaze cleanly within the upper-middle 16%–54% band so silhouette and expression remain unmistakably legible even at small 140px phone card width.',
  copyReserve: 'Keep the bottom 28% naturally quiet, low-contrast atmospheric depth (drifting mist, dark robe folds, shadowed water, or open xuan paper) so overlaid card typography floats cleanly without obscuring key story details or secondary figures.',
});

export const FACTION_PALETTES = freeze({
  yun: {
    name: FACTIONS.yun.name,
    palette: 'celadon jade, pale ivory silk, weathered antique gold, misty mountain teal, soft dawn parchment light',
  },
  ember: {
    name: FACTIONS.ember.name,
    palette: 'burnt cinnabar, deep charcoal lacquer, hammered antique bronze, restrained ember gold, volcanic ash smoke',
  },
  moon: {
    name: FACTIONS.moon.name,
    palette: 'nocturnal indigo ink, moon-silver mist, muted plum-slate, pearl ivory, cold lantern amber accents',
  },
  grove: {
    name: FACTIONS.grove.name,
    palette: 'deep pine malachite, weathered moss-stone, aged bronze, warm ochre bark, dappled forest mist',
  },
});

export const TREATMENT_RECIPES = freeze({
  base: {
    code: 'BASE',
    name: '本畫',
    aspect: '2:3 vertical portrait (1024x1536)',
    direction: 'Waist-up iconic character portrait with defining held prop and atmospheric realm backdrop reaching every edge; quiet lower fifth for card title and stats.',
  },
  aa: {
    code: 'AA',
    name: '異畫',
    aspect: '2:3 full-bleed vertical scene (1024x1536)',
    direction: 'ALTERNATE ART full-scene narrative illustration showing a sweeping, memorable literary or mythic moment with asymmetrical depth, architectural or natural scale, and flowing motion; edge-to-edge borderless canvas where the scene breathes freely.',
  },
  leader: {
    code: 'LAA',
    name: '領契',
    aspect: '2:3 sovereign portrait (1024x1536)',
    direction: 'LEADER ART regal close three-quarter frontal portrait composed for deck and lobby identity; calm commanding presence, face dominating the upper-middle focal band, subtle mythic aura or distant realm vista behind the shoulders without any drawn frame.',
  },
  ink: {
    code: 'INK',
    name: '墨卷',
    aspect: '2:3 vertical ink handscroll (1024x1536)',
    direction: 'INK SCROLL monochrome brush-and-woodcut special printing on warm aged ivory xuan paper. Rich sumi ink washes, expressive calligraphic brush strokes, crisp woodblock hatching, and strictly restrained vermilion cinnabar pigment accents only (never gold leaf or full color). Dominant central figure woven with two or three delicate asymmetrical narrative vignettes in the upper and side margins; abundant breathing blank ivory paper across the lower 30% so dark ink typography reads effortlessly. Authentic tactile paper grain, not a grayscale filter on a painting. ZERO calligraphy, captions, or red seal marks baked into the art.',
  },
  treasure: {
    code: 'TR',
    name: '天工',
    aspect: '2:3 lacquer-screen vertical composition (1024x1536)',
    direction: 'TREASURE collector treatment inspired by antique Chinese black lacquerware inlaid with burnished gold leaf (描金黑漆), hammered bronze relief, and mineral jade enamel. Solemn, balanced, heirloom-object grandeur: deep obsidian-teal lacquer shadows, luminous carved gold-leaf highlights, delicate low-relief cloud or ripple tracery, and a single restrained crimson silk or warm lantern accent. Quiet dark lacquer reflection across the lower 28% for gilt card lettering; never rainbow foil or plastic sheen.',
  },
});

export function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function sha256Text(text) {
  return createHash('sha256').update(Buffer.from(String(text), 'utf8')).digest('hex');
}

/**
 * Validates that a reference image obeys the 2026-10-20 own-art rule:
 * it must be a real committed file under repository `assets/` (no traversal, no external URL).
 */
export function resolveOwnReference(refSpec, { root = ROOT } = {}) {
  const spec = typeof refSpec === 'string' ? { path: refSpec } : refSpec;
  if (!spec || typeof spec.path !== 'string') throw new TypeError('Reference must include a repository path string.');
  if (/^[a-z]+:\/\//i.test(spec.path) || spec.path.startsWith('/')) {
    throw new RangeError(`Own-art reference policy forbids external or absolute paths: ${spec.path}`);
  }
  const normalized = posix.normalize(spec.path.replaceAll('\\', '/'));
  if (!normalized.startsWith('assets/') || normalized.includes('..')) {
    throw new RangeError(`Own-art reference must reside under assets/: ${spec.path}`);
  }
  const absolute = resolve(root, normalized);
  if (!existsSync(absolute)) {
    throw new RangeError(`Committed own-art reference not found: ${normalized}`);
  }
  const bytes = readFileSync(absolute);
  return freeze({
    path: normalized,
    sha256: sha256Buffer(bytes),
    bytes: bytes.length,
    crop: spec.crop ? freeze({ ...spec.crop }) : null,
    note: spec.note || null,
  });
}

/**
 * Compute exact integer crop rectangle for a grid cell on an atlas (handles non-divisible sizes
 * like 1254x1254 using floor(i * dim / count) per CONTENT-RELEASE-PIPELINE.md §2).
 */
export function atlasCellRect({ width, height, columns, rows, index }) {
  if (![width, height, columns, rows].every(n => Number.isInteger(n) && n > 0)) {
    throw new RangeError('Atlas dimensions and grid counts must be positive integers.');
  }
  if (!Number.isInteger(index) || index < 0 || index >= columns * rows) {
    throw new RangeError(`Atlas cell index out of range: ${index}`);
  }
  const col = index % columns;
  const row = Math.floor(index / columns);
  const x = Math.floor((col * width) / columns);
  const y = Math.floor((row * height) / rows);
  const x1 = Math.floor(((col + 1) * width) / columns);
  const y1 = Math.floor(((row + 1) * height) / rows);
  return freeze({ x, y, width: x1 - x, height: y1 - y, col, row, index });
}

/**
 * Read pixel dimensions directly from a PNG's IHDR chunk (pure Node, zero external deps).
 */
export function readPngDimensions(buffer) {
  const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buffer.length < 24 || PNG_SIG.some((byte, i) => buffer[i] !== byte)) {
    throw new RangeError('Input buffer is not a valid PNG file.');
  }
  const type = buffer.toString('ascii', 12, 16);
  if (type !== 'IHDR') throw new RangeError(`Expected IHDR chunk, found ${type}`);
  return freeze({
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  });
}

/**
 * Extract an exact, lossless character-reference crop from a committed Mythseal atlas using ffmpeg.
 * Avoids macOS sips' (0, 0) center-crop bug and enforces the 2026-10-20 own-art reference rule.
 */
export function cropOwnReference({ sourcePath, columns, rows, index, outPath, root = ROOT, ffmpegBin = 'ffmpeg' }) {
  const ref = resolveOwnReference(sourcePath, { root });
  const absSource = resolve(root, ref.path);
  const dims = readPngDimensions(readFileSync(absSource));
  const rect = atlasCellRect({ width: dims.width, height: dims.height, columns, rows, index });
  const absOut = resolve(root, outPath);
  mkdirSync(dirname(absOut), { recursive: true });
  execFileSync(ffmpegBin, [
    '-nostdin', '-y', '-loglevel', 'error',
    '-i', absSource,
    '-vf', `crop=${rect.width}:${rect.height}:${rect.x}:${rect.y}`,
    '-frames:v', '1',
    absOut,
  ]);
  const outBytes = readFileSync(absOut);
  const outDims = readPngDimensions(outBytes);
  return freeze({
    sourcePath: ref.path,
    sourceSHA256: ref.sha256,
    sourceDims: dims,
    crop: rect,
    outPath: absOut,
    outDims,
    outBytes: outBytes.length,
    cropSHA256: sha256Buffer(outBytes),
  });
}

/**
 * Losslessly ingest a generated JPEG/PNG artwork into a committed repository PNG path
 * without resizing or cropping, returning both original and repository SHA-256 digests.
 */
export function ingestGeneratedArt({ inputPath, outputPath, root = ROOT, ffmpegBin = 'ffmpeg' }) {
  const absIn = resolve(root, inputPath);
  if (!existsSync(absIn)) throw new RangeError(`Generated input not found: ${inputPath}`);
  const normalizedOut = posix.normalize(outputPath.replaceAll('\\', '/'));
  if (!normalizedOut.startsWith('assets/') || normalizedOut.includes('..') || !normalizedOut.endsWith('.png')) {
    throw new RangeError(`Ingested target must be a .png path under assets/: ${outputPath}`);
  }
  const absOut = resolve(root, normalizedOut);
  if (existsSync(absOut)) {
    throw new RangeError(`Refusing to overwrite committed artwork bytes at ${normalizedOut}; choose a new filename.`);
  }
  const inBytes = readFileSync(absIn);
  const originalSHA256 = sha256Buffer(inBytes);
  mkdirSync(dirname(absOut), { recursive: true });
  // If already PNG, preserve exact bytes; otherwise losslessly transcode pixels to PNG without scaling.
  const isPng = inBytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => inBytes[i] === b);
  if (isPng) {
    execFileSync('cp', [absIn, absOut]);
  } else {
    execFileSync(ffmpegBin, ['-nostdin', '-y', '-loglevel', 'error', '-i', absIn, '-frames:v', '1', absOut]);
  }
  const outBytes = readFileSync(absOut);
  const dims = readPngDimensions(outBytes);
  return freeze({
    inputPath: absIn,
    originalSHA256,
    originalBytes: inBytes.length,
    outputPath: normalizedOut,
    repoSHA256: sha256Buffer(outBytes),
    repoBytes: outBytes.length,
    dims,
    transcoded: !isPng,
  });
}

export function buildCardArtBrief({
  cardId = null,
  characterName = null,
  faction = null,
  treatment = 'aa',
  sceneTitle = '',
  subjectBrief,
  sceneBrief,
  references = [],
  root = ROOT,
} = {}) {
  if (!Object.hasOwn(TREATMENT_RECIPES, treatment)) {
    throw new RangeError(`Unknown treatment "${treatment}". Expected one of: ${Object.keys(TREATMENT_RECIPES).join(', ')}`);
  }
  if (!subjectBrief || typeof subjectBrief !== 'string') throw new TypeError('subjectBrief is required.');
  if (!sceneBrief || typeof sceneBrief !== 'string') throw new TypeError('sceneBrief is required.');

  const card = cardId ? getCard(cardId) : null;
  const resolvedFaction = faction || card?.faction || 'yun';
  if (!Object.hasOwn(FACTION_PALETTES, resolvedFaction)) {
    throw new RangeError(`Unknown faction "${resolvedFaction}".`);
  }
  const recipe = TREATMENT_RECIPES[treatment];
  const palette = FACTION_PALETTES[resolvedFaction];
  const resolvedRefs = references.map(ref => resolveOwnReference(ref, { root }));
  const displayName = characterName || card?.name || cardId || 'Original Character';

  const referenceClause = resolvedRefs.length
    ? `Character identity consistency: match the face, age, hair ornament, costume motifs, and unmistakable silhouette of the supplied Mythseal reference portrait (${resolvedRefs.map(r => r.path).join(', ')}) while elevating brushwork, lighting, and material depth.`
    : 'Original character interpretation; no external likeness.';

  const segments = [
    ART_DIRECTION.foundation,
    `Asset format: ${recipe.aspect}.`,
    `Treatment (${recipe.name} ${recipe.code}): ${recipe.direction}`,
    `Faction harmony (${palette.name}): ${palette.palette}.`,
    `Subject (${displayName}${sceneTitle ? ` — ${sceneTitle}` : ''}): ${subjectBrief.trim()}`,
    `Scene & mood: ${sceneBrief.trim()}`,
    referenceClause,
    `Card composition safe zones: ${SAFE_ZONES.topBar} ${SAFE_ZONES.focalBand} ${SAFE_ZONES.copyReserve}`,
  ];

  const prompt = segments.join(' ');
  const promptSha256 = sha256Text(prompt);

  return freeze({
    cardId: card?.id || cardId,
    characterName: displayName,
    faction: resolvedFaction,
    treatment,
    treatmentCode: recipe.code,
    sceneTitle,
    prompt,
    promptSha256,
    references: resolvedRefs,
    provenanceBlock: formatProvenanceTemplate({
      cardId: card?.id || cardId || 'custom',
      displayName,
      sceneTitle,
      treatment: recipe,
      prompt,
      promptSha256,
      references: resolvedRefs,
    }),
  });
}

export function formatProvenanceTemplate({
  id = '',
  purpose = '',
  cardId,
  displayName,
  sceneTitle,
  treatment,
  prompt,
  promptSha256,
  references = [],
  date = 'YYYY-MM-DD',
  tool = 'TBD',
  outputPath = '',
  outputSha256 = '',
  dimensions = 'TBD',
  bytes = 'TBD',
} = {}) {
  const refLines = references.length
    ? references.map(r => `${r.path} (sha256: ${r.sha256}${r.crop ? `, crop: ${r.crop.x},${r.crop.y},${r.crop.width}x${r.crop.height}` : ''})`).join('; ')
    : 'none';
  return [
    `ID / repository path: ${id || outputPath || `assets/studies/${cardId}-${treatment.code.toLowerCase()}.png`}`,
    `Purpose: ${purpose || `${displayName}${sceneTitle ? ` · ${sceneTitle}` : ''} (${treatment.name} ${treatment.code} card art study)`}`,
    `Generation date: ${date}`,
    `Tool and route: ${tool}`,
    `Exact prompt: ${prompt}`,
    `Prompt SHA-256: ${promptSha256}`,
    `Reference files: ${refLines}`,
    `Output format / size / bytes: ${dimensions} (${bytes})`,
    `Output SHA-256: ${outputSha256 || 'pending'}`,
  ].join('\n');
}

// CLI execution when invoked directly
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (name, fallback = '') => {
    const idx = args.indexOf(`--${name}`);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
  };
  if (args.includes('--crop')) {
    const result = cropOwnReference({
      sourcePath: flag('source', 'assets/portraits.png'),
      columns: Number(flag('cols', '4')),
      rows: Number(flag('rows', '3')),
      index: Number(flag('index', '0')),
      outPath: flag('out', '/tmp/mythseal-ref-crop.png'),
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (args.includes('--ingest')) {
    const result = ingestGeneratedArt({
      inputPath: flag('in'),
      outputPath: flag('out'),
    });
    console.log(JSON.stringify(result, null, 2));
  } else {
    const cardId = flag('card') || null;
    const treatment = flag('treatment', 'aa');
    const sceneTitle = flag('title', '');
    const subjectBrief = flag('subject') || (cardId ? `${getCard(cardId).name} (${getCard(cardId).title}). ${getCard(cardId).lore}` : '');
    const sceneBrief = flag('scene', 'Quiet mythic atmosphere with painterly depth.');
    const refArg = flag('ref');
    const brief = buildCardArtBrief({
      cardId,
      treatment,
      sceneTitle,
      subjectBrief,
      sceneBrief,
      references: refArg ? [{ path: refArg }] : [],
    });
    console.log(JSON.stringify(brief, null, 2));
  }
}
