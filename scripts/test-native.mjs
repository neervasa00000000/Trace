import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
if (process.platform !== 'darwin') {
  console.log('Native tests require macOS.')
  process.exit(0)
}
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-native-tests-'))
try {
  for (const name of [
    'native-key-check',
    'typing-draft-check',
    'native-range-check',
  ]) {
    const binary = path.join(directory, name)
    execFileSync(
      'swiftc',
      [
        '-module-cache-path',
        '/tmp/trace-swift-module-cache',
        'electron/helpers/trace-focus.swift',
        `tests/${name}.swift`,
        '-o',
        binary,
      ],
      { stdio: 'inherit' },
    )
    execFileSync(binary, [], { stdio: 'inherit' })
  }
} finally {
  fs.rmSync(directory, { recursive: true, force: true })
}
