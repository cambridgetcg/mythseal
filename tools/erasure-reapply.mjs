#!/usr/bin/env node
// Owner-only post-restore erasure re-apply helper (PLATFORM-AUTH-DESIGN-2026-12.md §5.5a).
// Lists sha256(uid) keys from the remote ERASURE_LIST KV namespace (or a JSON key file) and
// deletes matching auth.users rows from a restored database via --db-url. Never run in CI.
//
//   node tools/erasure-reapply.mjs --kv-namespace-id <ERASURE_LIST id> --db-url <restored db> [--dry-run]
//   node tools/erasure-reapply.mjs --keys-file <keys.json> --db-url <restored db> [--dry-run]
//
// Review D3: Wrangler lists LOCAL (Miniflare) storage unless --remote is passed, so the list is
// always read with --remote. An empty list stops with an error, because after a restore it more
// likely means the wrong namespace or login than "nothing to re-apply"; pass --allow-empty when
// an empty list is expected. The key count is printed before anything is deleted.

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { devNull } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const HEX64_RE = /^[a-f0-9]{64}$/;
const KV_NAMESPACE_ID_RE = /^[a-f0-9]{32}$/;

export class ErasureReapplyError extends Error {}
const stop = message => { throw new ErasureReapplyError(message); };

export function parseErasureKeys(raw) {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(parsed)) stop('Erasure key list must be a JSON array.');
  const unique = new Set();
  for (const item of parsed) {
    const candidate = typeof item === 'string' ? item : item?.name;
    if (typeof candidate !== 'string' || !HEX64_RE.test(candidate)) {
      stop('Erasure key list contains an invalid sha256 key; aborting.');
    }
    unique.add(candidate);
  }
  return [...unique].sort();
}

export function buildErasureSql(keys, { dryRun = false } = {}) {
  const validated = parseErasureKeys(keys);
  if (validated.length === 0) return null;
  const literals = validated.map(k => `'${k}'`).join(', ');
  if (dryRun) {
    return `
select count(*)::bigint as affected
from auth.users
where pg_catalog.encode(extensions.digest(pg_catalog.convert_to(id::text, 'UTF8'), 'sha256'), 'hex')
      in (${literals});
`.trim();
  }
  return `
with deleted as (
  delete from auth.users
  where pg_catalog.encode(extensions.digest(pg_catalog.convert_to(id::text, 'UTF8'), 'sha256'), 'hex')
        in (${literals})
  returning 1
)
select count(*)::bigint as affected from deleted;
`.trim();
}

export function parseArgs(argv) {
  const opts = { dryRun: false, allowEmpty: false, dbUrl: null, keysFile: null, kvNamespaceId: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--allow-empty') opts.allowEmpty = true;
    else if (arg === '--db-url') opts.dbUrl = argv[++i] ?? '';
    else if (arg === '--keys-file') opts.keysFile = argv[++i] ?? '';
    else if (arg === '--kv-namespace-id') opts.kvNamespaceId = argv[++i] ?? '';
    else stop(`Unknown option: ${arg}`);
  }
  return opts;
}

export async function runErasureReapply({
  args = [],
  env = process.env,
  root = ROOT,
  execute = execFileSync,
  readText = path => readFile(path, 'utf8'),
  log = message => console.error(message),
} = {}) {
  if (env.CI || env.GITHUB_ACTIONS) {
    stop('tools/erasure-reapply.mjs is owner-only and must never run in CI.');
  }
  const opts = parseArgs(args);
  if (!opts.dbUrl) stop('Pass --db-url <postgres-url> for the restored target database.');
  if (!opts.keysFile && !opts.kvNamespaceId) {
    stop('Pass either --kv-namespace-id <id> or --keys-file <path>.');
  }
  if (opts.keysFile && opts.kvNamespaceId) {
    stop('Pass only one of --kv-namespace-id or --keys-file.');
  }
  if (opts.kvNamespaceId && !KV_NAMESPACE_ID_RE.test(opts.kvNamespaceId)) {
    stop('--kv-namespace-id must be the 32-character hex id of the ERASURE_LIST namespace.');
  }

  let keysRaw;
  if (opts.keysFile) {
    keysRaw = await readText(resolve(opts.keysFile));
  } else {
    keysRaw = execute(
      process.execPath,
      [
        join(resolve(root), 'node_modules/wrangler/bin/wrangler.js'),
        'kv', 'key', 'list',
        '--namespace-id', opts.kvNamespaceId,
        '--remote',
        '--env', '', '--env-file', devNull,
      ],
      {
        cwd: resolve(root),
        env: { ...env, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false' },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
  }

  let keys;
  try {
    keys = parseErasureKeys(keysRaw);
  } catch (error) {
    if (error instanceof ErasureReapplyError) throw error;
    stop('The erasure key list is not valid JSON; check the namespace id and the Wrangler login.');
  }
  const source = opts.keysFile ? 'the key file' : 'the remote ERASURE_LIST namespace';
  if (keys.length === 0) {
    if (!opts.allowEmpty) {
      stop(`No erasure keys found in ${source}. After a restore that usually means the wrong namespace id, account or login, not that nothing needs re-applying; nothing was deleted. Pass --allow-empty if an empty list is expected.`);
    }
    log(`Found 0 erasure keys in ${source} (--allow-empty); nothing to re-apply.`);
    return { checkedKeys: 0, affectedUsers: 0, dryRun: opts.dryRun };
  }
  log(`Found ${keys.length} erasure key${keys.length === 1 ? '' : 's'} in ${source}; ${opts.dryRun ? 'counting matching accounts (dry run)' : 'deleting matching accounts'}.`);

  const sql = buildErasureSql(keys, { dryRun: opts.dryRun });
  let parsedUrl;
  try { parsedUrl = new URL(opts.dbUrl); } catch { stop('Invalid --db-url.'); }
  if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol)) stop('Invalid --db-url scheme.');

  const pgEnv = Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('PG')));
  pgEnv.PGHOST = parsedUrl.hostname;
  pgEnv.PGPORT = parsedUrl.port || '5432';
  pgEnv.PGDATABASE = decodeURIComponent(parsedUrl.pathname.replace(/^\//, ''));
  pgEnv.PGUSER = decodeURIComponent(parsedUrl.username);
  if (parsedUrl.password) pgEnv.PGPASSWORD = decodeURIComponent(parsedUrl.password);
  pgEnv.PGPASSFILE = devNull;
  pgEnv.PGSERVICEFILE = devNull;
  pgEnv.PGSSLMODE = parsedUrl.searchParams.get('sslmode') || (
    ['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname) ? 'disable' : 'require'
  );

  const output = execute(
    'psql',
    ['-X', '-t', '-A', '-v', 'ON_ERROR_STOP=1'],
    {
      cwd: resolve(root),
      env: pgEnv,
      input: sql,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  const affectedUsers = Number(String(output).trim());
  if (!Number.isSafeInteger(affectedUsers) || affectedUsers < 0) {
    stop('Could not parse affected user count from PostgreSQL output.');
  }
  return { checkedKeys: keys.length, affectedUsers, dryRun: opts.dryRun };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const summary = await runErasureReapply({ args: process.argv.slice(2) });
    // Prints counts only — never user ids, hashes, or emails (§5.5a).
    console.log(JSON.stringify(summary));
  } catch (error) {
    console.error(error instanceof ErasureReapplyError ? error.message : 'Erasure re-apply failed.');
    process.exitCode = 1;
  }
}
