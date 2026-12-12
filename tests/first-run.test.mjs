import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { localDay } from '../electron/daily-logs.mjs'

test('a new or recovered user profile starts fully paused with no captured data', () => {
  const source = fs
    .readFileSync(new URL('../electron/store.mjs', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?from ['"][^'"]+['"]\n/gm, '')
    .replace(/^export /gm, '')
  for (const recovered of [false, true]) {
    const context = vm.createContext({
      app: { getPath: () => '/fixture-profile' },
      path,
      localDay,
      loadSessionFile: () => ({ session: null, recovered }),
    })
    vm.runInContext(source, context)
    const profile = vm.runInContext('loadSessionStore()', context)
    assert.equal(profile.trackingOn, false)
    assert.equal(profile.capturePreferences, null)
    assert.equal(profile.clipboardEvents.length, 0)
    assert.equal(profile.activityEvents.length, 0)
    assert.equal(profile.contentChunks.length, 0)
    assert.equal(profile.recovered, recovered)
  }
})
