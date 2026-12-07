-- Phase 2b P2P Market Real-Time Alerts & Notification Event Inbox (with ACID pg_notify trigger).
-- Strictly isolated inside private game_ledger schema (zero public/anon/authenticated access).

create sequence if not exists game_ledger.alert_serial_seq as bigint start with 1 increment by 1;

create table game_ledger.price_alerts (
  alert_id text primary key check (alert_id ~ '^ms-alert-[0-9]{6,}$'),
  account_id uuid not null references game_ledger.accounts(player_id) on delete cascade,
  template_id text not null check (length(template_id) between 1 and 64),
  treatment text check (treatment is null or treatment in ('base', 'aa', 'leader', 'ink', 'treasure')),
  min_level smallint not null default 1 check (min_level between 1 and 5),
  max_price_coins bigint not null check (max_price_coins >= 20 and max_price_coins <= 1000000000),
  status text not null check (status in ('active', 'triggered', 'cancelled')),
  triggered_listing_id text references game_ledger.trade_listings(listing_id),
  triggered_at timestamptz,
  created_at timestamptz not null default pg_catalog.now()
);
create index price_alerts_active_match_idx
  on game_ledger.price_alerts (template_id, max_price_coins desc)
  where status = 'active';
create index price_alerts_account_idx
  on game_ledger.price_alerts (account_id, created_at desc);

create table game_ledger.market_events (
  event_id bigint generated always as identity primary key,
  recipient_id uuid not null references game_ledger.accounts(player_id) on delete cascade,
  actor_id uuid references game_ledger.accounts(player_id),
  event_type text not null check (
    event_type in (
      'stall_sold',
      'barter_received',
      'barter_accepted',
      'barter_declined',
      'friend_code_redeemed',
      'want_fulfilled',
      'price_alert_triggered',
      'asset_sealed'
    )
  ),
  listing_id text,
  barter_id text,
  want_order_id text,
  friend_code text,
  alert_id text,
  asset_id text,
  title text not null check (length(title) between 1 and 140),
  payload jsonb not null default '{}'::jsonb check (pg_catalog.jsonb_typeof(payload) = 'object'),
  read_at timestamptz,
  created_at timestamptz not null default pg_catalog.now()
);
create index market_events_recipient_idx
  on game_ledger.market_events (recipient_id, event_id desc);
create index market_events_unread_idx
  on game_ledger.market_events (recipient_id, event_id)
  where read_at is null;

-- Transactional pg_notify trigger: emits ONLY when the surrounding transaction commits
-- (rolled-back concurrency races never produce phantom notifications).
create or replace function game_ledger.notify_market_event()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_catalog.pg_notify(
    'mythseal_market_events',
    pg_catalog.jsonb_build_object(
      'eventId', new.event_id,
      'recipientId', new.recipient_id,
      'eventType', new.event_type,
      'title', new.title,
      'listingId', new.listing_id,
      'barterId', new.barter_id,
      'wantOrderId', new.want_order_id,
      'friendCode', new.friend_code,
      'alertId', new.alert_id,
      'assetId', new.asset_id,
      'createdAt', new.created_at
    )::text
  );
  return new;
end;
$$;

drop trigger if exists market_events_notify_trg on game_ledger.market_events;
create trigger market_events_notify_trg
  after insert on game_ledger.market_events
  for each row execute function game_ledger.notify_market_event();

do $$
declare
  tbl text;
  alert_tables text[] := array['price_alerts', 'market_events'];
begin
  foreach tbl in array alert_tables loop
    execute format('alter table game_ledger.%I enable row level security', tbl);
    execute format('revoke all on table game_ledger.%I from public, anon, authenticated', tbl);
    execute format(
      'create policy game_api_access on game_ledger.%I for all to game_api using (true) with check (true)',
      tbl
    );
  end loop;
end $$;

grant usage, select on sequence game_ledger.alert_serial_seq to game_api;
grant select, insert, update on game_ledger.price_alerts, game_ledger.market_events to game_api;

notify pgrst, 'reload schema';
