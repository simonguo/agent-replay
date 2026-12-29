import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { restore } from './snapshots.mjs';

// Sequential checks also find transient regressions that binary search misses.
// Only the explicitly supplied executable runs. Recorded shell commands are data.
export function verify(session, args, { from = 1, to = session.events.length, report = () => {} } = {}) {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 1 ||
    from > to ||
    to > session.events.length
  )
    throw Error('Invalid verification range');
  function* copies() {
    for (let i = from - 1; i < to; i++) {
      const event = session.events[i];
      const sameBatch = event.batch && session.events[i - 1]?.batch === event.batch;
      if (i !== from - 1 && (event.type !== 'edit' || sameBatch)) continue;
      const files = event.type === 'edit'
        ? session.events.filter((e) => event.batch ? e.batch === event.batch : e === event).map((e) => e.name)
        : [];
      yield { step: i + 1, files, copy: (dir) => restore(session, i, dir) };
    }
  }
  return verifyCopies(copies(), args, report);
}

export function verifyCopies(copies, args, report = () => {}) {
  if (!args.length) throw Error('Supply a trusted check after --');
  const checks = [];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-replay-check-'));
  try {
    for (const { step, files, copy } of copies) {
      const cwd = path.join(root, String(step));
      copy(cwd);
      const result = spawnSync(args[0], args.slice(1), {
        cwd,
        encoding: 'utf8',
        timeout: 60000,
        killSignal: 'SIGKILL',
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, PWD: cwd },
      });
      if (result.error?.code === 'ETIMEDOUT') throw Error('Check at step ' + step + ' timed out after 60 seconds.');
      if (result.error) throw Error('Could not run check at step ' + step + ': ' + result.error.message);
      if (result.signal) throw Error('Check at step ' + step + ' stopped by ' + result.signal);
      const check = {
        step,
        files,
        exit: result.status,
        output: (result.stdout + result.stderr).slice(-4096),
      };
      checks.push(check);
      report(check);
      fs.rmSync(cwd, { recursive: true, force: true });
      if (check.exit !== 0) break;
    }
    return checks;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
