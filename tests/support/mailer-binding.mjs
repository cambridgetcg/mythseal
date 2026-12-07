// A MAILER service binding shaped the way workerd hands it to the apex Worker.
//
// `fetch` reaches the real mailer Worker code (server/mailer-worker.mjs). Every other property
// is an RPC stub: `typeof` reports a function, and calling it rejects, because the mailer's
// default export is a plain handler object and not a WorkerEntrypoint. A hand-written mock with
// a `sendStepUpCode` method hid exactly that mismatch (account review D1), so tests use this.

import mailerWorker, { createMailerHandler } from '../../server/mailer-worker.mjs';

export const TEST_MAILER_ENV = Object.freeze({
  RESEND_SEND_KEY: 're_send_only_test_key',
  MAIL_FROM: 'Mythseal Staging <noreply@staging.mythseal.com>',
  MAIL_ENV: 'staging',
});

export function rpcStubError(name) {
  return new TypeError(`The RPC receiver does not implement the method "${String(name)}".`);
}

/**
 * Wraps a mailer Worker (`{ fetch(request, env) }`) as a service binding.
 * `sent` receives `{ to, purpose, code }` for every request the mailer answered with 200.
 * `rpcCalls` records any attempted RPC method call, which a correct apex never makes.
 */
export function bindMailer(worker, { env = TEST_MAILER_ENV, sent = [], rpcCalls = [] } = {}) {
  const deliver = async request => {
    const payload = await request.clone().json().catch(() => null);
    const response = await worker.fetch(request, env, {});
    if (response.ok && payload) sent.push({ to: payload.to, purpose: payload.purpose, code: payload.code });
    return response;
  };
  return new Proxy({}, {
    get(_target, prop) {
      if (prop === 'fetch') return deliver;
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      return (...args) => {
        rpcCalls.push(prop);
        return Promise.reject(rpcStubError(prop));
      };
    },
  });
}

/**
 * A binding to the real mailer code with a stubbed Resend upstream. Set `upstream.status` to make
 * Resend fail (the mailer then answers 502) and `upstream.throws` to make the request throw.
 */
export function createMailerBinding({ sent = [], rpcCalls = [], env = TEST_MAILER_ENV } = {}) {
  const upstream = { status: 200, throws: false, requests: [] };
  const handler = createMailerHandler({
    async fetchImpl(url, init) {
      upstream.requests.push({ url, body: JSON.parse(init.body) });
      if (upstream.throws) throw new Error('network down');
      return new Response(JSON.stringify(upstream.status === 200 ? { id: 're_test' } : { message: 'provider error' }), { status: upstream.status });
    },
  });
  return { binding: bindMailer(handler, { env, sent, rpcCalls }), sent, rpcCalls, upstream };
}

/** The real default export of server/mailer-worker.mjs, as deployed, behind a binding. */
export function defaultExportMailerBinding(options) {
  return bindMailer(mailerWorker, options);
}
