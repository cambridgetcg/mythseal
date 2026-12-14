#!/usr/bin/env node
// Owner-only helper to derive the Cloudflare Worker secret `REVIEW_CODE_HMAC`
// in the W6 `<64-hex hmac>.<16-hex key check>` format from hidden input
// (docs/HOSTING.md, docs/ACCOUNTS.md, docs/STAGING-RUNBOOK.md, server/auth-guard.mjs).
//
// Usage (run from the repo root, logged in with `npx wrangler login`):
//   node tools/review-code-hmac.mjs --put [--config wrangler.staging.jsonc]
//     Prompts with hidden input, derives and self-checks the value, and only then runs
//     `npx wrangler secret put REVIEW_CODE_HMAC`, handing it the value on stdin. If anything
//     fails or is cancelled, wrangler never runs, so an empty secret can never be stored.
//   v=$(node tools/review-code-hmac.mjs) && printf '%s' "$v" | npx wrangler secret put REVIEW_CODE_HMAC; unset v
//     The same, by hand. Never use a bare `node tools/review-code-hmac.mjs | npx wrangler ...`:
//     on a failure or Ctrl+C the pipe still runs wrangler, which stores an empty value.
//   node tools/review-code-hmac.mjs --stdin
//     Reads 3 lines (REVIEW_EMAIL, code, EMAIL_HMAC_KEY) from a pipe, e.g. from a password
//     manager's CLI. Refused when stdin is a terminal, because a terminal would echo them.
//
// Security rules:
// - Never accepts secrets on the command line (argv appears in process lists and shell history).
// - Prompts go to stderr with zero character echo; stdout emits ONLY the derived secret value,
//   and never to a terminal (the value plus EMAIL_HMAC_KEY allows an offline code search).
// - Never prints or logs REVIEW_EMAIL, the 6-digit review code, or EMAIL_HMAC_KEY.
// - Refuses easily guessed codes (one repeated digit, runs such as 123456, repeated pairs or
//   triples): the review window allows 8 wrong codes a day from any address.
// - Self-verifies the derived value through reviewPathConfig() and matchesReviewCredentials()
//   before writing it anywhere.

import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatReviewCodeSecret, reviewPathConfig } from '../server/auth-guard.mjs';
import { matchesReviewCredentials } from '../server/auth-proofs.mjs';

const REVIEW_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REVIEW_CODE_RE = /^\d{6}$/;
const REVIEW_SECRET_WITH_CHECK_RE = /^[0-9a-f]{64}\.[0-9a-f]{16}$/;
const MAX_STDIN_BYTES = 16 * 1024;
const BRACKETED_PASTE_RE = /\x1b\[20[01]~/g;
const WRANGLER_CONFIG_RE = /^(?!.*\.\.)[A-Za-z0-9._/-]{1,200}\.jsonc?$/;

export class ReviewCodeHmacError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReviewCodeHmacError';
  }
}

const stop = message => { throw new ReviewCodeHmacError(message); };

export const USAGE = [
  'Usage:',
  '  node tools/review-code-hmac.mjs --put [--config wrangler.staging.jsonc]',
  '  v=$(node tools/review-code-hmac.mjs) && printf \'%s\' "$v" | npx wrangler secret put REVIEW_CODE_HMAC; unset v',
  '  node tools/review-code-hmac.mjs --stdin [--no-newline]   (3 lines from a pipe, never a terminal)',
  '',
  'Derives REVIEW_CODE_HMAC (<64-hex hmac>.<16-hex key check>) for OD9(b) App Review sign-in.',
  'Reads REVIEW_EMAIL, 6-digit review code, and EMAIL_HMAC_KEY from hidden TTY input (or 3 lines',
  'with --stdin). Secrets are never accepted via command-line arguments and are never echoed.',
  '--put runs `npx wrangler secret put REVIEW_CODE_HMAC` only after a successful derive and self-check.',
  'Never pipe the bare tool into wrangler: a failed or cancelled run would store an empty secret.',
].join('\n');

