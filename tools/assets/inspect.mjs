/**
 * Pure-Node PNG / WebP provenance, chunk integrity, C2PA metadata, and card-fit inspector.
 * Tooling only; never served to the browser runtime.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Standard ISO 3309 / PNG CRC32 table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const COLOR_TYPES = Object.freeze({
  0: 'grayscale',
  2: 'rgb',
  3: 'indexed',
  4: 'grayscale-alpha',
  6: 'rgba',
});

/**
 * Parse C2PA claim metadata from a PNG caBX JUMBF chunk (read-only token extraction).
 */
function parseC2paSummary(payload) {
  const latin = payload.toString('latin1');
  const find = regex => {
    const match = regex.exec(latin);
    return match ? match[0] : null;
  };
  const claimGenerator = find(/OpenAI Media Service API/)
    || find(/c2pa[_-]rs\/[\d.]+/)
    || find(/Adobe[\w .-]{0,24}/)
    || find(/Google[\w .-]{0,24}/);
  const softwareAgent = find(/gpt-image(?:-[\d.]+)?/) || find(/ChatGPT/) || find(/Imagen(?:-[\d.]+)?/);
  const actions = [];
  for (const tag of ['c2pa.created', 'c2pa.converted', 'c2pa.edited', 'c2pa.watermarked.unbound', 'trainedAlgorithmicMedia']) {
    if (latin.includes(tag)) actions.push(tag);
  }
  return {
    present: true,
    bytes: payload.length,
    claimGenerator: claimGenerator || 'present (unparsed)',
    softwareAgent: softwareAgent || 'not shown',
    actions,
  };
}

/**
 * Inspect a PNG buffer: signature, IHDR dimensions, alpha, CRC32 integrity, chunk list, and C2PA.
 */
export function inspectPngBuffer(buffer) {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new RangeError('Not a valid PNG file.');
  }
  let offset = 8;
  const chunks = [];
  let ihdr = null;
  let hasTrns = false;
  let c2pa = { present: false };
  const invalidCrcs = [];
  const textChunks = [];

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) throw new RangeError(`Truncated PNG chunk ${type} at offset ${offset}`);
    const expectedCrc = buffer.readUInt32BE(dataEnd);
    const actualCrc = crc32(buffer.subarray(offset + 4, dataEnd));
    if (expectedCrc !== actualCrc) invalidCrcs.push(type);
    chunks.push(type);

    const payload = buffer.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      ihdr = {
        width: payload.readUInt32BE(0),
        height: payload.readUInt32BE(4),
        bitDepth: payload[8],
        colorType: payload[9],
        colorName: COLOR_TYPES[payload[9]] || `unknown(${payload[9]})`,
      };
    } else if (type === 'tRNS') {
      hasTrns = true;
    } else if (type === 'caBX') {
      c2pa = parseC2paSummary(payload);
    } else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
      const nul = payload.indexOf(0);
      textChunks.push(nul > 0 ? payload.toString('latin1', 0, nul) : type);
    }
    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }

  if (!ihdr) throw new RangeError('PNG missing IHDR chunk.');
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  return {
    format: 'png',
    width: ihdr.width,
    height: ihdr.height,
    bitDepth: ihdr.bitDepth,
    colorType: ihdr.colorName,
    hasAlpha: ihdr.colorType === 4 || ihdr.colorType === 6 || hasTrns,
    bytes: buffer.length,
    sha256,
    chunks: [...new Set(chunks)],
    crcValid: invalidCrcs.length === 0,
    invalidCrcs,
    c2pa,
    textChunks,
  };
}

/**
 * Inspect a WebP RIFF buffer (pure Node): dimensions, alpha flag, and stripped-metadata check.
 */
export function inspectWebpBuffer(buffer) {
  if (buffer.length < 30 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
    throw new RangeError('Not a valid WebP RIFF file.');
  }
  let offset = 12;
  let width = null;
  let height = null;
  let hasAlpha = false;
  const chunks = [];

  while (offset + 8 <= buffer.length) {
    const fourcc = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    chunks.push(fourcc);
    if (fourcc === 'VP8X' && dataStart + 10 <= buffer.length) {
      const flags = buffer[dataStart];
      hasAlpha = Boolean(flags & 0x10);
      width = 1 + (buffer[dataStart + 4] | (buffer[dataStart + 5] << 8) | (buffer[dataStart + 6] << 16));
      height = 1 + (buffer[dataStart + 7] | (buffer[dataStart + 8] << 8) | (buffer[dataStart + 9] << 16));
    } else if (fourcc === 'VP8 ' && width === null && dataStart + 10 <= buffer.length) {
      width = buffer.readUInt16LE(dataStart + 6) & 0x3fff;
      height = buffer.readUInt16LE(dataStart + 8) & 0x3fff;
    } else if (fourcc === 'VP8L' && width === null && dataStart + 5 <= buffer.length) {
      const bits = buffer.readUInt32LE(dataStart + 1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >>> 14) & 0x3fff) + 1;
      hasAlpha = Boolean((bits >>> 28) & 1);
    } else if (fourcc === 'ALPH') {
      hasAlpha = true;
    }
    offset = dataStart + size + (size & 1);
  }

  const metadataChunks = chunks.filter(tag => ['EXIF', 'XMP ', 'ICCP'].includes(tag));
  return {
    format: 'webp',
    width,
    height,
    hasAlpha,
    bytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    chunks,
    metadataStripped: metadataChunks.length === 0,
    metadataChunks,
  };
}

