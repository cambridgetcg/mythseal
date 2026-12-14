import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeReviewKeyCheck,
  formatReviewCodeSecret,
  reviewPathConfig,
} from '../server/auth-guard.mjs';
import { computeReviewCodeHmac, matchesReviewCredentials } from '../server/auth-proofs.mjs';
import {
  ReviewCodeHmacError,
  deriveReviewCodeSecret,
  isWeakReviewCode,
  parseArgs,
  putReviewCodeSecret,
  runReviewCodeHmac,
} from '../tools/review-code-hmac.mjs';

const TOOL_PATH = fileURLToPath(new URL('../tools/review-code-hmac.mjs', import.meta.url));
const TEST_EMAIL = 'review-bot@example.invalid';
const TEST_CODE = '482913';
const TEST_KEY = 'synthetic-review-email-hmac-key-for-unit-tests-0123456789';

function createBufferStream({ isTTY = false } = {}) {
  const chunks = [];
  return {
    isTTY,
    write(chunk) {
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    },
    text() {
      return chunks.join('');
    },
  };
}

function createMockTtyInput() {
  const stream = new PassThrough();
  stream.isTTY = true;
  stream.isRaw = false;
  stream.rawTransitions = [];
  stream.setRawMode = flag => {
    stream.isRaw = Boolean(flag);
    stream.rawTransitions.push(stream.isRaw);
  };
  return stream;
}

test('deriveReviewCodeSecret produces exact W6 <64-hex>.<16-hex> secret verified by Worker config and credential check', async () => {
  const { secret, shortKeyWarning } = await deriveReviewCodeSecret({
    email: '  Review-Bot@Example.Invalid  ',
    code: ` ${TEST_CODE} `,
    emailHmacKey: TEST_KEY,
  });
  assert.equal(shortKeyWarning, false);

  const expected = await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE);
  assert.equal(secret, expected);
  assert.match(secret, /^[0-9a-f]{64}\.[0-9a-f]{16}$/);

  const [hmacPart, keyCheckPart] = secret.split('.');
  assert.equal(hmacPart, await computeReviewCodeHmac(TEST_KEY, TEST_EMAIL, TEST_CODE));
  assert.equal(keyCheckPart, await computeReviewKeyCheck(TEST_KEY));

  const env = {
    EMAIL_HMAC_KEY: TEST_KEY,
    REVIEW_EMAIL: TEST_EMAIL,
    REVIEW_CODE_HMAC: secret,
    REVIEW_PASSWORD: 'synthetic-review-password-32-chars!!',
  };
  const cfg = await reviewPathConfig(env);
  assert.equal(cfg.state, 'ready');
  assert.equal(cfg.email, TEST_EMAIL);
  assert.equal(cfg.codeHmac, hmacPart);
  assert.equal(await matchesReviewCredentials({ ...env, REVIEW_CODE_HMAC: cfg.codeHmac }, TEST_EMAIL, TEST_CODE), true);
  assert.equal(await matchesReviewCredentials({ ...env, REVIEW_CODE_HMAC: cfg.codeHmac }, TEST_EMAIL, '000000'), false);
});

test('deriveReviewCodeSecret flags short keys and rejects malformed inputs without echoing secrets', async () => {
  const short = await deriveReviewCodeSecret({
    email: TEST_EMAIL,
    code: TEST_CODE,
    emailHmacKey: 'short-test-key-16',
  });
  assert.equal(short.shortKeyWarning, true);

  const secretEmail = 'not-an-email-SENSITIVE-TOKEN';
  await assert.rejects(
    deriveReviewCodeSecret({ email: secretEmail, code: TEST_CODE, emailHmacKey: TEST_KEY }),
    err => err instanceof ReviewCodeHmacError && !err.message.includes(secretEmail),
  );

  for (const badCode of ['', '12345', '1234567', '12ab56']) {
    await assert.rejects(
      deriveReviewCodeSecret({ email: TEST_EMAIL, code: badCode, emailHmacKey: TEST_KEY }),
      err => err instanceof ReviewCodeHmacError && (!badCode || !err.message.includes(badCode)),
    );
  }

  const paddedKey = ' secret-key-with-leading-space-999 ';
  await assert.rejects(
    deriveReviewCodeSecret({ email: TEST_EMAIL, code: TEST_CODE, emailHmacKey: paddedKey }),
    err => err instanceof ReviewCodeHmacError && !err.message.includes('secret-key-with-leading-space'),
  );

  await assert.rejects(
    deriveReviewCodeSecret({ email: TEST_EMAIL, code: TEST_CODE, emailHmacKey: '   ' }),
    ReviewCodeHmacError,
  );
});

