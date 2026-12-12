import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
if (process.platform !== 'darwin')
  throw new Error('The native capture adapter requires macOS.')
const includes = [
  process.env.TRACE_NODE_INCLUDE,
  path.join(root, 'node_modules/node-api-headers/include'),
  '/usr/local/include/node',
  '/opt/homebrew/include/node',
]
const include = includes.find(
  (candidate) => candidate && fs.existsSync(path.join(candidate, 'node_api.h')),
)
if (!include)
  throw new Error(
    'Node-API headers missing. Run npm ci or set TRACE_NODE_INCLUDE.',
  )
const requested = process.env.TRACE_ARCH || process.arch
const architectures =
  requested === 'universal'
    ? ['arm64', 'x86_64']
    : [requested === 'x64' ? 'x86_64' : requested]
if (architectures.some((arch) => !['arm64', 'x86_64'].includes(arch)))
  throw new Error('TRACE_ARCH must be arm64, x64 or universal.')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-native-build-'))
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })
fs.mkdirSync('electron/native', { recursive: true })
try {
  for (const arch of architectures) {
    const directory = path.join(temporary, arch)
    fs.mkdirSync(directory)
    const target = `${arch}-apple-macos13.0`
    const swift = [
      '-O',
      '-target',
      target,
      '-module-cache-path',
      path.join(os.tmpdir(), 'trace-swift-module-cache'),
    ]
    run('swiftc', [
      ...swift,
      'electron/helpers/trace-focus.swift',
      'electron/helpers/main.swift',
      '-o',
      path.join(directory, 'trace-focus'),
    ])
    run('swiftc', [
      ...swift,
      '-emit-library',
      'electron/helpers/trace-focus.swift',
      'electron/helpers/capture-runtime.swift',
      '-Xlinker',
      '-install_name',
      '-Xlinker',
      '@rpath/libTraceCapture.dylib',
      '-o',
      path.join(directory, 'libTraceCapture.dylib'),
    ])
    run('clang', [
      '-target',
      target,
      '-bundle',
      '-undefined',
      'dynamic_lookup',
      '-std=c11',
      '-DNAPI_VERSION=8',
      `-I${include}`,
      'electron/native/bridge.c',
      `-L${directory}`,
      '-lTraceCapture',
      '-Wl,-rpath,@loader_path',
      '-o',
      path.join(directory, 'trace-capture.node'),
    ])
  }
  for (const [name, destination] of [
    ['trace-focus', 'electron/helpers/trace-focus'],
    ['libTraceCapture.dylib', 'electron/native/libTraceCapture.dylib'],
    ['trace-capture.node', 'electron/native/trace-capture.node'],
  ]) {
    const inputs = architectures.map((arch) => path.join(temporary, arch, name))
    if (inputs.length === 1) fs.copyFileSync(inputs[0], destination)
    else run('lipo', ['-create', ...inputs, '-output', destination])
    if (name === 'trace-focus') fs.chmodSync(destination, 0o755)
  }
} finally {
  fs.rmSync(temporary, { recursive: true, force: true })
}
