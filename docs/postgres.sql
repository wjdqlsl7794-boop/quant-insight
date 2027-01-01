-- Optional local migration 001. Run once as a dedicated owner in an empty namespace.
-- No role grants, no data, no external extensions, no network access.
BEGIN;
CREATE SCHEMA qp_public;
CREATE SCHEMA qp_private;
REVOKE ALL ON SCHEMA qp_public, qp_private FROM PUBLIC;

CREATE TABLE qp_public.editions (
  edition bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slot text NOT NULL CHECK (slot IN ('morning','closing')),
  run_id text NOT NULL CHECK (run_id ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'),
  checked_at timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  as_of date NOT NULL CHECK (as_of <= (checked_at AT TIME ZONE 'Asia/Seoul')::date),
  source text NOT NULL CHECK (source='AIK'),
  dataset_version text NOT NULL,
  content_sha256 bytea NOT NULL,
  UNIQUE (run_id, checked_at)
);
CREATE TABLE qp_public.market_breadth (
  edition bigint REFERENCES qp_public.editions NOT NULL,
  obs_date date NOT NULL,
  n integer NOT NULL CHECK (n BETWEEN 2000 AND 10000),
  advancing integer NOT NULL CHECK (advancing >= 0),
  declining integer NOT NULL CHECK (declining >= 0),
  unchanged integer NOT NULL CHECK (unchanged >= 0),
  breadth numeric NOT NULL CHECK (abs(breadth-advancing::numeric/n)<0.000001),
  top10 numeric CHECK(top10 BETWEEN 0 AND 1),
  PRIMARY KEY (obs_date, edition),
  CHECK (n=advancing+declining+unchanged)
);
CREATE TABLE qp_public.style_returns (
  edition bigint REFERENCES qp_public.editions NOT NULL,
  obs_date date NOT NULL, style_code text NOT NULL CHECK (style_code ~ '^[A-Za-z0-9_-]{1,50}$'),
  weighting text NOT NULL CHECK (weighting IN ('VW','EW')),
  price_return numeric NOT NULL CHECK (price_return BETWEEN -1 AND 10),
  PRIMARY KEY (style_code,weighting,obs_date,edition)
);
CREATE TABLE qp_public.regime_signals (
  edition bigint REFERENCES qp_public.editions NOT NULL,
  model_id text NOT NULL CHECK (model_id IN ('KR_PUBLIC_REGIME_V1','US_PUBLIC_KALMAN_V1','KR_ECOS_VALUE_INDEX_V1')),
  obs_month date NOT NULL CHECK (extract(day FROM obs_month)=1),
  released_at timestamptz, computed_at timestamptz NOT NULL, stale boolean NOT NULL,
  raw_index numeric NOT NULL, level_index numeric NOT NULL, momentum numeric,
  regime text CHECK (regime IN ('Recovery','Expansion','Slowdown','Contraction')),
  PRIMARY KEY (model_id,obs_month,edition)
);
CREATE TABLE qp_public.validation_logs (
  edition bigint PRIMARY KEY REFERENCES qp_public.editions,
  market text NOT NULL CHECK(market IN ('OK','FALLBACK','STALE')),
  kr text NOT NULL CHECK(kr IN ('WAITING','STALE','OK')),
  us text NOT NULL CHECK(us IN ('WAITING','STALE','OK'))
);
-- Compare observations by collection time even if historical editions arrive out of order.
CREATE VIEW qp_public.regime_revisions AS
  SELECT * FROM (
    SELECT s.*, e.checked_at,
      lag(s.level_index) OVER series AS previous_level,
      lag(s.raw_index) OVER series AS previous_raw,
      lag(s.regime) OVER series AS previous_regime
    FROM qp_public.regime_signals s JOIN qp_public.editions e USING (edition)
    WINDOW series AS (PARTITION BY s.model_id,s.obs_month ORDER BY e.checked_at,e.edition)
  ) history
  WHERE previous_level IS NOT NULL AND
    (level_index<>previous_level OR raw_index<>previous_raw OR regime IS DISTINCT FROM previous_regime);

-- Intentionally disconnected. No import, no shared login, no public grants.
CREATE TABLE qp_private.portfolio_versions (
  account_id uuid NOT NULL, version_id uuid NOT NULL,
  available_at timestamptz NOT NULL, effective_date date NOT NULL,
  PRIMARY KEY (account_id,version_id)
);
CREATE TABLE qp_private.portfolio_performance (
  account_id uuid NOT NULL, version_id uuid NOT NULL, obs_date date NOT NULL,
  calculated_at timestamptz NOT NULL, net_return numeric NOT NULL,
  PRIMARY KEY (account_id,version_id,obs_date,calculated_at),
  FOREIGN KEY (account_id,version_id) REFERENCES qp_private.portfolio_versions
);
ALTER TABLE qp_private.portfolio_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE qp_private.portfolio_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE qp_private.portfolio_performance ENABLE ROW LEVEL SECURITY;
ALTER TABLE qp_private.portfolio_performance FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA qp_private FROM PUBLIC;

CREATE FUNCTION qp_public.prevent_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'Append a corrected edition';
END;
$$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON qp_public.editions
  FOR EACH STATEMENT EXECUTE FUNCTION qp_public.prevent_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON qp_public.market_breadth
  FOR EACH STATEMENT EXECUTE FUNCTION qp_public.prevent_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON qp_public.style_returns
  FOR EACH STATEMENT EXECUTE FUNCTION qp_public.prevent_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON qp_public.regime_signals
  FOR EACH STATEMENT EXECUTE FUNCTION qp_public.prevent_change();
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON qp_public.validation_logs
  FOR EACH STATEMENT EXECUTE FUNCTION qp_public.prevent_change();

-- Only a reviewed, validated forLedger() result from the public observations branch.
-- The source JSON is never stored. Replays return the original ID or reject a conflict.
CREATE FUNCTION qp_public.import_edition(doc jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  eid bigint;
  rid text := doc#>>'{run,id}';
  seen_at timestamptz := (doc->>'checkedAt')::timestamptz;
  cut date := (doc#>>'{market,asOf}')::date;
  fingerprint bytea := sha256(convert_to(doc::text,'UTF8'));
  prior bytea;
BEGIN
  IF doc->'schema' IS DISTINCT FROM '1'::jsonb
     OR doc#>'{macro,risk}' IS DISTINCT FROM '[]'::jsonb
     OR jsonb_typeof(doc#>'{market,history}') IS DISTINCT FROM 'array'
     OR jsonb_typeof(doc#>'{market,styles}') IS DISTINCT FROM 'array'
     OR doc->'market' ?| ARRAY['quotes','stocks','kospi','portfolio','holdings']
     OR doc ?| ARRAY['portfolio','holdings','password','watch','access_token']
     OR seen_at > clock_timestamp() + interval '1 minute'
     OR octet_length(doc::text)>1500000
     OR EXISTS (
       SELECT FROM jsonb_each(doc->'macro') AS m(k,v)
       WHERE k IN ('kr','krProxy','us') AND (
         EXISTS (SELECT FROM jsonb_array_elements(v->'inputs') AS x(i) WHERE i->>'value' IS NOT NULL)
         OR EXISTS (SELECT FROM jsonb_array_elements(v->'series') AS x(s) WHERE s ? 'benchmark')
       )
     ) THEN
    RAISE EXCEPTION 'Expected a validated public derived edition';
  END IF;

  INSERT INTO qp_public.editions(slot,run_id,checked_at,as_of,source,dataset_version,content_sha256)
  VALUES(doc#>>'{run,slot}',rid,seen_at,cut,doc#>>'{market,source}',coalesce(doc#>>'{market,version}','ledger-v1'),fingerprint)
  ON CONFLICT (run_id,checked_at) DO NOTHING RETURNING edition INTO eid;
  IF eid IS NULL THEN
    SELECT edition,content_sha256 INTO STRICT eid,prior FROM qp_public.editions
      WHERE run_id=rid AND checked_at=seen_at;
    IF prior<>fingerprint THEN RAISE EXCEPTION 'Conflicting revision at same timestamp'; END IF;
    RETURN eid;
  END IF;

  INSERT INTO qp_public.market_breadth
  SELECT eid,(h->>'date')::date,(h->>'n')::integer,(h->>'up')::integer,(h->>'down')::integer,
         (h->>'flat')::integer,(h->>'breadth')::numeric,(h->>'top10')::numeric
  FROM jsonb_array_elements(doc#>'{market,history}') AS rows(h);
  IF (SELECT max(obs_date) FROM qp_public.market_breadth WHERE edition=eid) IS DISTINCT FROM cut THEN
    RAISE EXCEPTION 'Market date mismatch';
  END IF;

  INSERT INTO qp_public.style_returns
  SELECT eid,(p->>'date')::date,t->>'id',w.kind,w.val::numeric
    FROM jsonb_array_elements(doc#>'{market,styles}') AS styles(t)
    CROSS JOIN LATERAL jsonb_array_elements(t->'series') AS samples(p)
    CROSS JOIN LATERAL (VALUES ('VW',p->>'vw'),('EW',p->>'ew')) AS w(kind,val)
    WHERE w.val IS NOT NULL;
  IF EXISTS (SELECT FROM qp_public.style_returns WHERE edition=eid AND obs_date>cut) THEN
    RAISE EXCEPTION 'Future style observation';
  END IF;

  INSERT INTO qp_public.regime_signals
  SELECT eid,v->>'id',((s->>'month')||'-01')::date,(v->>'releasedAt')::timestamptz,
         (v->>'computedAt')::timestamptz,(v->>'stale')::boolean,(s->>'raw')::numeric,
         (s->>'level')::numeric,(s->>'delta')::numeric,s->>'regime'
    FROM jsonb_each(doc->'macro') AS models(k,v)
    CROSS JOIN LATERAL jsonb_array_elements(v->'series') AS samples(s)
    WHERE k IN ('kr','us','krProxy');
  IF EXISTS (SELECT FROM qp_public.regime_signals WHERE edition=eid AND
      (obs_month>=date_trunc('month',seen_at AT TIME ZONE 'Asia/Seoul')::date
       OR computed_at>seen_at OR released_at>seen_at)) THEN
    RAISE EXCEPTION 'Future model observation';
  END IF;

  INSERT INTO qp_public.validation_logs
    VALUES(eid,doc#>>'{validation,market}',doc#>>'{validation,kr}',doc#>>'{validation,us}');
  RETURN eid;
END;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA qp_public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA qp_public FROM PUBLIC;
COMMIT;