test('parseArgs accepts safe flags and rejects argv secrets without echoing them', () => {
  const base = { help: false, stdin: false, noNewline: false, put: false, config: null };
  assert.deepEqual(parseArgs([]), base);
  assert.deepEqual(parseArgs(['--help']), { ...base, help: true });
  assert.deepEqual(parseArgs(['-h']), { ...base, help: true });
  assert.deepEqual(parseArgs(['--stdin', '--no-newline']), { ...base, stdin: true, noNewline: true });
  assert.deepEqual(parseArgs(['--put']), { ...base, put: true });
  assert.deepEqual(parseArgs(['--put', '--config', 'wrangler.staging.jsonc']), { ...base, put: true, config: 'wrangler.staging.jsonc' });
  for (const bad of [['--put', '--config'], ['--put', '--config', 'LEAKED;rm'], ['--put', '--config', '../x.jsonc'], ['--put', '--config', 'secret-value-123']]) {
    assert.throws(() => parseArgs(bad), err => err instanceof ReviewCodeHmacError && !err.message.includes(bad[2] ?? '\u0000'));
  }
  assert.throws(() => parseArgs(['--config', 'wrangler.jsonc']), /only used with --put/);

  for (const bad of ['--key=LEAKED_SECRET_KEY', 'LEAKED_POSITIONAL', '--code', '482913']) {
    assert.throws(
      () => parseArgs([bad]),
      err => err instanceof ReviewCodeHmacError && !err.message.includes(bad),
    );
  }
});

test('runReviewCodeHmac reads hidden TTY prompts with zero echo, backspace/paste support, and raw stdout when piped', async () => {
  const stdin = createMockTtyInput();
  const stdout = createBufferStream({ isTTY: false });
  const stderrChunks = [];
  let promptCount = 0;

  const stderr = {
    isTTY: true,
    write(chunk) {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      stderrChunks.push(text);
      if (text.includes('REVIEW_EMAIL')) {
        promptCount += 1;
        // Type with a typo + Backspace (\x7f) and CRLF split across chunks.
        queueMicrotask(() => {
          stdin.write(`${TEST_EMAIL}X\x7f\r`);
        });
      } else if (text.includes('6-digit review code')) {
        promptCount += 1;
        // Leading LF from previous CRLF + ignored control char + valid 6-digit code.
        queueMicrotask(() => {
          stdin.write(`\n\x01${TEST_CODE}\r\n`);
        });
      } else if (text.includes('EMAIL_HMAC_KEY')) {
        promptCount += 1;
        // Bracketed paste around key.
        queueMicrotask(() => {
          stdin.write(`\x1b[200~${TEST_KEY}\x1b[201~\r`);
        });
      }
      return true;
    },
  };

  const result = await runReviewCodeHmac({ args: [], stdin, stdout, stderr });
  const expected = await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE);
  const keyCheck = await computeReviewKeyCheck(TEST_KEY);

  assert.equal(promptCount, 3);
  assert.equal(result.secret, expected);
  // Piped stdout (isTTY: false) omits trailing newline for `wrangler secret put`.
  assert.equal(stdout.text(), expected);
  assert.equal(stdin.isRaw, false, 'raw mode is restored after hidden prompts');
  assert.deepEqual(stdin.rawTransitions, [true, false, true, false, true, false]);

  const errText = stderrChunks.join('');
  assert.equal(errText.includes(TEST_EMAIL), false, 'email never echoed to stderr');
  assert.equal(errText.includes(TEST_CODE), false, 'review code never echoed to stderr');
  assert.equal(errText.includes(TEST_KEY), false, 'HMAC key never echoed to stderr');
  assert.equal(errText.includes(expected), false, 'derived secret never written to stderr');
  assert.equal(errText.includes(keyCheck), false, 'key check never written to stderr');
});

test('runReviewCodeHmac aborts cleanly on Ctrl+C and restores TTY raw mode', async () => {
  const stdin = createMockTtyInput();
  const stdout = createBufferStream({ isTTY: false });
  const stderr = {
    isTTY: true,
    write(chunk) {
      if (String(chunk).includes('REVIEW_EMAIL')) {
        queueMicrotask(() => stdin.write('partial-secret\x03'));
      }
      return true;
    },
  };

  await assert.rejects(
    runReviewCodeHmac({ args: [], stdin, stdout, stderr }),
    err => err instanceof ReviewCodeHmacError && /Aborted/.test(err.message),
  );
  assert.equal(stdin.isRaw, false, 'raw mode restored on Ctrl+C abort');
  assert.equal(stdout.text(), '', 'nothing written to stdout on abort');
});

