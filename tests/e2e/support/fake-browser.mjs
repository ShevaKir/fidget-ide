#!/usr/bin/env node
// Stands in for a browser in "Open in…": writes the link it got to a file.
import { appendFileSync } from 'node:fs';

const log = process.env['FAKE_BROWSER_LOG'];
if (log) appendFileSync(log, `${process.argv.slice(2).join(' ')}\n`);
