import { createHash } from 'node:crypto'
const webProviders = new Map([
  ['chatgpt.com', 'ChatGPT'],
  ['chat.openai.com', 'ChatGPT'],
  ['claude.ai', 'Claude'],
  ['gemini.google.com', 'Gemini'],
  ['perplexity.ai', 'Perplexity'],
  ['www.perplexity.ai', 'Perplexity'],
  ['grok.com', 'Grok'],
  ['copilot.microsoft.com', 'Copilot'],
])
const desktopProviders = new Map([
  ['com.openai.chat', 'ChatGPT'],
  ['com.openai.codex', 'Codex'],
  ['com.anthropic.claudefordesktop', 'Claude'],
  ['com.todesktop.230313mzl4w4u92', 'Cursor'],
])
export const conversationSources = JSON.stringify({
  hosts: [...webProviders.keys()],
  apps: [...desktopProviders.keys()],
})
const messageContainers = new Set(['article', 'group', 'section', 'listitem'])
const skippedRoles = new Set([
  'button',
  'toolbar',
  'menu',
  'navigation',
  'input',
  'document',
])
const userMarkers = new Set([
  'you said',
  'you',
  'user',
  'user message',
  'your message',
  'your prompt',
])
function sourceOf(snapshot) {
  if (typeof snapshot.pageUrl === 'string' && snapshot.pageUrl) {
    try {
      const url = new URL(snapshot.pageUrl)
      if (url.protocol !== 'https:') return null
      const provider = webProviders.get(url.hostname)
      return provider ? { provider, context: url.origin + url.pathname } : null
    } catch {
      return null
    }
  }
  const provider =
    snapshot.appId === 'com.openai.codex' && snapshot.appName === 'ChatGPT'
      ? 'ChatGPT'
      : desktopProviders.get(snapshot.appId)
  return provider ? { provider, context: snapshot.appId } : null
}
function markerRole(label, provider) {
  if (typeof label !== 'string') return null
  const marker = label
    .trim()
    .toLowerCase()
    .replace(/[:：]$/, '')
    .trim()
  if (userMarkers.has(marker)) return 'user'
  const name = provider.toLowerCase()
  if (
    [
      'assistant',
      'assistant message',
      'ai reply',
      'ai response',
      'ai said',
      'ai replied',
      name,
      `${name} said`,
      `${name} replied`,
      `${name} response`,
      `${name} reply`,
    ].includes(marker)
  )
    return 'assistant'
  return null
}
function bodyText(node) {
  if (skippedRoles.has(node.role)) return ''
  if (typeof node.text === 'string' && node.text.trim()) return node.text.trim()
  return (node.children || []).map(bodyText).filter(Boolean).join('\n')
}
function leadingHeading(node) {
  if (!node) return null
  if (node.role === 'heading') return node
  if (!['wrapper', 'group'].includes(node.role) || node.text) return null
  return leadingHeading(node.children?.[0])
}
function speakerHeading(node, provider) {
  const heading = leadingHeading(node)
  if (!heading) return null
  const text = bodyText(heading)
  if (!/\b(?:said|replied)\s*[:：]?$/i.test(text)) return null
  const role = markerRole(text, provider)
  return role ? { heading, role } : null
}
function messageBody(node, marker) {
  if (node === marker || skippedRoles.has(node.role)) return ''
  if (typeof node.text === 'string') return node.text.trim()
  return (node.children || [])
    .map((child) => messageBody(child, marker))
    .filter(Boolean)
    .join('\n')
}
export function splitChatGPTTranscript(text, initialRole) {
  if (typeof text !== 'string') return []
  const turns = []
  let role = initialRole
  let lines = []
  let switches = 0
  const flush = () => {
    const body = lines.join('\n').trim()
    if (body && role) turns.push({ role, text: body })
    lines = []
  }
  for (const line of text.split(/\r?\n/)) {
    const marker = line.trim()
    if (/^ChatGPT can make mistakes\.|^Latest response$/i.test(marker)) break
    const match = /^(You|ChatGPT) said[:：]$/i.exec(marker)
    if (match) {
      const next = match[1].toLowerCase() === 'you' ? 'user' : 'assistant'
      if (role && role !== next) switches++
      flush()
      role = next
    } else {
      lines.push(line)
    }
  }
  flush()
  return switches >= 2 &&
    turns.some((turn) => turn.role === 'assistant') &&
    turns.some((turn) => turn.role === 'user')
    ? turns
    : []
}
export function detectConversationTurns(snapshot) {
  const source = sourceOf(snapshot)
  if (
    !source ||
    typeof snapshot.scope !== 'string' ||
    !snapshot.scope ||
    !Array.isArray(snapshot.nodes)
  )
    return []
  const turns = []
  const ids = new Set()
  const turnId = (key, role) => {
    const identity = JSON.stringify([source.context, snapshot.scope, key, role])
    return (
      'chat-' + createHash('sha256').update(identity).digest('hex').slice(0, 32)
    )
  }
  const addTurn = (id, role, value) => {
    const text = value.slice(0, 24000)
    if (!text) return
    if (ids.has(id)) return
    ids.add(id)
    turns.push({ id, role, provider: source.provider, text })
  }
  const addMessage = (key, role, text) => {
    const id = turnId(key, role)
    const embedded =
      source.provider === 'ChatGPT' ? splitChatGPTTranscript(text, role) : []
    if (!embedded.length) {
      addTurn(id, role, text)
      return
    }
    for (const [index, turn] of embedded.entries()) {
      addTurn(`${id}:turn:${index}`, turn.role, turn.text)
    }
  }
  const visit = (node) => {
    if (!node || skippedRoles.has(node.role)) return
    const children = node.children || []
    const boundaries = children.map(
      (child) =>
        child.role === 'heading' && speakerHeading(child, source.provider),
    )
    if (
      !node.partial &&
      messageContainers.has(node.role) &&
      typeof node.key === 'string' &&
      node.key
    ) {
      const heading = leadingHeading(children[0])
      const labelRole = markerRole(node.label, source.provider)
      const headingText = heading ? bodyText(heading) : ''
      const headingRole =
        node.role === 'article' ||
        /\b(?:said|replied)[:：]?$/i.test(headingText)
          ? markerRole(headingText, source.provider)
          : null
      const role = labelRole || headingRole
      if (role && (!labelRole || !headingRole || labelRole === headingRole)) {
        if (
          boundaries.filter(Boolean).length <= 1 &&
          !children.some(
            (child) =>
              child.role === 'article' ||
              (messageContainers.has(child.role) &&
                markerRole(child.label, source.provider)),
          )
        ) {
          const text = messageBody(node, headingRole ? heading : null)
          if (text) {
            addMessage(node.key, role, text)
            return
          }
        }
      }
    }
    if (
      !node.partial &&
      boundaries.some(Boolean) &&
      typeof node.key === 'string'
    ) {
      let index = 0
      while (index < children.length) {
        const speaker = boundaries[index]
        if (!speaker) {
          visit(children[index++])
          continue
        }
        const start = index++
        while (
          index < children.length &&
          children[index].role !== 'heading' &&
          children[index].role !== 'article' &&
          !markerRole(children[index].label, source.provider)
        )
          index++
        const text = children
          .slice(start + 1, index)
          .map((child) => messageBody(child, null))
          .filter(Boolean)
          .join('\n')
        addMessage(
          children[start].key || `${node.key}:heading:${start}`,
          speaker.role,
          text,
        )
      }
      return
    }
    for (const child of children) visit(child)
  }
  for (const node of snapshot.nodes) visit(node)
  return turns.slice(-80)
}
