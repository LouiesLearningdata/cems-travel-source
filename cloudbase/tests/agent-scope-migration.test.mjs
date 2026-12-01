import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'

// Source-level regression checks only. Run from any directory:
// node --test cloudbase/tests/agent-scope-migration.test.mjs
// These checks do not execute SQL or verify a deployed database's role grants.
const directory = new URL('../migrations/', import.meta.url)
const sources = await Promise.all((await readdir(directory)).filter(name => name.endsWith('.sql')).sort().map(async name => ({
  name, sql: await readFile(new URL(name, directory), 'utf8'),
})))
const definitions = sources.flatMap(source => [...source.sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.(agent_\w+)\s*\(([\s\S]*?)\)\s*RETURNS\b[\s\S]*?AS\s*\$\$([\s\S]*?)\$\$;/gi)].map(match => ({
  file: source.name, name: match[1], args: match[2], body: match[3], sql: match[0],
})))
const writers = [
  'agent_upsert_schedule', 'agent_delete_schedule', 'agent_add_itinerary',
  'agent_update_share_link', 'agent_create_proposal', 'agent_respond_proposal',
]
const readers = ['agent_my_schedule', 'agent_group_free_slots', 'agent_my_trips', 'agent_group_proposals', 'agent_proposal_detail']
const latest = name => definitions.filter(definition => definition.name === name).at(-1)
const withoutComments = value => value.replace(/--[^\n]*/g, '')
const mutation = /\b(?:INSERT\s+INTO|UPDATE\s+public\.|DELETE\s+FROM)\b/i

test('all token-backed business writers require read_write before mutation', () => {
  const current = new Map(definitions.filter(definition => definition.name !== 'agent_resolve').map(definition => [definition.name, definition]))
  const actualWriters = [...current.values()].filter(definition => /\bp_token\s+text\b/i.test(definition.args) && mutation.test(withoutComments(definition.body)))
  assert.deepEqual(actualWriters.map(definition => definition.name).sort(), [...writers].sort(), 'Review new token-backed mutations explicitly')
  for (const writer of actualWriters) {
    const body = withoutComments(writer.body)
    assert.match(body, /v_uid\s+text\s*:=\s*public\.agent_resolve\(p_token,\s*'read_write'\)/i, writer.name)
    assert.doesNotMatch(body, /public\.agent_resolve\(p_token\)/i, writer.name)
    const rejection = body.search(/IF\s+v_uid\s+IS\s+NULL\s+THEN\s+RETURN\s+jsonb_build_object\('ok',\s*false,\s*'reason',\s*'INVALID_TOKEN'\)/i)
    assert.ok(rejection >= 0 && rejection < body.search(mutation), writer.name + ' must reject before changing business data')
  }
})

test('the shared resolver validates scope, revocation and expiry in its token lookup', () => {
  const resolver = definitions.filter(definition => definition.name === 'agent_resolve' && definition.args.includes('p_required_scope')).at(-1)
  assert.ok(resolver, 'A scope-aware resolver is required')
  assert.doesNotMatch(resolver.args, /DEFAULT/i, 'The one-argument overload remains unambiguous')
  assert.match(resolver.body, /p_required_scope\s+IS\s+NULL\s+OR\s+p_required_scope\s+NOT\s+IN\s*\('read',\s*'read_write'\)/i)
  assert.match(resolver.body, /p_token\s+IS\s+NULL\s+OR\s+p_token\s*=\s*''/i)
  assert.match(resolver.body, /WHERE\s+token_hash\s*=\s*encode\(sha256\(p_token::bytea\),\s*'hex'\)/i)
  assert.match(resolver.body, /AND\s+revoked_at\s+IS\s+NULL/i)
  assert.match(resolver.body, /AND\s*\(expires_at\s+IS\s+NULL\s+OR\s+expires_at\s*>\s*now\(\)\)/i)
  assert.match(resolver.body, /AND\s+scope\s+IN\s*\('read',\s*'read_write'\)/i)
  assert.match(resolver.body, /AND\s*\(p_required_scope\s*=\s*'read'\s+OR\s+scope\s*=\s*'read_write'\)/i)
  assert.match(resolver.body, /RETURNING\s+user_id\s+INTO\s+v_uid/i)
  const wrapper = definitions.filter(definition => definition.name === 'agent_resolve' && !definition.args.includes('p_required_scope')).at(-1)
  assert.match(wrapper.body, /RETURN\s+public\.agent_resolve\(p_token,\s*'read'\)/i)
})

test('the additive migration preserves existing writer signatures, ownership checks and business behavior', () => {
  for (const name of writers) {
    const revisions = definitions.filter(definition => definition.name === name)
    const current = revisions.at(-1), before = revisions.at(-2)
    assert.ok(before && current, name + ' must be replaced in a new migration')
    assert.notEqual(current.file, before.file)
    assert.equal(current.sql.replace("public.agent_resolve(p_token, 'read_write')", 'public.agent_resolve(p_token)'), before.sql, name)
  }
  for (const name of readers) {
    assert.match(latest(name).body, /public\.agent_resolve\(p_token\)/i, name + ' continues to permit read-only tokens')
  }
})

test('scope changes are atomic and the new SECURITY DEFINER helper is not a public RPC', () => {
  const resolver = definitions.filter(definition => definition.name === 'agent_resolve' && definition.args.includes('p_required_scope')).at(-1)
  assert.ok(resolver)
  const migration = sources.find(source => source.name === resolver.file).sql
  assert.match(withoutComments(migration), /^\s*BEGIN;/i)
  assert.match(migration, /COMMIT;\s*$/i)
  assert.match(resolver.sql, /SECURITY\s+DEFINER\s+SET\s+search_path\s*=\s*public/i)
  assert.match(migration, /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.agent_resolve\(text,\s*text\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i)
  assert.doesNotMatch(migration, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.agent_resolve\(text,\s*text\)/i)
})
