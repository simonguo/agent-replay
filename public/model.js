export function analyze(events) {
  const files = new Map(),
    seen = new Map(),
    repeats = [],
    unchanged = [],
    errors = [],
    tests = [],
    commands = [],
    tokens = [];
  let lastEdit = -1,
    added = 0,
    removed = 0,
    usage,
    passed;
  events.forEach((e, i) => {
    if (isCompletedEdit(e)) {
      lastEdit = i;
      if (!files.has(e.name)) files.set(e.name, []);
      files.get(e.name).push(i);
      added += e.added;
      removed += e.removed;
    }
    if (e.cmd) {
      commands.push(i);
      const key = 'commandKey' in e ? e.commandKey : e.cmd.trim();
      if (key && seen.has(key)) {
        repeats.push(i);
        if (seen.get(key) > lastEdit) unchanged.push(i);
      }
      if (key) seen.set(key, i);
    }
    if (e.type === 'error' || eventResult(e) === 'failed') errors.push(i);
    if (e.type === 'test') {
      tests.push(i);
      passed = (e.hasCounts ?? !!(e.passed || e.failed)) ? e.passed : undefined;
    }
    if (e.type === 'usage') {
      tokens.push(i);
      usage = e;
    }
  });
  return { files, added, removed, commands, repeats, unchanged, errors, tests, passed, tokens, usage };
}

export function candidates(events, index) {
  const error = events[index],
    result = [];
  for (let i = index - 1; i >= 0; i--) {
    const event = events[i];
    if (sameCommand(error, event) && eventResult(event) === 'passed') break;
    if (isCompletedEdit(event))
      result.push({ index: i, match: (error.output || '').includes(event.name) });
  }
  return result.sort((a, b) => Number(b.match) - Number(a.match));
}

export function isCompletedEdit(event) {
  return event.type === 'edit' && (event.status == null || event.status === 'completed');
}

export function sameCommand(a, b) {
  if (!a?.cmd || !b?.cmd) return false;
  if ('commandKey' in a || 'commandKey' in b) return !!a.commandKey && a.commandKey === b.commandKey;
  return a.cmd === b.cmd;
}

export function testResult(event) {
  if (!event || event.type !== 'test') return 'unrecorded';
  const result = commandResult(event);
  if (result === 'failed' || event.failed > 0) return 'failed';
  if (result === 'passed' && event.passed > 0) return 'passed';
  return 'unknown';
}

export function eventResult(event) {
  return event.type === 'test' ? testResult(event) : commandResult(event);
}

export function commandResult(event) {
  if (event.status === 'failed' || Number.isInteger(event.exit) && event.exit !== 0) return 'failed';
  if (event.status && event.status !== 'completed') return 'unknown';
  return event.exit === 0 ? 'passed' : 'unknown';
}

export function evidenceExcerpt(output) {
  const lines = (output || '').split('\n').filter((line) => line.trim());
  const assertions = lines.filter((line) => /\b(?:expected|actual|received|assertionerror)\b|!==/.test(line.toLowerCase()));
  const failures = lines.filter((line) => /\b(?:fail|failed|error|not ok|assert)\b/i.test(line));
  const selected = new Set([...failures.slice(0, 2), ...assertions.slice(0, 6)]);
  const excerpt = selected.size ? lines.filter((line) => selected.delete(line)) : lines;
  return excerpt.slice(0, 8).join('\n').slice(0, 850);
}

export function reviewEvents(events) {
  const failures = [];
  const lastPassed = new Map();
  const pending = new Map();
  let lastTest;
  for (const [index, event] of events.entries()) {
    if (event.type !== 'test') continue;
    const result = testResult(event);
    lastTest = { index, result };
    const key = 'commandKey' in event ? event.commandKey : event.cmd;
    if (result === 'failed') {
      const failure = { index, before: key ? lastPassed.get(key) : undefined };
      failures.push(failure);
      if (key) pending.set(key, [...(pending.get(key) || []), failure]);
    }
    if (key && result === 'passed') {
      for (const failure of pending.get(key) || []) failure.after = index;
      pending.delete(key);
      lastPassed.set(key, index);
    }
  }
  const focus = failures.findLast((failure) => failure.after === undefined) || failures.at(-1);
  const edits = events.filter(isCompletedEdit);
  const afterFailure = focus ? events.slice(focus.index + 1, focus.after).filter(isCompletedEdit) : [];
  const canCompare = focus?.after !== undefined && afterFailure.some((edit) => edit.hasPatch ?? !!edit.patch);
  return { lastTest, failures, focus, edits, afterFailure, canCompare };
}
