import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { historySession } from '../lib/codex-history.mjs';
import { reviewTools } from '../lib/review-tools.mjs';
import { analyze, candidates, reviewEvents } from '../public/model.js';
import { codexHistory } from './fixtures/codex-history.mjs';

test('Codex reviews preserved evidence by worktree and exposes private history links', async (t) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(process.env.REPLAY_TEST_ROOT || os.tmpdir(), 'codex-review-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const project = path.join(tmp, 'project');
  const linked = path.join(tmp, 'linked');
  const nested = path.join(project, 'nested');
  fs.mkdirSync(project);
  fs.mkdirSync(nested);
  function git(cwd, ...args) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  git(project, 'init', '-q');
  git(project, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-qm', 'base');
  git(project, 'worktree', 'add', '-qb', 'feature', linked);
  git(nested, 'init', '-q');
  fs.writeFileSync(path.join(project, 'checkout.js'), 'current workspace contents');

  const data = codexHistory(project, linked, nested);
  const plugin = reviewTools(data.connect);
  t.after(() => plugin.close());
  const search = await plugin.call('list_codex_tasks', { workspace: project });
  assert.deepEqual(search.items.map(({ worktree }) => worktree), [project, linked]);
  const failures = await plugin.call('list_codex_tasks', { workspace: project, failed: true });
  assert.deepEqual(failures.items.map(({ id }) => id), [data.threadId]);
  const fileSearch = await plugin.call('list_codex_tasks', { workspace: project, query: 'checkout.js' });
  assert.deepEqual(fileSearch.items.map(({ id }) => id), [data.threadId]);
  await assert.rejects(plugin.call('review_codex_task', { workspace: project, threadId: data.outsideId }), /outside/);
  await assert.rejects(plugin.call('review_codex_task', { workspace: project, threadId: data.otherId, current: true }), /outside/);

  const review = await plugin.call('review_codex_task', { workspace: project, threadId: data.threadId, current: true });
  assert.equal(review.task.status, 'completed');
  assert.equal(review.task.turns, 1);
  assert.equal(review.task.filesChanged, 1);
  assert.deepEqual(review.task.files, [{ path: 'checkout.js', patchAvailable: true }]);
  assert.deepEqual(review.failure.filesBetween, ['checkout.js']);
  assert.equal(review.failure.previousPass.passed, 1);
  assert.equal(review.failure.nextPass.passed, 2);
  assert.equal(review.failure.nextPass.cwd, project);
  assert.match(review.failure.test.excerpt, /98 !== 97\.2/);
  assert.equal(review.snapshotAvailable, false);
  const link = new URL(review.failure.compareUrl);
  const [id, view, from, to] = link.hash.slice(1).split('/');
  assert.deepEqual([view, from, to], ['changes', '2', '6']);
  const origin = link.origin + '/api/sessions';
  const api = await fetch(origin + '/' + id);
  const session = await api.json();
  assert.equal(api.status, 200);
  assert.ok(!session.events.some((event) => event.item === 'recap-prompt'));
  assert.equal(session.events[3].patch, undefined);
  const detail = await (await fetch(origin + '/' + id + '/detail/3')).json();
  assert.equal(detail.patch, data.patch);
  assert.match(detail.editor, /checkout\.js$/);
  assert.equal((await fetch(origin + '/' + id + '/restore/3', { method: 'POST' })).status, 403);
  assert.equal((await (await fetch(origin)).json()).items.some((item) => item.id === id), false);

  const interrupted = await plugin.call('review_codex_task', { workspace: project, threadId: data.otherId });
  assert.equal(interrupted.task.status, 'interrupted');
  assert.equal(interrupted.latestTest.result, 'unrecorded');
  assert.deepEqual([...new Set(data.calls)].sort(), ['thread/list', 'thread/read', 'thread/turns/list']);
});

const workspace = fs.realpathSync(process.cwd());
const thread = {
  id: '01996a00-54a0-7b0f-b30a-562f1c095d70', cwd: workspace,
  createdAt: Date.parse('2026-12-21T00:00:00Z') / 1000,
  updatedAt: Date.parse('2026-12-29T00:00:00Z') / 1000,
};
function run(exitCode, aggregatedOutput, command = 'node --test checkout.test.mjs') {
  return {
    type: 'commandExecution', cwd: workspace, status: exitCode ? 'failed' : 'completed',
    command, exitCode, aggregatedOutput,
  };
}
const failure = run(1, '# pass 0\n# fail 1');
const pass = run(0, '# pass 1\n# fail 0');
const change = { type: 'fileChange', status: 'completed', changes: [{ path: 'checkout.js' }] };

function searchProject(t) {
  const cwd = fs.realpathSync(fs.mkdtempSync(path.join(process.env.REPLAY_TEST_ROOT || os.tmpdir(), 'codex-search-')));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  assert.equal(spawnSync('git', ['init', '-q'], { cwd }).status, 0);
  return cwd;
}

function reviewFixture(t, turns) {
  const cwd = searchProject(t);
  const task = { ...thread, cwd };
  const plugin = reviewTools(async (project, read) => read(async (method) => {
    if (method === 'thread/list') return { data: [task] };
    if (method === 'thread/read') return { thread: task };
    assert.equal(method, 'thread/turns/list');
    return { data: turns.toReversed() };
  }));
  t.after(() => plugin.close());
  return {
    list: (filters) => plugin.call('list_codex_tasks', { workspace: cwd, ...filters }),
    review: () => plugin.call('review_codex_task', { workspace: cwd, threadId: thread.id }),
  };
}

test('failure and path searches use the recorded turn and inclusive local midnight', async (t) => {
  const before = { id: 'old', startedAt: thread.createdAt, items: [failure, change] };
  const recent = { id: 'new', startedAt: new Date(2026, 11, 28).getTime() / 1000, items: [pass] };
  const { list } = reviewFixture(t, [before, recent]);
  const since = '2026-12-28';
  assert.deepEqual((await list({ since, failed: true })).items, []);
  assert.deepEqual((await list({ since, query: 'checkout.js' })).items, []);
  recent.items = [failure];
  const match = await list({ since, failed: true, limit: 1 });
  assert.equal(match.incomplete, false);
  assert.equal(match.items[0].lastFailureTurnStarted, new Date(recent.startedAt * 1000).toISOString());
  const later = new Date(recent.startedAt * 1000 + 1).toISOString();
  assert.deepEqual((await list({ since: later, failed: true })).items, []);
  delete recent.startedAt;
  const unknown = await list({ since, failed: true });
  assert.equal(unknown.incomplete, true);
  assert.deepEqual(unknown.items, []);
});

test('an unverified edit is visible even without a patch and links stay tied to their evidence', async (t) => {
  const items = [failure, change, { ...change, status: 'failed', changes: [{ path: 'ignored.js' }] }];
  const { review } = reviewFixture(t, [{ id: 'work', items }]);
  const initial = await review();
  assert.deepEqual(initial.task.files, [{ path: 'checkout.js', patchAvailable: false }]);
  assert.deepEqual(initial.failure.filesAfterFailure, ['checkout.js']);
  assert.equal(initial.failure.compareUrl, undefined);
  assert.ok(initial.links.changes);
  assert.equal((await review()).links.overview, initial.links.overview);
  items.push(run(0, '# tests 0\n# pass 0\n# fail 0'));
  const empty = await review();
  assert.equal(empty.latestTest.result, 'unknown');
  assert.equal(empty.latestTest.commandResult, 'passed');
  assert.equal(empty.failure.nextPass, undefined);
  assert.notEqual(empty.links.overview, initial.links.overview);
  items.push(pass);
  const verified = await review();
  assert.equal(verified.failure.nextPass.passed, 1);
  assert.equal(verified.failure.compareUrl, undefined);
  const url = new URL(initial.links.overview);
  const saved = await (await fetch(url.origin + '/api/sessions/' + url.hash.slice(1))).json();
  assert.equal(saved.events.length, 3);
});

test('only a confirmed rerun in the same directory and environment resolves a failure', () => {
  const scope = { root: workspace, worktrees: [workspace] };
  const wrapped = { ...failure, command: "/bin/zsh -lc 'export TMPDIR=/tmp\nnode --test checkout.test.mjs'" };
  const items = [
    change, wrapped, run(0, null), run(0, 'No tests found, exiting with code 0'),
    { ...pass, status: 'inProgress' }, { ...pass, cwd: workspace + '/other' },
    { ...pass, command: 'CI=true ' + pass.command }, run(0, 'Tests 1 failed'), pass,
  ];
  const { events } = historySession(thread, scope, [{ items }]);
  assert.deepEqual(reviewEvents(events).failures.map((event) => event.after), [8, 8]);
  assert.deepEqual(analyze(events).errors, [1, 7]);
  assert.deepEqual(candidates(events, 7), [{ index: 0, match: false }]);
  const commands = ['CI=true npm test', 'env CI=true npm test', 'pnpm exec vitest run'];
  const runs = commands.map((cmd) => run(1, 'Tests 1 failed', cmd));
  runs.push(run(0, 'Ran 3 tests in 0.01s\n\nOK (skipped=1)', 'python -m unittest'));
  const session = historySession(thread, scope, [{ items: runs }]);
  assert.equal(reviewEvents(session.events).failures.length, 3);
  assert.equal(session.events.at(-1).passed, 2);
});

test('search cursors resume across tasks and older matching turns can be opened directly', async (t) => {
  const workspace = searchProject(t);
  const tasks = [0, 1, 2].map((id) => ({ ...thread, cwd: workspace, id: thread.id.slice(0, -1) + id }));
  const plugin = reviewTools(async (cwd, read) => read(async (method, params) => {
    if (method === 'thread/list') {
      return params.cursor ? { data: tasks.slice(2) } : { data: tasks.slice(0, 2), nextCursor: 'older' };
    }
    if (method === 'thread/read') return { thread: tasks.find((item) => item.id === params.threadId) };
    if (params.threadId === tasks[1].id && !params.cursor) return { data: [{ id: 'later', items: [pass] }], nextCursor: 'earlier' };
    return { data: [{ id: 'old', items: [failure] }] };
  }));
  t.after(() => plugin.close());
  const list = (cursor) => plugin.call('list_codex_tasks', { workspace, failed: true, cursor, limit: 1 });
  const first = await list();
  await assert.rejects(plugin.call('list_codex_tasks', { workspace, cursor: first.nextCursor }), /original project/);
  const second = await list(first.nextCursor);
  const third = await list(second.nextCursor);
  assert.deepEqual([first, second, third].map((page) => page.items[0].id), tasks.map((task) => task.id));
  assert.equal(third.nextCursor, undefined);
  assert.equal(third.incomplete, false);
  const { id, reviewCursor } = second.items[0];
  assert.equal(reviewCursor, 'earlier');
  const recent = await plugin.call('review_codex_task', { workspace, threadId: id });
  assert.equal(recent.task.olderTurnsCursor, reviewCursor);
  const older = await plugin.call('review_codex_task', { workspace, threadId: id, cursor: reviewCursor });
  assert.equal(older.failureCount, 1);
  assert.equal(older.task.olderTurnsCursor, undefined);
});

test('deep search resumes mid-task and links file and failure evidence on different pages', async (t) => {
  const workspace = searchProject(t);
  const task = { ...thread, cwd: workspace };
  const plugin = reviewTools(async (cwd, read) => read(async (method, params) => {
    if (method === 'thread/list') return { data: [task] };
    if (method === 'thread/read') return { thread: task };
    const page = Number(params.cursor ?? 0);
    const data = Array.from({ length: params.limit }, (_, i) => ({ id: String(page * params.limit + i), items: [] }));
    if (page === 1) data[0].items.push(change);
    if (page === 30) data[0].items.push(failure);
    return { data, nextCursor: page < 30 ? String(page + 1) : undefined };
  }));
  t.after(() => plugin.close());
  const filters = { workspace, failed: true, query: 'checkout.js' };
  const first = await plugin.call('list_codex_tasks', filters);
  assert.equal(first.checked, 30);
  assert.equal(first.items.length, 0);
  assert.ok(first.nextCursor);
  const second = await plugin.call('list_codex_tasks', { ...filters, cursor: first.nextCursor });
  assert.equal(second.checked, 1);
  assert.equal(second.incomplete, false);
  const { id, reviewCursor, fileMatchCursor } = second.items[0];
  const review = (cursor) => plugin.call('review_codex_task', { workspace, threadId: id, cursor });
  assert.equal((await review(reviewCursor)).failureCount, 1);
  assert.equal((await review(fileMatchCursor)).task.files[0].path, 'checkout.js');
});
