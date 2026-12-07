#!/usr/bin/env node
/** Staging-only Supabase CLI wrapper (Phase 0 / PR0.3; review O1, O3; config M3, M5, M8, M9, W1).
 *
 * Deny by default. Only the subcommands in COMMANDS run, each with its own flag list, and every
 * command that reaches a database needs an explicit target: `--local`, a loopback `--db-url`, or a
 * `--db-url` whose Supabase ref equals the staging ref in wrangler.staging.jsonc. A --db-url must be
 * the plain URL form (one host, lower-case scheme, query keys sslmode and connect_timeout only),
 * because the CLI's parser lets query parameters such as host= or user= override the authority. It
 * refuses:
 *   - any argument list that does not start with the subcommand (a global flag's value can no
 *     longer shift the parse), and --workdir, --profile, --project-ref, --linked, --include-all;
 *   - `config push` and every other subcommand not listed (M9), and `migration new` (M5);
 *   - the production ref from wrangler.jsonc anywhere in argv or SUPABASE_DB_URL, as written or
 *     percent-encoded, including the pooler username form postgres.<ref> (M8);
 *   - SUPABASE_PROJECT_ID, SUPABASE_WORKDIR or SUPABASE_PROFILE set in the environment or in the
 *     .env files the CLI reads, and a checkout whose supabase/.temp/project-ref is production.
 *
 * Wrapper-native verbs (no Supabase CLI involved):
 *   db push --up-to <version>   push only the files up to <version> (staging rehearsal, O3)
 *   apply-plan --applied <v> --up-to <v> --route a|b
 *                               write (not run) a POSIX sh script for the owner that applies an
 *                               ordered subset to a database the wrapper refuses (production)
 *   vault-rpc-proof-key --db-url <staging>
 *                               create or update Vault's mythseal_rpc_proof_key from stdin (W1)
 *
 * Run `npm run supabase -- help` for the full text. */
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readProductionSupabaseRef, readStagingConfig } from './supabase-guard.mjs';

