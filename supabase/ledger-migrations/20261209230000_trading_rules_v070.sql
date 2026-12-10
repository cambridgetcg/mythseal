-- v0.7.0 Trading Post rules from the owner's decisions of 2026-12-09 (docs/GAME-DESIGN-V070.md §12).
-- Quarantined with the other ledger migrations until LG10 re-timestamps them for staging/production.
--  - Decision 3 (b): an account may create or accept trades only once its ledger account is at least
--    game_ledger.trade_account_min_age() old (24 hours). It replaces the "play one server match first" rule,
--    which only the in-memory engine checked (C32). Triggers on every order table and on the trade history
--    enforce it for both parties, so no code path can trade with a younger account. App Review sandbox
--    accounts (review_sandbox) are exempt: OD9 already confines them to the owner-run counterparty under a
--    coin cap, and the review account is usually first signed in during review.
--  - The API role cannot change an account's creation time: an insert by game_api always takes the database
--    clock, and game_api cannot change created_at afterwards. The owner (SQL editor) still can. game_api can
--    still set the monotonic review_sandbox flag (OD9 needs it to), and a flagged account skips the age rule;
--    only markReviewSandbox sets it, for the REVIEW_EMAIL identity, the API confines flagged accounts to the
--    owner-run counterparty, and the flag stays listed. game_api also moves coins and cards in every
--    settlement (UPDATE on accounts and card_assets), so these triggers stop a code path from trading a young
--    account; they are not a defence against a compromised API role.
--  - Decision 4 (c): a capped daily claim, once per UTC day per account, of game_ledger.daily_claim_coins()
--    coins (100) and game_ledger.daily_claim_card_count() cards (3), distinct characters from
--    game_ledger.daily_claim_pool(), each the base printing. The owner decided the values on 2026-12-10 (the
--    economy rerun for them is in docs/MARKET-ECONOMY-REPORT.md §0); the same values live in market-core.mjs,
--    and a claim that differs is refused.

-- ---------------------------------------------------------------------------
-- 1. Decision 3 (b): account age before trading
-- ---------------------------------------------------------------------------
create or replace function game_ledger.trade_account_min_age()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '24 hours' $$;

-- Time left before the account may trade; zero when it may (or is review-sandboxed), null when unknown.
create or replace function game_ledger.trade_account_wait(p_player uuid)
returns interval
language sql
stable
set search_path = ''
as $$
  select case
    when a.review_sandbox then interval '0'
    else greatest(interval '0', a.created_at + game_ledger.trade_account_min_age() - pg_catalog.now())
  end
  from game_ledger.accounts a
  where a.player_id = p_player
$$;

-- Trigger: every column named in TG_ARGV holds a trading player's id; each must be old enough.
create or replace function game_ledger.enforce_trade_account_age()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_column text;
  v_player uuid;
  v_wait interval;
begin
  foreach v_column in array tg_argv loop
    v_player := (pg_catalog.to_jsonb(new) ->> v_column)::uuid;
    continue when v_player is null;
    select case
             when a.review_sandbox then interval '0'
             else greatest(interval '0', a.created_at + game_ledger.trade_account_min_age() - pg_catalog.now())
           end
      into v_wait
    from game_ledger.accounts a
    where a.player_id = v_player;
    if v_wait is null or v_wait > interval '0' then
      raise exception 'TRADE_ACCOUNT_TOO_NEW: accounts may trade % after they are created.', game_ledger.trade_account_min_age()
        using errcode = 'P0001',
              detail = coalesce(ceil(extract(epoch from v_wait))::bigint, extract(epoch from game_ledger.trade_account_min_age())::bigint)::text;
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists trade_listings_account_age_trg on game_ledger.trade_listings;
create trigger trade_listings_account_age_trg
  before insert on game_ledger.trade_listings
  for each row execute function game_ledger.enforce_trade_account_age('seller_id');

drop trigger if exists barter_offers_account_age_trg on game_ledger.barter_offers;
create trigger barter_offers_account_age_trg
  before insert on game_ledger.barter_offers
  for each row execute function game_ledger.enforce_trade_account_age('proposer_id');

drop trigger if exists want_orders_account_age_trg on game_ledger.want_orders;
create trigger want_orders_account_age_trg
  before insert on game_ledger.want_orders
  for each row execute function game_ledger.enforce_trade_account_age('seeker_id');

drop trigger if exists friend_trade_codes_account_age_trg on game_ledger.friend_trade_codes;
create trigger friend_trade_codes_account_age_trg
  before insert on game_ledger.friend_trade_codes
  for each row execute function game_ledger.enforce_trade_account_age('creator_id');

