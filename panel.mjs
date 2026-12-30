#!/usr/bin/env bun
import { startPanel } from './src/hosts/terminal.tsx'
await startPanel(process.argv[2], process.argv[3])
