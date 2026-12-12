import { execFile } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { app } from 'electron'
const execFileAsync = promisify(execFile)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BROWSER_APPS = new Set([
  'Google Chrome',
  'Chromium',
  'Brave Browser',
  'Microsoft Edge',
  'Safari',
  'Arc',
  'Firefox',
  'Opera',
  'Vivaldi',
  'Dia',
  'Orion',
])
export function helperPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'trace-focus')
  }
  return path.join(__dirname, 'helpers', 'trace-focus')
}
async function runOsascript(script, timeoutMs = 2000) {
  const { stdout } = await execFileAsync('osascript', ['-e', script], {
    timeout: timeoutMs,
    maxBuffer: 1024 * 64,
  })
  return stdout.trim()
}
async function getFrontmostViaHelper() {
  try {
    const bin = helperPath()
    const { stdout } = await execFileAsync(bin, [], {
      timeout: 2000,
      maxBuffer: 1024 * 16,
    })
    const [appName = '', windowTitle = '', changeCountRaw = ''] =
      stdout.split('\n')
    if (!appName.trim()) return null
    const parsedCount = Number.parseInt(changeCountRaw.trim(), 10)
    return {
      appName: appName.trim(),
      windowTitle: windowTitle.trim(),
      changeCount: Number.isFinite(parsedCount) ? parsedCount : undefined,
    }
  } catch {
    return null
  }
}
async function getFrontmostViaOsascript() {
  try {
    const out = await runOsascript(`
tell application "System Events"
  set frontProcess to first application process whose frontmost is true
  set appName to name of frontProcess
  set winTitle to ""
  try
    if (count of windows of frontProcess) > 0 then
      set winTitle to name of front window of frontProcess
    end if
  end try
  return appName & linefeed & winTitle
end tell
`)
    const [appName = '', windowTitle = ''] = out.split('\n')
    if (!appName.trim()) return null
    return { appName: appName.trim(), windowTitle: windowTitle.trim() }
  } catch {
    return null
  }
}
export async function getFrontmost() {
  return (await getFrontmostViaHelper()) || (await getFrontmostViaOsascript())
}
export async function getBrowserTab(appName) {
  if (!BROWSER_APPS.has(appName)) return null
  const scripts = {
    Safari: `
tell application "Safari"
  if (count of windows) is 0 then return ""
  set t to name of current tab of front window
  set u to URL of current tab of front window
  return t & linefeed & u
end tell
`,
    Firefox: `
tell application "System Events"
  tell process "Firefox"
    if (count of windows) is 0 then return ""
    return name of front window & linefeed
  end tell
end tell
`,
  }
  const chromeFamily = [
    'Google Chrome',
    'Chromium',
    'Brave Browser',
    'Microsoft Edge',
    'Arc',
    'Opera',
    'Vivaldi',
    'Dia',
    'Orion',
  ]
  let script = scripts[appName]
  if (!script && chromeFamily.includes(appName)) {
    script = `
tell application "${appName}"
  if (count of windows) is 0 then return ""
  set t to title of active tab of front window
  set u to URL of active tab of front window
  return t & linefeed & u
end tell
`
  }
  if (!script) return null
  try {
    const out = await runOsascript(script, 2500)
    if (!out) return null
    const [tabTitle = '', url = ''] = out.split('\n')
    return { tabTitle: tabTitle.trim(), url: url.trim() }
  } catch {
    return null
  }
}
export function classifyKind(appName) {
  if (BROWSER_APPS.has(appName)) return 'browser'
  const lower = appName.toLowerCase()
  if (
    lower.includes('finder') ||
    lower.includes('preview') ||
    lower.includes('pages') ||
    lower.includes('numbers') ||
    lower.includes('keynote')
  ) {
    return 'file'
  }
  return 'app'
}
export function isBrowserApp(appName) {
  return BROWSER_APPS.has(appName)
}
export function isSelfApp(appName, windowTitle) {
  if (appName === 'Electron' || appName === 'Trace') return true
  if (windowTitle && /^Trace\b/i.test(windowTitle)) return true
  return false
}
const NOISE_APPS = new Set([
  'UserNotificationCenter',
  'Notification Center',
  'Control Center',
  'Spotlight',
  'loginwindow',
  'Window Server',
  'Dock',
  'SystemUIServer',
  'AirPlayUIAgent',
  'universalAccessAuthWarn',
  'SecurityAgent',
  'coreautha',
])
export function isNoiseApp(appName = '') {
  if (!appName) return false
  if (NOISE_APPS.has(appName)) return true
  const lower = appName.toLowerCase()
  return (
    lower.includes('notification') ||
    lower.includes('control centre') ||
    lower.includes('control center')
  )
}
export function isWhatsAppContext(appName = '', title = '', url = '') {
  const app = (appName || '').toLowerCase()
  const t = (title || '').toLowerCase()
  const u = (url || '').toLowerCase()
  if (app.includes('whatsapp')) return true
  if (t.includes('whatsapp')) return true
  if (u.includes('whatsapp.com') || u.includes('web.whatsapp.com')) return true
  return false
}
const AUTH_TITLE_RE =
  /\b(sign[\s_-]?in|sign[\s_-]?up|log[\s_-]?in|log[\s_-]?on|create account|register|registration|forgot password|reset password|authenticate|authentication|sso|single sign[\s_-]?on|enter password|verify (your )?email|two[\s_-]?factor|2fa|otp)\b/i