-- Every settled trade (stall, barter, want, friend code) writes one history row naming both parties.
drop trigger if exists market_trade_history_account_age_trg on game_ledger.market_trade_history;
create trigger market_trade_history_account_age_trg
  before insert on game_ledger.market_trade_history
  for each row execute function game_ledger.enforce_trade_account_age('seller_id', 'buyer_id');

-- The API role takes the database clock for a new account and cannot move created_at afterwards.
create or replace function game_ledger.pin_account_created_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('game_api', 'game_api_worker') then
    if tg_op = 'INSERT' then
      new.created_at := pg_catalog.now();
    elsif new.created_at is distinct from old.created_at then
      raise exception 'ACCOUNT_CREATED_AT_IMMUTABLE: the API role cannot change an account''s creation time.'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists accounts_pin_created_at_trg on game_ledger.accounts;
create trigger accounts_pin_created_at_trg
  before insert or update of created_at on game_ledger.accounts
  for each row execute function game_ledger.pin_account_created_at();

-- ---------------------------------------------------------------------------
-- 2. Decision 4 (c): daily claim (values decided by the owner on 2026-12-10)
-- ---------------------------------------------------------------------------
create or replace function game_ledger.daily_claim_coins()
returns bigint
language sql
immutable
set search_path = ''
as $$ select 100::bigint $$;

-- Cards per claim, each a different character. Matches DAILY_CLAIM_CARD_COUNT in market-core.mjs.
create or replace function game_ledger.daily_claim_card_count()
returns integer
language sql
immutable
set search_path = ''
as $$ select 3 $$;

-- Template ids (all 39 characters, each equally likely to be among a claim's cards); each claimed copy is the
-- template's base printing (game_ledger.daily_claim_printing below). Order and contents match
-- DAILY_CLAIM_CARD_POOL in market-core.mjs.
create or replace function game_ledger.daily_claim_pool()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'qingxiao', 'chiling', 'shuangli', 'cangjiao', 'yaoheng', 'yanxin', 'duying', 'cuixian',
    'xuanjian', 'jinlin', 'zhimeng', 'yunya', 'huangdi', 'wukong', 'lindaiyu', 'pangu',
    'kongzi', 'guanyu', 'wangxifeng', 'luzhishen', 'zhugeliang', 'nezha', 'diaochan', 'wusong',
    'tangsanzang', 'bailong', 'guanyin', 'puti', 'honghaier', 'huangfeng', 'jinjiao', 'baigu',
    'tieshan', 'yinjiao', 'liuer', 'bajie', 'wujing', 'niumowang', 'zhenyuan'
  ]::text[]
$$;

-- The base printing of each pool template: the only printing a daily claim may mint. Matches defaultPrintId()
-- in printing-catalogue.mjs (tests/trading-rules-v070.test.mjs keeps them equal); null outside the pool.
create or replace function game_ledger.daily_claim_printing(p_template text)
returns text
language sql
immutable
set search_path = ''
as $$
  select m.printing_id
  from (values
    ('qingxiao', 'legacy/qingxiao'), ('chiling', 'legacy/chiling'), ('shuangli', 'legacy/shuangli'),
    ('cangjiao', 'legacy/cangjiao'), ('yaoheng', 'legacy/yaoheng'), ('yanxin', 'legacy/yanxin'),
    ('duying', 'legacy/duying'), ('cuixian', 'legacy/cuixian'), ('xuanjian', 'legacy/xuanjian'),
    ('jinlin', 'legacy/jinlin'), ('zhimeng', 'legacy/zhimeng'), ('yunya', 'legacy/yunya'),
    ('huangdi', 'legacy/huangdi'), ('wukong', 'legacy/wukong'), ('lindaiyu', 'legacy/lindaiyu'),
    ('pangu', 'legacy/pangu'), ('kongzi', 'legacy/kongzi'), ('guanyu', 'legacy/guanyu'),
    ('wangxifeng', 'legacy/wangxifeng'), ('luzhishen', 'legacy/luzhishen'), ('zhugeliang', 'legacy/zhugeliang'),
    ('nezha', 'legacy/nezha'), ('diaochan', 'legacy/diaochan'), ('wusong', 'legacy/wusong'),
    ('tangsanzang', 'wx01-001-base'), ('bailong', 'wx01-002-base'), ('guanyin', 'wx01-003-base'),
    ('puti', 'wx01-004-base'), ('honghaier', 'wx01-006-base'), ('huangfeng', 'wx01-007-base'),
    ('jinjiao', 'wx01-008-base'), ('baigu', 'wx01-009-base'), ('tieshan', 'wx01-010-base'),
    ('yinjiao', 'wx01-011-base'), ('liuer', 'wx01-012-base'), ('bajie', 'wx01-013-base'),
    ('wujing', 'wx01-014-base'), ('niumowang', 'wx01-015-base'), ('zhenyuan', 'wx01-016-base')
  ) as m(template_id, printing_id)
  where m.template_id = p_template
