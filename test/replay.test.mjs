import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { get } from 'node:http';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { analyze, candidates } from '../public/model.js';

const tmp = fs.mkdtempSync(path.join(process.env.REPLAY_TEST_ROOT || os.tmpdir(), 'replay-test-'));
process.env.AGENT_REPLAY_HOME = path.join(tmp, 'data');
const { clean, command, decoder } = await import('../lib/record.mjs');
const { list, read, serve } = await import('../lib/server.mjs');
const { init, restore, scan, detail, edit, blob } = await import('../lib/snapshots.mjs');
const cli = fileURLToPath(new URL('../bin/agent-replay.mjs', import.meta.url));
init();
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
function project() {
  const cwd = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'repo-')));
  execFileSync('git', ['init', '-q'], { cwd });
  return cwd;
}

test('real CLI records a Git tree and restores the initial and final snapshots without overwriting', () => {
  const cwd = project();
  fs.writeFileSync(path.join(cwd, 'a.js'), 'old\n');
  fs.writeFileSync(path.join(cwd, 'b'), 'remove');
  execFileSync('git', ['add', '.'], { cwd });
  const run = spawnSync(
    process.execPath,
    [
      cli,
      'record',
      '--title',
      'integration',
      '--',
      process.execPath,
      '-e',
      "const fs=require('fs');fs.writeFileSync('a.js','new\\n');fs.unlinkSync('b');fs.writeFileSync('c','created');console.error('oops');process.exitCode=7",
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(run.status, 7, run.stderr);
  const session = read(list().find((e) => e.title === 'integration').id);
  assert.equal(session.exit, 7);
  assert.equal(session.running, false);
  assert.match(session.events.at(-1).output, /oops/);
  const changes = session.events.filter((e) => e.type === 'edit');
  assert.equal(changes.length, 3);
  assert.match(detail(changes.find((e) => e.name === 'a.js')).patch, /-old\n\+new/);
  const before = restore(session, 0).dir;
  const after = restore(session, session.events.length - 1).dir;
  assert.equal(fs.readFileSync(path.join(before, 'a.js'), 'utf8'), 'old\n');
  assert.equal(fs.readFileSync(path.join(after, 'a.js'), 'utf8'), 'new\n');
  assert.equal(fs.existsSync(path.join(after, 'b')), false);
  assert.equal(fs.readFileSync(path.join(after, 'c'), 'utf8'), 'created');
  assert.throws(() => restore(session, 0, cwd), /EEXIST/);
  assert.throws(() => restore(session, -1), /Invalid step/);
  assert.equal(fs.readFileSync(path.join(cwd, 'a.js'), 'utf8'), 'new\n');
});

test('snapshot exclusions, binary content, file modes and path validation', () => {
  const root = project();
  for (const name of ['.env', '.env.local', '.npmrc', 'key.pem', 'ignored'])
    fs.writeFileSync(path.join(root, name), 'private');
  fs.writeFileSync(path.join(root, '.gitignore'), 'ignored\n');
  fs.writeFileSync(path.join(root, 'large'), Buffer.alloc(2 ** 21 + 1));
  fs.symlinkSync('.env', path.join(root, 'link'));
  fs.writeFileSync(path.join(root, 'script'), Buffer.from([0, 1, 2]), { mode: 0o755 });
  const { next } = scan(root);
  assert.deepEqual([...next.keys()].sort(), ['.gitignore', 'script']);
  const ref = next.get('script').ref;
  assert.equal(ref.executable, true);
  assert.equal(detail(edit('script', null, ref, 0)).code, 'Binary file');
  for (const name of ['../bad', '/tmp/x', 'a/../../bad', 'a\\..\\bad', '.git/config'])
    assert.throws(() => restore({ base: [[name, ref]], events: [{}] }, 0), /Unsafe/);
});

test('test command detection and result summaries', () => {
  const e = command('/bin/zsh -lc "npm test -- checkout"', 'Tests  2 failed | 13 passed', 1, 3);
  assert.equal(e.type, 'test');
  assert.equal(e.passed, 13);
  assert.equal(e.failed, 2);
  assert.equal(command('node --test', '# pass 4\n# fail 0', 0, 1).passed, 4);
  assert.equal(command('pytest -q', '=== 2 failed, 8 passed in 1s ===', 1, 4).passed, 8);
  assert.equal(command('cat tests/a.test.js', '', 0, 3).type, 'command');
  assert.equal(command('git status', '', 1, 3).type, 'error');
});

test('Codex JSONL connects started and completed commands and accumulates turns', () => {
  let at = 0;
  const events = [];
  const decode = decoder(
    (e) => events.push(e),
    () => at++,
  );
  const item = { id: 'abc', type: 'command_execution', command: 'npm test' };
  decode({ type: 'item.started', item });
  decode({
    type: 'item.completed',
    item: { ...item, aggregated_output: 'Tests: 7 passed', exit_code: 0 },
  });
  for (let i = 0; i < 2; i++)
    decode({
      type: 'turn.completed',
      usage: { input_tokens: 100, cached_input_tokens: 30, output_tokens: 20 },
    });
  assert.equal(events[0].duration, 1);
  assert.equal(events[0].passed, 7);
  const { usage } = analyze(events);
  assert.equal(usage.input + usage.output, 240);
});

test('Claude stream pairs Bash calls and cache usage', () => {
  const events = [];
  const decode = decoder(
    (e) => events.push(e),
    () => 0,
  );
  decode({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: { command: 'npm test' } }] },
  });
  decode({
    type: 'user',
    message: {
      content: [{ type: 'tool_result', tool_use_id: 'x', content: '2 failed', is_error: true }],
    },
  });
  decode({
    type: 'result',
    usage: {
      input_tokens: 30,
      cache_read_input_tokens: 12,
      cache_creation_input_tokens: 5,
      output_tokens: 8,
    },
  });
  assert.equal(events[0].failed, 2);
  assert.equal(events[0].exit, 1);
  assert.equal(events[1].input, 47);
});

