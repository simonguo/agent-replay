// Public build. Only synthetic content from demo() and explicitly named assets may leave here.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const target = path.resolve(process.argv[2] || '_site');
fs.mkdirSync(target);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-sample-'));
try {
  process.env.AGENT_REPLAY_HOME = scratch;
  const { init, detail, restore } = await import('../lib/snapshots.mjs');
  const { demo } = await import('../lib/demo.mjs');
  init();
  const { base, ...session } = demo();
  const details = {};
  for (const [i, event] of session.events.entries()) {
    if (event.type === 'edit') details[i] = detail(event);
    const { dir } = restore({ ...session, base }, i);
    execFileSync('zip', ['-qrX', path.join(target, 'step-' + (i + 1) + '.zip'), '.'], { cwd: dir });
  }
  fs.writeFileSync(
    path.join(target, 'sample.json'),
    JSON.stringify({ session: { ...session, files: base.length }, details }),
  );
  for (const asset of [
    'app.js',
    'model.js',
    'locales.js',
    'icons.js',
    'style.css',
    'logo.svg',
    'inter.woff2',
    'Inter-LICENSE',
    'Lucide-LICENSE',
  ]) {
    fs.copyFileSync(path.join(root, 'public', asset), path.join(target, asset));
  }
  fs.copyFileSync(path.join(root, 'docs', 'replay.png'), path.join(target, 'preview.png'));
  const html = fs
    .readFileSync(path.join(root, 'public', 'index.html'), 'utf8')
    .replace('<html lang="en">', '<html lang="en" data-demo>')
    .replace(
      '<title>Agent Replay</title>',
      `<title>Agent Replay · Interactive AI coding session</title>
    <meta name="description" content="Scrub through 22 minutes of a coding agent fixing a checkout bug. Follow failed tests to code changes and download a snapshot.">
    <meta property="og:title" content="Agent Replay · Review what your coding agent did">
    <meta property="og:description" content="Explore a coding session with file diffs, test failures and recoverable snapshots. Free, open source and local-first.">
    <meta property="og:image" content="https://guoxiaoming.com/agent-replay/preview.png">
    <meta name="twitter:card" content="summary_large_image">`,
    );
  fs.writeFileSync(path.join(target, 'index.html'), html);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
