import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { installMacApp } from '../scripts/mac-install-policy.mjs'
function fixture(
  t,
  { same = false, rejectSource = false, rejectInstalled = false } = {},
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-install-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const built = path.join(root, 'build', 'Trace.app')
  const applications = path.join(root, 'apps', 'Trace.app')
  for (const name of [built, applications])
    fs.mkdirSync(name, { recursive: true })
  fs.writeFileSync(path.join(built, 'build-id'), 'new')
  fs.writeFileSync(path.join(applications, 'build-id'), same ? 'new' : 'old')
  const calls = []
  const run = (command, args) => {
    calls.push({ command, args })
    if (command === 'codesign') {
      if (args.includes('--sign'))
        throw new Error('Installer must not sign software')
      const app = args.at(-1)
      if (args.includes('--display')) {
        const hash =
          fs.readFileSync(path.join(app, 'build-id'), 'utf8') === 'new'
            ? 'aaaa'
            : 'bbbb'
        return { status: 0, stderr: `CDHash=${hash}\n` }
      }
      if (
        (rejectSource && app === built) ||
        (rejectInstalled && app === applications)
      )
        return { status: 1, stderr: 'Invalid signature' }
    }
    if (command === 'ditto') fs.cpSync(args[0], args[1], { recursive: true })
    return { status: 0 }
  }
  return { built, applications, run, calls, root, log: () => {} }
}
test('identical signed build is not replaced or stopped', (t) => {
  const f = fixture(t, { same: true })
  assert.equal(installMacApp(f).changed, false)
  assert.ok(f.calls.every((call) => call.command === 'codesign'))
})
test('update preserves packaged signature and replaces only target app', (t) => {
  const f = fixture(t)
  assert.equal(installMacApp(f).changed, true)
  assert.equal(
    fs.readFileSync(path.join(f.applications, 'build-id'), 'utf8'),
    'new',
  )
  assert.ok(!f.calls.some((call) => call.args.includes('--sign')))
  assert.deepEqual(fs.readdirSync(path.dirname(f.applications)), ['Trace.app'])
})
test('invalid candidate does not stop or remove working installation', (t) => {
  const f = fixture(t, { rejectSource: true })
  assert.throws(() => installMacApp(f), /Invalid signature/)
  assert.equal(
    fs.readFileSync(path.join(f.applications, 'build-id'), 'utf8'),
    'old',
  )
  assert.ok(!f.calls.some((call) => call.command === 'killall'))
})
test('failed installed validation restores previous installation', (t) => {
  const f = fixture(t, { rejectInstalled: true })
  assert.throws(() => installMacApp(f), /Invalid signature/)
  assert.equal(
    fs.readFileSync(path.join(f.applications, 'build-id'), 'utf8'),
    'old',
  )
  assert.deepEqual(fs.readdirSync(path.dirname(f.applications)), ['Trace.app'])
})
