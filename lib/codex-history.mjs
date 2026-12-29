import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { clean, command } from './record.mjs';
import { reviewEvents } from '../public/model.js';

const exec = promisify(execFile);
const timeout = 10000;
const threadsPerPage = 30;
const turnLimit = 100;
const sourceKinds = ['cli', 'vscode', 'exec', 'appServer', 'unknown'];
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function withCodex(workspace, run) {
  const binary = process.env.AGENT_REPLAY_CODEX || 'codex';
  const mac = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex';
  let child;
  for (const executable of new Set([binary, ...(binary === 'codex' && process.platform === 'darwin' ? [mac] : [])])) {
    child = spawn(executable, ['app-server', '--listen', 'stdio://'], {
      cwd: workspace,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const started = await new Promise((resolve) => {
      child.once('spawn', () => resolve(true));
      child.once('error', () => resolve(false));
    });
    if (started) break;
    child = undefined;
  }
  if (!child) throw Error('Codex CLI is unavailable. Install Codex or set AGENT_REPLAY_CODEX.');

  const input = createInterface({ input: child.stdout });
  const pending = new Map();
  let next = 0;
  function rejectPending(error) {
    for (const request of pending.values()) request.reject(error);
  }
  child.on('error', rejectPending);
  child.on('close', () => rejectPending(Error('Codex history service closed.')));
  child.stdin.on('error', rejectPending);
  input.on('line', (line) => {
    let response;
    try {
      response = JSON.parse(line);
    } catch {
      return;
    }
    const request = pending.get(response?.id);
    if (!request || !Object.hasOwn(response, 'result') && !response.error) return;
    if (response.error) {
      const error = Error(clean(response.error.message));
      error.code = response.error.code;
      request.reject(error);
    } else request.resolve(response.result);
  });
  const send = (message) => child.stdin.write(JSON.stringify(message) + '\n');
  function call(method, params) {
    const id = ++next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Timed out reading Codex history.')), timeout);
      pending.set(id, { resolve, reject });
      send({ id, method, params });
      pending.get(id).timer = timer;
    }).finally(() => {
      clearTimeout(pending.get(id)?.timer);
      pending.delete(id);
    });
  }
  try {
    await call('initialize', { clientInfo: { name: 'agent-replay', version: '0.3.0' } });
    send({ method: 'initialized' });
    return await run(call);
  } finally {
    input.close();
    child.stdin.end();
    child.kill();
  }
}

export async function hookStatus(root, connect = withCodex) {
  try {
    const { data } = await connect(root, (call) => call('hooks/list', { cwds: [root] }));
    const hooks = data[0].hooks.filter((item) => item.pluginId?.split('@')[0] === 'agent-replay');
    if (!hooks.length) return 'unavailable';
    const ready = (event) => hooks.some((hook) =>
      hook.eventName === event && hook.enabled && ['managed', 'trusted'].includes(hook.trustStatus));
    return ['userPromptSubmit', 'stop', 'interrupt'].every(ready) ? 'ready' : 'review-required';
  } catch {
    return 'unknown';
  }
}

export async function gitScope(workspace) {
  if (typeof workspace !== 'string' || !path.isAbsolute(workspace)) throw Error('Supply the project’s absolute working directory.');
  const cwd = await realpath(workspace).catch(() => { throw Error('Project directory is unavailable.'); });
  const git = (args) => exec('git', args, { cwd, timeout, maxBuffer: 2 * 1024 * 1024 });
  try {
    const [{ stdout: top }, { stdout: entries }] = await Promise.all([
      git(['rev-parse', '--show-toplevel']),
      git(['worktree', 'list', '--porcelain', '-z']),
    ]);
    const root = await realpath(top.trimEnd());
    const roots = entries.split('\0').filter((entry) => entry.startsWith('worktree ')).map((entry) => entry.slice(9));
    const worktrees = [...new Set([root, ...await Promise.all(roots.map((entry) => realpath(entry).catch(() => entry)))])];
    worktrees.sort((a, b) => b.length - a.length);
    return { cwd, root, worktrees };
  } catch {
    throw Error('Select a local Git project to review.');
  }
}

