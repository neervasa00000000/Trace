import { execFileSync } from 'node:child_process'
import path from 'node:path'
export default async function afterPack(context) {
  if (
    context.electronPlatformName !== 'darwin' ||
    process.env.TRACE_SIGNING_MODE === 'release' ||
    /-universal-(?:x64|arm64)-temp$/.test(context.appOutDir)
  )
    return
  const appPath = path.join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`,
  )
  execFileSync(
    'codesign',
    ['--force', '--deep', '--sign', '-', '--timestamp=none', appPath],
    { stdio: 'inherit' },
  )
  console.log('Preview build signed locally; not Apple-notarized.')
}