test('failure candidates respect last green test and prioritize output paths', () => {
  const change = (name) => ({ type: 'edit', name, added: 1, removed: 0 });
  const events = [
    change('outside.ts'),
    command('npm test', '1 passed', 0, 3),
    change('b.ts'),
    change('a.ts'),
    command('npm test', 'b.ts:33', 1, 7),
  ];
  assert.deepEqual(candidates(events, 4), [
    { index: 2, match: true },
    { index: 3, match: false },
  ]);
  assert.deepEqual(analyze(events).repeats, [4]);
  assert.deepEqual(analyze([...events, events[4]]).unchanged, [5]);
  assert.deepEqual(analyze(events).errors, [4]);
  assert.equal(analyze(events).usage, undefined);
});

test('common credentials and terminal control codes are removed from logs', () => {
  assert.doesNotMatch(clean('\x1b[31m API_KEY=abcdef TOKEN=abcdef Bearer abcdef'), /abcdef|\x1b/);
});

test('HTTP serves demo, restricts cross-origin reads and checks restore requests', async (t) => {
  const server = serve(0);
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const url = base + '/api/sessions';
  const { token } = await (await fetch(url)).json();
  const sample = await (await fetch(url + '/demo')).json();
  assert.equal(analyze(sample.events).passed, 12);
  assert.ok(!sample.base);
  assert.equal((await fetch(url, { headers: { origin: 'https://example.org' } })).status, 403);
  const navigation = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' };
  const status = (destination) => new Promise((resolve, reject) => {
    get(destination, { headers: navigation }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(await status(base), 200);
  assert.equal(await status(url), 403);
  assert.equal((await fetch(url + '/demo/restore/0', { method: 'POST' })).status, 403);
  const restored = await (
    await fetch(url + '/demo/restore/0', { method: 'POST', headers: { 'X-Replay-Token': token } })
  ).json();
  assert.equal(restored.count, sample.files);
  assert.equal((await fetch(base + '/lib/server.mjs')).status, 404);
});

test('external Codex stream is joined with real file snapshots and test output', () => {
  const cwd = project();
  const codex = path.join(tmp, 'codex');
  fs.writeFileSync(
    codex,
    `#!/usr/bin/env node
require('node:fs').writeFileSync('sum.js','export const sum = (a,b) => a+b')
console.log(JSON.stringify({type:'item.completed',item:{id:'a',type:'command_execution',command:'npm test -- sum',aggregated_output:'✓ adds two numbers\\nTests  1 passed',exit_code:0}}))
console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:50,output_tokens:10}}))
`,
    { mode: 0o755 },
  );
  const run = spawnSync(
    process.execPath,
    [cli, 'record', '--title', 'stream', '--', codex, 'exec', '--json'],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr);
  const session = read(list().find((e) => e.title === 'stream').id);
  assert.deepEqual(
    session.events.map((e) => e.type),
    ['note', 'edit', 'test', 'usage'],
  );
  assert.equal(analyze(session.events).passed, 1);
  assert.equal(session.events[1].name, 'sum.js');
  assert.match(session.events[2].output, /adds two numbers/);
});

test('restore is atomic across the paths of a single scan and verifies content before writing', async () => {
  const a = blob('snapshot A');
  const b = blob('snapshot B');
  const events = [
    {},
    { ...edit('first', null, a, 4), batch: 1 },
    { ...edit('second', null, b, 4), batch: 1 },
  ];
  const session = { base: [], events };
  assert.equal(restore(session, 1).count, 2);
  const dest = path.join(tmp, 'damaged');
  fs.writeFileSync(path.join(process.env.AGENT_REPLAY_HOME, 'blobs', a.id), 'corrupt');
  assert.throws(() => restore(session, 1, dest), /Damaged/);
  assert.ok(!fs.existsSync(dest));
});
test('verify finds the first failing batch even if the last version passes', async () => {
  const { verify } = await import('../lib/verify.mjs');
  const good = blob('process.exit(0)'),
    bad = blob('process.exit(1)');
  const session = {
    base: [['check.js', good]],
    events: [
      { type: 'note' },
      edit('a', null, good, 1),
      edit('check.js', good, bad, 2),
      edit('check.js', bad, good, 3),
    ],
  };
  const checks = verify(session, [process.execPath, 'check.js']);
  assert.deepEqual(
    checks.map((c) => c.exit),
    [0, 0, 1],
  );
  assert.deepEqual(checks[2].files, ['check.js']);
  assert.equal(verify(session, [process.execPath, 'check.js'], { from: 3 }).length, 1);
  assert.throws(() => verify(session, []));
  assert.throws(() => verify(session, ['noop'], { to: 45 }));
});
test('locale coverage, fallback and language selection', async () => {
  const { languages, translate, detect, messages } = await import('../public/locales.js');
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const [, key] of app.matchAll(/\bt\(\s*'([^']+)'/g)) {
    assert.ok(Object.hasOwn(messages, key), key);
    for (const lang of Object.keys(languages)) {
      if (lang !== 'en') assert.ok(messages[key][lang], key + lang);
      assert.ok(translate(lang, key));
    }
  }
  assert.equal(detect('es-MX'), 'es');
  assert.equal(detect('ja-JP'), 'ja');
  assert.equal(detect('zh-CN'), 'zh');
  assert.equal(detect('fr-FR'), 'en');
});
test('unknown test counts are distinct from zero and damaged sessions do not block browsing', () => {
  assert.equal(analyze([command('npm test', 'setup failed', 1, 3)]).passed, undefined);
  assert.equal(analyze([command('pytest', '0 passed, 2 failed', 1, 3)]).passed, 0);
  fs.writeFileSync(path.join(process.env.AGENT_REPLAY_HOME, 'sessions', '0'.repeat(36) + '.json'), '{');
  assert.ok(list().every((item) => item.id !== '0'.repeat(36)));
});
test('CLI propagates missing commands and keeps an inspectable session', () => {
  const cwd = project();
  const run = spawnSync(
    process.execPath,
    [cli, 'record', '--title', 'missing', '--', './missing-command'],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(run.status, 127);
  const session = read(list().find((item) => item.title === 'missing').id);
  assert.equal(session.events.at(-1).type, 'error');
  assert.match(session.events.at(-1).output, /ENOENT/);
});
