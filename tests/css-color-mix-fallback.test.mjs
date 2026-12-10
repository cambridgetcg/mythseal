// iOS 16.0–16.1 WebKit predates CSS color-mix() (introduced in Safari/WebKit 16.2).
// Keep the deployment target at iOS 16.0 (docs/GAME-DESIGN-V070.md §3 item 12, C24) by
// requiring every color-mix() declaration in every stylesheet to be preceded by a same-property
// fallback declaration without color-mix() in the same rule block.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'ios', 'android']);
const COLOR_MIX_RE = /\bcolor-mix\s*\(/i;

function stripQuotedStrings(value) {
  let out = '';
  let quote = null;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      if (ch === '\\' && i + 1 < value.length) { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    out += ch;
  }
  return out;
}

function parseDeclaration(raw, line) {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('@')) return null;
  let quote = null;
  let parenDepth = 0;
  let colon = -1;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (quote) {
      if (ch === '\\' && i + 1 < trimmed.length) { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') { parenDepth += 1; continue; }
    if (ch === ')' && parenDepth > 0) { parenDepth -= 1; continue; }
    if (ch === ':' && parenDepth === 0) { colon = i; break; }
  }
  if (colon <= 0) return null;
  const property = trimmed.slice(0, colon).trim().toLowerCase();
  const value = trimmed.slice(colon + 1).trim();
  if (!property || !value || /[\s{}]/.test(property)) return null;
  return { property, value, line };
}

/** Walks CSS blocks (respecting strings, comments, parens and nested @-rules) and reports
 * every color-mix() declaration along with any that lack a preceding same-property fallback. */
export function auditColorMixFallbacks(css, fileLabel = '<inline>') {
  const stack = [{ selector: '<root>', declarations: [] }];
  const completedBlocks = [];
  let buf = '';
  let bufLine = 1;
  let line = 1;
  let quote = null;
  let parenDepth = 0;

  const flushDeclaration = () => {
    if (stack.length > 1) {
      const decl = parseDeclaration(buf, bufLine);
      if (decl) stack.at(-1).declarations.push(decl);
    }
    buf = '';
    bufLine = line;
  };

  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    const next = css[i + 1];

    if (quote) {
      buf += ch;
      if (ch === '\n') line += 1;
      if (ch === '\\' && i + 1 < css.length) {
        i += 1;
        buf += css[i];
        if (css[i] === '\n') line += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < css.length && !(css[i] === '*' && css[i + 1] === '/')) {
        if (css[i] === '\n') line += 1;
        i += 1;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      if (!buf.trim()) bufLine = line;
      quote = ch;
      buf += ch;
      continue;
    }

    if (ch === '(') {
      if (!buf.trim()) bufLine = line;
      parenDepth += 1;
      buf += ch;
      continue;
    }

    if (ch === ')') {
      if (parenDepth > 0) parenDepth -= 1;
      buf += ch;
      continue;
    }

    if (parenDepth === 0 && ch === '{') {
      const selector = buf.trim().replace(/\s+/g, ' ');
      buf = '';
      bufLine = line;
      stack.push({ selector, declarations: [] });
      continue;
    }

    if (parenDepth === 0 && ch === ';') {
      flushDeclaration();
      continue;
    }

    if (parenDepth === 0 && ch === '}') {
      flushDeclaration();
      if (stack.length > 1) completedBlocks.push(stack.pop());
      continue;
    }

    if (!buf.trim() && !/\s/.test(ch)) bufLine = line;
    buf += ch;
    if (ch === '\n') line += 1;
  }

  const totalColorMix = [];
  const missingFallbacks = [];
  for (const block of completedBlocks) {
    const fallbackSeen = new Set();
    for (const decl of block.declarations) {
      const usesColorMix = COLOR_MIX_RE.test(stripQuotedStrings(decl.value));
      if (usesColorMix) {
        const entry = { file: fileLabel, line: decl.line, selector: block.selector, property: decl.property, value: decl.value };
        totalColorMix.push(entry);
        if (!fallbackSeen.has(decl.property)) {
          missingFallbacks.push(entry);
        }
      } else {
        fallbackSeen.add(decl.property);
      }
    }
  }

  return { totalColorMix, missingFallbacks };
}

function listFilesByExt(dir, ext, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      listFilesByExt(join(dir, entry.name), ext, out);
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      out.push(join(dir, entry.name));
    }
  }
  return out.sort();
}