$$;

-- One row per claim: the day and the coins. Its cards are rows of game_ledger.daily_claim_cards.
create table if not exists game_ledger.daily_claims (
  player_id uuid not null references game_ledger.accounts(player_id) on delete cascade,
  claim_day date not null,
  coins bigint not null check (coins > 0 and coins <= 1000),
  created_at timestamptz not null default pg_catalog.now(),
  primary key (player_id, claim_day)
);
comment on table game_ledger.daily_claims is 'Decision 4 (c): one row per account per UTC day; the claim credits coins, and its cards are in daily_claim_cards. Keyed by pseudonymous player_id (LG1).';

-- One row per card of a claim: game_ledger.daily_claim_card_count() rows, each a different character.
create table if not exists game_ledger.daily_claim_cards (
  player_id uuid not null,
  claim_day date not null,
  slot smallint not null check (slot >= 1),
  template_id text not null check (length(template_id) between 1 and 64),
  printing_id text not null check (length(printing_id) between 1 and 96),
  asset_id text unique references game_ledger.card_assets(asset_id) on delete set null,
  primary key (player_id, claim_day, slot),
  constraint daily_claim_cards_distinct_character unique (player_id, claim_day, template_id),
  constraint daily_claim_cards_claim_fkey foreign key (player_id, claim_day)
    references game_ledger.daily_claims(player_id, claim_day) on update cascade on delete cascade
);
comment on table game_ledger.daily_claim_cards is 'Decision 4 (c): the cards minted for one daily claim, one row per card, distinct characters. Keyed by pseudonymous player_id (LG1).';

-- The database decides the day and checks the amount; the insert then credits the coins.
create or replace function game_ledger.check_daily_claim()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.claim_day := (pg_catalog.now() at time zone 'UTC')::date;
  new.created_at := pg_catalog.now();
  if new.coins is distinct from game_ledger.daily_claim_coins() then
    raise exception 'DAILY_CLAIM_AMOUNT_MISMATCH: a daily claim is % coins.', game_ledger.daily_claim_coins()
      using errcode = 'P0001';
  end if;
  if not exists (select 1 from game_ledger.accounts where player_id = new.player_id and status = 'active') then
    raise exception 'DAILY_CLAIM_ACCOUNT_INACTIVE: only an active account may claim.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Each card joins today's claim in the transaction that created it, and must be the claimer's own new
-- daily-claim copy of the base printing of a pool character the claim does not hold yet.
create or replace function game_ledger.check_daily_claim_card()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_created timestamptz;
  v_count integer;
begin
  new.claim_day := (pg_catalog.now() at time zone 'UTC')::date;
  select c.created_at into v_created
  from game_ledger.daily_claims c
  where c.player_id = new.player_id and c.claim_day = new.claim_day;
  if v_created is null or v_created <> pg_catalog.now() then
    raise exception 'DAILY_CLAIM_CLOSED: cards join a daily claim only in the transaction that creates it.'
      using errcode = 'P0001';
  end if;
  select count(*) into v_count
  from game_ledger.daily_claim_cards d
  where d.player_id = new.player_id and d.claim_day = new.claim_day;
  if v_count >= game_ledger.daily_claim_card_count() or new.slot > game_ledger.daily_claim_card_count() then
    raise exception 'DAILY_CLAIM_CARD_COUNT_MISMATCH: a daily claim grants exactly % cards.', game_ledger.daily_claim_card_count()
      using errcode = 'P0001';
  end if;
  if not (new.template_id = any(game_ledger.daily_claim_pool())) then
    raise exception 'DAILY_CLAIM_POOL_MISMATCH: % is not in the daily claim pool.', new.template_id
      using errcode = 'P0001';
  end if;
  if new.printing_id is distinct from game_ledger.daily_claim_printing(new.template_id) then
    raise exception 'DAILY_CLAIM_PRINTING_MISMATCH: a daily claim mints the base printing of %, not %.', new.template_id, new.printing_id
      using errcode = 'P0001';
  end if;
  if exists (
    select 1 from game_ledger.daily_claim_cards d
    where d.player_id = new.player_id and d.claim_day = new.claim_day and d.template_id = new.template_id
  ) then
    raise exception 'DAILY_CLAIM_DUPLICATE_CARD: a daily claim already holds %; its cards are different characters.', new.template_id
      using errcode = 'P0001';
  end if;
  if new.asset_id is null
     or not exists (
       select 1 from game_ledger.card_assets c
       where c.asset_id = new.asset_id and c.owner_id = new.player_id and c.template_id = new.template_id
         and c.printing_id = new.printing_id and c.origin = 'daily-claim'
     )
     or exists (select 1 from game_ledger.daily_claim_cards d where d.asset_id = new.asset_id) then
    raise exception 'DAILY_CLAIM_CARD_MISMATCH: each card must be the claimer''s own new daily-claim copy.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- At commit, a claim must hold exactly game_ledger.daily_claim_card_count() cards (fewer is refused here, more
