#!/usr/bin/env node
/**
 * Public-repository hygiene, docs index coverage, and local markdown link guard.
 *
 * Used by tests/public-hygiene.test.mjs (npm test + GitHub Actions Prototype checks)
 * and runnable directly via `node tools/check-public-hygiene.mjs [--json]`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BINARY_EXTENSIONS = new Set([
  '.png', '.webp', '.jpg', '.jpeg', '.gif', '.ico', '.icns',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.bin', '.zip', '.gz', '.tar', '.jar', '.keystore', '.jks',
  '.mp3', '.ogg', '.wav', '.mp4', '.mov', '.pdf', '.svg',
]);

const SYNTHETIC_TEST_USERS = new Set([
  'player',
  'deck',
  'example',
  'user',
  'test',
]);

const LOCAL_PATH_RE = /(?:^|[^A-Za-z0-9_])((?:\/(?:Users|home)\/([A-Za-z0-9._-]+)(?:\/[^\s`"')>,;]*)?)|(?:[A-Za-z]:\\{1,2}Users\\{1,2}([A-Za-z0-9._-]+)(?:\\{1,2}[^\s`"')>,;]*)?))/g;

const PRIVATE_KEY_RE = /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g;
const LIVE_TOKEN_RE = /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sbp_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{20,}|sk_live_[A-Za-z0-9]{20,})\b/g;

function normalizeRelPath(relPath) {
  return relPath.split(path.sep).join('/');
}

function isTestFile(relPath) {
  const norm = normalizeRelPath(relPath);
  return norm.startsWith('tests/');
}

/**
 * Replaces fenced code blocks and inline code spans with spaces while preserving
 * line breaks so reported line numbers stay accurate.
 */
export function stripMarkdownCode(text) {
  const withoutFences = text.replace(/(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, (match) =>
    match.replace(/[^\n]/g, ' '),
  );
  return withoutFences.replace(/(`+)([^`\n]+?)\1/g, (match) => ' '.repeat(match.length));
}

export function findLocalPaths(text, relPath) {
  const findings = [];
  const inTests = isTestFile(relPath);
  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    LOCAL_PATH_RE.lastIndex = 0;
    let match;
    while ((match = LOCAL_PATH_RE.exec(line)) !== null) {
      const matchedPath = match[1];
      const userName = (match[2] || match[3] || '').toLowerCase();
      if (inTests && SYNTHETIC_TEST_USERS.has(userName)) {
        continue;
      }
      findings.push({
        file: normalizeRelPath(relPath),
        line: idx + 1,
        match: matchedPath,
      });
    }
  }
  return findings;
}

export function findSecretPatterns(text, relPath) {
  const findings = [];
  const inTests = isTestFile(relPath);
  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    PRIVATE_KEY_RE.lastIndex = 0;
    let match;
    while ((match = PRIVATE_KEY_RE.exec(line)) !== null) {
      findings.push({
        file: normalizeRelPath(relPath),
        line: idx + 1,
        kind: 'private_key_header',
      });
    }
    if (!inTests) {
      LIVE_TOKEN_RE.lastIndex = 0;
      while ((match = LIVE_TOKEN_RE.exec(line)) !== null) {
        const prefix = match[0].slice(0, match[0].indexOf('_') + 1);
        findings.push({
          file: normalizeRelPath(relPath),
          line: idx + 1,
          kind: `token_prefix:${prefix}`,
        });
      }
    }
  }
  return findings;
}

