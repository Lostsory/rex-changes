import type { FileChange, PreviewMode, WorkingTree, Worktree } from '../core/review'

export function root(dir?: string): string
export function commonDirectory(dir: string): string
export function listWorktrees(common: string): Worktree[]
export function snapshot(dir: string): WorkingTree
export function preview(dir: string, file: FileChange, mode?: PreviewMode, context?: number): string[]
export function pollSnapshot(dir: string, previous?: undefined, expanded?: Set<string>): { version: string; tree: WorkingTree }
export function pollSnapshot(dir: string, previous?: string, expanded?: Set<string>): { version: string; tree?: WorkingTree }
