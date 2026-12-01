import test from 'node:test'
import assert from 'node:assert/strict'
const previousWindow = globalThis.window
globalThis.window = { location: { search: '' } }
const { safeLoginRedirect } = await import('../src/utils/googleOAuth.ts')
globalThis.window = previousWindow

test('login resumes the requested team workspace or encounters page without allowing external redirects', () => {
  for (const path of ['/semester','/semester?wish=city', '/route-map', '/route-map/aaaaaaaa-1111-4111-8111-111111111111', '/route-review', '/travel/aaaaaaaa-1111-4111-8111-111111111111/share', '/coordination', '/encounters', '/travel/fbf2ba70-d40e-4e56-98f8-3fa0190f4e48/coordinate', '/travel/join/aaaaaaaa-1111-4111-8111-111111111111']) {
    assert.equal(safeLoginRedirect(path), path)
  }
  for (const path of ['https://example.com', '//example.com', '/coordination/../../admin', '/encounters\\evil', '/auth']) assert.equal(safeLoginRedirect(path), '/home')
})