export function findBrokenMarkdownLinks(text, relPath, repoRoot) {
  const findings = [];
  const stripped = stripMarkdownCode(text);
  const lines = stripped.split(/\r?\n/);
  const resolvedRoot = path.resolve(repoRoot);
  const baseDir = path.dirname(path.resolve(resolvedRoot, relPath));
  const linkRe = /!?\[[^\]]*\]\(([^)]+)\)/g;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    linkRe.lastIndex = 0;
    let match;
    while ((match = linkRe.exec(line)) !== null) {
      const rawTarget = match[1].trim();
      if (
        !rawTarget ||
        rawTarget.startsWith('#') ||
        rawTarget.startsWith('http://') ||
        rawTarget.startsWith('https://') ||
        rawTarget.startsWith('mailto:') ||
        rawTarget.startsWith('data:')
      ) {
        continue;
      }
      let targetPath = rawTarget;
      if (targetPath.startsWith('<') && targetPath.includes('>')) {
        targetPath = targetPath.slice(1, targetPath.indexOf('>'));
      } else {
        targetPath = targetPath.split(/\s+/)[0];
      }
      const pathPart = targetPath.split('#', 1)[0].split('?', 1)[0];
      if (!pathPart) continue;

      let decoded = pathPart;
      try {
        decoded = decodeURIComponent(pathPart);
      } catch {
        decoded = pathPart;
      }

      const resolved = path.resolve(baseDir, decoded);
      const escapesRoot =
        resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`);
      if (escapesRoot || !fs.existsSync(resolved)) {
        findings.push({
          file: normalizeRelPath(relPath),
          line: idx + 1,
          target: rawTarget,
        });
      }
    }
  }
  return findings;
}

export function findUnindexedDocs(repoRoot) {
  const docsDir = path.join(repoRoot, 'docs');
  const indexPath = path.join(docsDir, 'README.md');
  if (!fs.existsSync(docsDir) || !fs.existsSync(indexPath)) {
    return { docsTotal: 0, docsIndexed: 0, unindexedDocs: [] };
  }
  const readmeText = fs.readFileSync(indexPath, 'utf8');
  const docFiles = fs
    .readdirSync(docsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md')
    .map((entry) => entry.name)
    .sort();

  const unindexedDocs = docFiles.filter((name) => !readmeText.includes(`(${name})`));
  return {
    docsTotal: docFiles.length,
    docsIndexed: docFiles.length - unindexedDocs.length,
    unindexedDocs,
  };
}

function listTrackedFiles(repoRoot) {
  try {
    const out = execFileSync('git', ['ls-files', '-z'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\0').filter(Boolean);
  } catch {
    const results = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'dist') {
          continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          results.push(normalizeRelPath(path.relative(repoRoot, full)));
        }
      }
    };
    walk(repoRoot);
    return results.sort();
  }
}

export function checkPublicHygiene(repoRoot) {
  const tracked = listTrackedFiles(repoRoot);
  const localPaths = [];
  const secrets = [];
  const brokenLinks = [];
  let filesScanned = 0;
  let markdownFilesScanned = 0;

  for (const relPath of tracked) {
    const norm = normalizeRelPath(relPath);
    const fullPath = path.join(repoRoot, norm);
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      continue;
    }
    const ext = path.extname(norm).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      continue;
    }

    const buf = fs.readFileSync(fullPath);
    if (buf.includes(0)) {
      continue;
    }
    const text = buf.toString('utf8');
    filesScanned += 1;

    localPaths.push(...findLocalPaths(text, norm));
    secrets.push(...findSecretPatterns(text, norm));

    const isTopLevelMd = !norm.includes('/') && ext === '.md';
    const isDocsMd = norm.startsWith('docs/') && ext === '.md';
    if (isTopLevelMd || isDocsMd) {
      markdownFilesScanned += 1;
      brokenLinks.push(...findBrokenMarkdownLinks(text, norm, repoRoot));
    }
  }

  const { docsTotal, docsIndexed, unindexedDocs } = findUnindexedDocs(repoRoot);
  const ok =
    localPaths.length === 0 &&
    secrets.length === 0 &&
    brokenLinks.length === 0 &&
    unindexedDocs.length === 0;

  return {
    ok,
    filesScanned,
    markdownFilesScanned,
    docsIndexed,
    docsTotal,
    localPaths,
    secrets,
    brokenLinks,
    unindexedDocs,
  };
}

function main() {
  const args = process.argv.slice(2);
  const jsonOutput = args.includes('--json');
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, '..');
  const report = checkPublicHygiene(repoRoot);

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    console.log(
      `Public hygiene check: ${report.ok ? 'PASS' : 'FAIL'} ` +
        `(files: ${report.filesScanned}, markdown: ${report.markdownFilesScanned}, ` +
        `docs indexed: ${report.docsIndexed}/${report.docsTotal})`,
    );
    for (const hit of report.localPaths) {
      console.error(`  [local-path] ${hit.file}:${hit.line} -> ${hit.match}`);
    }
    for (const hit of report.secrets) {
      console.error(`  [secret] ${hit.file}:${hit.line} -> ${hit.kind}`);
    }
    for (const hit of report.brokenLinks) {
      console.error(`  [broken-link] ${hit.file}:${hit.line} -> ${hit.target}`);
    }
    for (const doc of report.unindexedDocs) {
      console.error(`  [unindexed-doc] docs/${doc} missing from docs/README.md`);
    }
  }
  process.exitCode = report.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
