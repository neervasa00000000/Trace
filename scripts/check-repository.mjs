import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean)
const forbidden =
  /(^|\/)(node_modules|dist|release|research|daily-logs|Data_we_take|Records|records-viewer|browser-extension|\.local-backups)(\/|$)|\.(csv|p12|p8|pem|key|dylib|node)$|(^|\/)(session-store\.json|capture-health\.json|\.DS_Store|\.env(?:\..*)?)$/i
const allowedRoots = new Set([
  '.github',
  'assets',
  'docs',
  'electron',
  'scripts',
  'src',
  'tests',
])
const allowedFiles = new Set([
  '.gitignore',
  'README.md',
  'package.json',
  'package-lock.json',
  'index.html',
  'vite.config.ts',
  'tsconfig.json',
  'tsconfig.node.json',
  'electron-builder.config.cjs',
])
const errors = []
for (const file of files) {
  if (
    forbidden.test(file) ||
    file.includes('@') ||
    (!allowedRoots.has(file.split('/')[0]) && !allowedFiles.has(file))
  )
    errors.push(file)
  if (/\.(?:mjs|cjs|tsx?|json|md|ya?ml|swift|c)$/.test(file)) {
    const content = fs.readFileSync(file, 'utf8')
    if (
      /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:ghp|gho)_[A-Za-z0-9]{30,}|\/Users\/neervasa\//.test(
        content,
      )
    )
      errors.push(`${file}: private data or machine-specific path`)
  }
}
if (errors.length)
  throw new Error('Repository check failed:\n' + errors.join('\n'))
console.log(
  `Repository check passed: ${files.length} source files, no recordings, credentials or generated binaries.`,
)
