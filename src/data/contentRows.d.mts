import type { TextChunk, ClipboardEvent } from './types'
export type ContentRow = { type: 'clipboard'; event: ClipboardEvent } | { type: 'text'; chunk: TextChunk }
export function contentRows(chunks: TextChunk[], clips: ClipboardEvent[], keys?: TextChunk[]): ContentRow[]
export function rowApps(row: ContentRow): string[]
export function filterRows(rows: ContentRow[], options?: { filter?: string; app?: string; query?: string }): ContentRow[]