export function parseArgs(argv = []) {
  const opts = { help: false, stdin: false, noNewline: false, put: false, config: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--stdin') opts.stdin = true;
    else if (arg === '--no-newline') opts.noNewline = true;
    else if (arg === '--put') opts.put = true;
    else if (arg === '--config') {
      const value = argv[i + 1];
      // Never echo `value`: a mistyped secret could land here.
      if (typeof value !== 'string' || !WRANGLER_CONFIG_RE.test(value)) {
        stop('--config needs a wrangler config file name such as wrangler.staging.jsonc.');
      }
      opts.config = value;
      i += 1;
    } else {
      // Never echo `arg` in case the caller mistakenly passed a secret on argv.
      stop('Unexpected argument. Secrets must never be passed on the command line; run interactively in a TTY or pass --stdin.');
    }
  }
  if (opts.config && !opts.put) stop('--config is only used with --put.');
  return opts;
}

/** True for codes a guesser tries first: one repeated digit, a run up or down (012345,
 * 987654, 890123 wraps), or a repeated pair or triple (121212, 123123). */
export function isWeakReviewCode(code) {
  if (!REVIEW_CODE_RE.test(code)) return false;
  const d = [...code].map(Number);
  const steps = d.slice(1).map((v, i) => (v - d[i] + 10) % 10);
  if (steps.every(s => s === 0) || steps.every(s => s === 1) || steps.every(s => s === 9)) return true;
  if (code.slice(0, 2).repeat(3) === code || code.slice(0, 3).repeat(2) === code) return true;
  return false;
}

export function normalizeReviewEmail(email) {
  if (typeof email !== 'string') stop('REVIEW_EMAIL is required.');
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || normalizedEmail.length > 254 || !REVIEW_EMAIL_RE.test(normalizedEmail)) {
    stop('REVIEW_EMAIL must be a valid email address (at most 254 characters).');
  }
  return normalizedEmail;
}

export function normalizeReviewCode(code) {
  if (typeof code !== 'string') stop('Review code is required.');
  const normalizedCode = code.trim();
  if (!REVIEW_CODE_RE.test(normalizedCode)) {
    stop('Review code must be exactly 6 ASCII digits.');
  }
  if (isWeakReviewCode(normalizedCode)) {
    stop('Review code is too easy to guess (a repeated digit, a run like 123456, or a repeated pair or triple). Pick 6 random digits.');
  }
  return normalizedCode;
}

export async function deriveReviewCodeSecret({ email, code, emailHmacKey } = {}) {
  const normalizedEmail = normalizeReviewEmail(email);
  const normalizedCode = normalizeReviewCode(code);

  if (typeof emailHmacKey !== 'string' || emailHmacKey.trim() === '') {
    stop('EMAIL_HMAC_KEY is required.');
  }
  if (emailHmacKey !== emailHmacKey.trim()) {
    stop('EMAIL_HMAC_KEY must not contain leading or trailing whitespace.');
  }

  const secret = await formatReviewCodeSecret(emailHmacKey, normalizedEmail, normalizedCode);
  if (!REVIEW_SECRET_WITH_CHECK_RE.test(secret)) {
    stop('Derived REVIEW_CODE_HMAC did not match the expected <64-hex>.<16-hex> format.');
  }

  // Self-verify round-trip against the live Worker config and credential verifier.
  const dummyPassword = 'self-check-placeholder-password-32ch';
  const cfg = await reviewPathConfig({
    EMAIL_HMAC_KEY: emailHmacKey,
    REVIEW_EMAIL: normalizedEmail,
    REVIEW_CODE_HMAC: secret,
    REVIEW_PASSWORD: dummyPassword,
  });
  if (cfg.state !== 'ready' || !cfg.codeHmac) {
    stop(`Derived REVIEW_CODE_HMAC failed reviewPathConfig self-check (state=${cfg.state}).`);
  }
  const matched = await matchesReviewCredentials(
    {
      EMAIL_HMAC_KEY: emailHmacKey,
      REVIEW_EMAIL: normalizedEmail,
      REVIEW_CODE_HMAC: cfg.codeHmac,
      REVIEW_PASSWORD: dummyPassword,
    },
    normalizedEmail,
    normalizedCode,
  );
  if (!matched) {
    stop('Derived REVIEW_CODE_HMAC failed matchesReviewCredentials self-check.');
  }

  return {
    secret,
    shortKeyWarning: emailHmacKey.length < 32,
  };
}

