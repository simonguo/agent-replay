import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import { findHistory, readHistory } from './codex-history.mjs';
import { serve } from './server.mjs';
import { commandResult, eventResult, evidenceExcerpt, reviewEvents } from '../public/model.js';

const workspace = { type: 'string', description: 'Absolute path to the project or working directory selected in Codex.' };
const tools = [
  {
    name: 'list_codex_tasks',
    title: 'Find local Codex tasks',
    description: 'List saved tasks in the selected Git project. Filter by title or recorded file path, date, worktree, or recorded failed tests.',
    inputSchema: {
      type: 'object', required: ['workspace'], additionalProperties: false,
      properties: {
        workspace, query: { type: 'string' },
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
        workspace, threadId: { type: 'string', description: 'Exact current Codex thread ID or an ID from the task list.' },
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
      server = serve(0, { history: views, quiet: true });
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

  return {
    tools,
    async call(name, args) {
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('Supply tool arguments.');
      if (name === 'list_codex_tasks') return findHistory(args, connect);
      if (name !== 'review_codex_task') throw Error('Unknown Agent Replay tool.');
      const session = await readHistory(args.workspace, args.threadId, args.current === true, connect);
      return summary(session, await show(session));
    },
    close() {
      closed = true;
      server?.close();
      views.clear();
    },
  };
}