/**
 * Card-fit safe-zone luminance & busyness analyzer via ffmpeg raw RGB24 pipe (zero temp files).
 * Measures top-14% corners (faction/stars), focal 16-54% band, and bottom-28% typography reserve.
 */
export function analyzeCardFit(filePath, { ffmpegBin = 'ffmpeg' } = {}) {
  const W = 120;
  const H = 180;
  const raw = execFileSync(ffmpegBin, [
    '-nostdin', '-loglevel', 'error',
    '-i', filePath,
    '-vf', `scale=${W}:${H}:flags=area`,
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
  ], { maxBuffer: W * H * 3 + 65536 });

  const lumaAt = (x, y) => {
    const idx = (y * W + x) * 3;
    return (0.2126 * raw[idx] + 0.7152 * raw[idx + 1] + 0.0722 * raw[idx + 2]) / 255;
  };
  const zoneStats = (x0, y0, x1, y1) => {
    let sum = 0, sumSq = 0, edgeSum = 0, count = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const l = lumaAt(x, y);
        sum += l;
        sumSq += l * l;
        if (x + 1 < x1 && y + 1 < y1) {
          edgeSum += Math.abs(l - lumaAt(x + 1, y)) + Math.abs(l - lumaAt(x, y + 1));
        }
        count++;
      }
    }
    const mean = sum / count;
    const std = Math.sqrt(Math.max(0, sumSq / count - mean * mean));
    const edgeEnergy = edgeSum / count;
    return {
      meanLuma: Number(mean.toFixed(3)),
      lumaStd: Number(std.toFixed(3)),
      edgeEnergy: Number(edgeEnergy.toFixed(3)),
    };
  };

  const topLeft = zoneStats(0, 0, Math.floor(W * 0.45), Math.floor(H * 0.14));
  const topRight = zoneStats(Math.floor(W * 0.65), 0, W, Math.floor(H * 0.14));
  const focalBand = zoneStats(Math.floor(W * 0.1), Math.floor(H * 0.16), Math.floor(W * 0.9), Math.floor(H * 0.56));
  const copyReserve = zoneStats(Math.floor(W * 0.08), Math.floor(H * 0.72), Math.floor(W * 0.92), H);
  const copyCalmness = copyReserve.edgeEnergy < 0.075 && copyReserve.lumaStd < 0.18
    ? 'calm'
    : copyReserve.edgeEnergy < 0.125 && copyReserve.lumaStd < 0.25
      ? 'moderate'
      : 'busy';
  const recommendedShade = copyReserve.meanLuma > 0.68 ? 'paper-ink' : 'dark-lacquer';

  return {
    file: filePath,
    topLeft,
    topRight,
    focalBand,
    copyReserve,
    copyCalmness,
    recommendedShade,
  };
}

function walkPngs(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'derived') continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkPngs(full));
    else if (entry.isFile() && entry.name.endsWith('.png')) results.push(full);
  }
  return results.sort();
}

export function auditAssetLibrary(root = ROOT) {
  const assetsDir = resolve(root, 'assets');
  const files = walkPngs(assetsDir);
  const items = files.map(file => {
    const rel = posix.normalize(relative(root, file).replaceAll('\\', '/'));
    const info = inspectPngBuffer(readFileSync(file));
    return { path: rel, ...info };
  });
  const totalBytes = items.reduce((sum, item) => sum + item.bytes, 0);
  const c2paCount = items.filter(item => item.c2pa.present).length;
  const crcFailures = items.filter(item => !item.crcValid).map(item => item.path);
  return {
    count: items.length,
    totalBytes,
    totalMiB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    c2paCount,
    crcFailures,
    items,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const fitIdx = args.indexOf('--card-fit');
  if (fitIdx >= 0 && args[fitIdx + 1]) {
    const targets = args.slice(fitIdx + 1).filter(a => !a.startsWith('--'));
    const reports = targets.map(target => analyzeCardFit(resolve(ROOT, target)));
    console.log(JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2));
  } else {
    const report = auditAssetLibrary(ROOT);
    if (args.includes('--json')) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`Mythseal PNG Asset Audit: ${report.count} PNGs, ${report.totalMiB} MiB total, ${report.c2paCount} with C2PA credentials, ${report.crcFailures.length} CRC errors.\n`);
      for (const item of report.items) {
        const kb = (item.bytes / 1024).toFixed(0).padStart(5);
        const cred = item.c2pa.present ? `C2PA:${item.c2pa.softwareAgent}` : 'no-C2PA';
        console.log(`${item.path.padEnd(42)} ${String(item.width).padStart(4)}x${String(item.height).padEnd(4)} ${kb} KiB  ${item.colorType.padEnd(5)} ${cred}`);
      }
    }
  }
}