test('auditColorMixFallbacks catches missing or mismatched fallbacks and accepts valid preceding fallbacks', () => {
  const missing = auditColorMixFallbacks('.a { border-color: color-mix(in srgb, #e2c686 40%, transparent); }', 'missing.css');
  assert.equal(missing.totalColorMix.length, 1);
  assert.equal(missing.missingFallbacks.length, 1);
  assert.equal(missing.missingFallbacks[0].property, 'border-color');

  const wrongProp = auditColorMixFallbacks('.a { color: #e2c686; border-color: color-mix(in srgb, #e2c686 40%, transparent); }', 'wrong-prop.css');
  assert.equal(wrongProp.missingFallbacks.length, 1);

  const doubleMix = auditColorMixFallbacks('.a { border-color: color-mix(in srgb, #fff 50%, #000); border-color: color-mix(in srgb, #e2c686 40%, transparent); }', 'double-mix.css');
  assert.equal(doubleMix.totalColorMix.length, 2);
  assert.equal(doubleMix.missingFallbacks.length, 2);

  const fallbackAfter = auditColorMixFallbacks('.a { border-color: color-mix(in srgb, #e2c686 40%, transparent); border-color: #e2c686; }', 'after.css');
  assert.equal(fallbackAfter.missingFallbacks.length, 1, 'fallback must precede color-mix(), not follow it');

  const valid = auditColorMixFallbacks(
    '@media (max-width: 600px) { .a { background: url("data:image/svg+xml;utf8,<svg/>"), var(--al); background: url("data:image/svg+xml;utf8,<svg/>"), radial-gradient(color-mix(in srgb, var(--ah) 20%, transparent), transparent), var(--al) } }',
    'valid.css',
  );
  assert.equal(valid.totalColorMix.length, 1);
  assert.deepEqual(valid.missingFallbacks, []);

  const commentedAndString = auditColorMixFallbacks(
    '/* border-color: color-mix(in srgb, red 50%, blue); */ .a::after { content: "color-mix(in srgb, red, blue)"; }',
    'non-decl.css',
  );
  assert.equal(commentedAndString.totalColorMix.length, 0);
  assert.deepEqual(commentedAndString.missingFallbacks, []);
});

test('every CSS color-mix() declaration in the repository has a preceding fallback for WebKit < iOS 16.2', () => {
  const cssFiles = listFilesByExt(ROOT, '.css');
  const htmlFiles = listFilesByExt(ROOT, '.html');
  assert.ok(cssFiles.length >= 20, `expected repository stylesheets, found ${cssFiles.length}`);

  let totalDeclarations = 0;
  const filesWithColorMix = [];
  const violations = [];

  for (const absPath of cssFiles) {
    const relPath = relative(ROOT, absPath).replace(/\\/g, '/');
    const css = readFileSync(absPath, 'utf8');
    const { totalColorMix, missingFallbacks } = auditColorMixFallbacks(css, relPath);
    if (totalColorMix.length > 0) {
      totalDeclarations += totalColorMix.length;
      filesWithColorMix.push(relPath);
    }
    violations.push(...missingFallbacks);
  }

  for (const absPath of htmlFiles) {
    const relPath = relative(ROOT, absPath).replace(/\\/g, '/');
    const html = readFileSync(absPath, 'utf8');
    for (const match of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      const { totalColorMix, missingFallbacks } = auditColorMixFallbacks(match[1], `${relPath} <style>`);
      if (totalColorMix.length > 0) {
        totalDeclarations += totalColorMix.length;
        filesWithColorMix.push(relPath);
      }
      violations.push(...missingFallbacks);
    }
  }

  assert.ok(totalDeclarations >= 17, `expected existing color-mix() declarations to be scanned, found ${totalDeclarations}`);
  assert.ok(filesWithColorMix.length >= 7, `expected at least 7 stylesheets with color-mix(), found ${filesWithColorMix.join(', ')}`);
  assert.deepEqual(
    violations.map(v => `${v.file}:${v.line} (${v.selector}) ${v.property} has color-mix() without a preceding fallback`),
    [],
  );
});
