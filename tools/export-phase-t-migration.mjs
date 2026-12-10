/** LG10 Deterministic Re-Timestamped Phase T Migration Builder (PLATFORM-AUTH-DESIGN-2026-12.md §5.6 LG10).
 *
 * Ledger migrations remain quarantined inside `supabase/ledger-migrations/` (PR0.2) until Phase T
 * gates pass on staging. Per LG10, old timestamps (20261201220000–20261203174000) MUST NEVER be
 * moved back into `supabase/migrations/` because they sort before the account migrations
 * (20261210000000–20261212000000), which breaks `supabase db push` monotonic ordering.
 *
 * Instead, this tool builds a single consolidated, re-timestamped SQL migration strictly AFTER
 * the highest timestamp in `supabase/migrations/`, verifying all LG1–LG6 & LG11 SQL markers are
 * included. Dry-run / `--out <file>` lets CI & tests prove live PostgreSQL 17 apply order without
 * modifying `supabase/migrations/`.
 *
 * Usage:
 *   node tools/export-phase-t-migration.mjs --out /tmp/phase-t.sql [--timestamp 20261220000000]
 *   node tools/export-phase-t-migration.mjs --promote [--timestamp 20261220000000] */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TIMESTAMP_RE = /^(\d{14})_.+\.sql$/;
const REQUIRED_GATE_MARKERS = Object.freeze([
  { gate: 'LG1', pattern: /pseudonymize_deleted_trader/i, label: 'BEFORE DELETE ON auth.users pseudonymization trigger' },
  {
    gate: 'LG1',
    pattern: /player_id uuid primary key default pg_catalog\.gen_random_uuid\(\)/i,
    label: 'pseudonymous player_id ledger key (no history row stores the auth id)',
  },
  { gate: 'LG1', pattern: /user_id = null,/i, label: 'deletion trigger drops the auth link' },
  { gate: 'LG2', pattern: /accounts_public_id_key/i, label: 'opaque public_id unique constraint' },
  { gate: 'LG5', pattern: /create role game_api_worker login/i, label: 'least-privilege game_api_worker LOGIN role' },
  { gate: 'LG11', pattern: /create table if not exists game_ledger\.ugc_reports/i, label: 'append-only ugc_reports table' },
  { gate: 'LG11', pattern: /create table if not exists game_ledger\.blocked_traders/i, label: 'blocked_traders table' },
  { gate: 'G-T', pattern: /add column if not exists review_sandbox boolean/i, label: 'monotonic App Review sandbox flag' },
  {
    gate: 'Decision 3',
    pattern: /create trigger market_trade_history_account_age_trg/i,
    label: '24 h account age before any trade settles',
  },
  { gate: 'Decision 3', pattern: /create trigger accounts_pin_created_at_trg/i, label: 'API role cannot change an account creation time' },
  {
    gate: 'Decision 4',
    pattern: /create table if not exists game_ledger\.daily_claims/i,
    label: 'once-per-UTC-day daily claim',
  },
  {
    gate: 'Decision 4',
    pattern: /new\.printing_id is distinct from game_ledger\.daily_claim_printing\(new\.template_id\)/i,
    label: 'daily claim mints only the base printing',
  },
  {
    gate: 'Decision 4',
    pattern: /create constraint trigger daily_claims_card_count_trg/i,
    label: 'a daily claim commits only with exactly daily_claim_card_count() cards',
  },
  {
    gate: 'Decision 4',
    pattern: /constraint daily_claim_cards_distinct_character unique \(player_id, claim_day, template_id\)/i,
    label: "a daily claim's cards are different characters",
  },
]);

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function latestMigrationTimestamp(dir) {
  const files = readdirSync(dir)
    .filter(name => name.endsWith('.sql'))
    .sort();
  let latest = null;
  for (const name of files) {
    const m = TIMESTAMP_RE.exec(name);
    if (m && (latest === null || m[1] > latest)) {
      latest = m[1];
    }
  }
  return latest;
}

export function suggestNextTimestamp(latestTs) {
  if (!latestTs || !/^\d{14}$/.test(latestTs)) return '20261220000000';
  const next = (BigInt(latestTs) + 1000000n).toString().padStart(14, '0');
  return next;
}

/**
 * Builds the consolidated, re-timestamped LG10 SQL migration text from `supabase/ledger-migrations/`.
 * Throws if the requested timestamp does not sort strictly after every file in `supabase/migrations/`,
 * or if any required Phase T SQL gate marker (LG1, LG2, LG5, LG11, G-T) is missing.
 */
