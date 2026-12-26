import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { restore } from './snapshots.mjs';

// Sequential checks also find transient regressions that binary search misses.
// Only the explicitly supplied executable runs. Recorded shell commands are data.
export function verify(session, args, { from = 1, to = session.events.length, report = () => {} } = {}) {
  if (!args.length) throw Error('Supply a trusted check after --');
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 1 ||
    from > to ||
    to > session.events.length
  )
    throw Error('Invalid verification range');
  const checks = [];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-replay-check-'));
  try {
    for (let i = from - 1; i < to; i++) {
      const event = session.events[i];
      if (
        i !== from - 1 &&
        (event.type !== 'edit' || (event.batch && session.events[i - 1]?.batch === event.batch))
      )
        continue;
      const cwd = path.join(root, String(i + 1));
      restore(session, i, cwd);
      const result = spawnSync(args[0], args.slice(1), {
        cwd,
        encoding: 'utf8',
        timeout: 60000,
        killSignal: 'SIGKILL',
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, PWD: cwd },
      });
      if (result.error) throw result.error;
      if (result.signal) throw Error('Check stopped by ' + result.signal);
      const files =
        event.type === 'edit'
          ? session.events
              .filter((e) => (event.batch ? e.batch === event.batch : e === event))
              .map((e) => e.name)
          : [];
      const check = {
        step: i + 1,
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