-- by check_daily_claim_card), so a claim of 2 or 4 cards never commits.
create or replace function game_ledger.check_daily_claim_card_count()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from game_ledger.daily_claim_cards d
  where d.player_id = new.player_id and d.claim_day = new.claim_day;
  if v_count is distinct from game_ledger.daily_claim_card_count() then
    raise exception 'DAILY_CLAIM_CARD_COUNT_MISMATCH: a daily claim grants exactly % cards, not %.', game_ledger.daily_claim_card_count(), v_count
      using errcode = 'P0001';
  end if;
  return null;
end;
$$;

create or replace function game_ledger.credit_daily_claim()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update game_ledger.accounts
  set coins = coins + new.coins, revision = revision + 1, updated_at = pg_catalog.now()
  where player_id = new.player_id;
  insert into game_ledger.currency_entries (settlement_key, account_id, delta, reason)
  values ('daily-claim:' || new.player_id::text || ':' || new.claim_day::text, new.player_id, new.coins, 'daily-claim');
  return new;
end;
$$;

drop trigger if exists daily_claims_check_trg on game_ledger.daily_claims;
create trigger daily_claims_check_trg
  before insert on game_ledger.daily_claims
  for each row execute function game_ledger.check_daily_claim();

drop trigger if exists daily_claims_credit_trg on game_ledger.daily_claims;
create trigger daily_claims_credit_trg
  after insert on game_ledger.daily_claims
  for each row execute function game_ledger.credit_daily_claim();

drop trigger if exists daily_claims_card_count_trg on game_ledger.daily_claims;
create constraint trigger daily_claims_card_count_trg
  after insert on game_ledger.daily_claims
  deferrable initially deferred
  for each row execute function game_ledger.check_daily_claim_card_count();

drop trigger if exists daily_claim_cards_check_trg on game_ledger.daily_claim_cards;
create trigger daily_claim_cards_check_trg
  before insert on game_ledger.daily_claim_cards
  for each row execute function game_ledger.check_daily_claim_card();

alter table game_ledger.daily_claims enable row level security;
revoke all on table game_ledger.daily_claims from public, anon, authenticated;
drop policy if exists game_api_access on game_ledger.daily_claims;
create policy game_api_access on game_ledger.daily_claims
  for all to game_api using (true) with check (true);
-- Append-only for the API role: no UPDATE, no DELETE.
grant select, insert on game_ledger.daily_claims to game_api;

alter table game_ledger.daily_claim_cards enable row level security;
revoke all on table game_ledger.daily_claim_cards from public, anon, authenticated;
drop policy if exists game_api_access on game_ledger.daily_claim_cards;
create policy game_api_access on game_ledger.daily_claim_cards
  for all to game_api using (true) with check (true);
-- Append-only for the API role: no UPDATE, no DELETE.
grant select, insert on game_ledger.daily_claim_cards to game_api;

-- The engines read the settings and the wait; nothing else may call them.
do $$
declare
  fn text;
  r text;
begin
  foreach fn in array array[
    'game_ledger.trade_account_min_age()',
    'game_ledger.trade_account_wait(uuid)',
    'game_ledger.daily_claim_coins()',
    'game_ledger.daily_claim_card_count()',
    'game_ledger.daily_claim_pool()',
    'game_ledger.daily_claim_printing(text)'
  ] loop
    execute format('revoke all on function %s from public', fn);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', fn, r);
      end if;
    end loop;
    execute format('grant execute on function %s to game_api', fn);
  end loop;
end $$;

notify pgrst, 'reload schema';
