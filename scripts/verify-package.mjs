import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const asar = require('@electron/asar')
const app = path.resolve(process.argv[2] || 'release/mac-universal/Trace.app')
const resources = path.join(app, 'Contents/Resources')
const archive = path.join(resources, 'app.asar')
const files = asar.listPackage(archive)
const forbidden =
  /\/(?:\.local-backups|Data_we_take|Records|tests|records-viewer|research|daily-logs)(?:\/|$)|\.(?:csv|p12|p8)$/i
if (files.some((file) => forbidden.test(file)))
  throw new Error(
    'Private data or development-only files found in app package.',
  )
for (const file of [
  'electron/main.mjs',
  'electron/preload.cjs',
  'electron/typing-history.mjs',
  'src/data/typingKeys.mjs',
  'src/data/contentRows.mjs',
])
  asar.extractFile(archive, file)
execFileSync('codesign', ['--verify', '--deep', '--strict', app], {
  stdio: 'inherit',
})
for (const file of [
  path.join(app, 'Contents/MacOS/Trace'),
  path.join(resources, 'trace-focus'),
  path.join(resources, 'trace-native/trace-capture.node'),
  path.join(resources, 'trace-native/libTraceCapture.dylib'),
]) {
  const architectures = execFileSync('lipo', ['-archs', file], {
    encoding: 'utf8',
  })
  if (!architectures.includes('arm64') || !architectures.includes('x86_64'))
    throw new Error(`Universal architecture missing: ${path.basename(file)}`)
}
if (!fs.existsSync(path.join(app, 'Contents/Info.plist')))
  throw new Error('App metadata missing.')
console.log(
  'Package verified: universal app/native capture, valid signature, required modules and no personal records.',
)
