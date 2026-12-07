"""TEST ONLY: supabase/config.toml holds the intended hosted Auth values (config check M9).

A `supabase config push` writes every value this file declares. These checks keep the
declared values equal to production's intended settings, keep staging's overlay pointed at
the staging project only, and keep secrets and the staging allowlist hook out of the base.
Reads files only; no network. Run by tools/test-backup-sql.sh.
"""
from pathlib import Path
import re
import sys
import tomllib

root = Path(sys.argv[1])
config = tomllib.loads((root / 'supabase/config.toml').read_text())


def wrangler_var(path, name):
    match = re.search(rf'"{name}"\s*:\s*"([^"]+)"', (root / path).read_text())
    if not match:
        sys.exit(f'{path} has no {name}')
    return match.group(1)


def ref_of(url):
    match = re.fullmatch(r'https://([a-z]{20})\.supabase\.co', url)
    if not match:
        sys.exit(f'Unexpected Supabase URL shape: {url}')
    return match.group(1)


failures = []


def check(condition, message):
    if not condition:
        failures.append(message)


prod_origin = wrangler_var('wrangler.jsonc', 'APP_ORIGIN')
prod_ref = ref_of(wrangler_var('wrangler.jsonc', 'SUPABASE_URL'))
staging_origin = wrangler_var('wrangler.staging.jsonc', 'APP_ORIGIN')
staging_ref = ref_of(wrangler_var('wrangler.staging.jsonc', 'SUPABASE_URL'))

auth = config['auth']
email = auth['email']
limits = auth['rate_limit']

# Production's intended Auth settings (README; config check "checked and correct"; design OD8).
check(auth['site_url'] == prod_origin, 'auth.site_url must be the production origin')
check(auth['additional_redirect_urls'] == [prod_origin], 'auth.additional_redirect_urls must be exactly the production origin')
check(auth['jwt_expiry'] == 3600, 'auth.jwt_expiry must stay 3600 (OD8c)')
check(auth['enable_refresh_token_rotation'] is True and auth['refresh_token_reuse_interval'] == 10, 'refresh rotation with a 10 s reuse window')
check(auth['enable_signup'] is True and email['enable_signup'] is True, 'sign-up stays on (the Worker relies on shouldCreateUser)')
check(auth['enable_anonymous_sign_ins'] is False and auth['enable_manual_linking'] is False, 'anonymous sign-in and manual linking stay off')
check(email['enable_confirmations'] is True, 'email confirmation stays required')
check(email['double_confirm_changes'] is True, 'secure email change stays on (OD8b)')
check(email['secure_password_change'] is True, 'secure password change on (OD8b, U6)')
check(email['otp_length'] == 6, 'six-digit codes: the client and Worker accept exactly 6 digits')
check(email['otp_expiry'] == 600, 'codes expire after 600 s, as otp.html promises')
check(email['max_frequency'] == '60s', '60 s between code emails')
check('smtp' not in email, 'never declare [auth.email.smtp]: it would carry a key and rewrite hosted SMTP')
check(limits['email_sent'] >= 30, 'intended email send limit is at least 30 an hour (U1)')
check(limits['sign_in_sign_ups'] == 30 and limits['token_verifications'] == 30 and limits['token_refresh'] == 150,
      'per-IP limits stay at the recorded values until the owner decides OD12')
check('hook' not in auth, 'the base config must not enable any Auth hook: the staging allowlist must never reach production')
subjects = set()
for name in ('magic_link', 'confirmation'):
    template = email['template'][name]
    subjects.add(template['subject'])
    body_path = root / template['content_path']
    check(body_path.is_file(), f'{name} template file missing: {template["content_path"]}')
    if body_path.is_file():
        body = body_path.read_text()
        check('{{ .Token }}' in body, f'{name} template must carry the code ({{{{ .Token }}}})')
        check('ConfirmationURL' not in body, f'{name} template must not carry a session link')
check(subjects == {'Mythseal 萬象契 · 登入驗證碼'}, 'both sign-in templates use the sign-in subject')
check(config['api']['auto_expose_new_tables'] is False, 'local stack keeps explicit grants for new public tables')
check(config['db']['seed']['enabled'] is False, 'seeding stays off')
check('vault' not in config['db'], '[db.vault] stays commented out so db push writes no Vault secret')

# Staging overlay: only the staging project, with its own origin and the allowlist hook.
remotes = config.get('remotes', {})
check(list(remotes) == ['staging'], 'exactly one remote overlay, for staging')
staging = remotes.get('staging', {})
check(staging.get('project_id') == staging_ref, 'remotes.staging.project_id must be the ref in wrangler.staging.jsonc')
check(staging.get('project_id') != prod_ref, 'remotes.staging must never name production')
staging_auth = staging.get('auth', {})
check(staging_auth.get('site_url') == staging_origin, 'staging site URL is the staging origin')
check(staging_auth.get('additional_redirect_urls') == [staging_origin], 'staging redirects are exactly the staging origin')
check(staging_auth.get('jwt_expiry', 0) > 300, 'staging JWT expiry must exceed the Worker refresh margin of 300 s (U4)')
hook = staging_auth.get('hook', {}).get('before_user_created', {})
check(hook.get('enabled') is True and hook.get('uri') == 'pg-functions://postgres/staging_gate/before_user_created',
      'staging enables the allowlist hook from supabase/staging/before-user-created.sql')

if failures:
    sys.exit('supabase/config.toml check failed:\n- ' + '\n- '.join(failures))
print('config.toml: hosted Auth values, staging overlay and secret-free base passed')
