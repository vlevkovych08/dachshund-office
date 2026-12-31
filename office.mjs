// Turns Claude Code events into what the office page shows. No dependencies.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

export const home = () => process.env.DACHSHUND_HOME || path.join(os.homedir(), '.dachshund-office');
const file = () => path.join(home(), 'events.jsonl');
const LIMIT = 2e6;
const short = (s, n = 60) => String(s ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);

/** Keep only what the picture needs: never prompts, commands, file contents or full paths. */
export function slim(e, now = Date.now()) {
  if (!e || typeof e.session_id !== 'string' || typeof e.hook_event_name !== 'string') return null;
  const i = e.tool_input && typeof e.tool_input === 'object' ? e.tool_input : {};
  const f = [i.file_path, i.notebook_path].find((x) => typeof x === 'string');
  const o = { t: now, s: short(e.session_id, 64), e: e.hook_event_name, p: short(String(e.cwd || '').split(/[\\/]/).filter(Boolean).pop(), 40) };
  if (e.agent_id) o.a = short(e.agent_id, 64);
  if (e.agent_type) o.k = short(e.agent_type, 40);
  if (e.tool_name) o.n = short(e.tool_name, 60);
  if (f) o.f = short(f.split(/[\\/]/).pop());
  if (e.notification_type) o.w = short(e.notification_type, 40);
  return o;
}

export function record(e) {
  const o = slim(e);
  if (!o) return;
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  try { if (fs.statSync(file()).size > LIMIT) fs.renameSync(file(), file() + '.old'); } catch { /* first event, or another hook moved it */ }
  fs.appendFileSync(file(), JSON.stringify(o) + '\n', { mode: 0o600 });
}

const WORDS = {
  en: { read: 'Reading', edit: 'Editing', run: 'Running a command', look: 'Searching the code', web: 'Looking online', help: 'Calling a helper', use: 'Using', think: 'Thinking', perm: 'Needs your permission', ask: 'Has a question for you', done: 'Finished, your turn', back: 'Brought the result', start: 'Just sat down', edited: 'Edited', times: 'times', by: 'by', idle: 'All dogs are napping. Start Claude Code to wake them up.', busy: 'Dogs at work', wait: 'needs you' },
  uk: { read: 'Читаю', edit: 'Змінюю', run: 'Запускаю команду', look: 'Шукаю в коді', web: 'Шукаю в мережі', help: 'Кличу помічника', use: 'Працюю з', think: 'Думаю', perm: 'Потрібен твій дозвіл', ask: 'Має до тебе запитання', done: 'Готово, твоя черга', back: 'Приніс результат', start: 'Щойно сів за стіл', edited: 'Змінено разів', times: '', by: ',', idle: 'Усі такси дрімають. Запусти Claude Code, щоб їх розбудити.', busy: 'Такс працює', wait: 'чекає на тебе' },
};
function doing(o, w) {
  const n = o.n || '';
  if (/^(Read|NotebookRead)$/.test(n)) return `${w.read} ${o.f || ''}`.trim();
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(n)) return `${w.edit} ${o.f || ''}`.trim();
  if (/^(Bash|PowerShell|BashOutput)$/.test(n)) return w.run;
  if (/^(Grep|Glob|LS)$/.test(n)) return w.look;
  if (/^Web/.test(n)) return w.web;
  if (/^(Task|Agent)$/.test(n)) return w.help;
  if (n === 'AskUserQuestion') return w.ask;
  const m = /^mcp__(.+?)__/.exec(n);
  return `${w.use} ${(m ? m[1] : n).replace(/_/g, ' ')}`;
}

// Seats by room. A helper sits where its job belongs, and moves on to any free seat when the room is full.
const SEATS = { scout: ['scout1', 'scout2', 'critic'], design: ['graphic', 'slides'], check: ['checker', 'client'], texts: ['writer', 'editor'], code: ['dev', 'guard'], sites: ['web', 'motion'], games: ['threed', 'gamedev'], models: ['dispatch1', 'dispatch2', 'gemini', 'groq', 'openrouter', 'ollama'] };
export function roomFor(kind = '') {
  if (/explor|research|search|scout|find/i.test(kind)) return 'scout';
  if (/plan|design|architect|ui|ux/i.test(kind)) return 'design';
  if (/review|test|check|verif|audit|qa|secur/i.test(kind)) return 'check';
  if (/doc|writ|text|content|translat/i.test(kind)) return 'texts';
  if (/web|front|page|site|css/i.test(kind)) return 'sites';
  if (/game|3d|data|experiment/i.test(kind)) return 'games';
  return 'code';
}
const MIN = 60000;

