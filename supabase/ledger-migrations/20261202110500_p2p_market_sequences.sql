-- Sequences, expiry status support, and wash-detection index for transactional Postgres Market v2.
create sequence if not exists game_ledger.barter_serial_seq as bigint start with 1 increment by 1;
create sequence if not exists game_ledger.want_serial_seq as bigint start with 1 increment by 1;
create sequence if not exists game_ledger.friend_code_serial_seq as bigint start with 1 increment by 1;
create sequence if not exists game_ledger.trade_hist_serial_seq as bigint start with 1 increment by 1;

alter table game_ledger.trade_listings
  drop constraint if exists trade_listings_status_check;
alter table game_ledger.trade_listings
  add constraint trade_listings_status_check
    check (status in ('open', 'filled', 'cancelled', 'expired'));

create index if not exists market_trade_history_wash_idx
  on game_ledger.market_trade_history (seller_id, buyer_id, created_at desc);

grant usage, select on sequence
  game_ledger.barter_serial_seq,
  game_ledger.want_serial_seq,
  game_ledger.friend_code_serial_seq,
  game_ledger.trade_hist_serial_seq
to game_api;

notify pgrst, 'reload schema';
