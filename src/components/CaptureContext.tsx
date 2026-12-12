import type { ClipboardEvent } from '../data/types'
const providers = [
  [/chatgpt|chat\.openai/i, 'ChatGPT'],
  [/claude/i, 'Claude'],
  [/gemini/i, 'Gemini'],
  [/perplexity/i, 'Perplexity'],
  [/copilot/i, 'Copilot'],
  [/deepseek/i, 'DeepSeek'],
  [/grok/i, 'Grok'],
  [/notebooklm/i, 'NotebookLM'],
  [/mistral/i, 'Mistral'],
  [/ollama/i, 'Ollama'],
  [/lm studio/i, 'LM Studio'],
] as const
export function aiSourceLabel(event: ClipboardEvent) {
  if (event.provenance !== 'ai' && event.originalProvenance !== 'ai')
    return null
  let hostname = ''
  try {
    if (event.sourceUrl) hostname = new URL(event.sourceUrl).hostname
  } catch {}
  const provider = [hostname, event.sourceApp, event.sourceTitle]
    .map((source) => providers.find(([pattern]) => pattern.test(source))?.[1])
    .find(Boolean)
  return provider ? `AI SOURCE · ${provider}` : 'AI SOURCE'
}
export function CaptureContext({
  label,
  app,
  title,
  url,
  kind,
}: {
  label: string
  app?: string
  title?: string
  url?: string
  kind?: 'browser' | 'app' | 'file'
}) {
  const known = app && app !== 'Unknown source'
  const browser =
    kind === 'browser' ||
    (!kind &&
      (url ||
        /\b(chrome|safari|brave|firefox|edge|arc|vivaldi|opera)\b/i.test(
          app ?? '',
        )))
  return (
    <div className="capture-context">
      <dt>{label}</dt>
      <dd>
        <strong>{known ? app : 'Unknown'}</strong>
        {known && (
          <span className="capture-kind">
            {browser ? 'Browser' : kind === 'file' ? 'File' : 'App'}
          </span>
        )}
        {title && title !== app && (
          <span className="capture-title">{title}</span>
        )}
        {url && <span className="mono clip-simple-url">{url}</span>}
      </dd>
    </div>
  )
}
