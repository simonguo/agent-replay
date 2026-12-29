#!/usr/bin/env node
import './plugin-storage.mjs';
import { checkpoints, compareCheckpoints, restoreCheckpoint, updateCheckpoints, verifyCheckpoints, worktree } from '../lib/checkpoints.mjs';
import { verify } from '../lib/verify.mjs';
import { record } from '../lib/record.mjs';
import { serve, list, read } from '../lib/server.mjs';
import { restore, init } from '../lib/snapshots.mjs';

const [action = 'serve', ...args] = process.argv.slice(2);
const option = (key) => (args.includes(key) ? args[args.indexOf(key) + 1] : undefined);
try {
  switch (action) {
    case 'checkpoint': {
      const [operation = 'list', first, last] = args;
      const root = worktree(process.cwd());
      if (operation === 'verify') {
        if (args[3] !== '--') throw Error('Use checkpoint verify FROM TO -- command');
        const checks = verifyCheckpoints(root, Number(first), Number(last), args.slice(4), (check) => {
          console.log(JSON.stringify(check));
        });
        if (checks.at(-1).exit) {
          console.error(checks.length === 1 ? 'Baseline check failed.' : 'First failing checkpoint ' + checks.at(-1).step);
          process.exitCode = 1;
        }
        break;
      }
      let result;
      if (operation === 'list') result = checkpoints(root);
      else if (operation === 'restore') result = restoreCheckpoint(root, Number(first));
      else if (operation === 'compare') result = compareCheckpoints(root, Number(first), Number(last));
      else if (['enable', 'pause', 'save'].includes(operation)) {
        result = await updateCheckpoints(root, operation, { label: option('--label'), threadId: process.env.CODEX_THREAD_ID });
      } else throw Error('Choose enable, pause, save, list, compare, restore or verify.');
      console.log(JSON.stringify(result, null, 2));
      break;
    }
    case 'serve':
      serve(Number(option('--port') ?? 4317)).on('error', (err) => {
        console.error(
          err.code === 'EADDRINUSE' ? 'Port in use. Try agent-replay serve --port 4318' : err.message,
        );
        process.exitCode = 1;
      });
      break;
    case 'record': {
      const separator = args.indexOf('--');
      if (separator < 0) throw Error('Use record [--title "Task"] -- command ...');
      const title = args[0] === '--title' ? args[1] : undefined;
      process.exitCode = await record(args.slice(separator + 1), title);
      break;
    }
    case 'verify': {
      init();
      const split = args.indexOf('--');
      if (split < 1) throw Error('Use verify SESSION_ID [--from STEP] [--to STEP] -- command');
      const session = read(args[0]);
      const flags = args.slice(1, split);
      const number = (key, fallback) =>
        flags.includes(key) ? Number(flags[flags.indexOf(key) + 1]) : fallback;
      const checks = verify(session, args.slice(split + 1), {
        from: number('--from', 1),
        to: number('--to', session.events.length),
        report: (check) =>
          console.log(check.exit ? 'FAIL' : 'PASS', 'step', check.step, check.files.join(', ')),
      });
      if (checks.at(-1).exit) {
        console.error(checks.at(-1).output);
        console.error(
          checks.length === 1
            ? 'Baseline failed. No regression isolated.'
            : 'First failing change after passing step ' + checks.at(-2).step,
        );
        process.exitCode = 1;
      }
      break;
    }
    case 'list':
      init();
      console.table(list());
      break;
    case 'restore':
      init();
      console.log(restore(read(args[0]), Number(args[1]) - 1, option('--to')));
      break;
    default:
      console.log(`agent-replay serve [--port 4317]
agent-replay record [--title "Task"] -- codex exec --json "Task"
agent-replay record -- claude -p "Task" --output-format stream-json --verbose
agent-replay record -- npm test
agent-replay list
agent-replay checkpoint enable|pause|save|list [--label NAME]
agent-replay checkpoint compare FROM TO
agent-replay checkpoint restore ID
agent-replay checkpoint verify FROM TO -- command
agent-replay verify SESSION_ID [--from STEP] [--to STEP] -- command
agent-replay restore SESSION_ID STEP [--to NEW_DIRECTORY]`);
  }
} catch (error) {
  console.error('Agent Replay:', error.message);
  process.exitCode = 1;
}
