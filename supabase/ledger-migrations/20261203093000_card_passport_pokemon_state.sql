-- Pokémon-Inspired Per-Card XP, Ribbons, Original Trainer Lineage, Bond & DB-Enforced Trade Preservation
-- Enforces Bucket 1 (Immutable Birth DNA) and Bucket 2 (Monotonic Living History) directly inside PostgreSQL 17.
-- Note: original_owner_id is stored as an immutable historical player_id (not a cascading FK to accounts) so a card
-- owned by Player B retains its Original Trainer provenance even if Player A later deletes their account (Apple 5.1.1(v)).
-- It is the pseudonymous game_ledger.accounts.player_id, never the auth.users id (LG1). When the trainer has no handle,
-- original_owner_handle stays '' and readers fall back to the account's current public_id; no id prefix is stored (LG2).

create or replace function game_ledger.deterministic_card_temperament(p_asset_id text, p_template_id text)
returns text
language sql
immutable
as $$
  select (array['剛猛', '沉靜', '靈巧', '玄妙', '仁厚', '孤傲'])[
    1 + (abs(hashtextextended(coalesce(p_asset_id, '') || ':' || coalesce(p_template_id, ''), 2026)) % 6)
  ];
$$;

alter table game_ledger.card_assets
  add column if not exists original_owner_id uuid,
  add column if not exists original_owner_handle text not null default '' check (length(original_owner_handle) <= 48),
  add column if not exists birth_platform text not null default '',
  add column if not exists temperament text not null default '',
  add column if not exists lifetime_xp integer not null default 0 check (lifetime_xp >= 0),
  add column if not exists clutch_wins integer not null default 0 check (clutch_wins >= 0),
  add column if not exists ribbons text[] not null default '{}',
  add column if not exists epithet text not null default '' check (length(epithet) <= 32),
  add column if not exists trade_count integer not null default 0 check (trade_count >= 0),
  add column if not exists owner_history jsonb not null default '[]'::jsonb
    check (pg_catalog.jsonb_typeof(owner_history) = 'array'),
  add column if not exists bond smallint not null default 15 check (bond between 0 and 100),
  add column if not exists state_digest text not null default '' check (length(state_digest) <= 64);

-- Backfill existing rows cleanly before applying CHECK constraints and immutability triggers.
update game_ledger.card_assets ca
set original_owner_id = coalesce(ca.original_owner_id, ca.owner_id),
    original_owner_handle = case
      when ca.original_owner_handle = '' then a.handle
      else ca.original_owner_handle
    end,
    birth_platform = case
      when ca.birth_platform = '' then coalesce(a.platform, 'web')
      else ca.birth_platform
    end,
    temperament = case
      when ca.temperament = '' then game_ledger.deterministic_card_temperament(ca.asset_id, ca.template_id)
      else ca.temperament
    end,
    lifetime_xp = greatest(ca.lifetime_xp, ca.xp),
    clutch_wins = least(ca.clutch_wins, ca.wins)
from game_ledger.accounts a
where a.player_id = ca.owner_id;

alter table game_ledger.card_assets
  drop constraint if exists card_assets_birth_platform_check;
alter table game_ledger.card_assets
  add constraint card_assets_birth_platform_check
    check (birth_platform in ('web', 'ios', 'android', 'steam'));

alter table game_ledger.card_assets
  drop constraint if exists card_assets_temperament_check;
alter table game_ledger.card_assets
  add constraint card_assets_temperament_check
    check (temperament in ('剛猛', '沉靜', '靈巧', '玄妙', '仁厚', '孤傲'));

alter table game_ledger.card_assets
  drop constraint if exists card_assets_lifetime_xp_ge_xp;
alter table game_ledger.card_assets
  add constraint card_assets_lifetime_xp_ge_xp
    check (lifetime_xp >= xp);

alter table game_ledger.card_assets
  drop constraint if exists card_assets_clutch_le_wins;
alter table game_ledger.card_assets
  add constraint card_assets_clutch_le_wins
    check (clutch_wins <= wins);

create or replace function game_ledger.init_card_passport_birth()
returns trigger
language plpgsql
as $$
declare
  v_handle text;
  v_platform text;
