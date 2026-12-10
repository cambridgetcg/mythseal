// CSS color-mix() requires Safari / WKWebView >= iOS 16.2.
// Per docs/GAME-DESIGN-V070.md §3 item 12 (C24), Mythseal raises its iOS deployment
// target to >= 16.2 instead of maintaining fragile CSS fallbacks.
// This test enforces two invariants:
//   1. Every IPHONEOS_DEPLOYMENT_TARGET (and any hardcoded MinimumOSVersion) in ios/
//      is >= 16.2, with all four project/target Debug+Release entries present.
//   2. Any color-mix() usage across .css, .html (<style> and inline style=), or runtime
//      .mjs/.js string literals fails if any iOS deployment target is missing or < 16.2.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const MIN_IOS_FOR_COLOR_MIX = Object.freeze([16, 2, 0]);
const COLOR_MIX_RE = /\bcolor-mix\s*\(/i;
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'ios', 'android']);
const IGNORED_JS_DIRS = new Set([...IGNORED_DIRS, 'tests', 'server', 'tools', 'contracts', 'desktop']);
const IGNORED_IOS_DIRS = new Set(['.git', 'Pods', 'build', 'DerivedData', '.build']);

export function parseIosVersion(raw) {
  if (typeof raw !== 'string') return null;
  const match = raw.trim().replace(/^"|"$/g, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

export function isAtLeastIos(parsed, min = MIN_IOS_FOR_COLOR_MIX) {
  if (!Array.isArray(parsed) || parsed.length < 2) return false;
  for (let i = 0; i < 3; i += 1) {
    const a = parsed[i] ?? 0;
    const b = min[i] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

export function extractTargetsFromPbxproj(pbxText, fileLabel = 'ios/App/App.xcodeproj/project.pbxproj') {
  const entries = [];
  for (const match of pbxText.matchAll(/\bIPHONEOS_DEPLOYMENT_TARGET\s*=\s*([^;\n]+);/g)) {
    const raw = match[1].trim();
    entries.push({
      file: fileLabel,
      line: lineNumberAt(pbxText, match.index),
      key: 'IPHONEOS_DEPLOYMENT_TARGET',
      raw,
      parsed: parseIosVersion(raw),
    });
  }
  return entries;
}

export function extractTargetsFromXcconfig(text, fileLabel) {
  const entries = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const uncommented = lines[i].replace(/\/\/.*$/, '');
    const match = uncommented.match(/^\s*IPHONEOS_DEPLOYMENT_TARGET(?:\[[^\]]*\])?\s*=\s*(.+?)\s*$/);
    if (match) {
      const raw = match[1].trim();
      entries.push({
        file: fileLabel,
        line: i + 1,
        key: 'IPHONEOS_DEPLOYMENT_TARGET',
        raw,
        parsed: parseIosVersion(raw),
      });
    }
  }
  return entries;
}

export function extractTargetsFromInfoPlist(plistText, fileLabel = 'ios/App/App/Info.plist') {
  const entries = [];
  for (const match of plistText.matchAll(/<key>MinimumOSVersion<\/key>\s*<string>([^<]*)<\/string>/g)) {
    const raw = match[1].trim();
    entries.push({
      file: fileLabel,
      line: lineNumberAt(plistText, match.index),
      key: 'MinimumOSVersion',
      raw,
      parsed: parseIosVersion(raw),
    });
  }
  return entries;
}

function listFiles(dir, predicate, ignoredDirs, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (ignoredDirs.has(entry.name)) continue;
      listFiles(join(dir, entry.name), predicate, ignoredDirs, out);
    } else if (entry.isFile() && predicate(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out.sort();
}

export function collectIosDeploymentTargets(rootDir = ROOT) {
  const pbxRel = 'ios/App/App.xcodeproj/project.pbxproj';
  const pbxPath = join(rootDir, pbxRel);
  const pbxTargets = existsSync(pbxPath)
    ? extractTargetsFromPbxproj(readFileSync(pbxPath, 'utf8'), pbxRel)
    : [];

  const xcconfigTargets = [];
  for (const absPath of listFiles(join(rootDir, 'ios'), name => name.endsWith('.xcconfig'), IGNORED_IOS_DIRS)) {
    const relPath = relative(rootDir, absPath).replace(/\\/g, '/');
    xcconfigTargets.push(...extractTargetsFromXcconfig(readFileSync(absPath, 'utf8'), relPath));
  }

  const plistRel = 'ios/App/App/Info.plist';
  const plistPath = join(rootDir, plistRel);
  const plistTargets = existsSync(plistPath)
    ? extractTargetsFromInfoPlist(readFileSync(plistPath, 'utf8'), plistRel)
    : [];

  return {
    pbxTargets,
    xcconfigTargets,
    plistTargets,
    allTargets: [...pbxTargets, ...xcconfigTargets, ...plistTargets],
  };
}

/** Replaces CSS comments and quoted strings with spaces (preserving newlines) so only active CSS tokens match. */
function maskCssCommentsAndStrings(css) {
  let out = '';
  let quote = null;
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    const next = css[i + 1];
    if (quote) {
      if (ch === '\\' && i + 1 < css.length) {
        out += ch === '\n' ? '\n' : ' ';
        i += 1;
        out += css[i] === '\n' ? '\n' : ' ';
        continue;
      }
      if (ch === quote) quote = null;
      out += ch === '\n' ? '\n' : ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < css.length && !(css[i] === '*' && css[i + 1] === '/')) {
        out += css[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < css.length) {
        out += '  ';
        i += 1;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ' ';
      continue;
    }
    out += ch;
  }
  return out;
}

export function findColorMixInCss(css, fileLabel = '<inline.css>', baseLine = 1) {
  const masked = maskCssCommentsAndStrings(css);
  const matches = [];
  const re = new RegExp(COLOR_MIX_RE.source, 'gi');
  for (const match of masked.matchAll(re)) {
    matches.push({
      file: fileLabel,
      line: baseLine + lineNumberAt(masked, match.index) - 1,
      kind: 'css',
    });
  }
  return matches;
}

function maskHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, comment => comment.replace(/[^\n]/g, ' '));
}

export function findColorMixInHtml(html, fileLabel = '<inline.html>') {
  const masked = maskHtmlComments(html);
  const matches = [];

  for (const styleMatch of masked.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const contentOffset = styleMatch.index + styleMatch[0].indexOf('>') + 1;
    const baseLine = lineNumberAt(masked, contentOffset);
    for (const hit of findColorMixInCss(styleMatch[1], `${fileLabel} <style>`, baseLine)) {
      matches.push({ ...hit, kind: 'html-style-tag' });
    }
  }

  for (const attrMatch of masked.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const rawAttr = attrMatch[1] ?? attrMatch[2] ?? '';
    if (COLOR_MIX_RE.test(maskCssCommentsAndStrings(rawAttr))) {
      matches.push({
        file: fileLabel,
        line: lineNumberAt(masked, attrMatch.index),
        kind: 'html-inline-style',
      });
    }
  }

  return matches;
}

/** Scans JS/MJS string and template literals (skipping comments) for color-mix() style strings. */
export function findColorMixInJs(source, fileLabel = '<inline.mjs>') {
  const matches = [];
  let line = 1;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i += 1;
      if (i < source.length && source[i] === '\n') line += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const startLine = line;
      let literal = '';
      i += 1;
      while (i < source.length) {
        const c = source[i];
        if (c === '\\' && i + 1 < source.length) {
          literal += c + source[i + 1];
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (c === '\n' && quote !== '`') {
          line += 1;
          break;
        }
        if (c === quote) break;
        if (c === '\n') line += 1;
        literal += c;
        i += 1;
      }
      if (COLOR_MIX_RE.test(literal)) {
        matches.push({ file: fileLabel, line: startLine, kind: 'js-string' });
      }
      continue;
    }

    if (ch === '\n') line += 1;
  }
  return matches;
}