test('CLI subprocess: --stdin derives exact secret with no trailing newline and rejects unsafe invocations', async () => {
  const expected = await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE);

  // 1. Valid 3-line CRLF stdin with --stdin.
  const ok = spawnSync(process.execPath, [TOOL_PATH, '--stdin'], {
    input: `${TEST_EMAIL}\r\n${TEST_CODE}\r\n${TEST_KEY}\r\n`,
    encoding: 'utf8',
  });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, expected);
  assert.equal(ok.stderr.includes(TEST_KEY), false);
  assert.equal(ok.stderr.includes(TEST_CODE), false);
  assert.equal(ok.stderr.includes(TEST_EMAIL), false);

  // 2. Non-TTY stdin without --stdin fails closed.
  const noFlag = spawnSync(process.execPath, [TOOL_PATH], {
    input: `${TEST_EMAIL}\n${TEST_CODE}\n${TEST_KEY}\n`,
    encoding: 'utf8',
  });
  assert.equal(noFlag.status, 1);
  assert.equal(noFlag.stdout, '');
  assert.match(noFlag.stderr, /requires a TTY|--stdin/);

  // 3. Argv secret rejected without echoing secret.
  const argvSecret = spawnSync(process.execPath, [TOOL_PATH, '--key=DO_NOT_ECHO_ME_12345'], {
    input: '',
    encoding: 'utf8',
  });
  assert.equal(argvSecret.status, 1);
  assert.equal(argvSecret.stdout, '');
  assert.equal(argvSecret.stderr.includes('DO_NOT_ECHO_ME_12345'), false);
  assert.match(argvSecret.stderr, /never be passed on the command line/i);

  // 4. Wrong line count fails closed without echoing lines.
  const twoLines = spawnSync(process.execPath, [TOOL_PATH, '--stdin'], {
    input: `${TEST_EMAIL}\n${TEST_CODE}\n`,
    encoding: 'utf8',
  });
  assert.equal(twoLines.status, 1);
  assert.equal(twoLines.stdout, '');
  assert.equal(twoLines.stderr.includes(TEST_EMAIL), false);
  assert.match(twoLines.stderr, /Expected exactly 3 lines/);

  // 5. --help exits 0 and writes usage to stderr only.
  const help = spawnSync(process.execPath, [TOOL_PATH, '--help'], {
    input: '',
    encoding: 'utf8',
  });
  assert.equal(help.status, 0);
  assert.equal(help.stdout, '');
  assert.match(help.stderr, /REVIEW_CODE_HMAC/);
});

function promptDriver(stdin, answers) {
  const seen = [];
  return {
    seen,
    stderr: {
      isTTY: true,
      write(chunk) {
        const text = String(chunk);
        for (const [label, input] of answers) {
          if (text.includes(label)) {
            seen.push(label);
            if (input !== null) queueMicrotask(() => stdin.write(input));
          }
        }
        return true;
      },
    },
  };
}

test('review-code tool refuses a terminal stdout, and --stdin from a terminal, before any prompt', async () => {
  const stdin = createMockTtyInput();
  const driver = promptDriver(stdin, [['REVIEW_EMAIL', `${TEST_EMAIL}\r`]]);
  await assert.rejects(
    runReviewCodeHmac({ args: [], stdin, stdout: createBufferStream({ isTTY: true }), stderr: driver.stderr }),
    err => err instanceof ReviewCodeHmacError && /Refusing to print/.test(err.message),
  );
  assert.deepEqual(driver.seen, [], 'no prompt was shown');
  await assert.rejects(
    runReviewCodeHmac({ args: ['--stdin'], stdin, stdout: createBufferStream(), stderr: driver.stderr }),
    err => err instanceof ReviewCodeHmacError && /--stdin needs piped input/.test(err.message),
  );
});

