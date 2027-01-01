-- Optional internal PostgreSQL schema. No production migration or API exposure.
CREATE SCHEMA IF NOT EXISTS research_private;
REVOKE ALL ON SCHEMA research_private FROM PUBLIC;
CREATE TABLE research_private.asset (
  asset_id bigint generated always as identity primary key,
  isin text, kr_code text not null, exchange text not null,
  listed date not null, delisted date,
  unique(kr_code,listed), check(delisted is null or delisted>=listed)
);
CREATE TABLE research_private.vintage (
  vintage_id bigint generated always as identity primary key,
  provider text not null, source_ref text not null, observed_at timestamptz not null,
  released_at timestamptz, ingested_at timestamptz not null default now(),
  usage_scope text not null default 'internal' check(usage_scope in ('internal','research','redistributable')),
  content_digest text not null, unique(provider,source_ref,content_digest)
);
CREATE TABLE research_private.prices (
  asset_id bigint references research_private.asset, day date,
  vintage_id bigint references research_private.vintage, close_krw numeric,
  adjusted_close numeric, total_return_index numeric, market_cap numeric,
  trading_value numeric, trading_status text, delisting_return numeric,
  primary key(asset_id,day,vintage_id)
);
CREATE TABLE research_private.facts (
  asset_id bigint references research_private.asset, period_end date, field text,
  vintage_id bigint references research_private.vintage, value numeric, unit text not null,
  statement_scope text, filing_id text, primary key(asset_id,period_end,field,vintage_id)
);
CREATE TABLE research_private.events (
  asset_id bigint references research_private.asset, effective date, event_code text,
  vintage_id bigint references research_private.vintage, details jsonb,
  primary key(asset_id,effective,event_code,vintage_id)
);
CREATE TABLE research_private.indicators (
  series text, period_end date, vintage_id bigint references research_private.vintage,
  value numeric not null, unit text not null, primary key(series,period_end,vintage_id)
);
CREATE TABLE research_private.research_run (
  run_id text primary key, model_version text not null, signal_time timestamptz not null,
  manifest jsonb not null, parameters jsonb not null, results jsonb not null
);
-- No grant to any web-service role. Preserve every restatement as a new vintage.
-- A live replay requires non-null released_at and both released_at and ingested_at <= signal_time.