export function assertDeploymentTargetsAtLeast(targets, min = MIN_IOS_FOR_COLOR_MIX) {
  const minLabel = `${min[0]}.${min[1]}`;
  assert.ok(targets.length > 0, `expected at least one iOS deployment target (>= ${minLabel})`);
  const failures = targets.filter(entry => !isAtLeastIos(entry.parsed, min));
  assert.deepEqual(
    failures.map(entry => `${entry.file}:${entry.line} ${entry.key} = ${entry.raw} (< ${minLabel})`),
    [],
    `all iOS deployment targets must be >= ${minLabel}`,
  );
}

export function assertColorMixSupportedByTargets(targets, colorMixUsages, min = MIN_IOS_FOR_COLOR_MIX) {
  if (colorMixUsages.length === 0) return;
  const minLabel = `${min[0]}.${min[1]}`;
  const sample = colorMixUsages.slice(0, 3).map(hit => `${hit.file}:${hit.line} (${hit.kind})`).join(', ');
  assert.ok(
    targets.length > 0,
    `color-mix() is used (${sample}) but no iOS deployment target was found; require >= ${minLabel}`,
  );
  const tooLow = targets.filter(entry => !isAtLeastIos(entry.parsed, min));
  assert.deepEqual(
    tooLow.map(entry => `${entry.file}:${entry.line} ${entry.key} = ${entry.raw} (< ${minLabel})`),
    [],
    `color-mix() requires iOS >= ${minLabel} (found ${colorMixUsages.length} usage(s), e.g. ${sample})`,
  );
}