begin
  if new.original_owner_id is null then
    new.original_owner_id := new.owner_id;
  end if;

  select nullif(handle, ''), platform
    into v_handle, v_platform
  from game_ledger.accounts
  where player_id = new.original_owner_id;

  if new.original_owner_handle is null or new.original_owner_handle = '' then
    new.original_owner_handle := coalesce(v_handle, '');
  end if;

  if new.birth_platform is null or new.birth_platform = '' then
    new.birth_platform := coalesce(v_platform, 'web');
  end if;

  if new.temperament is null or new.temperament = '' then
    new.temperament := game_ledger.deterministic_card_temperament(new.asset_id, new.template_id);
  end if;

  new.lifetime_xp := greatest(coalesce(new.lifetime_xp, 0), coalesce(new.xp, 0));
  return new;
end;
$$;

create or replace function game_ledger.enforce_card_passport_invariants()
returns trigger
language plpgsql
as $$
begin
  -- Bucket 1: Immutable Birth DNA (Original Trainer, birth platform, temperament)
  if old.original_owner_id is not null and new.original_owner_id is distinct from old.original_owner_id then
    raise exception 'CARD_PASSPORT_IMMUTABLE_OT: original_owner_id cannot be altered once stamped.'
      using errcode = 'P0001';
  end if;
  if old.birth_platform is not null and old.birth_platform <> '' and new.birth_platform is distinct from old.birth_platform then
    raise exception 'CARD_PASSPORT_IMMUTABLE_PLATFORM: birth_platform cannot be altered.'
      using errcode = 'P0001';
  end if;
  if old.temperament is not null and old.temperament <> '' and new.temperament is distinct from old.temperament then
    raise exception 'CARD_PASSPORT_IMMUTABLE_TEMPERAMENT: temperament cannot be altered.'
      using errcode = 'P0001';
  end if;

  -- Keep legacy callers that update xp without mentioning lifetime_xp monotonic, while rejecting explicit rollbacks.
  if new.lifetime_xp < old.lifetime_xp then
    raise exception 'CARD_PASSPORT_MONOTONIC_VIOLATION: lifetime_xp cannot decrease (% -> %).', old.lifetime_xp, new.lifetime_xp
      using errcode = 'P0001';
  end if;
  if new.xp < old.xp then
    raise exception 'CARD_PASSPORT_MONOTONIC_VIOLATION: xp cannot decrease (% -> %).', old.xp, new.xp
      using errcode = 'P0001';
  end if;
  if new.lifetime_xp = old.lifetime_xp and new.xp > old.xp then
    new.lifetime_xp := greatest(old.lifetime_xp + (new.xp - old.xp), new.xp);
  end if;
  if new.lifetime_xp < new.xp then
    new.lifetime_xp := new.xp;
  end if;

  -- Bucket 2: Monotonic Living History counters
  if new.level < old.level then
    raise exception 'CARD_PASSPORT_MONOTONIC_VIOLATION: level cannot decrease (% -> %).', old.level, new.level
      using errcode = 'P0001';
  end if;
  if new.appearances < old.appearances or new.wins < old.wins or new.clutch_wins < old.clutch_wins then
    raise exception 'CARD_PASSPORT_MONOTONIC_VIOLATION: battle history counters cannot decrease.'
      using errcode = 'P0001';
  end if;
  if new.trade_count < old.trade_count then
    raise exception 'CARD_PASSPORT_MONOTONIC_VIOLATION: trade_count cannot decrease (% -> %).', old.trade_count, new.trade_count
      using errcode = 'P0001';
  end if;

  -- Ribbons are a monotonic union: once stamped onto a card, no trade or holder may strip them.
  if not (coalesce(old.ribbons, '{}'::text[]) <@ coalesce(new.ribbons, '{}'::text[])) then
    raise exception 'CARD_PASSPORT_RIBBON_STRIPPED: earned ribbons cannot be removed from a card.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists card_assets_passport_birth_trg on game_ledger.card_assets;
create trigger card_assets_passport_birth_trg
  before insert on game_ledger.card_assets
  for each row
  execute function game_ledger.init_card_passport_birth();

drop trigger if exists card_assets_passport_invariants_trg on game_ledger.card_assets;
create trigger card_assets_passport_invariants_trg
  before update on game_ledger.card_assets
  for each row
  execute function game_ledger.enforce_card_passport_invariants();

notify pgrst, 'reload schema';
