import type { TypingKey, TextChunk } from './types'
export function keyLabel(event: TypingKey): string
export function keyText(event: TypingKey): string
export function appendKeySession(sessions: TextChunk[], event: TypingKey): TextChunk[]
