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
    if (e.type === 'edit') {
      lastEdit = i;
      if (!files.has(e.name)) files.set(e.name, []);
      files.get(e.name).push(i);
      added += e.added;
      removed += e.removed;
    }
    if (e.cmd) {
      commands.push(i);
      const key = e.cmd.trim();
      if (seen.has(key)) {
        repeats.push(i);
        if (seen.get(key) > lastEdit) unchanged.push(i);
      }
      seen.set(key, i);
    }
    if (e.exit || e.type === 'error') errors.push(i);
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
    if (error.cmd && event.cmd === error.cmd && !event.exit) break;
    if (event.type === 'edit')
      result.push({ index: i, match: (error.output || '').includes(event.name) });
  }
  return result.sort((a, b) => Number(b.match) - Number(a.match));
}
