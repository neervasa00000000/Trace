import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
const defaultRun = (command, args) =>
  spawnSync(command, args, { encoding: 'utf8' })
function checked(run, command, args) {
  const result = run(command, args)
  if (result.error || result.status !== 0) {
    throw new Error(
      `${command} failed: ${result.error?.message || result.stderr || result.status}`,
    )
  }
  return result
}
function signedHash(run, appPath) {
  const result = run('codesign', ['--display', '--verbose=4', appPath])
  if (result.status !== 0) return null
  return (
    `${result.stdout || ''}\n${result.stderr || ''}`.match(
      /^CDHash=([a-f0-9]+)$/m,
    )?.[1] || null
  )
}
export function installMacApp({
  built,
  applications,
  run = defaultRun,
  log = console.log,
}) {
  checked(run, 'codesign', ['--verify', '--deep', '--strict', built])
  const candidateHash = signedHash(run, built)
  if (!candidateHash)
    throw new Error(
      'Cannot determine the signed build identity; installation stopped.',
    )
  if (
    fs.existsSync(applications) &&
    signedHash(run, applications) === candidateHash
  ) {
    const validation = run('codesign', [
      '--verify',
      '--deep',
      '--strict',
      applications,
    ])
    if (!validation.error && validation.status === 0) {
      log(
        'This signed build is already installed; app and permissions left unchanged.',
      )
      return { changed: false }
    }
  }
  const suffix = randomUUID()
  const stage = path.join(
    path.dirname(applications),
    `.Trace-install-${suffix}.app`,
  )
  const backup = path.join(
    path.dirname(applications),
    `.Trace-previous-${suffix}.app`,
  )
  let backedUp = false
  let installed = false
  try {
    checked(run, 'ditto', [built, stage])
    checked(run, 'codesign', ['--verify', '--deep', '--strict', stage])
    run('killall', ['Trace'])
    run('pkill', [
      '-f',
      '^/Applications/Trace[.]app/Contents/Resources/trace-focus( |$)',
    ])
    if (fs.existsSync(applications)) {
      fs.renameSync(applications, backup)
      backedUp = true
    }
    fs.renameSync(stage, applications)
    installed = true
    checked(run, 'codesign', ['--verify', '--deep', '--strict', applications])
    if (backedUp) fs.rmSync(backup, { recursive: true, force: true })
    log(`Installed signed build without re-signing: ${applications}`)
    log(
      'A changed ad-hoc-signed build may require a new macOS Accessibility grant.',
    )
    return { changed: true }
  } catch (error) {
    if (installed) fs.rmSync(applications, { recursive: true, force: true })
    if (backedUp && fs.existsSync(backup)) fs.renameSync(backup, applications)
    throw error
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}