function worktreeOf(cwd, scope) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return;
  cwd = path.normalize(cwd);
  return scope.worktrees.find((root) => cwd === root || cwd.startsWith(root + path.sep));
}

async function inScope(thread, scope) {
  if (!worktreeOf(thread.cwd, scope)) return false;
  const actual = await realpath(thread.cwd).catch(() => null);
  if (!actual) return true; // Git can still list a removed worktree.
  try {
    const { stdout } = await exec('git', ['rev-parse', '--show-toplevel'], { cwd: actual, timeout });
    return scope.worktrees.includes(await realpath(stdout.trimEnd()));
  } catch {
    return false;
  }
}

const iso = (seconds) => new Date(seconds * 1000).toISOString();
function threadInfo(thread, scope) {
  return {
    id: thread.id,
    title: clean(thread.name || thread.preview || 'Codex').slice(0, 240),
    project: path.basename(scope.root),
    worktree: worktreeOf(thread.cwd, scope),
    cwd: thread.cwd,
    branch: clean(thread.gitInfo?.branch || ''),
    source: typeof thread.source === 'string' ? thread.source : undefined,
    started: iso(thread.createdAt),
    updated: iso(thread.updatedAt ?? thread.createdAt),
  };
}

async function recentTurns(call, id, cursor) {
  try {
    const { data, nextCursor } = await call('thread/turns/list', {
      threadId: id, cursor, limit: turnLimit, itemsView: 'full', sortDirection: 'desc',
    });
    return { turns: [...data].reverse(), nextCursor, truncated: !!nextCursor };
  } catch (error) {
    if (error.code !== -32601) throw error;
    const { thread } = await call('thread/read', { threadId: id, includeTurns: true });
    const end = cursor ? Number(cursor) : thread.turns.length;
    const start = Math.max(0, end - turnLimit);
    return { turns: thread.turns.slice(start, end), nextCursor: start ? String(start) : undefined, truncated: start > 0 };
  }
}

function patchStats(patch) {
  let added = 0;
  let removed = 0;
  for (const line of patch.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++ ')) added++;
    if (line.startsWith('-') && !line.startsWith('--- ')) removed++;
  }
  return { added, removed };
}

