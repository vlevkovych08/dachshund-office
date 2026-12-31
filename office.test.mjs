import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.env.DACHSHUND_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dachshund-'));
const { slim, view, load, serve } = await import('./office.mjs');
const CLI = fileURLToPath(new URL('./cli.mjs', import.meta.url));
const ev = (t, e, x = {}) => ({ t, s: 'S1', e, p: 'shop', ...x });

test('prompts, commands and full paths never reach the disk', () => {
  const o = JSON.stringify(slim({ session_id: 's', hook_event_name: 'PreToolUse', cwd: '/home/me/private/shop', prompt: 'my secret plan', tool_name: 'Bash', tool_input: { command: 'curl -H token123', file_path: '/home/me/private/shop/cart.js' } }));
  assert.ok(o.includes('cart.js') && o.includes('shop'));
  for (const x of ['secret', 'token123', 'private']) assert.ok(!o.includes(x), x);
  assert.equal(slim(null), null);
  assert.equal(slim({ hook_event_name: 'Stop' }), null);
});

test('follows a session from the prompt to the end', () => {
  const now = 1000, st = (l) => view(l, { now }).agents[0];
  const a = [ev(1, 'UserPromptSubmit'), ev(2, 'PreToolUse', { n: 'Read', f: 'a.js' })];
  assert.deepEqual([st(a).id, st(a).status, st(a).task], ['boss', 'work', 'Reading a.js']);
  a.push(ev(3, 'Notification', { w: 'permission_prompt' }));
  assert.equal(st(a).status, 'wait');
  assert.equal(view(a, { now }).waiting, 1);
  a.push(ev(4, 'PostToolUse', { n: 'Edit', f: 'a.js' }), ev(5, 'Stop'));
  assert.equal(st(a).status, 'done');
  a.push(ev(6, 'Notification', { w: 'idle_prompt' }));
  assert.equal(st(a).status, 'done');
  assert.equal(view(a, { now }).cards[0].topic, 'a.js');
  assert.equal(view([...a, ev(7, 'SessionEnd')], { now }).agents.length, 0);
});

test('helpers sit in the right rooms and nobody shares a chair', () => {
  const l = [ev(1, 'UserPromptSubmit')];
  for (let i = 0; i < 30; i++) l.push(ev(2 + i, 'SubagentStart', { a: 'x' + i, k: i ? 'general-purpose' : 'Explore' }));
  const { agents } = view(l, { now: 100 });
  assert.equal(new Set(agents.map((a) => a.id)).size, agents.length);
  assert.ok(agents.some((a) => a.id === 'scout1' && a.as === 'Explore'));
  l.push({ t: 50, s: 'S2', e: 'UserPromptSubmit', p: 'blog' });
  assert.equal(view(l, { now: 100 }).agents.find((a) => a.id === 'boss').as, 'blog', 'the newest session leads');
});

test('late and shuffled events do not confuse the office', () => {
  const l = [ev(3, 'Stop'), ev(1, 'UserPromptSubmit'), ev(2, 'PreToolUse', { n: 'Bash' })];
  assert.equal(view(l, { now: 10 }).agents[0].status, 'done');
  assert.equal(view([...l, ev(4, 'SessionEnd'), ev(9, 'PostToolUse', { n: 'Bash' })], { now: 10 }).agents.length, 0);
});

test('forgets sessions that vanished', () => {
  const l = [ev(1, 'UserPromptSubmit'), ev(2, 'SubagentStart', { a: 'x', k: 'Plan' }), ev(3, 'SubagentStop', { a: 'x', k: 'Plan' })];
  assert.equal(view(l, { now: 10 }).agents.length, 2);
  assert.equal(view(l, { now: 2 * 60000 }).agents.length, 1);
  assert.equal(view(l, { now: 4 * 3600000 }).agents.length, 0);
});

test('the hook is quiet, even with broken input', () => {
  const run = (input) => spawnSync(process.execPath, [CLI, 'hook'], { input, encoding: 'utf8', env: process.env });
  for (const i of ['', 'nope', '[]', JSON.stringify({ session_id: 'q', hook_event_name: 'Stop', cwd: 'C:\\work\\shop' })]) { const r = run(i); assert.equal(r.status, 0); assert.equal(r.stdout + r.stderr, ''); }
  assert.equal(load().length, 1);
  assert.equal(load()[0].p, 'shop');
});

test('the server is local and read-only', async () => {
  const s = await serve(0), port = s.address().port;
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
    assert.ok((await (await fetch(`http://127.0.0.1:${port}/api/state?lang=uk`)).json()).goal);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`http://127.0.0.1:${port}/office.mjs`)).status, 404);
    const code = await new Promise((ok) => http.get({ port, host: '127.0.0.1', path: '/api/state', headers: { host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode); }));
    assert.equal(code, 403);
  } finally { s.close(); s.closeAllConnections(); }
});
