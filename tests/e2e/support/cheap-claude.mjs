#!/usr/bin/env node
// Runs the real `claude` for live tests with settings that keep the cost low:
// a small model, no MCP servers and a spending cap per session.
// Flags the app passes come last, so a test that picks a model still gets it.
import { spawn } from 'node:child_process';

const model = process.env['FIDGET_LIVE_MODEL'] || 'haiku';
const budget = process.env['FIDGET_LIVE_BUDGET_USD'] || '0.25';
const cheap = ['--model', model, '--max-budget-usd', budget, '--strict-mcp-config'];
// Extra flags for one test, as a JSON array: rules, hooks or MCP servers, never the user's files.
const extra = JSON.parse(process.env['FIDGET_LIVE_ARGS'] || '[]');

const child = spawn('claude', [...cheap, ...extra, ...process.argv.slice(2)], { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
