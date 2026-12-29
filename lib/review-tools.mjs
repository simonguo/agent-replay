import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { findHistory, gitScope, hookStatus, readHistory } from './codex-history.mjs';
import { checkpoints, compareCheckpoints, restoreCheckpoint, reviewCheckpoints, updateCheckpoints } from './checkpoints.mjs';
import { serve } from './server.mjs';
import { commandResult, eventResult, evidenceExcerpt, reviewEvents } from '../public/model.js';

const workspace = { type: 'string', description: 'Absolute path to the project or working directory selected in Codex.' };
const checkpointId = { type: 'integer', minimum: 1 };
const threadId = { type: 'string', description: 'Exact current Codex thread ID or an ID from the task list.' };
function checkpointTool(name, description, properties, required, readOnlyHint) {
  return {
    name, description,
    inputSchema: { type: 'object', required: ['workspace', ...required], additionalProperties: false, properties: { workspace, ...properties } },
    annotations: { readOnlyHint, destructiveHint: false, openWorldHint: false },
  };
}
const tools = [
  checkpointTool('list_checkpoints', 'Show local worktree checkpoint status, recent versions, and the comparison viewer. Use before for older entries.',
    { threadId, before: checkpointId }, [], true),
  checkpointTool('manage_checkpoints', 'Enable automatic turn checkpoints and save a baseline, pause automatic saves, or save a manual checkpoint in the selected worktree.',
    { action: { type: 'string', enum: ['enable', 'pause', 'save'] }, label: { type: 'string', maxLength: 120 }, threadId }, ['action'], false),
  checkpointTool('compare_checkpoints', 'Compare two saved worktree versions and open their file diffs.',
    { from: checkpointId, to: checkpointId }, ['from', 'to'], true),
  checkpointTool('restore_checkpoint', 'Create an independent source copy in a new directory from a chosen checkpoint.',
    { id: checkpointId }, ['id'], false),
  {
    name: 'list_codex_tasks',
    title: 'Find local Codex tasks',
    description: 'List saved tasks in the selected Git project. Filter by title or recorded file path, date, worktree, or recorded failed tests.',
    inputSchema: {
      type: 'object', required: ['workspace'], additionalProperties: false,
      properties: {
        workspace, query: { type: 'string' },
        cursor: { type: 'string', description: 'nextCursor from the previous search with the same filters.' },
        since: { type: 'string', description: 'Inclusive local date or ISO timestamp. Failed tests and file matches use the start of the recorded turn.' },
        failed: { type: 'boolean' }, currentWorktree: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 20 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'review_codex_task',
    title: 'Review a local Codex task',
    description: 'Read the selected Codex task, summarize test evidence and link to original outputs and recorded code changes. The tool never starts Codex work or reruns recorded commands.',
    inputSchema: {
      type: 'object', required: ['workspace', 'threadId'], additionalProperties: false,
      properties: {
        workspace, threadId,
        cursor: { type: 'string', description: 'reviewCursor from a search match or olderTurnsCursor from a review.' },
        current: { type: 'boolean', description: 'Set for the current chat to omit the active recap turn.' },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

function commandEvidence(session, index, link) {
  if (index === undefined) return;
  const event = session.events[index];
  return {
    command: event.cmd, cwd: event.cwd, result: eventResult(event), exitCode: event.exit,
    ...(event.type === 'test' ? { commandResult: commandResult(event) } : {}),
    ...(event.type === 'test' && event.hasCounts ? { passed: event.passed, failed: event.failed } : {}),
    outputAvailable: event.hasOutput,
    excerpt: evidenceExcerpt(event.output),
    url: link('/' + (index + 1)),
  };
}

function summary(session, link) {
  const { events, id, threadId, agent, history, duration, ...task } = session;
  const { lastTest, focus, failures, edits, afterFailure, canCompare } = reviewEvents(events);
  const lastCommand = events.findLastIndex((event) => event.cmd);
  const files = new Map();
  for (const edit of edits) files.set(edit.name, !!edit.patch || files.get(edit.name) === true);
  const affected = [...new Set(afterFailure.map((event) => event.name))].slice(0, 12);
  return {
    task: {
      ...task, threadId, filesChanged: files.size,
      files: [...files].slice(0, 12).map(([path, patchAvailable]) => ({ path, patchAvailable })),
      turns: new Set(events.map((e) => e.turn).filter(Boolean)).size,
    },
    latestTest: commandEvidence(session, lastTest?.index, link) || { result: 'unrecorded' },
    latestCommand: lastCommand >= 0 ? commandEvidence(session, lastCommand, link) : undefined,
    failureCount: failures.length,
    failure: focus && {
      previousPass: commandEvidence(session, focus.before, link),
      test: commandEvidence(session, focus.index, link),
      nextPass: commandEvidence(session, focus.after, link),
      filesBetween: focus.after === undefined ? [] : affected,
      filesAfterFailure: focus.after === undefined ? affected : undefined,
      compareUrl: canCompare ? link('/changes/' + (focus.index + 1) + '/' + (focus.after + 1)) : undefined,
    },
    links: { overview: link(''), changes: files.size ? link('/changes') : undefined },
    snapshotAvailable: false,
  };
}

export function reviewTools(connect) {
  const views = new Map();
  let server;
  let listening;
  let closed = false;
  async function show(session) {
    if (closed) throw Error('Agent Replay has closed.');
    if (!server) {
      server = serve(0, { history: views, quiet: true, connect });
      listening = once(server, 'listening').catch((error) => {
        server = undefined;
        throw error;
      });
    }
    await listening;
    // Repeated reviews of identical evidence share a link. Existing links never change their target.
    const cached = [...views.values()].find((view) =>
      view.threadId === session.threadId && isDeepStrictEqual(view, { ...session, id: view.id }),
    );
    const id = cached?.id ?? 'history-' + randomUUID();
    if (cached) views.delete(id);
    views.set(id, { ...session, id });
    if (views.size > 16) views.delete(views.keys().next().value);
    return (suffix) => 'http://127.0.0.1:' + server.address().port + '/#' + id + suffix;
  }

  async function checkpointRequest(name, args) {
    const { root } = await gitScope(args.workspace);
    if (name === 'restore_checkpoint') {
      const copy = restoreCheckpoint(root, args.id);
      return { ...copy, worktree: root, id: args.id };
    }
    const link = await show({ worktree: root, checkpointOnly: true });
    if (name === 'compare_checkpoints') {
      const files = compareCheckpoints(root, args.from, args.to);
      return { worktree: root, count: files.length, files: files.slice(0, 50), url: link('/checkpoints/' + args.from + '/' + args.to) };
    }
    if (name === 'manage_checkpoints' && !['enable', 'pause', 'save'].includes(args.action)) throw Error('Choose enable, pause or save.');
    const { entries, ...state } = name === 'manage_checkpoints'
      ? await updateCheckpoints(root, args.action, args) : checkpoints(root);
    const relevant = entries.filter((entry) => (!args.threadId || entry.threadId === args.threadId) && (!args.before || entry.id < args.before));
    const items = relevant.slice(-20).reverse();
    const range = items.length ? '/' + (items[1] || items[0]).id + '/' + items[0].id : '';
    return {
      ...state, hooks: state.enabled ? await hookStatus(root, connect) : undefined,
      items, nextBefore: relevant.length > items.length ? items.at(-1).id : undefined,
      url: link('/checkpoints' + range), cli: fileURLToPath(new URL('../bin/agent-replay.mjs', import.meta.url)),
    };
  }

  return {
    tools,
    async call(name, args) {
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('Supply tool arguments.');
      if (name === 'list_codex_tasks') return findHistory(args, connect);
      if (['list_checkpoints', 'manage_checkpoints', 'compare_checkpoints', 'restore_checkpoint'].includes(name)) return checkpointRequest(name, args);
      if (name !== 'review_codex_task') throw Error('Unknown Agent Replay tool.');
      const session = await readHistory(args.workspace, args.threadId, args.current === true, connect, args.cursor);
      const link = await show(session);
      const result = summary(session, link);
      try {
        const { entries } = checkpoints(session.worktree);
        const matching = reviewCheckpoints(session, entries);
        result.snapshotAvailable = matching.length > 0;
        if (matching.length) {
          result.checkpoints = matching.slice(-10);
          result.links.checkpoints = link('/checkpoints/' + matching[0].id + '/' + matching.at(-1).id);
        }
      } catch (error) {
        result.checkpointError = error.message;
      }
      return result;
    },
    close() {
      closed = true;
      server?.close();
      views.clear();
    },
  };
}