export function buildPhaseTMigration({ root = DEFAULT_ROOT, timestamp = null } = {}) {
  const prodDir = join(root, 'supabase/migrations');
  const ledgerDir = join(root, 'supabase/ledger-migrations');

  const latestProd = latestMigrationTimestamp(prodDir);
  if (!latestProd) {
    throw new Error('LG10: no timestamped SQL migrations found in supabase/migrations/');
  }

  const chosenTs = timestamp ?? suggestNextTimestamp(latestProd);
  if (!/^\d{14}$/.test(chosenTs)) {
    throw new Error(`LG10: timestamp must be 14 digits (YYYYMMDDHHMMSS), got ${JSON.stringify(chosenTs)}`);
  }
  if (chosenTs <= latestProd) {
    throw new Error(
      `LG10: re-timestamped ledger migration (${chosenTs}) must sort strictly after latest account migration (${latestProd})`,
    );
  }

  const sources = readdirSync(ledgerDir)
    .filter(name => name.endsWith('.sql'))
    .sort();
  if (sources.length < 8) {
    throw new Error(`LG10: expected >= 8 quarantined ledger migrations in supabase/ledger-migrations/, found ${sources.length}`);
  }

  const parts = [];
  const manifest = [];
  for (const name of sources) {
    const raw = readFileSync(join(ledgerDir, name), 'utf8');
    manifest.push({ name, sha256: sha256(raw) });
    // Strip intermediate PostgREST reload statements; emit one single reload at the end.
    const body = raw.replace(/^\s*notify\s+pgrst\s*,\s*'reload schema'\s*;\s*$/gim, '').trim();
    parts.push(
      `-- ===========================================================================\n` +
        `-- Source: supabase/ledger-migrations/${name}\n` +
        `-- SHA-256: ${sha256(raw)}\n` +
        `-- ===========================================================================\n` +
        `${body}\n`,
    );
  }

  const combinedBody = parts.join('\n');
  for (const marker of REQUIRED_GATE_MARKERS) {
    if (!marker.pattern.test(combinedBody)) {
      throw new Error(`LG10: consolidated SQL is missing required ${marker.gate} gate (${marker.label})`);
    }
  }

  const filename = `${chosenTs}_phase_t_trading_post.sql`;
  const header = [
    `-- Consolidated Phase T Trading Post Migration (LG10 re-timestamped after ${latestProd})`,
    `-- Generated deterministically by tools/export-phase-t-migration.mjs from supabase/ledger-migrations/*.sql`,
    `-- Includes LG1 (pseudonymous player_id key + trader-safe auth delete), LG2 (opaque public_id),`,
    `-- LG5 (game_api_worker LOGIN role), LG11 (Apple 1.2 ugc_reports + blocked_traders), and G-T`,
    `-- (monotonic review_sandbox flag + owner-only operator_grant_card_copy).`,
    ...manifest.map(item => `--   * ${item.name} (${item.sha256.slice(0, 12)})`),
    '',
  ].join('\n');

  const sql = `${header}\n${combinedBody}\nnotify pgrst, 'reload schema';\n`;
  return {
    filename,
    timestamp: chosenTs,
    latestAccountTimestamp: latestProd,
    sourceCount: sources.length,
    manifest,
    sql,
    sha256: sha256(sql),
  };
}

export function exportPhaseTMigration({ root = DEFAULT_ROOT, timestamp = null, outPath = null, promote = false } = {}) {
  const built = buildPhaseTMigration({ root, timestamp });
  if (promote && outPath) {
    throw new Error('Pass either --out <path> or --promote, not both.');
  }
  const targetPath = promote ? join(root, 'supabase/migrations', built.filename) : outPath ? resolve(outPath) : null;
  if (targetPath) {
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, built.sql, 'utf8');
  }
  return { ...built, writtenPath: targetPath };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      out: { type: 'string' },
      timestamp: { type: 'string' },
      promote: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  const res = exportPhaseTMigration({
    timestamp: values.timestamp ?? null,
    outPath: values.out ?? null,
    promote: values.promote,
  });
  if (values.json) {
    console.log(JSON.stringify({ ...res, sql: undefined }, null, 2));
  } else {
    console.log(
      `LG10 Phase T migration ready: ${res.filename} (${res.sourceCount} sources, after ${res.latestAccountTimestamp}, sha256=${res.sha256.slice(0, 12)})${res.writtenPath ? ` -> ${res.writtenPath}` : ' (dry-run)'}`,
    );
  }
}
