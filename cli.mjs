#!/usr/bin/env node
import fs from 'node:fs';
import { record, serve } from './office.mjs';

const [cmd, value] = process.argv.slice(2);
if (cmd === 'hook') {
  // Called by Claude Code. It must stay silent and never fail.
  try { record(JSON.parse(fs.readFileSync(0, 'utf8'))); } catch { /* a picture is not worth an error */ }
} else if (!cmd || cmd === '--port') {
  try {
    const s = await serve(cmd ? Number(value) : 4848);
    console.log(`The dachshunds are in: http://localhost:${s.address().port}\nPress Ctrl+C to close the office.`);
  } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? 'This port is busy. Try: dachshund-office --port 4849' : e.message);
    process.exitCode = 1;
  }
} else console.log('dachshund-office                 open the office\ndachshund-office --port 4849     use another port');