test('parseIosVersion and deployment-target comparison handle valid and invalid versions', () => {
  assert.deepEqual(parseIosVersion('16.2'), [16, 2, 0]);
  assert.deepEqual(parseIosVersion('"16.2.1"'), [16, 2, 1]);
  assert.deepEqual(parseIosVersion('17'), [17, 0, 0]);
  assert.equal(parseIosVersion('$(IPHONEOS_DEPLOYMENT_TARGET)'), null);
  assert.equal(parseIosVersion(''), null);

  assert.equal(isAtLeastIos(parseIosVersion('15.4')), false);
  assert.equal(isAtLeastIos(parseIosVersion('16.0')), false);
  assert.equal(isAtLeastIos(parseIosVersion('16.1')), false);
  assert.equal(isAtLeastIos(parseIosVersion('16.1.2')), false);
  assert.equal(isAtLeastIos(parseIosVersion('16.2')), true);
  assert.equal(isAtLeastIos(parseIosVersion('16.2.0')), true);
  assert.equal(isAtLeastIos(parseIosVersion('16.3')), true);
  assert.equal(isAtLeastIos(parseIosVersion('17.0')), true);
});

test('scanners detect color-mix() in CSS, HTML <style>, HTML inline style=, and JS string literals while ignoring comments', () => {
  assert.equal(
    findColorMixInCss('/* color-mix(in srgb, red 50%, blue) */ .a::after { content: "color-mix(in srgb, red, blue)"; }').length,
    0,
  );
  const cssHits = findColorMixInCss('.a {\n  border-color: color-mix(in srgb, var(--frame) 50%, transparent);\n}', 'a.css');
  assert.equal(cssHits.length, 1);
  assert.equal(cssHits[0].line, 2);

  const htmlHits = findColorMixInHtml([
    '<!-- <div style="color: color-mix(in srgb, red 50%, blue)"></div> -->',
    '<style>.x { background: color-mix(in srgb, #fff 10%, transparent); }</style>',
    '<div style="border-color: color-mix(in srgb, var(--gold) 40%, transparent)"></div>',
    "<span style='color: color-mix(in srgb, red, blue)'></span>",
  ].join('\n'), 'sample.html');
  assert.deepEqual(
    htmlHits.map(h => [h.kind, h.line]),
    [
      ['html-style-tag', 2],
      ['html-inline-style', 3],
      ['html-inline-style', 4],
    ],
  );

  const jsHits = findColorMixInJs([
    '// el.style.color = "color-mix(in srgb, red, blue)";',
    '/* color-mix(in srgb, red, blue) */',
    "const escaped = s.replace(/'/g, '&#39;');",
    'const s = `border: 1px solid color-mix(in srgb, var(--a) 30%, transparent)`;',
    "el.style.borderColor = 'color-mix(in srgb, #e2c686 44%, transparent)';",
  ].join('\n'), 'sample.mjs');
  assert.deepEqual(jsHits.map(h => h.line), [4, 5]);
});

