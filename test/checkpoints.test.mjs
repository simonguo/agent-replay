import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { codexHistory } from './fixtures/codex-history.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(process.env.REPLAY_TEST_ROOT || os.tmpdir(), 'replay-points-')));
process.env.AGENT_REPLAY_HOME = path.join(tmp, 'data');
const { reviewTools } = await import('../lib/review-tools.mjs');
const { checkpoints, updateCheckpoints, restoreCheckpoint, verifyCheckpoints } = await import('../lib/checkpoints.mjs');
const cli = fileURLToPath(new URL('../bin/agent-replay.mjs', import.meta.url));
const pluginRoot = path.dirname(path.dirname(cli));
const manifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'plugin.json')));
const hookFile = manifest.extensions['com.openai'].hooks;
const hooks = JSON.parse(fs.readFileSync(path.join(pluginRoot, hookFile))).hooks;
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
function project() {
  const cwd = fs.mkdtempSync(path.join(tmp, 'repo-'));
  execFileSync('git', ['init', '-q'], { cwd });
  return cwd;
}
function fire(hook, cwd, threadId, turn = 'work') {
  const command = hooks[hook][0].hooks[0].command;
  const output = execFileSync('sh', ['-c', command], {
    input: JSON.stringify({ hook_event_name: hook, cwd, session_id: threadId, turn_id: turn, prompt: 'avoid storing messages' }),
    env: { ...process.env, PLUGIN_ROOT: pluginRoot }, cwd, encoding: 'utf8',
  });
  assert.equal(output, '');
}

test('plugin hooks opt in per worktree, preserve both sides of a turn and restore to a new directory', async (t) => {
  const workspace = project();
  const source = path.join(workspace, 'checkout.js');
  fs.writeFileSync(source, 'original');
  fs.writeFileSync(path.join(workspace, '.env'), 'excluded');
  execFileSync('git', ['add', 'checkout.js'], { cwd: workspace });
  const data = codexHistory(workspace);
  const plugin = reviewTools(data.connect);
  t.after(() => plugin.close());
  const call = (name, args = {}) => plugin.call(name, { workspace, ...args });
  const threadId = data.threadId;
  fire('UserPromptSubmit', workspace, threadId);
  assert.equal((await call('list_checkpoints')).items.length, 0);
  const first = await call('manage_checkpoints', { action: 'enable' });
  assert.equal(first.enabled, true);
  assert.equal(first.hooks, 'review-required');
  assert.equal(first.items[0].files, 1);
  assert.equal(first.items[0].skipped, 1);
  fire('UserPromptSubmit', workspace, threadId);
  fs.writeFileSync(source, 'fixed');
  fire('UserPromptSubmit', workspace, threadId);
  fs.writeFileSync(path.join(workspace, 'new.js'), 'new');
  fire('Stop', workspace, threadId);
  fire('Interrupt', workspace, 'another-thread', 'stop');
  const list = await call('list_checkpoints', { threadId });
  assert.deepEqual(list.items.map((item) => item.kind), ['after', 'before']);
  assert.match(list.url, /checkpoints\/2\/3$/);
  assert.equal((await call('list_checkpoints')).items[0].kind, 'interrupt');
  const review = await call('review_codex_task', { threadId, current: true });
  assert.equal(review.snapshotAvailable, true);
  assert.match(review.links.checkpoints, /checkpoints\/2\/3$/);
  const comparison = await call('compare_checkpoints', { from: 2, to: 3 });
  assert.deepEqual(comparison.files, [{ name: 'checkout.js', change: 'update' }, { name: 'new.js', change: 'add' }]);
  const viewer = new URL(comparison.url);
  const base = viewer.origin + '/api/sessions';
  const url = base + '/' + viewer.hash.slice(1);
  const view = await (await fetch(url)).json();
  assert.equal(view.events.length, 2);
  assert.match((await (await fetch(url + '/detail/0')).json()).patch, /-original[\s\S]*\+fixed/);
  const restoreUrl = url.replace(/2\/3$/, 'restore/2');
  assert.equal((await fetch(restoreUrl, { method: 'POST' })).status, 403);
  const { token } = await (await fetch(base)).json();
  const response = await fetch(restoreUrl, { method: 'POST', headers: { 'X-Replay-Token': token } });
  const copy = await response.json();
  assert.equal(fs.readFileSync(path.join(copy.dir, 'checkout.js'), 'utf8'), 'original');
  assert.equal(fs.existsSync(path.join(copy.dir, '.env')), false);
  assert.equal(fs.readFileSync(source, 'utf8'), 'fixed');
  assert.equal(execFileSync('git', ['show', ':checkout.js'], { cwd: workspace, encoding: 'utf8' }), 'original');
  const another = await call('restore_checkpoint', { id: 2 });
  assert.notEqual(another.dir, copy.dir);
  assert.equal(checkpoints(project()).entries.length, 0);
  await call('manage_checkpoints', { action: 'pause' });
  fire('Stop', workspace, threadId, 'later');
  assert.equal(checkpoints(workspace).entries.length, 4);
  await assert.rejects(call('restore_checkpoint', { id: 99 }), /existing checkpoint/);
});

