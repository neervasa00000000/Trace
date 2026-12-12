import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
const mode = process.argv[2] || 'preview'
if (!['preview', 'release'].includes(mode))
  throw new Error('Use npm run package:mac -- preview or release.')
if (mode === 'release') {
  if (!process.env.CSC_LINK || !process.env.CSC_KEY_PASSWORD)
    throw new Error(
      'A Developer ID Application certificate and password are required for a signed release.',
    )
  const appleID =
    process.env.APPLE_ID &&
    process.env.APPLE_APP_SPECIFIC_PASSWORD &&
    process.env.APPLE_TEAM_ID
  const appleAPI =
    process.env.APPLE_API_KEY &&
    process.env.APPLE_API_KEY_ID &&
    process.env.APPLE_API_ISSUER
  if (!appleID && !appleAPI)
    throw new Error(
      'Apple notarization credentials are required for a signed release.',
    )
}
const env = {
  ...process.env,
  TRACE_ARCH: 'universal',
  TRACE_SIGNING_MODE: mode,
}
const run = (args) => execFileSync('npm', args, { stdio: 'inherit', env })
run(['run', 'helper:build'])
run(['run', 'build'])
execFileSync(
  path.resolve('node_modules/.bin/electron-builder'),
  [
    '--config',
    'electron-builder.config.cjs',
    '--mac',
    '--universal',
    '--publish',
    'never',
  ],
  { stdio: 'inherit', env },
)
execFileSync(
  process.execPath,
  [
    'scripts/verify-package.mjs',
    'release/mac-universal/Trace.app',
    ...(mode === 'release' ? ['--release'] : []),
  ],
  { stdio: 'inherit', env },
)
const files = fs
  .readdirSync('release')
  .filter((name) => /\.(dmg|zip)$/.test(name))
  .sort()
if (!files.length) throw new Error('No installer was produced.')
const checksums =
  files
    .map(
      (name) =>
        `${createHash('sha256')
          .update(fs.readFileSync(path.join('release', name)))
          .digest('hex')}  ${name}`,
    )
    .join('\n') + '\n'
fs.writeFileSync('release/SHA256SUMS', checksums)
console.log(
  `${mode === 'preview' ? 'Preview' : 'Signed'} universal Mac packages are in release/.`,
)
