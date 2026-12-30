import type { FileChange, PreviewMode, WorkingTree } from '../core/review'

export function root(dir?: string): string
export function snapshot(dir: string): WorkingTree
export function preview(dir: string, file: FileChange, mode?: PreviewMode, context?: number): string[]
