import './plugin-storage.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { home, rootOf } from '../lib/snapshots.mjs';
import { updateCheckpoints } from '../lib/checkpoints.mjs';

const event = JSON.parse(fs.readFileSync(0, 'utf8'));
const action = { UserPromptSubmit: 'before', Stop: 'after', Interrupt: 'interrupt' }[event.hook_event_name];
if (action && !event.agent_id && path.isAbsolute(event.cwd || '') && fs.existsSync(path.join(home, 'checkpoints'))) {
  let root;
  try {
    root = fs.realpathSync(rootOf(event.cwd));
  } catch {
    // Codex also runs in folders outside Git worktrees.
  }
  if (root) {
    try {
      await updateCheckpoints(root, action, { threadId: event.session_id, turnId: event.turn_id });
    } catch (error) {
      console.log(JSON.stringify({ systemMessage: 'Agent Replay could not save a checkpoint. ' + error.message }));
    }
  }
}