test('guard fails whenever color-mix() is used with an iOS deployment target below 16.2 (or missing) and passes at >= 16.2', () => {
  const below162 = extractTargetsFromPbxproj('IPHONEOS_DEPLOYMENT_TARGET = 16.2;\nIPHONEOS_DEPLOYMENT_TARGET = 16.0;');
  const at162 = extractTargetsFromPbxproj('IPHONEOS_DEPLOYMENT_TARGET = 16.2;\nIPHONEOS_DEPLOYMENT_TARGET = 16.2;');
  const xcconfigOverride = extractTargetsFromXcconfig('IPHONEOS_DEPLOYMENT_TARGET = 16.1', 'ios/override.xcconfig');
  const plistOverride = extractTargetsFromInfoPlist('<key>MinimumOSVersion</key>\n<string>16.0</string>');
  const inlineHit = findColorMixInHtml('<div style="color: color-mix(in srgb, red 50%, blue)"></div>', 'inline.html');
  const jsHit = findColorMixInJs('el.style.color = "color-mix(in srgb, red 50%, blue)";', 'ui.mjs');

  assert.throws(() => assertDeploymentTargetsAtLeast(below162), /16\.0 \(< 16\.2\)/);
  assert.throws(() => assertColorMixSupportedByTargets(below162, inlineHit), /html-inline-style/);
  assert.throws(() => assertColorMixSupportedByTargets([...at162, ...xcconfigOverride], jsHit), /ios\/override\.xcconfig/);
  assert.throws(() => assertColorMixSupportedByTargets([...at162, ...plistOverride], inlineHit), /MinimumOSVersion/);
  assert.throws(() => assertColorMixSupportedByTargets([], inlineHit), /no iOS deployment target/);

  assert.doesNotThrow(() => assertDeploymentTargetsAtLeast(at162));
  assert.doesNotThrow(() => assertColorMixSupportedByTargets(at162, [...inlineHit, ...jsHit]));
  assert.doesNotThrow(() => assertColorMixSupportedByTargets(below162, []), 'no color-mix() usage satisfies the conditional color-mix check');
});

test('repository iOS deployment target is >= 16.2 everywhere it is set and satisfies all color-mix() usages', () => {
  const { pbxTargets, allTargets } = collectIosDeploymentTargets(ROOT);
  assert.equal(pbxTargets.length, 4, 'project.pbxproj sets IPHONEOS_DEPLOYMENT_TARGET for project + App target (Debug + Release)');
  assertDeploymentTargetsAtLeast(allTargets, MIN_IOS_FOR_COLOR_MIX);

  const cssFiles = listFiles(ROOT, name => name.endsWith('.css'), IGNORED_DIRS);
  const htmlFiles = listFiles(ROOT, name => name.endsWith('.html'), IGNORED_DIRS);
  const jsFiles = listFiles(ROOT, name => name.endsWith('.mjs') || name.endsWith('.js'), IGNORED_JS_DIRS);

  assert.ok(cssFiles.length >= 20, `expected repository stylesheets, found ${cssFiles.length}`);

  const usages = [];
  const cssFilesWithColorMix = new Set();
  for (const absPath of cssFiles) {
    const relPath = relative(ROOT, absPath).replace(/\\/g, '/');
    const hits = findColorMixInCss(readFileSync(absPath, 'utf8'), relPath);
    if (hits.length > 0) cssFilesWithColorMix.add(relPath);
    usages.push(...hits);
  }
  for (const absPath of htmlFiles) {
    const relPath = relative(ROOT, absPath).replace(/\\/g, '/');
    usages.push(...findColorMixInHtml(readFileSync(absPath, 'utf8'), relPath));
  }
  for (const absPath of jsFiles) {
    const relPath = relative(ROOT, absPath).replace(/\\/g, '/');
    usages.push(...findColorMixInJs(readFileSync(absPath, 'utf8'), relPath));
  }

  assert.ok(usages.length >= 17, `expected existing color-mix() declarations to be scanned, found ${usages.length}`);
  assert.ok(cssFilesWithColorMix.size >= 7, `expected at least 7 stylesheets with color-mix(), found ${[...cssFilesWithColorMix].join(', ')}`);
  assertColorMixSupportedByTargets(allTargets, usages, MIN_IOS_FOR_COLOR_MIX);
});
