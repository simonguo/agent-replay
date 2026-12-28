import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { reviewTools } from '../lib/review-tools.mjs';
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