/** Replay the events and say who sits where. */
export function view(events, { lang = 'en', now = Date.now() } = {}) {
  const w = WORDS[lang] || WORDS.en, who = new Map(), files = new Map(), log = [];
  const get = (o, sub) => {
    const id = sub ? `${o.s}/${o.a}` : o.s;
    if (!who.has(id)) who.set(id, { id, sub, s: o.s, kind: o.k || (sub ? 'helper' : ''), p: o.p, status: 'work', task: w.start, at: o.t, from: o.t, steps: [] });
    const x = who.get(id);
    if (o.k && sub) x.kind = o.k;
    if (o.p) x.p = o.p;
    x.last = o.t;
    return x;
  };
  const set = (x, status, task, t) => { if (x.status !== status || x.task !== task) { x.status = status; x.task = task; x.at = t; } };
  // Hooks run in the background, so lines can land out of order, even after the goodbye.
  const ended = new Map(), inOrder = events.filter((o) => o && typeof o.t === 'number' && typeof o.s === 'string').sort((a, b) => a.t - b.t);
  for (const o of inOrder) {
    if (o.t - (ended.get(o.s) ?? -Infinity) < 3000 && o.e !== 'SessionStart') continue;
    if (o.e === 'SessionEnd') { ended.set(o.s, o.t); for (const [k, x] of who) if (x.s === o.s) who.delete(k); continue; }
    const x = get(o, Boolean(o.a));
    switch (o.e) {
      case 'UserPromptSubmit': x.steps = []; set(x, 'work', w.think, o.t); break;
      case 'PreToolUse': {
        const text = doing(o, w);
        x.steps.forEach((q) => { q.state = 'done'; });
        if (x.steps.at(-1)?.text !== text) x.steps.push({ text, state: 'now' }); else x.steps.at(-1).state = 'now';
        x.steps = x.steps.slice(-8);
        set(x, o.n === 'AskUserQuestion' ? 'wait' : 'work', text, o.t);
        break;
      }
      case 'PostToolUse':
        if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(o.n || '') && o.f) { const k = `${o.p}/${o.f}`, c = files.get(k) || { n: 0 }; files.set(k, { n: c.n + 1, f: o.f, p: o.p, x: x.id, t: o.t }); }
        if (x.status === 'wait') set(x, 'work', w.think, o.t);
        break;
      case 'Notification': if (/permission|elicit/.test(o.w || '')) set(x, 'wait', w.perm, o.t); else if (/idle/.test(o.w || '') && x.status !== 'done') set(x, 'wait', w.ask, o.t); break;
      case 'Stop': x.steps.forEach((q) => { q.state = 'done'; }); set(x, 'done', w.done, o.t); break;
      case 'SubagentStart': set(x, 'work', w.start, o.t); break;
      case 'SubagentStop': x.steps.forEach((q) => { q.state = 'done'; }); set(x, 'done', w.back, o.t); break;
      default: break;
    }
    if (['UserPromptSubmit', 'Stop', 'SubagentStart', 'SubagentStop', 'Notification'].includes(o.e)) log.push({ at: o.t, x: x.id, text: x.task });
  }
  // Forget those who left without saying goodbye.
  for (const [k, x] of who) {
    const quiet = now - x.last;
    if (quiet > 180 * MIN || (x.sub && x.status === 'done' && quiet > MIN) || (x.sub && quiet > 30 * MIN)) who.delete(k);
  }
  const seat = new Map(), used = new Set(), take = (x, id) => { seat.set(x.id, id); used.add(id); };
  const mains = [...who.values()].filter((x) => !x.sub).sort((a, b) => b.last - a.last);
  mains.forEach((x, i) => { const id = i ? SEATS.models.find((q) => !used.has(q)) : 'boss'; if (id) take(x, id); });
  for (const x of [...who.values()].filter((q) => q.sub).sort((a, b) => a.from - b.from)) {
    const id = [...SEATS[roomFor(x.kind)], ...Object.values(SEATS).flat()].find((q) => !used.has(q));
    if (id) take(x, id);
  }
  const agents = [...who.values()].filter((x) => seat.has(x.id)).map((x) => ({ id: seat.get(x.id), as: short(x.sub ? x.kind : x.p || 'Claude', 28), status: x.status, task: x.task, at: x.at, steps: x.steps }));
  const cards = [...files.values()].map((c) => ({ id: crypto.createHash('sha1').update(`${c.p}/${c.f}`).digest('hex').slice(0, 10), topic: c.f, text: lang === 'uk' ? `${w.edited}: ${c.n}` : c.n === 1 ? `${w.edited} once` : `${w.edited} ${c.n} ${w.times}`, by: seat.get(c.x) || 'boss', source: { path: c.p || '' }, at: c.t }));
  const waits = agents.filter((a) => a.status === 'wait'), busy = agents.filter((a) => a.status === 'work').length;
  return { agents, cards, log: log.filter((l) => seat.has(l.x)).slice(-40).reverse().map((l) => ({ at: l.at, from: seat.get(l.x), text: l.text })), goal: waits.length ? `${waits[0].as} ${w.wait}` : busy ? `${w.busy}: ${busy}` : w.idle, waiting: waits.length };
}

export function load() {
  try { return fs.readFileSync(file(), 'utf8').split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}

export function serve(port = 4848) {
  const page = new URL('./index.html', import.meta.url);
  const srv = http.createServer((q, r) => {
    const send = (code, type, body) => { r.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); r.end(body); };
    if (!['127.0.0.1', 'localhost'].includes(String(q.headers.host || '').replace(/:\d+$/, ''))) return send(403, 'text/plain', 'Local use only'); // stops other sites from reading it
    if (q.method !== 'GET') return send(405, 'text/plain', 'Read only');
    const u = new URL(q.url, 'http://localhost');
    try {
      if (u.pathname === '/') return send(200, 'text/html; charset=utf-8', fs.readFileSync(page));
      if (u.pathname === '/api/state') return send(200, 'application/json; charset=utf-8', JSON.stringify(view(load(), { lang: u.searchParams.get('lang') === 'uk' ? 'uk' : 'en' })));
    } catch { return send(500, 'text/plain', 'Something went wrong'); }
    send(404, 'text/plain', 'Not found');
  });
  return new Promise((ok, no) => { srv.once('error', no); srv.listen(port, '127.0.0.1', () => ok(srv)); });
}