/** Reads a single hidden line from a TTY stream without echoing any characters. */
export function readHiddenLine(input, promptOut, promptText, state = { skipLeadingLf: false, pending: '' }) {
  return new Promise((resolve, reject) => {
    const chars = [];
    const hasRawMode = typeof input.setRawMode === 'function';
    const wasRaw = hasRawMode ? Boolean(input.isRaw) : false;
    let settled = false;

    const cleanup = () => {
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onError);
      if (hasRawMode) {
        try { input.setRawMode(wasRaw); } catch {}
      }
      if (typeof input.pause === 'function') input.pause();
    };

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      promptOut.write('\n');
      if (err) reject(err);
      else resolve(value);
    };

    const onError = err => finish(err instanceof Error ? err : new ReviewCodeHmacError('Failed to read hidden input.'));

    const onEnd = () => {
      if (chars.length > 0) finish(null, chars.join(''));
      else finish(new ReviewCodeHmacError('Unexpected end of input before completing hidden prompts.'));
    };

    const onData = raw => {
      const text = (typeof raw === 'string' ? raw : raw.toString('utf8')).replace(BRACKETED_PASTE_RE, '');
      for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        const code = ch.charCodeAt(0);
        if (state.skipLeadingLf) {
          state.skipLeadingLf = false;
          if (ch === '\n') continue;
        }
        if (ch === '\x03') {
          finish(new ReviewCodeHmacError('Aborted by user.'));
          return;
        }
        if (ch === '\x04') {
          if (chars.length > 0) finish(null, chars.join(''));
          else finish(new ReviewCodeHmacError('Unexpected end of input before completing hidden prompts.'));
          return;
        }
        if (ch === '\r' || ch === '\n') {
          let rest = i + 1;
          if (ch === '\r') {
            if (text[i + 1] === '\n') rest = i + 2;
            else if (i + 1 >= text.length) state.skipLeadingLf = true;
          }
          // Keep what was pasted past this line for the next prompt.
          state.pending = text.slice(rest);
          finish(null, chars.join(''));
          return;
        }
        if (ch === '\x7f' || ch === '\x08') {
          chars.pop();
          continue;
        }
        if (code < 0x20) continue;
        chars.push(ch);
      }
    };

    promptOut.write(promptText);
    if (hasRawMode) input.setRawMode(true);
    if (typeof input.resume === 'function') input.resume();
    input.on('data', onData);
    input.on('end', onEnd);
    input.on('error', onError);
    const carried = state.pending || '';
    state.pending = '';
    if (carried) onData(carried);
  });
}

/** Hands the value to `npx wrangler secret put REVIEW_CODE_HMAC` on stdin. Runs only after a
 * successful derive and self-check, so a failure or cancel can never store an empty secret. */
export function putReviewCodeSecret(secret, { config = null, spawnImpl = spawn } = {}) {
  const args = ['wrangler', 'secret', 'put', 'REVIEW_CODE_HMAC'];
  if (config) args.push('--config', config);
  return new Promise((resolvePut, reject) => {
    let child;
    try {
      child = spawnImpl('npx', args, { stdio: ['pipe', 'inherit', 'inherit'] });
    } catch {
      reject(new ReviewCodeHmacError('Could not start npx wrangler secret put.'));
      return;
    }
    child.on('error', () => reject(new ReviewCodeHmacError('Could not start npx wrangler secret put.')));
    child.on('close', code => {
      if (code === 0) resolvePut();
      else reject(new ReviewCodeHmacError(`npx wrangler secret put exited with ${code}; REVIEW_CODE_HMAC may not be set.`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(secret);
  });
}

/** Reads exactly 3 newline-separated lines from non-TTY stdin (`--stdin` mode). */
export function readLinesFromStdin(input) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      input.off('data', onData);
      input.off('end', onEnd);
      input.off('error', onError);
      if (err) reject(err);
      else resolve(value);
    };

    const onError = err => finish(err instanceof Error ? err : new ReviewCodeHmacError('Failed to read stdin.'));
    const onData = chunk => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      totalBytes += buf.length;
      if (totalBytes > MAX_STDIN_BYTES) {
        finish(new ReviewCodeHmacError(`Stdin input exceeds ${MAX_STDIN_BYTES} bytes.`));
        return;
      }
      chunks.push(buf);
    };
    const onEnd = () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const lines = raw.split(/\r?\n/);
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
      if (lines.length !== 3) {
        finish(new ReviewCodeHmacError('Expected exactly 3 lines on stdin: REVIEW_EMAIL, 6-digit review code, and EMAIL_HMAC_KEY.'));
        return;
      }
      finish(null, { email: lines[0], code: lines[1], emailHmacKey: lines[2] });
    };

    if (typeof input.resume === 'function') input.resume();
    input.on('data', onData);
    input.on('end', onEnd);
    input.on('error', onError);
  });
}

