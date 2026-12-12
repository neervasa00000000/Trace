import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { spawnSync } from 'node:child_process'

function signingHarness(mode = 'preview') {
  const calls = []
  const source = fs.readFileSync(new URL('../scripts/afterPack.mjs', import.meta.url), 'utf8').replace(/^import[^\n]*\n/gm, '').replace('export default ', '')
  const context = vm.createContext({ path, process: { env: { TRACE_SIGNING_MODE: mode } }, console: { log() {} }, execFileSync: (...args) => calls.push(args) })
  vm.runInContext(source, context)
  return { calls, run: directory => context.afterPack({ electronPlatformName: 'darwin', appOutDir: directory, packager: { appInfo: { productFilename: 'Trace' } } }) }
}

test('preview signing happens after the universal merge, never on temporary architecture bundles', async () => {
  const h = signingHarness()
  await h.run('/test/release/mac-universal-x64-temp')
  await h.run('/test/release/mac-universal-arm64-temp')
  assert.equal(h.calls.length, 0)
  await h.run('/test/release/mac-universal')
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0][0], 'codesign')
  assert.equal(h.calls[0][1].at(-1), '/test/release/mac-universal/Trace.app')
})

test('signed releases cannot fall back to ad-hoc signing or package without credentials', async () => {
  const h = signingHarness('release')
  await h.run('/test/release/mac-universal')
  assert.equal(h.calls.length, 0)
  const env = { ...process.env }
  for (const key of ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']) delete env[key]
  const child = spawnSync(process.execPath, ['scripts/package-mac.mjs', 'release'], { encoding: 'utf8', env })
  assert.notEqual(child.status, 0)
  assert.match(child.stderr, /Developer ID Application certificate/)
})
