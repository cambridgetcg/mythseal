import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkPublicHygiene,
  findBrokenMarkdownLinks,
  findLocalPaths,
  findSecretPatterns,
  findUnindexedDocs,
} from '../tools/check-public-hygiene.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('public-repo hygiene guard passes on the tracked repository', () => {
  const report = checkPublicHygiene(REPO_ROOT);
  assert.ok(report.filesScanned > 100, 'should scan tracked repository files');
  assert.ok(report.docsTotal >= 80, 'should scan docs/*.md index coverage');
  assert.deepEqual(report.localPaths, [], 'tracked files must contain zero local filesystem paths');
  assert.deepEqual(report.secrets, [], 'tracked files must contain zero secret key/token leaks');
  assert.deepEqual(report.brokenLinks, [], 'markdown docs must contain zero broken local links');
  assert.deepEqual(
    report.unindexedDocs,
    [],
    'every docs/*.md file (except README.md) must be indexed in docs/README.md',
  );
  assert.equal(report.ok, true);
});

test('findLocalPaths flags real local paths while permitting synthetic placeholders in tests/', () => {
  const macPath = ['', 'Users', 'alice', 'Projects', 'mythseal'].join('/');
  const linuxPath = ['', 'home', 'bob', 'code'].join('/');
  const winPath = ['C:', 'Users', 'Carol', 'AppData'].join('\\');
  const synthMac = ['', 'Users', 'player', 'Library'].join('/');
  const synthLinux = ['', 'home', 'deck', '.local'].join('/');

  assert.equal(findLocalPaths(`See ${macPath} for details.`, 'docs/SAMPLE.md').length, 1);
  assert.equal(findLocalPaths(`const p = '${linuxPath}';`, 'tools/sample.mjs').length, 1);
  assert.equal(findLocalPaths(`Path: ${winPath}`, 'docs/SAMPLE.md').length, 1);
  assert.equal(findLocalPaths(`Placeholder ${synthMac}`, 'docs/SAMPLE.md').length, 1);

  assert.equal(findLocalPaths(`homeDir: '${synthMac}'`, 'tests/example.test.mjs').length, 0);
  assert.equal(findLocalPaths(`homeDir: '${synthLinux}'`, 'tests/example.test.mjs').length, 0);
  assert.equal(findLocalPaths(`homeDir: '${macPath}'`, 'tests/example.test.mjs').length, 1);
});

test('findSecretPatterns flags private key headers everywhere and token prefixes outside tests/', () => {
  const pem = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ');
  const ghToken = ['ghp', 'a'.repeat(30)].join('_');
  const sbToken = ['sbp', '0'.repeat(32)].join('_');

  assert.equal(findSecretPatterns(pem, 'docs/SAMPLE.md').length, 1);
  assert.equal(findSecretPatterns(pem, 'tests/sample.test.mjs').length, 1);
  assert.equal(findSecretPatterns(`token=${ghToken}`, 'tools/sample.mjs').length, 1);
  assert.equal(findSecretPatterns(`token=${sbToken}`, 'docs/SAMPLE.md').length, 1);
  assert.equal(findSecretPatterns(`const MOCK = '${sbToken}';`, 'tests/sample.test.mjs').length, 0);
});

test('findBrokenMarkdownLinks flags broken local links and ignores code spans and external URLs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mythseal-hygiene-links-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'docs', 'REAL.md'), '# Real\n');
    const md = [
      '# Sample',
      'Valid link: [Real](REAL.md#section)',
      'External link: [Example](https://example.com/path)',
      'Code span ignored: `[X.md:1](MISSING-CODE.md)`',
      '```md',
      '[Fenced](MISSING-FENCED.md)',
      '```',
      'Broken link: [Ghost](GHOST.md)',
    ].join('\n');

    const broken = findBrokenMarkdownLinks(md, 'docs/SAMPLE.md', tmpDir);
    assert.equal(broken.length, 1);
    assert.equal(broken[0].target, 'GHOST.md');
    assert.equal(broken[0].line, 8);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('findUnindexedDocs and checkPublicHygiene catch unindexed docs in a temporary repo', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mythseal-hygiene-index-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'docs', 'README.md'), '| [Listed](LISTED.md) | ok |\n');
    fs.writeFileSync(path.join(tmpDir, 'docs', 'LISTED.md'), '# Listed\n');
    fs.writeFileSync(path.join(tmpDir, 'docs', 'UNLISTED.md'), '# Unlisted\n');

    const idx = findUnindexedDocs(tmpDir);
    assert.deepEqual(idx.unindexedDocs, ['UNLISTED.md']);
    assert.equal(idx.docsIndexed, 1);
    assert.equal(idx.docsTotal, 2);

    const report = checkPublicHygiene(tmpDir);
    assert.equal(report.ok, false);
    assert.deepEqual(report.unindexedDocs, ['UNLISTED.md']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