export async function runReviewCodeHmac({
  args = [],
  stdin = process.stdin,
  stdout = process.stdout,
  stderr = process.stderr,
  spawnImpl = spawn,
} = {}) {
  const opts = parseArgs(args);
  if (opts.help) {
    stderr.write(`${USAGE}\n`);
    return { help: true, secret: null };
  }

  if (!opts.put && stdout.isTTY) {
    stop('Refusing to print REVIEW_CODE_HMAC to the terminal. Use --put, or capture it: v=$(node tools/review-code-hmac.mjs) && printf \'%s\' "$v" | npx wrangler secret put REVIEW_CODE_HMAC; unset v');
  }

  let inputs;
  if (opts.stdin) {
    if (stdin.isTTY) {
      stop('--stdin needs piped input, because a terminal would echo what you type. Run without --stdin for hidden prompts.');
    }
    inputs = await readLinesFromStdin(stdin);
  } else {
    if (!stdin.isTTY) {
      stop('Interactive hidden input requires a TTY. Run in a terminal, or pass --stdin to read 3 lines (REVIEW_EMAIL, 6-digit code, EMAIL_HMAC_KEY).');
    }
    const ttyState = { skipLeadingLf: false, pending: '' };
    const email = await readHiddenLine(stdin, stderr, 'REVIEW_EMAIL (hidden): ', ttyState);
    normalizeReviewEmail(email);
    const code = await readHiddenLine(stdin, stderr, '6-digit review code (hidden): ', ttyState);
    normalizeReviewCode(code);
    const emailHmacKey = await readHiddenLine(stdin, stderr, 'EMAIL_HMAC_KEY (hidden): ', ttyState);
    inputs = { email, code, emailHmacKey };
  }

  const { secret, shortKeyWarning } = await deriveReviewCodeSecret(inputs);
  if (shortKeyWarning) {
    stderr.write('Note: EMAIL_HMAC_KEY is shorter than 32 characters; production keys should be 32+ random characters.\n');
  }

  if (opts.put) {
    if (stderr.isTTY) stderr.write('Derived and verified REVIEW_CODE_HMAC; handing it to npx wrangler secret put.\n');
    await putReviewCodeSecret(secret, { config: opts.config, spawnImpl });
    return { help: false, secret, put: true };
  }

  // stdout is never a terminal here, so the value is written without a newline for wrangler.
  stdout.write(secret);
  if (stderr.isTTY) {
    stderr.write('Derived and verified REVIEW_CODE_HMAC (<64-hex>.<16-hex>).\n');
  }
  return { help: false, secret };
}

const sameFile = (a, b) => {
  try { return realpathSync(a) === realpathSync(b); } catch { return a === b; }
};
const isDirectRun = Boolean(process.argv[1]) && sameFile(fileURLToPath(import.meta.url), resolve(process.argv[1]));
if (isDirectRun) {
  runReviewCodeHmac({ args: process.argv.slice(2) }).catch(err => {
    const message = err instanceof ReviewCodeHmacError ? err.message : 'Failed to derive REVIEW_CODE_HMAC.';
    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  });
}
