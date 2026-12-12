export type DiffPart = { type: 'equal' | 'insert' | 'delete'; text: string }
export function diffText(before: string, after: string): { parts: DiffPart[]; precise: boolean }
export function documentEdits(before: string, after: string): { edits: { start: number; end: number; text: string }[]; precise: boolean }