test('review-code tool refuses easily guessed codes, and checks the code before asking for the key', async () => {
  for (const weak of ['000000', '111111', '123456', '234567', '012345', '987654', '890123', '121212', '123123', '654321']) {
    assert.equal(isWeakReviewCode(weak), true, weak);
  }
  for (const ok of [TEST_CODE, '503817', '271828', '914206']) assert.equal(isWeakReviewCode(ok), false, ok);
  await assert.rejects(deriveReviewCodeSecret({ email: TEST_EMAIL, code: '123456', emailHmacKey: TEST_KEY }), /too easy to guess/);

  const stdin = createMockTtyInput();
  const stdout = createBufferStream();
  const driver = promptDriver(stdin, [['REVIEW_EMAIL', `${TEST_EMAIL}\r`], ['6-digit review code', '111111\r'], ['EMAIL_HMAC_KEY', `${TEST_KEY}\r`]]);
  await assert.rejects(runReviewCodeHmac({ args: [], stdin, stdout, stderr: driver.stderr }), /too easy to guess/);
  assert.deepEqual(driver.seen, ['REVIEW_EMAIL', '6-digit review code'], 'the key is never asked for after a bad code');
  assert.equal(stdout.text(), '');
  assert.equal(stdin.isRaw, false);
});

test('review-code tool keeps lines pasted together at the first prompt for the next prompts', async () => {
  const stdin = createMockTtyInput();
  const stdout = createBufferStream();
  const driver = promptDriver(stdin, [['REVIEW_EMAIL', `${TEST_EMAIL}\r\n${TEST_CODE}\r\n${TEST_KEY}\r`], ['6-digit review code', null], ['EMAIL_HMAC_KEY', null]]);
  const result = await runReviewCodeHmac({ args: [], stdin, stdout, stderr: driver.stderr });
  assert.equal(result.secret, await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE));
  assert.deepEqual(driver.seen, ['REVIEW_EMAIL', '6-digit review code', 'EMAIL_HMAC_KEY']);
  assert.equal(stdin.isRaw, false);
});

function fakeSpawn(exitCode = 0) {
  const calls = [];
  const impl = (command, args, options) => {
    const child = new EventEmitter();
    const chunks = [];
    child.stdin = new PassThrough();
    child.stdin.on('data', c => chunks.push(String(c)));
    child.stdin.on('end', () => queueMicrotask(() => child.emit('close', exitCode)));
    calls.push({ command, args, options, input: () => chunks.join('') });
    return child;
  };
  return { impl, calls };
}

test('--put runs wrangler secret put only after a successful derive, with the value on stdin only', async () => {
  const expected = await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE);
  const ok = fakeSpawn(0);
  const stdin = createMockTtyInput();
  const stdout = createBufferStream({ isTTY: true });
  const driver = promptDriver(stdin, [['REVIEW_EMAIL', `${TEST_EMAIL}\r`], ['6-digit review code', `${TEST_CODE}\r`], ['EMAIL_HMAC_KEY', `${TEST_KEY}\r`]]);
  const result = await runReviewCodeHmac({ args: ['--put', '--config', 'wrangler.staging.jsonc'], stdin, stdout, stderr: driver.stderr, spawnImpl: ok.impl });
  assert.equal(result.put, true);
  assert.equal(ok.calls.length, 1);
  assert.equal(ok.calls[0].command, 'npx');
  assert.deepEqual(ok.calls[0].args, ['wrangler', 'secret', 'put', 'REVIEW_CODE_HMAC', '--config', 'wrangler.staging.jsonc']);
  assert.equal(ok.calls[0].args.some(a => a.includes(TEST_KEY) || a.includes(TEST_CODE) || a.includes(expected)), false, 'no secret in argv');
  assert.equal(ok.calls[0].input(), expected, 'the value goes to wrangler on stdin');
  assert.equal(stdout.text(), '', 'nothing printed to the terminal');

  const never = fakeSpawn(0);
  const stdin2 = createMockTtyInput();
  const driver2 = promptDriver(stdin2, [['REVIEW_EMAIL', 'partial\x03']]);
  await assert.rejects(runReviewCodeHmac({ args: ['--put'], stdin: stdin2, stdout, stderr: driver2.stderr, spawnImpl: never.impl }), /Aborted/);
  assert.equal(never.calls.length, 0, 'wrangler never runs after a cancel');

  const failing = fakeSpawn(1);
  await assert.rejects(putReviewCodeSecret(expected, { spawnImpl: failing.impl }), /exited with 1/);
});

test('CLI subprocess: runs when invoked through a symlinked path', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-code-hmac-'));
  try {
    const link = join(dir, 'review-code-hmac.mjs');
    symlinkSync(TOOL_PATH, link);
    const run = spawnSync(process.execPath, [link, '--stdin'], { input: `${TEST_EMAIL}\n${TEST_CODE}\n${TEST_KEY}\n`, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, await formatReviewCodeSecret(TEST_KEY, TEST_EMAIL, TEST_CODE));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