function unwrappedCommand(line) {
  const shell = line.trim().match(/^(?:\S*\/)?(?:ba|z|fi)?sh\s+-\w*c\s+(['"])([\s\S]*)\1$/);
  // Ignore a standalone TMPDIR preamble when comparing otherwise identical tests.
  const tmpdir = /^export[ \t]+TMPDIR=(?:[^\s;&|$\x60'"<>]+|'[^'\r\n]*')[ \t]*\r?\n/;
  return (shell?.[2] ?? line).trim().replace(tmpdir, '').trim();
}

function testInvocation(line) {
  // Ignore environment setup for detection, but keep it in the rerun identity.
  const command = line.replace(/^(?:[ \t]*export[ \t]+[A-Za-z_]\w*=(?:[^\s;&|$\x60'"<>]+|'[^'\r\n]*')[ \t]*\r?\n)+/, '').trim();
  // Quoted arguments can mention a test command without running it (grep, printf, etc.).
  const tokens = command.match(/'[^']*'|"(?:\\.|[^"\\])*"|&&|\|\||[;|\n]|[^\s'";&|]+/g) || [];
  const start = tokens[0] === 'cd' && tokens[2] === '&&' ? 3 : 0;
  const args = tokens.slice(start);
  if (!args.length || args.some((arg) => /^(?:&&|\|\||[;|\n])$/.test(arg))) return false;
  if (args[0] === 'env') args.shift();
  while (/^[A-Za-z_]\w*=/.test(args[0])) args.shift();
  if (args[0] === 'npx') args.shift();
  else if ((args[0] === 'uv' && args[1] === 'run') || (args[0] === 'pnpm' && args[1] === 'exec')) args.splice(0, 2);
  const [program, sub, next] = args;
  const bin = path.basename(program || '');
  if (/^(?:npm|yarn|pnpm|bun|cargo|go|playwright|deno)$/.test(bin)) {
    const script = sub === 'run' ? next : sub;
    return !!script && /^test(?:$|:)/.test(script);
  }
  if (bin === 'node') return sub === '--test';
  if (/^python(?:[\d.]+)?$/.test(bin)) return sub === '-m' && /^(unittest|pytest)$/.test(next);
  return /^(?:vitest|jest|mocha|pytest)$/.test(bin);
}

export function historySession(thread, scope, turns, { current = false, truncated = false } = {}) {
  const visible = [...turns];
  if (current && visible.at(-1)?.status === 'inProgress') visible.pop();
  const turn = visible.at(-1);
  const start = thread.createdAt;
  const events = [];
  for (const entry of visible) {
    const at = Math.max(events.at(-1)?.at || 0, (entry.startedAt ?? start) - start);
    for (const item of entry.items || []) {
      const meta = { at, turn: entry.id, item: item.id };
      if (item.type === 'commandExecution') {
        const exit = Number.isInteger(item.exitCode) ? item.exitCode : null;
        const rawCommand = item.command || '';
        const invocation = unwrappedCommand(rawCommand);
        const isTest = testInvocation(invocation);
        const duration = item.durationMs == null ? undefined : item.durationMs / 1000;
        const run = command(rawCommand, item.aggregatedOutput || '', exit, at, duration, isTest);
        const identity = isTest ? invocation : rawCommand;
        const commandKey = item.cwd && item.command
          ? createHash('sha256').update(JSON.stringify([item.cwd, identity])).digest('hex') : null;
        events.push({ ...run, ...meta, commandKey, cwd: item.cwd, status: item.status, hasOutput: typeof item.aggregatedOutput === 'string' });
      }
      if (item.type === 'fileChange') {
        for (const change of item.changes || []) {
          if (!change.path) continue;
          const patch = typeof change.diff === 'string' && change.diff.length <= 2 * 1024 * 1024 ? clean(change.diff) : '';
          const root = worktreeOf(thread.cwd, scope);
          const target = path.resolve(thread.cwd, change.path);
          const name = root && worktreeOf(target, scope) === root ? path.relative(root, target) : change.path;
          events.push({ type: 'edit', ...meta, name, patch, ...patchStats(patch), change: change.kind?.type, status: item.status ?? 'unknown' });
        }
      }
      if (item.type === 'userMessage' || item.type === 'agentMessage') {
        const output = item.type === 'userMessage'
          ? (item.content || []).filter((part) => part.type === 'text').map((part) => part.text).join('\n')
          : item.text;
        if (output) events.push({ type: 'note', ...meta, role: item.type === 'userMessage' ? 'user' : 'assistant', output: clean(output).slice(0, 65536) });
      }
    }
    if (entry.error?.message) events.push({ type: 'error', at, turn: entry.id, output: clean(entry.error.message) });
  }
  if (!events.length) events.push({ type: 'note', at: 0, output: '' });
  return {
    ...threadInfo(thread, scope), threadId: thread.id, agent: 'Codex', history: true,
    status: turn?.status || 'unknown', truncated, timing: 'turn',
    duration: Math.max(0, (turn?.completedAt ?? turn?.startedAt ?? start) - start, events.at(-1).at),
    events,
  };
}

export async function readHistory(workspace, threadId, current, connect = withCodex, cursor) {
  if (typeof threadId !== 'string' || !idPattern.test(threadId)) throw Error('Select a valid Codex thread ID.');
  const scope = await gitScope(workspace);
  return connect(scope.cwd, async (call) => {
    const { thread } = await call('thread/read', { threadId, includeTurns: false });
    if (!await inScope(thread, scope) || current && worktreeOf(thread.cwd, scope) !== scope.root) {
      throw Error('This thread is outside the selected Git worktree or project.');
    }
    const { turns, truncated, nextCursor } = await recentTurns(call, thread.id, cursor);
    const session = historySession(thread, scope, turns, { current: current && !cursor, truncated: truncated || !!cursor });
    if (nextCursor) session.olderTurnsCursor = nextCursor;
    return session;
  });
}

function resumeSearch(cursor, key) {
  if (!cursor) return {};
  try {
    const page = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    if (page.key === key) return page;
  } catch {
    // A continuation belongs to the project and filters used to create it.
  }
  throw Error('Restart this search or use its original project and filters.');
}

export async function findHistory({ workspace, query, since, failed, currentWorktree, limit = 8, cursor }, connect = withCodex) {
  const scope = await gitScope(workspace);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(since);
  const earliest = since ? Date.parse(dateOnly ? since + 'T00:00:00' : since) : -Infinity;
  if (since && !Number.isFinite(earliest)) throw Error('Supply a valid start date.');
  const needle = query?.trim().toLowerCase();
  const max = Math.min(20, Math.max(1, limit));
  const key = createHash('sha256').update(JSON.stringify([scope.root, needle, earliest, !!failed, !!currentWorktree])).digest('hex');
  const resume = resumeSearch(cursor, key);
  return connect(scope.cwd, async (call) => {
    const items = [];
    let scanned = 0, checked = 0, incomplete = !!resume.incomplete;
    let pageCursor = resume.pageCursor;
    function finish(more) {
      const nextCursor = more && Buffer.from(JSON.stringify({ key, pageCursor, incomplete, ...more })).toString('base64url');
      return { items, scanned, checked, incomplete: incomplete || !!nextCursor, nextCursor };
    }
    for (let page = 0; page < 10; page++) {
      const result = await call('thread/list', {
        cursor: pageCursor, limit: threadsPerPage, sourceKinds, sortKey: 'updated_at', sortDirection: 'desc', useStateDbOnly: true,
      });
      const start = page === 0 && resume.thread ? result.data.findIndex((thread) => thread.id === resume.thread) : 0;
      if (start < 0) throw Error('Task order changed. Restart the search.');
      for (const thread of result.data.slice(start)) {
        if ((thread.updatedAt ?? thread.createdAt) * 1000 < earliest) return finish();
        if (items.length >= max) return finish({ thread: thread.id });
        scanned++;
        if (currentWorktree && worktreeOf(thread.cwd, scope) !== scope.root || !await inScope(thread, scope)) continue;
        const info = threadInfo(thread, scope);
        const progress = thread.id === resume.thread ? resume : {};
        let fileMatch = progress.fileMatch;
        let matched = !needle || info.title.toLowerCase().includes(needle) || !!fileMatch;
        let failure = progress.failure;
        let turnsCursor = progress.turnsCursor;
        if (progress.status) info.status = progress.status;
        while (!matched || failed && !failure) {
          if (checked >= 30) return finish({ thread: thread.id, turnsCursor, fileMatch, failure, status: info.status });
          checked++;
          const history = await recentTurns(call, thread.id, turnsCursor).catch(() => null);
          if (!history) {
            incomplete = true;
            break;
          }
          const turns = history.turns.filter((turn) => {
            if (turn.startedAt != null) return turn.startedAt * 1000 >= earliest;
            if (thread.createdAt * 1000 >= earliest) return true;
            incomplete = true;
            return false;
          });
          const session = historySession(thread, scope, turns);
          info.status ??= session.status;
          if (failed && !failure) {
            const last = reviewEvents(session.events).failures.at(-1);
            if (last) {
              const turn = turns.find((entry) => entry.id === session.events[last.index].turn);
              failure = { started: turn?.startedAt, cursor: turnsCursor };
            }
          }
          if (!matched && session.events.some((event) => event.status === 'completed' && event.name?.toLowerCase().includes(needle))) {
            matched = true;
            fileMatch = { cursor: turnsCursor };
          }
          if ((matched && (!failed || failure)) || !history.nextCursor || history.turns.some((turn) => turn.startedAt != null && turn.startedAt * 1000 < earliest)) break;
          turnsCursor = history.nextCursor;
        }
        if (!matched || failed && !failure) continue;
        if (failure?.started != null) info.lastFailureTurnStarted = iso(failure.started);
        const match = failure || fileMatch;
        if (match?.cursor) info.reviewCursor = match.cursor;
        if (failure && fileMatch && failure.cursor !== fileMatch.cursor) info.fileMatchCursor = fileMatch.cursor ?? null;
        items.push(info);
      }
      pageCursor = result.nextCursor;
      if (!pageCursor) return finish();
      if (items.length >= max) return finish({});
    }
    return finish({});
  });
}