const AUTH_URL_RE =
  /(?:^|[/?#_.=-])(login|signin|sign-in|signup|sign-up|register|registration|auth|oauth|sso|password|forgot|reset-password|create-account|accounts?\.google|login\.microsoftonline|appleid\.apple)(?:$|[/?&#.=-])/i
export function detectAuthContext(appName = '', title = '', url = '') {
  const t = title || ''
  const u = url || ''
  const combined = `${t} ${u}`
  if (!AUTH_TITLE_RE.test(combined) && !AUTH_URL_RE.test(u)) return null
  if (/\bsign[\s_-]?up\b|\bregister\b|\bcreate account\b/i.test(combined)) {
    return 'signup'
  }
  if (/\bsign[\s_-]?in\b|\blog[\s_-]?in\b|\blog[\s_-]?on\b/i.test(combined)) {
    return 'signin'
  }
  return 'auth'
}
export function shouldSkipContentCapture(appName = '', title = '', url = '') {
  if (isWhatsAppContext(appName, title, url)) return true
  if (detectAuthContext(appName, title, url)) return true
  return false
}
export function privacyPauseLabel(appName = '', title = '', url = '') {
  if (isWhatsAppContext(appName, title, url)) return 'WhatsApp (not recorded)'
  const auth = detectAuthContext(appName, title, url)
  if (auth === 'signin') return 'Sign in (not recorded)'
  if (auth === 'signup') return 'Sign up (not recorded)'
  if (auth === 'auth') return 'Sign in / Sign up (not recorded)'
  return null
}
export function normalizeTitle(title = '') {
  let t = String(title || '').trim()
  if (!t) return ''
  t = t.replace(/^\(\d{1,4}\)\s*/g, '')
  t = t.replace(/^\[\d{1,4}\]\s*/g, '')
  t = t.replace(/^•+\s*\d{0,4}\s*/g, '')
  t = t.replace(/\s*\(\d{1,4}\)\s*$/g, '')
  t = t.replace(/\s*\[\d{1,4}\]\s*$/g, '')
  t = t.replace(/\s*[-–—]\s*\d{1,4}\s*(new|unread|messages?)?\s*$/i, '')
  t = t.replace(/\s+/g, ' ').trim()
  return t
}
export function stableFocusKey(appName = '', title = '', url = '') {
  const app = (appName || '').trim()
  const u = (url || '').trim()
  if (u) {
    const cleanUrl = u.replace(/#.*$/, '').replace(/\/$/, '')
    return `${app}|url:${cleanUrl}`
  }
  return `${app}|title:${normalizeTitle(title)}`
}
const AI_DOMAINS = [
  'chatgpt.com',
  'chat.openai.com',
  'openai.com',
  'claude.ai',
  'anthropic.com',
  'gemini.google.com',
  'aistudio.google.com',
  'perplexity.ai',
  'copilot.microsoft.com',
  'poe.com',
  'deepseek.com',
  'grok.com',
  'mistral.ai',
  'huggingface.co',
  'phind.com',
  'you.com',
  'notebooklm.google.com',
  'v0.dev',
  'bolt.new',
  'lovable.dev',
]
const AI_KEYWORDS = [
  'chatgpt',
  'claude',
  'gemini',
  'perplexity',
  'copilot',
  'ollama',
  'lm studio',
  'deepseek',
  'grok',
  'notebooklm',
]
export function isAiSource(appName = '', windowTitle = '', url = '') {
  const app = appName.toLowerCase()
  if (AI_KEYWORDS.some((keyword) => app.includes(keyword))) return true
  if (url) {
    try {
      const { hostname } = new URL(url)
      return AI_DOMAINS.some(
        (domain) => hostname === domain || hostname.endsWith('.' + domain),
      )
    } catch {
      return false
    }
  }
  const title = windowTitle.toLowerCase().split(/\s+[·–—|-]\s+/)
  return (
    isBrowserApp(appName) &&
    title.some((part) => AI_KEYWORDS.includes(part.trim()))
  )
}
export function classifyClipboardContent(
  text = '',
  hasImage = false,
  appName = '',
) {
  const trimmed = text.trim()
  if (!trimmed && hasImage) return 'image'
  if (/^https?:\/\/\S+$/i.test(trimmed) && !trimmed.includes('\n')) {
    return 'url'
  }
  const appLower = (appName || '').toLowerCase()
  const codeApps = [
    'cursor',
    'code',
    'visual studio code',
    'xcode',
    'terminal',
    'iterm2',
    'warp',
    'zed',
    'webstorm',
    'intellij',
    'pycharm',
  ]
  const hasCodeTokens =
    /(?:^\s*(?:import|export|const|let|var|function|class|def|interface|type|return|#include|package|SELECT|FROM|WHERE)\b|=>|\{\s*\n|\}\s*;?$|<\w+[^>]*>)/m.test(
      trimmed,
    )
  if (
    hasCodeTokens ||
    (codeApps.some((a) => appLower.includes(a)) && trimmed.includes('\n'))
  ) {
    return 'code'
  }
  return 'text'
}