test('CLI saves, compares and checks each version, including an intermediate failure', () => {
  const cwd = project();
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, 'checkpoint', ...args], { cwd }));
  for (const exit of [0, 1, 0]) {
    fs.writeFileSync(path.join(cwd, 'check.js'), 'process.exit(' + exit + ')');
    run('save');
  }
  assert.equal(run('list').entries.length, 3);
  assert.equal(run('compare', '1', '3').length, 0);
  assert.equal(run('restore', '1').count, 1);
  assert.throws(() => verifyCheckpoints(cwd, 1, 2, ['missing-replay-test-runner']), /Could not run check at step 1/);
  assert.deepEqual(verifyCheckpoints(cwd, 2, 3, [process.execPath, 'check.js']).map((check) => check.exit), [1]);
  const result = spawnSync(process.execPath, [cli, 'checkpoint', 'verify', '1', '3', '--', process.execPath, 'check.js'], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /First failing checkpoint 2/);
  assert.deepEqual(result.stdout.trim().split('\n').map((line) => JSON.parse(line).exit), [0, 1]);
});

test('parallel saves have stable ids and damaged or offline storage prevents recovery', async () => {
  const root = project();
  fs.writeFileSync(path.join(root, 'one.txt'), 'one');
  await Promise.all([updateCheckpoints(root, 'save'), updateCheckpoints(root, 'save')]);
  assert.deepEqual(checkpoints(root).entries.map((item) => item.id), [1, 2]);
  const directory = path.join(process.env.AGENT_REPLAY_HOME, 'checkpoints');
  const index = fs.readdirSync(directory).find((file) =>
    file.endsWith('.json') && JSON.parse(fs.readFileSync(path.join(directory, file))).root === root);
  const file = path.join(directory, index);
  fs.writeFileSync(file + '.cache', '{');
  fs.mkdirSync(file + '.lock');
  fs.writeFileSync(path.join(file + '.lock', '2147483647-stale'), '');
  await updateCheckpoints(root, 'save');
  assert.equal(restoreCheckpoint(root, 3).count, 1);
  assert.equal(fs.existsSync(file + '.lock'), false);
  const missing = path.join(tmp, 'not-mounted');
  const result = spawnSync(process.execPath, [cli, 'checkpoint', 'enable'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, AGENT_REPLAY_STORAGE_VOLUME: missing, AGENT_REPLAY_HOME: path.join(missing, 'data') },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Mount/);
  assert.equal(fs.existsSync(missing), false);
  const blobs = path.join(process.env.AGENT_REPLAY_HOME, 'blobs');
  const damaged = fs.readdirSync(blobs).find((file) => fs.readFileSync(path.join(blobs, file), 'utf8') === 'one');
  fs.writeFileSync(path.join(blobs, damaged), 'altered');
  assert.throws(() => restoreCheckpoint(root, 1), /Damaged/);
});
