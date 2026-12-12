const signed = process.env.TRACE_SIGNING_MODE === 'release'
module.exports = {
  appId: 'research.trace.app',
  productName: 'Trace',
  directories: { output: 'release', buildResources: 'assets' },
  files: [
    'dist/**/*',
    'src/data/*.mjs',
    'electron/*.mjs',
    'electron/preload.cjs',
    'package.json',
  ],
  extraResources: [
    { from: 'electron/helpers/trace-focus', to: 'trace-focus' },
    {
      from: 'electron/native',
      to: 'trace-native',
      filter: ['*.node', '*.dylib'],
    },
  ],
  artifactName: 'Trace-${version}-${arch}.${ext}',
  forceCodeSigning: signed,
  mac: {
    category: 'public.app-category.productivity',
    icon: 'assets/icon.icns',
    minimumSystemVersion: '13.0',
    target: ['dmg', 'zip'],
    identity: signed ? undefined : null,
    hardenedRuntime: signed,
    notarize: signed,
    extendInfo: {
      NSAppleEventsUsageDescription:
        'Trace reads the active app, window title, and browser tab while recording is on.',
      CFBundleDisplayName: 'Trace',
    },
  },
  dmg: {
    title: 'Trace',
    contents: [
      { x: 130, y: 180, type: 'file' },
      { x: 410, y: 180, type: 'link', path: '/Applications' },
    ],
  },
  afterPack: 'scripts/afterPack.mjs',
}