const DEFAULT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const VERSION_RE = /^\d{14}$/;
const MIGRATION_FILE_RE = /^(\d{14})_[a-z0-9_]+\.sql$/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const REFUSED_ENV = ['SUPABASE_PROJECT_ID', 'SUPABASE_WORKDIR', 'SUPABASE_PROFILE'];
const CLI_ENV_FILES = ['.env', '.env.local', '.env.development', '.env.development.local'];
const RPC_PROOF_KEY_RE = /^[A-Za-z0-9+/=_-]{32,512}$/;
/** The only --db-url query parameters accepted; any other key could retarget pgx (see classifyDbUrl). */
const DB_URL_QUERY = Object.freeze({
  sslmode: value => ['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(value),
  connect_timeout: value => /^\d{1,4}$/.test(value),
});
const APPLY_ROUTES = Object.freeze(['a', 'b']);

/** First match wins. `--flag=value` is accepted for value flags. */
const GLOBAL_FLAGS = Object.freeze({
  '--debug': 'bool', '--yes': 'bool', '--experimental': 'bool', '--help': 'bool', '-h': 'bool',
  '-o': 'value', '--output': 'value', '--output-format': 'value',
  '--agent': 'value', '--network-id': 'value', '--dns-resolver': 'value',
});

const REFUSED_FLAGS = Object.freeze({
  '--workdir': 'it points the CLI at another checkout and its link',
  '--profile': 'it changes the API profile the CLI talks to',
  '--project-ref': 'it targets a hosted project through the Management API',
  '--linked': 'agents never use a CLI link (OD13b); pass a staging --db-url',
  '--include-all': 'it applies out-of-order files; name new migrations after the latest one instead (M5)',
  '--password': 'pass the staging password inside --db-url, never as a separate argument',
  '-p': 'pass the staging password inside --db-url, never as a separate argument',
});

/** target: 'remote' (staging or loopback --db-url, or --local), 'local' (--local or loopback only), 'none'. */
export const COMMANDS = Object.freeze({
  'migration:list': { target: 'remote', flags: { '--db-url': 'value', '--local': 'bool' } },
  'migration:repair': {
    target: 'remote',
    flags: { '--db-url': 'value', '--local': 'bool', '--status': 'value' },
    positionals: 'versions',
  },
  'migration:up': { target: 'local', flags: { '--db-url': 'value', '--local': 'bool' } },
  'db:push': {
    target: 'remote',
    flags: { '--db-url': 'value', '--local': 'bool', '--dry-run': 'bool', '--include-seed': 'bool', '--up-to': 'value' },
  },
  'db:reset': { target: 'local', flags: { '--db-url': 'value', '--local': 'bool', '--no-seed': 'bool', '--version': 'value' } },
  'db:lint': {
    target: 'remote',
    flags: { '--db-url': 'value', '--local': 'bool', '--level': 'value', '--fail-on': 'value', '-s': 'value', '--schema': 'value' },
  },
  'db:dump': {
    target: 'remote',
    flags: {
      '--db-url': 'value', '--local': 'bool', '-f': 'value', '--file': 'value', '--data-only': 'bool', '--role-only': 'bool',
      '--use-copy': 'bool', '--keep-comments': 'bool', '--dry-run': 'bool', '-s': 'value', '--schema': 'value',
      '-x': 'value', '--exclude': 'value',
    },
  },
  start: { target: 'none', flags: { '-x': 'value', '--exclude': 'value', '--ignore-health-check': 'bool' } },
  stop: { target: 'none', flags: { '--no-backup': 'bool' } },
  status: { target: 'none', flags: {} },
  unlink: { target: 'none', flags: {} },
  logout: { target: 'none', flags: {} },
  'vault-rpc-proof-key': { target: 'remote', native: true, flags: { '--db-url': 'value' } },
  'apply-plan': { target: 'none', native: true, flags: { '--applied': 'value', '--up-to': 'value', '--route': 'value' } },
});

const GROUPS = new Set(['db', 'migration', 'config', 'projects', 'orgs', 'secrets', 'functions', 'storage', 'branches',
  'gen', 'inspect', 'test', 'sso', 'domains', 'vanity-subdomains', 'network-bans', 'network-restrictions',
  'ssl-enforcement', 'postgres-config', 'snippets', 'backups', 'encryption', 'seed']);

const REFUSAL_HINTS = Object.freeze({
  'config:push': 'config push rewrites hosted Auth, API, database and storage settings from the local config.toml (M9); change hosted settings in the dashboard and record them in the runbook',
  'migration:new': 'migration new stamps the current time, which can sort before files already applied on staging (M5); create supabase/migrations/<timestamp>_<name>.sql by hand with a timestamp later than the latest file and at least 20261213000000',
  'migration:down': 'migration down resets applied migrations',
  'migration:fetch': 'migration fetch rewrites local migration files from a hosted history',
  'migration:squash': 'migration squash rewrites migration files',
  'db:query': 'db query runs SQL through the Management API',
  link: 'agents never link a checkout (OD13b); pass a staging --db-url',
  login: 'agents never hold a Supabase login (OD13b)',
});

export const SUPABASE_SAFE_HELP = `Mythseal Supabase wrapper (staging only; deny by default)

Usage: npm run supabase -- <subcommand> [flags]
       node tools/supabase-safe.mjs <subcommand> [flags]

Allowed subcommands. A database target is required and must be --local, a loopback --db-url,
or a --db-url for the staging project in wrangler.staging.jsonc (session pooler form
postgresql://postgres.<staging-ref>:<password>@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require
or the direct db.<staging-ref>.supabase.co host on an IPv6 network). A --db-url names one host
and takes only the query keys sslmode and connect_timeout: the CLI lets keys such as host=,
port= or user= override the URL, so every other key is refused.
  migration list | migration repair <version...> --status applied|reverted
  db push [--dry-run] [--up-to <version>] | db lint | db dump
  db reset, migration up        (--local or a loopback --db-url only)
  start | stop | status | unlink | logout
  vault-rpc-proof-key --db-url <staging>   (reads the key on stdin; creates or updates
                                            vault mythseal_rpc_proof_key, prints no secret)
  apply-plan --applied <version> --up-to <version> --route a|b
  help

Refused: the production project in any form, --linked, --workdir, --profile, --project-ref,
--include-all, config push, migration new/down/fetch/squash, link, login, db query, and every
subcommand not listed. The wrapper sets SUPABASE_NO_UPDATE_NOTIFIER for the CLI.

New migrations: name them by hand, later than the latest file in supabase/migrations and at
least 20261213000000 (tests/migration-order.test.mjs enforces this).

Applying only part of supabase/migrations (review O3). \`db push\` applies every pending file and
has no stop-at-version flag, so:
  - On staging: npm run supabase -- db push --dry-run --up-to <version> --db-url "$STAGING_DB_URL"
    then the same without --dry-run. The wrapper pushes from a temporary directory holding only
    the files up to <version>.
  - On production (owner only; this wrapper refuses it): npm run supabase -- apply-plan
    --applied <last applied version> --up-to <version> --route a|b writes a POSIX sh script to
    a new private temporary file and prints its path; it runs nothing. The owner reads it and
    runs it with sh <file> from any shell (sh, bash and zsh alike; never paste it). It asks for
    the URL with input hidden and stops on an empty one, then:
      route a: copies config.toml and the files up to <version> (none later) into an owner-only
               directory, runs db push --workdir <that directory> --dry-run, stops unless the
               dry run lists every new version and no earlier one, asks for "yes", then pushes;
      route b: stops unless the history (supabase_migrations.schema_migrations) ends at
               --applied, asks for "yes", applies each new file with
                 psql "$DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/<file>
               and records exactly those versions with
                 npx --no-install supabase migration repair --db-url "$DB_URL" --status applied <versions...>
    and both end with migration list. Example for production today: --applied 20260921210100
    --up-to 20260923000000 --route a applies v2 and v3 only.
`;

class SafeSupabaseError extends Error {}
const refuse = message => { throw new SafeSupabaseError(`Refusing supabase command: ${message}`); };

// Design M10 / runbook D3: 20261212000000 alone changes mutate_journey_v3 for every v3 write and
// shelves each writer-less v3 row as 'replaced', so it must go in with 20261213000200
// (shelf_known_writer_only) in the same run. A range that ends between the two is refused.
const M10_FIRST = '20261212000000';
const M10_PAIR = '20261213000200';
export function refuseSplitM10(upTo, applied = '00000000000000') {
  if (applied < M10_FIRST && upTo >= M10_FIRST && upTo < M10_PAIR) {
    refuse(`M10: ${M10_FIRST} must be applied in the same run as ${M10_PAIR}_shelf_known_writer_only; use --up-to ${M10_PAIR} or later, or stop before ${M10_FIRST}.`);
  }
}

function readLinkedProjectRef(rootDir) {
  const refPath = join(rootDir, 'supabase/.temp/project-ref');
  if (!existsSync(refPath)) return null;
  const raw = readFileSync(refPath, 'utf8').trim();
  return raw || null;
}

/** Returns [{ file, keys:Set }] for the .env files the CLI would read from the checkout. */
function readCliEnvFiles(rootDir) {
  const found = [];
  for (const dir of [rootDir, join(rootDir, 'supabase')]) {
    for (const name of CLI_ENV_FILES) {
      const path = join(dir, name);
      let text;
      try { text = readFileSync(path, 'utf8'); } catch { continue; }
      // Only variable names are kept; values (passwords) are never retained or printed.
      const keys = new Set();
      for (const line of text.split(/\r?\n/)) {
        const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
        if (match) keys.add(match[1]);
      }
      found.push({ file: path.slice(rootDir.length).replace(/^\/+/, ''), keys });
    }
  }
  return found;
}

/** True when the production ref appears in the value as written or after percent-decoding (any depth). */
function hasProdRef(value, prodRef) {
  if (typeof value !== 'string') return false;
  let current = value;
  for (let depth = 0; depth < 6; depth++) {
    if (current.toLowerCase().includes(prodRef)) return true;
    const next = current.replace(/%([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    if (next === current) return false;
    current = next;
  }
  return true; // still changing after six rounds of decoding: treat as hostile
}

/** Splits argv into { command, flags: Map<flag, value|true>, positionals } using the spec's flag table. */
export function parseSupabaseArgs(args) {
  if (!Array.isArray(args) || args.length === 0 || args.some(arg => typeof arg !== 'string')) {
    refuse('no subcommand given. Run `npm run supabase -- help`.');
  }
  if (args.length === 1 && ['help', '--help', '-h'].includes(args[0])) return { command: 'help', flags: new Map(), positionals: [] };
  if (args[0].startsWith('-')) {
    refuse(`arguments must start with the subcommand, not ${JSON.stringify(args[0].split('=')[0])} (a global flag's value would shift the parse).`);
  }
  let command = args[0];
  let index = 1;
  if (GROUPS.has(args[0])) {
    if (!args[1] || args[1].startsWith('-')) refuse(`"${args[0]}" needs a subcommand.`);
    command = `${args[0]}:${args[1]}`;
    index = 2;
  }
  if (REFUSAL_HINTS[command]) refuse(`${command.replace(':', ' ')}: ${REFUSAL_HINTS[command]}.`);
  const spec = COMMANDS[command];
  if (!spec) refuse(`${command.replace(':', ' ')} is not on the wrapper's allowlist. Run \`npm run supabase -- help\`.`);

  const table = { ...GLOBAL_FLAGS, ...spec.flags };
  const flags = new Map();
  const positionals = [];
  for (let i = index; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('-') || arg === '-') {
      positionals.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq > 0 ? arg.slice(0, eq) : arg;
    if (REFUSED_FLAGS[name]) refuse(`${name}: ${REFUSED_FLAGS[name]}.`);
    const kind = table[name];
    if (!kind) refuse(`${name} is not an allowed flag for ${command.replace(':', ' ')}.`);
    if (flags.has(name)) refuse(`${name} is given more than once.`);
    if (kind === 'bool') {
      if (eq > 0) refuse(`${name} takes no value.`);
      flags.set(name, true);
      continue;
    }
    let value;
    if (eq > 0) value = arg.slice(eq + 1);
    else {
      value = args[i + 1];
      i++;
    }
    if (typeof value !== 'string' || value === '' || (eq < 0 && value.startsWith('-'))) refuse(`${name} needs a value.`);
    flags.set(name, value);
  }
  if (positionals.length && spec.positionals !== 'versions') {
    refuse(`unexpected argument ${JSON.stringify(positionals[0])} for ${command.replace(':', ' ')}.`);
  }
  return { command, flags, positionals, spec };
}

/**
 * Classifies a --db-url: loopback, or the staging project (direct host or pooler username). Throws otherwise.
 *
 * The Supabase CLI hands --db-url to pgx, which parses it differently from WHATWG URL in ways that
 * matter here: query parameters (host, hostaddr, port, user, dbname, service, ...) override the
 * authority, a host list (a,b) is several targets, and a string that does not start with the
 * lower-case scheme is read as key=value settings instead. So only the plain form both parsers read
 * the same way is accepted: one host, no fragment, no whitespace, and query keys from DB_URL_QUERY.
 */
export function classifyDbUrl(rawUrl, { prodRef, stagingRef }) {
  if (hasProdRef(rawUrl, prodRef)) refuse('--db-url targets the production project in wrangler.jsonc.');
  if (typeof rawUrl !== 'string' || !/^postgres(?:ql)?:\/\//.test(rawUrl)) {
    refuse('--db-url must start with postgresql:// or postgres:// (lower case).');
  }
  if (/[\x00-\x20\x7f-\x9f#]/.test(rawUrl)) refuse('--db-url must not contain whitespace, control characters or a # fragment.');
  let url;
  try { url = new URL(rawUrl); } catch { refuse('--db-url is not a valid postgresql:// URL.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) refuse('--db-url must use postgres:// or postgresql://.');
  const seenKeys = new Set();
  for (const [key, value] of url.searchParams) {
    const valid = DB_URL_QUERY[key];
    if (!valid) refuse(`--db-url query parameter ${JSON.stringify(key)} is not allowed (only ${Object.keys(DB_URL_QUERY).join(', ')}): the CLI would let it override the host, port, user or database.`);
    if (seenKeys.has(key)) refuse(`--db-url gives ${key} more than once.`);
    seenKeys.add(key);
    if (!valid(value)) refuse(`--db-url ${key} has an invalid value.`);
  }
  const host = url.hostname.toLowerCase();
  if (!host || /[%,]/.test(host)) refuse('--db-url must name one plain host (no host list, no percent-encoding).');
  if (LOOPBACK_HOSTS.has(host)) return { kind: 'loopback-db-url' };
  const hostRef = host.match(/^db\.([a-z0-9]{20})\.supabase\.co$/)?.[1] ?? null;
  const isPooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host);
  let user = '';
  try { user = decodeURIComponent(url.username || '').toLowerCase(); } catch { refuse('--db-url has an invalid username.'); }
  const userRef = user.match(/^[a-z0-9_-]+\.([a-z0-9]{20})$/)?.[1] ?? null;
  let ref = null;
  if (hostRef) {
    if (userRef && userRef !== hostRef) refuse('--db-url names two different projects.');
    ref = hostRef;
  } else if (isPooler) {
    if (!userRef) refuse('a pooler --db-url must use the username form postgres.<staging-ref>.');
    ref = userRef;
  } else {
    refuse('--db-url host is neither loopback, db.<ref>.supabase.co nor a Supabase pooler host.');
  }
  if (ref === prodRef) refuse('--db-url targets the production project in wrangler.jsonc.');
  if (!stagingRef) refuse('wrangler.staging.jsonc has no staging Supabase ref to compare --db-url with.');
  if (ref !== stagingRef) refuse('--db-url is not the staging project in wrangler.staging.jsonc.');
  return { kind: 'staging-db-url', ref };
}

/** Lists supabase/migrations as [{ version, file }] in filename order. */
export function listMigrations(rootDir = DEFAULT_ROOT) {
  return readdirSync(join(rootDir, 'supabase/migrations'))
    .filter(name => name.endsWith('.sql'))
    .sort()
    .map(file => {
      const match = file.match(MIGRATION_FILE_RE);
      if (!match) refuse(`supabase/migrations/${file} does not match <14-digit timestamp>_<name>.sql.`);
      return { version: match[1], file };
    });
}

function requireKnownVersion(version, migrations, label) {
  if (!VERSION_RE.test(version ?? '')) refuse(`${label} must be a 14-digit migration version.`);
  if (!migrations.some(m => m.version === version)) refuse(`${label} ${version} is not a file in supabase/migrations.`);
}

/**
 * Pure validator. Returns { allowed: true, subcommand, targetKind, targetRef?, upTo?, native? }
 * or throws an Error explaining the refusal. Never reaches the network.
 */
export function validateSupabaseCliCommand(
  args,
  { rootDir = DEFAULT_ROOT, env = process.env, linkedRef = undefined, envFiles = undefined } = {},
) {
  const prodRef = readProductionSupabaseRef(rootDir);
  if (Array.isArray(args) && args.some(arg => hasProdRef(arg, prodRef))) {
    refuse('an argument references the production project in wrangler.jsonc.');
  }
  const parsed = parseSupabaseArgs(args);
  const subcommand = parsed.command;
  if (subcommand === 'help') return { allowed: true, subcommand, targetKind: 'none' };

  const envDbUrl = typeof env?.SUPABASE_DB_URL === 'string' ? env.SUPABASE_DB_URL.trim() : '';
  if (hasProdRef(envDbUrl, prodRef)) refuse('SUPABASE_DB_URL targets the production project in wrangler.jsonc.');
  for (const name of [...REFUSED_ENV, 'SUPABASE_ENV']) {
    if (typeof env?.[name] === 'string' && env[name].trim()) {
      refuse(`${name} is set in the environment; unset it (the CLI would use it to pick a project or directory).`);
    }
  }
  for (const { file, keys } of envFiles ?? readCliEnvFiles(rootDir)) {
    const bad = REFUSED_ENV.find(name => keys.has(name));
    if (bad) refuse(`${file} sets ${bad}, which the CLI reads; remove it.`);
  }
  const linked = linkedRef !== undefined ? linkedRef : readLinkedProjectRef(rootDir);
  if (linked && linked.trim().toLowerCase() === prodRef && !['unlink', 'logout', 'apply-plan'].includes(subcommand)) {
    refuse('this checkout is linked to production (supabase/.temp/project-ref). Run `npm run supabase -- unlink` first (OD13).');
  }

  const { spec, flags, positionals } = parsed;
  const result = { allowed: true, subcommand, targetKind: 'none', ...(spec.native ? { native: true } : {}) };
  if ((flags.has('--help') || flags.has('-h')) && !spec.native) return { ...result, help: true };

  if (subcommand === 'migration:repair') {
    if (!positionals.length || positionals.some(v => !VERSION_RE.test(v))) refuse('migration repair needs one or more 14-digit versions.');
    if (!['applied', 'reverted'].includes(flags.get('--status'))) refuse('migration repair needs --status applied or --status reverted.');
  }
  if (subcommand === 'apply-plan') {
    const migrations = listMigrations(rootDir);
    requireKnownVersion(flags.get('--applied'), migrations, '--applied');
    requireKnownVersion(flags.get('--up-to'), migrations, '--up-to');
    if (flags.get('--up-to') <= flags.get('--applied')) refuse('--up-to must be later than --applied.');
    refuseSplitM10(flags.get('--up-to'), flags.get('--applied'));
    if (!APPLY_ROUTES.includes(flags.get('--route'))) {
      refuse('apply-plan needs --route a (db push from an owner-only directory) or --route b (psql per file, then migration repair); it writes one route per call.');
    }
    return { ...result, applied: flags.get('--applied'), upTo: flags.get('--up-to'), route: flags.get('--route') };
  }
  if (flags.has('--up-to')) {
    requireKnownVersion(flags.get('--up-to'), listMigrations(rootDir), '--up-to');
    refuseSplitM10(flags.get('--up-to'));
    result.upTo = flags.get('--up-to');
  }
  if (spec.target === 'none') return result;

  const dbUrl = flags.get('--db-url');
  const local = flags.get('--local') === true;
  if (dbUrl && local) refuse('pass either --db-url or --local, not both.');
  if (!dbUrl && !local) {
    refuse(`${subcommand.replace(':', ' ')} needs an explicit target: --local, or --db-url for staging (the CLI would otherwise use a link).`);
  }
  if (local) {
    if (spec.native) refuse(`${subcommand} needs --db-url.`);
    return { ...result, targetKind: 'local' };
  }
  const target = classifyDbUrl(dbUrl, { prodRef, stagingRef: readStagingConfig(rootDir)?.ref ?? null });
  if (spec.target === 'local' && target.kind !== 'loopback-db-url') {
    refuse(`${subcommand.replace(':', ' ')} runs only against --local or a loopback --db-url.`);
  }
  return { ...result, targetKind: target.kind, ...(target.ref ? { targetRef: target.ref } : {}) };
}

const shQuote = value => `'${String(value).replace(/'/g, `'\\''`)}'`;

/**
 * Owner route for applying (applied, upTo] to a database this wrapper refuses (review O3), as a
 * POSIX sh script for one route ('a' or 'b'). It is meant to be saved and run with `sh <file>`,
 * never pasted: it uses no bash-only builtins (so sh, dash, bash and zsh all run it the same way),
 * reads the URL with stty -echo + read -r, stops on an empty or non-postgres URL, and applies
 * nothing until a mechanical check of the target passes and the owner types yes.
 */
export function buildApplyPlan({ rootDir = DEFAULT_ROOT, applied, upTo, route }) {
  if (!APPLY_ROUTES.includes(route)) refuse('--route must be a or b.');
  const migrations = listMigrations(rootDir);
  requireKnownVersion(applied, migrations, '--applied');
  requireKnownVersion(upTo, migrations, '--up-to');
  if (upTo <= applied) refuse('--up-to must be later than --applied.');
  refuseSplitM10(upTo, applied);
  const subset = migrations.filter(m => m.version > applied && m.version <= upTo);
  const earlier = migrations.filter(m => m.version <= applied).map(m => m.version);
  const later = migrations.filter(m => m.version > upTo).map(m => m.version);
  const versions = subset.map(m => m.version).join(' ');
  const neededFiles = migrations.filter(m => m.version <= upTo).map(m => m.file);
  const stop = message => `echo ${shQuote(`${message}`)} >&2; exit 1`;
  const confirm = prompt => [
    `printf '%s' ${shQuote(prompt)}`,
    'ANSWER=',
    'IFS= read -r ANSWER || :',
    `if [ "$ANSWER" != yes ]; then ${stop('Stopped; nothing was applied.')}; fi`,
  ];

  const preamble = [
    '#!/bin/sh',
    `# Mythseal owner route ${route.toUpperCase()}, written by: npm run supabase -- apply-plan --applied ${applied} --up-to ${upTo} --route ${route}`,
    '# Owner only; never from an agent session. Save it, read it, then run it from any shell with: sh <this file>',
    '# (POSIX sh: sh, bash and zsh run it the same way; do not paste it into a terminal).',
    `# Applies, in order, only: ${subset.map(m => m.file).join(', ')}`,
    `# to a database whose migration history ends at ${applied}.`,
    later.length ? `# Leaves pending on purpose: ${later.join(', ')}.` : '# No later files exist.',
    '# Take and read back the dumps first (docs/RELEASE-NEXT.md B3).',
    'set -eu',
    `cd -- ${shQuote(resolve(rootDir))}`,
    '# The CLI reads these to pick a project or directory; this script names its own (M3).',
    'unset SUPABASE_PROJECT_ID SUPABASE_WORKDIR SUPABASE_PROFILE SUPABASE_ENV SUPABASE_DB_URL',
    `for f in ${neededFiles.join(' ')}; do`,
    '  if [ ! -f "supabase/migrations/$f" ]; then echo "supabase/migrations/$f is missing; stopped, nothing was run." >&2; exit 1; fi',
    'done',
    'OWNER_DIR=',
    'cleanup() {',
    '  if [ -t 0 ]; then stty echo 2>/dev/null || :; fi',
    '  if [ -n "$OWNER_DIR" ]; then rm -rf -- "$OWNER_DIR"; fi',
    '}',
    'trap cleanup EXIT',
    "trap 'cleanup; exit 130' INT TERM",
    "printf '%s' 'Database URL (input hidden; on an IPv4-only network use the session pooler, port 5432, sslmode=require): '",
    'if [ -t 0 ]; then stty -echo; fi',
    'DB_URL=',
    'IFS= read -r DB_URL || :',
    'if [ -t 0 ]; then stty echo; fi',
    "printf '\\n'",
    'case $DB_URL in',
    `  '') ${stop('The database URL is empty; stopped, nothing was run.')} ;;`,
    '  postgres://?*|postgresql://?*) ;;',
    `  *) ${stop('The database URL must start with postgresql://; stopped, nothing was run.')} ;;`,
    'esac',
  ];

  const routeA = [
    '# Route A: db push from an owner-only directory holding the files up to --up-to and nothing',
    '# later, so it cannot reach later ones. npx finds the pinned CLI in this checkout.',
    'OWNER_DIR=$(mktemp -d "${TMPDIR:-/tmp}/mythseal-owner-push.XXXXXX")',
    'mkdir -p "$OWNER_DIR/supabase/migrations"',
    'cp supabase/config.toml "$OWNER_DIR/supabase/"',
    'if [ -d supabase/templates ]; then cp -R supabase/templates "$OWNER_DIR/supabase/"; fi',
    `for f in ${neededFiles.join(' ')}; do cp "supabase/migrations/$f" "$OWNER_DIR/supabase/migrations/"; done`,
    "echo '== Dry run'",
    'if ! DRY=$(npx --no-install supabase db push --workdir "$OWNER_DIR" --dry-run --db-url "$DB_URL" 2>&1); then',
    `  printf '%s\\n' "$DRY"; ${stop('The dry run failed; stopped, nothing was applied.')}`,
    'fi',
    "printf '%s\\n' \"$DRY\"",
    `for v in ${versions}; do`,
    `  case $DRY in *"$v"*) ;; *) echo "The dry run does not list $v; stopped, nothing was applied." >&2; exit 1 ;; esac`,
    'done',
    `for v in ${earlier.join(' ')}; do`,
    `  case $DRY in *"$v"*) echo "The dry run lists $v, which the database should already hold; stopped, nothing was applied." >&2; exit 1 ;; esac`,
    'done',
    ...confirm(`The dry run lists exactly ${versions}. Type yes to apply them, anything else to stop: `),
    '# The CLI asks once more before it pushes.',
    'npx --no-install supabase db push --workdir "$OWNER_DIR" --db-url "$DB_URL"',
  ];

  const historyEnd = "psql \"$DB_URL\" -X -q -A -t -v ON_ERROR_STOP=1 -c \"select coalesce(max(version), 'none') from supabase_migrations.schema_migrations\"";
  const routeB = [
    '# Route B: psql per file in one transaction each, then record exactly these versions.',
    '# If a file fails, the files before it are applied but not recorded: record exactly those with',
    '# migration repair --status applied before anything else.',
    `END=$(${historyEnd})`,
    `if [ "$END" != ${applied} ]; then echo "The migration history ends at $END, not ${applied}; stopped, nothing was applied." >&2; exit 1; fi`,
    'npx --no-install supabase migration list --db-url "$DB_URL"',
    ...confirm(`The history ends at ${applied}. Type yes to apply ${versions} with psql and record them, anything else to stop: `),
    ...subset.map(m => `psql "$DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/${m.file}`),
    `npx --no-install supabase migration repair --db-url "$DB_URL" --status applied ${versions}`,
    `END=$(${historyEnd})`,
    `if [ "$END" != ${upTo} ]; then echo "The migration history ends at $END, not ${upTo}; read migration list before anything else." >&2; exit 1; fi`,
  ];

  return [
    ...preamble,
    ...(route === 'a' ? routeA : routeB),
    `echo ${shQuote(`== Migration history now: it must end at ${upTo}${later.length ? ` and still show ${later.join(', ')} as local only` : ''}.`)}`,
    'npx --no-install supabase migration list --db-url "$DB_URL"',
    '',
  ].join('\n');
}

/** Writes the owner route to a new private file and returns its path; nothing is run. */
export function writeApplyPlan({ rootDir = DEFAULT_ROOT, applied, upTo, route, tmpRoot = tmpdir() }) {
  const plan = buildApplyPlan({ rootDir, applied, upTo, route });
  const dir = mkdtempSync(join(tmpRoot, 'mythseal-apply-plan-'));
  const file = join(dir, `apply-${applied}-to-${upTo}-route-${route}.sh`);
  writeFileSync(file, plan, { mode: 0o600, flag: 'wx' });
  return { file, plan };
}

/** Copies config.toml, templates and the files up to `upTo` into a fresh temporary workdir. */
export function prepareSubsetWorkdir({ rootDir = DEFAULT_ROOT, upTo, tmpRoot = tmpdir() }) {
  const migrations = listMigrations(rootDir);
  requireKnownVersion(upTo, migrations, '--up-to');
  const dir = mkdtempSync(join(tmpRoot, 'mythseal-supabase-subset-'));
  mkdirSync(join(dir, 'supabase/migrations'), { recursive: true });
  copyFileSync(join(rootDir, 'supabase/config.toml'), join(dir, 'supabase/config.toml'));
  if (existsSync(join(rootDir, 'supabase/templates'))) {
    cpSync(join(rootDir, 'supabase/templates'), join(dir, 'supabase/templates'), { recursive: true });
  }
  const included = migrations.filter(m => m.version <= upTo);
  for (const { file } of included) {
    copyFileSync(join(rootDir, 'supabase/migrations', file), join(dir, 'supabase/migrations', file));
  }
  return { dir, versions: included.map(m => m.version) };
}

/** Idempotent create-or-update of vault mythseal_rpc_proof_key (config W1); prints a status, never the key. */
export function buildVaultRpcProofKeySql(key, { schema = 'vault' } = {}) {
  if (typeof key !== 'string' || !RPC_PROOF_KEY_RE.test(key)) {
    refuse('the RPC proof key must be 32-512 characters of hex or base64 (for example openssl rand -hex 32).');
  }
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) refuse('invalid Vault schema name.');
  const literal = `'${key}'`; // RPC_PROOF_KEY_RE excludes quotes and backslashes.
  return `
do $mythseal_vault$
declare
  v_id uuid;
begin
  select id into v_id from ${schema}.secrets where name = 'mythseal_rpc_proof_key';
  if v_id is null then
    perform ${schema}.create_secret(${literal}, 'mythseal_rpc_proof_key', 'Mythseal deletion RPC proof key (Worker RPC_PROOF_KEY)');
    perform pg_catalog.set_config('mythseal.vault_action', 'created', false);
  else
    perform ${schema}.update_secret(v_id, ${literal});
    perform pg_catalog.set_config('mythseal.vault_action', 'updated', false);
  end if;
end
$mythseal_vault$;
select pg_catalog.current_setting('mythseal.vault_action') || ':' ||
  case when (select count(*) from ${schema}.decrypted_secrets
              where name = 'mythseal_rpc_proof_key' and decrypted_secret = ${literal}) = 1
       then 'verified' else 'mismatch' end;
`.trim();
}

function pgEnvFromUrl(rawUrl, env) {
  const url = new URL(rawUrl);
  const pgEnv = Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('PG')));
  pgEnv.PGHOST = url.hostname.replace(/^\[|\]$/g, '');
  pgEnv.PGPORT = url.port || '5432';
  pgEnv.PGDATABASE = decodeURIComponent(url.pathname.replace(/^\//, '')) || 'postgres';
  pgEnv.PGUSER = decodeURIComponent(url.username);
  if (url.password) pgEnv.PGPASSWORD = decodeURIComponent(url.password);
  pgEnv.PGPASSFILE = devNull;
  pgEnv.PGSERVICEFILE = devNull;
  pgEnv.PGCONNECT_TIMEOUT = '15';
  pgEnv.PGSSLMODE = url.searchParams.get('sslmode') || (LOOPBACK_HOSTS.has(url.hostname) ? 'disable' : 'require');
  return pgEnv;
}

function childCliEnv(env) {
  const child = { ...env, SUPABASE_NO_UPDATE_NOTIFIER: '1', SUPABASE_TELEMETRY_DISABLED: '1' };
  for (const name of [...REFUSED_ENV, 'SUPABASE_ENV', 'SUPABASE_DB_URL']) delete child[name];
  return child;
}

async function readAllStdin() {
  if (process.stdin.isTTY) refuse('pipe the key on stdin, for example: printf \'%s\' "$STG_RPC_PROOF_KEY" | npm run supabase -- vault-rpc-proof-key --db-url "$STAGING_DB_URL"');
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

export async function runSafeSupabase(args = process.argv.slice(2), {
  rootDir = DEFAULT_ROOT,
  env = process.env,
  spawn = spawnSync,
  readStdin = readAllStdin,
  log = message => console.log(message),
  tmpRoot = tmpdir(),
} = {}) {
  const checked = validateSupabaseCliCommand(args, { rootDir, env });
  if (checked.subcommand === 'help') {
    log(SUPABASE_SAFE_HELP);
    return 0;
  }
  const { flags } = parseSupabaseArgs(args);
  if (checked.subcommand === 'apply-plan') {
    const { file } = writeApplyPlan({ rootDir, applied: checked.applied, upTo: checked.upTo, route: checked.route, tmpRoot });
    log([
      `Wrote owner route ${checked.route.toUpperCase()} (nothing was run) to:`,
      `  ${file}`,
      'Read it, then run it yourself from any shell (it is POSIX sh; do not paste it):',
      `  sh ${shQuote(file)}`,
      'It asks for the database URL (hidden), stops on an empty URL, checks the target before',
      'applying, and applies nothing until you type yes. Delete the file afterwards.',
    ].join('\n'));
    return 0;
  }
  if (checked.subcommand === 'vault-rpc-proof-key') {
    const key = String(await readStdin()).replace(/\r?\n$/, '');
    const sql = buildVaultRpcProofKeySql(key);
    const res = spawn('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'], {
      cwd: rootDir, env: pgEnvFromUrl(flags.get('--db-url'), env), input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    });
    const out = String(res.stdout ?? '').trim();
    if (res.error || res.status !== 0 || !/^(created|updated):verified$/.test(out)) {
      // Never echo psql output: a failed statement can quote the key.
      refuse('the Vault update did not verify; check the URL and that supabase_vault is installed, then retry.');
    }
    log(`Vault mythseal_rpc_proof_key ${out.split(':')[0]} and read back (${checked.targetKind}). Set the same bytes as the Worker's RPC_PROOF_KEY.`);
    return 0;
  }

  const bin = join(rootDir, 'node_modules/.bin/supabase');
  let cliArgs = args;
  let workdir = null;
  if (checked.upTo) {
    const subset = prepareSubsetWorkdir({ rootDir, upTo: checked.upTo, tmpRoot });
    workdir = subset.dir;
    const upToIndex = args.findIndex(arg => arg === '--up-to' || arg.startsWith('--up-to='));
    cliArgs = args.filter((_, i) => i !== upToIndex && !(args[upToIndex] === '--up-to' && i === upToIndex + 1));
    cliArgs = [...cliArgs, '--workdir', workdir];
    log(`Pushing only ${subset.versions.length} files, up to ${checked.upTo}, from a temporary directory.`);
  }
  try {
    const res = spawn(bin, cliArgs, { cwd: rootDir, env: childCliEnv(env), stdio: 'inherit' });
    if (res.error) throw res.error;
    return res.status ?? 1;
  } finally {
    if (workdir) rmSync(workdir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = await runSafeSupabase();
  } catch (err) {
    console.error(err instanceof SafeSupabaseError ? err.message : `Supabase wrapper failed: ${err?.code ?? 'error'}`);
    process.exitCode = 1;
  }
}
