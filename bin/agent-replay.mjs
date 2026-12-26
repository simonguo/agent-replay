#!/usr/bin/env node
import { record } from '../lib/record.mjs';
import { serve, list, read } from '../lib/server.mjs';
import { restore, init } from '../lib/snapshots.mjs';

const [action = 'serve', ...args] = process.argv.slice(2);
const option = (key) => (args.includes(key) ? args[args.indexOf(key) + 1] : undefined);
try {
  switch (action) {
    case 'serve':
      serve(Number(option('--port') ?? 4317));
      break;
    case 'record': {
      const separator = args.indexOf('--');
      if (separator < 0) throw Error('Use record [--title "Task"] -- command ...');
      const title = args[0] === '--title' ? args[1] : undefined;
      process.exitCode = await record(args.slice(separator + 1), title);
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
agent-replay restore SESSION_ID STEP [--to NEW_DIRECTORY]`);
  }
} catch (error) {
  console.error('Agent Replay:', error.message);
  process.exitCode = 1;
}
