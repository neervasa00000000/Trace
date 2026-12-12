import fs from 'node:fs'
import path from 'node:path'
import { installMacApp } from './mac-install-policy.mjs'
const root = path.resolve(import.meta.dirname, '..')
const release = path.join(root, 'release')
const built =
  fs.existsSync(release) &&
  fs
    .readdirSync(release)
    .filter((name) => name.startsWith('mac'))
    .map((name) => path.join(release, name, 'Trace.app'))
    .find((candidate) => fs.existsSync(candidate))
if (!built) {
  console.error(
    'Trace.app not found under release/. Run npm run app:build first.',
  )
  process.exit(1)
}
installMacApp({ built, applications: '/Applications/Trace.app' })
fs.rmSync(release, { recursive: true, force: true })
console.log('Open /Applications/Trace.app')
