import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const migration=await readFile(new URL('../docs/postgres.sql',import.meta.url),'utf8')
test('PostgreSQL migration only imports into the append-only public schema',()=>{
  assert.match(migration,/import_edition\(doc jsonb\) RETURNS bigint\s+LANGUAGE plpgsql SECURITY INVOKER/)
  assert.doesNotMatch(migration,/\b(?:GRANT|SECURITY DEFINER|INSERT INTO qp_private|DELETE FROM|ON CONFLICT .* DO UPDATE|EXECUTE format|DROP TABLE)\b/i)
  const targetTables=[...migration.matchAll(/INSERT INTO qp_public\.(\w+)/g)].map(x=>x[1])
  assert.equal(targetTables.length,5)
  for(const table of targetTables)
    assert.ok(migration.includes('BEFORE UPDATE OR DELETE OR TRUNCATE ON qp_public.'+table))
  for(const table of ['portfolio_versions','portfolio_performance'])
    assert.ok(migration.includes('ALTER TABLE qp_private.'+table+' FORCE ROW LEVEL SECURITY'))
  assert.match(migration,/ON CONFLICT \(run_id,checked_at\) DO NOTHING/)
  assert.match(migration,/prior<>fingerprint/)
})
