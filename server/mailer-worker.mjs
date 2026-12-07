// Isolated route-less step-up mailer Worker (PLATFORM-AUTH-DESIGN-2026-12.md §4.4, §4.7).
//
// Reachable ONLY via Cloudflare Service Binding (`env.MAILER`) from the apex Worker.
// Holds a sending-only `RESEND_SEND_KEY` scoped to the code-mail domain and sends
// strictly one fixed bilingual step-up template per allowlisted purpose. Never accepts
// caller-supplied HTML/from addresses and never returns raw emails, codes, or provider bodies.
//
// Contract with the apex: the binding is called ONLY as
//   env.MAILER.fetch(new Request('https://mythseal-mailer.internal/step-up',
//     { method: 'POST', headers: { 'Content-Type': 'application/json' },
//       body: JSON.stringify({ to, purpose, code }) }))
// and answers 200 {ok:true}, or 4xx/5xx {ok:false, error:{code}}. The default export is a
// plain handler object, not a WorkerEntrypoint, so it has no JS-RPC methods: on a service
// binding every property name looks callable, and calling anything but fetch throws
// "The RPC receiver does not implement the method". Keep the apex on fetch.

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"\r\n]+@[^\s@<>()[\]\\,;:"\r\n]+\.[^\s@<>()[\]\\,;:"\r\n]+$/;
const SIX_DIGIT_RE = /^\d{6}$/;

export const ALLOWED_STEP_UP_PURPOSES = Object.freeze({
  delete: Object.freeze({
    zh: '永久刪除萬象契帳戶',
    en: 'permanently delete your Mythseal account',
  }),
  link: Object.freeze({
    zh: '連結新的登入方式',
    en: 'link a new sign-in method',
  }),
  unlink: Object.freeze({
    zh: '解除連結登入方式',
    en: 'unlink a sign-in method',
  }),
  'email-change': Object.freeze({
    zh: '更改帳戶電郵地址',
    en: 'change your account email address',
  }),
});

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function validateStepUpPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: 'invalid_request' };
  }
  const to = typeof payload.to === 'string' ? payload.to.trim() : '';
  const purpose = typeof payload.purpose === 'string' ? payload.purpose.trim() : '';
  const code = typeof payload.code === 'string' ? payload.code.trim() : '';

  if (!to || to.length > 254 || !EMAIL_RE.test(to)) {
    return { ok: false, code: 'invalid_email' };
  }
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_STEP_UP_PURPOSES, purpose)) {
    return { ok: false, code: 'invalid_purpose' };
  }
  if (!SIX_DIGIT_RE.test(code)) {
    return { ok: false, code: 'invalid_code' };
  }
  return { ok: true, to, purpose, code };
}

export function renderStepUpEmail({ purpose, code, environment = 'production' }) {
  const labels = ALLOWED_STEP_UP_PURPOSES[purpose];
  if (!labels) throw new Error(`Unsupported step-up purpose: ${purpose}`);
  const envTag = environment === 'staging' ? '[Staging] ' : '';
  const subject = `${envTag}萬象契 Mythseal · 帳戶操作確認碼`;
  const text = [
    `你正在萬象契（Mythseal）進行以下帳戶操作：${labels.zh}。`,
    '',
    `六位確認碼：${code}`,
    '此確認碼將於 10 分鐘後失效。如非本人操作，請忽略此信件。',
    '',
    '---',
    '',
    `You requested to ${labels.en} on Mythseal.`,
    '',
    `6-digit confirmation code: ${code}`,
    'This code expires in 10 minutes. If you did not request this, you can safely ignore this email.',
  ].join('\n');

  return { subject, text };
}

export function createMailerHandler({ fetchImpl = null } = {}) {
  // Resolve fetch per call, not at module load, so the default export uses the runtime's fetch.
  const upstreamFetch = (...args) => (fetchImpl ?? globalThis.fetch)(...args);

  async function sendStepUp(payload, env = {}) {
    const checked = validateStepUpPayload(payload);
    if (!checked.ok) {
      return { ok: false, status: 400, code: checked.code };
    }
    const apiKey = typeof env?.RESEND_SEND_KEY === 'string' ? env.RESEND_SEND_KEY.trim() : '';
    const from = typeof env?.MAIL_FROM === 'string' ? env.MAIL_FROM.trim() : '';
    if (!apiKey || !from) {
      return { ok: false, status: 503, code: 'mailer_unconfigured' };
    }

    const environment = env?.MAIL_ENV === 'staging' ? 'staging' : 'production';
    const { subject, text } = renderStepUpEmail({
      purpose: checked.purpose,
      code: checked.code,
      environment,
    });

    try {
      const response = await upstreamFetch(RESEND_EMAILS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [checked.to],
          subject,
          text,
        }),
      });
      if (!response.ok) {
        return { ok: false, status: 502, code: 'upstream_delivery_failed' };
      }
      return { ok: true, status: 200 };
    } catch {
      return { ok: false, status: 502, code: 'upstream_delivery_failed' };
    }
  }

  return {
    sendStepUp,
    async fetch(request, env = {}) {
      const url = new URL(request.url);
      if (url.pathname !== '/step-up') {
        return json({ error: { code: 'not_found' } }, 404);
      }
      if (request.method !== 'POST') {
        return json({ error: { code: 'method_not_allowed' } }, 405);
      }
      const contentType = request.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('application/json')) {
        return json({ error: { code: 'json_required' } }, 415);
      }
      let payload;
      try {
        payload = await request.json();
      } catch {
        return json({ error: { code: 'invalid_request' } }, 400);
      }
      const result = await sendStepUp(payload, env);
      if (!result.ok) {
        return json({ ok: false, error: { code: result.code } }, result.status);
      }
      return json({ ok: true }, 200);
    },
  };
}

const defaultHandler = createMailerHandler();

export default {
  fetch(request, env, ctx) {
    return defaultHandler.fetch(request, env, ctx);
  },
};
