import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { rootOf, scan, sessionFile, init, edit } from './snapshots.mjs';

export function clean(text) {
  return stripVTControlCharacters(String(text ?? ''))
    .replace(
      /(Bearer\s+|(?:[\w-]*(?:password|token|secret|api[_-]?key))["']?[\s=:]+["']?)[^\s'",&]+/gi,
      '$1[redacted]',
    )
    .replace(/\b(?:sk-[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]+)/g, '[redacted]');
}

export function command(cmd, output, exit, at, duration, isTest) {
  const plain = stripVTControlCharacters(output);
  const executable = cmd.replace(/^(?:\S*\/)?(?:ba|z|fi)?sh\s+-\w*c\s+['"]?/, '');
  const test = isTest ??
    /(?:^|[\s/'"])(?:(?:npm (?:run )?|yarn (?:run )?|pnpm (?:run )?|bun |cargo |go |playwright |deno )test|vitest|jest|mocha|pytest|node --test|unittest)(?=$|[\s:'";&|])/i.test(
      executable,
    );
  const count = (word) => {
    const found = [
      ...plain.matchAll(
        new RegExp(
          '(?:^|\\n)\\s*(?:Tests?:?\\s+|[#ℹ] )?' +
            word +
            '\\s+(\\d+)|(?:^|\\n)\\s*(?:Tests?:?\\s+)?(\\d+)\\s+' +
            word +
            '\\b',
          'gim',
        ),
      ),
    ];
    return Number(found.at(-1)?.slice(1).find(Boolean) || 0);
  };
  const summary =
    plain
      .split('\n')
      .filter((line) => /^\s*Tests?\s*:?\s+\d/i.test(line))
      .at(-1) ||
    plain
      .split('\n')
      .filter((line) => /\d+ (passed|failed)\b/.test(line) && !/suites|files/i.test(line))
      .at(-1) ||
    '';
  const unit = plain.match(/(?:^|\n)Ran (\d+) tests? in [^\n]+\s+OK(?: \(skipped=(\d+)\))?\s*$/);
  const passed = Number(
    summary.match(/([\d,]+) passed/i)?.[1]?.replaceAll(',', '') || count('pass') || count('passed') ||
    (unit ? Number(unit[1]) - Number(unit[2] || 0) : 0),
  );
  const failed = Number(summary.match(/(\d+) failed/i)?.[1] || count('fail') || count('failed'));
  return {
    type: test ? 'test' : exit ? 'error' : 'command',
    cmd: clean(cmd),
    output: clean(plain).slice(-65536),
    exit,
    at,
    duration,
    ...(test && {
      passed,
      failed,
      hasCounts: !!(unit || passed || failed || /\b0 (passed|failed)\b|(?:^|\n)[#ℹ] pass 0\b/i.test(plain)),
    }),
  };
}

export function decoder(emit, now) {
  const calls = new Map();
  let input = 0,
    output = 0;
  function finish(id, cmd, text, exit) {
    const start = calls.get(id);
    const end = now();
    emit(
      command(
        cmd || start?.cmd || 'Shell',
        String(text || ''),
        exit,
        end,
        start ? end - start.at : undefined,
      ),
    );
    calls.delete(id);
  }
  const parse = (obj) => {
    const { item, type, usage } = obj;
    if (type === 'item.started' && item?.type === 'command_execution')
      calls.set(item.id, { cmd: item.command, at: now() });
    if (type === 'item.completed' && item?.type === 'command_execution')
      finish(
        item.id,
        item.command,
        item.aggregated_output,
        item.exit_code ?? (item.status === 'failed' ? 1 : 0),
      );
    if (type === 'item.completed' && item?.type === 'agent_message')
      emit({ type: 'note', at: now(), output: clean(item.text).slice(-65536) });
    if (
      type === 'error' ||
      type === 'turn.failed' ||
      (type === 'item.completed' && item?.type === 'error')
    )
      emit({
        type: 'error',
        at: now(),
        output: clean(obj.error?.message || obj.message || item?.message || 'Agent failed'),
      });
    if (type === 'turn.completed' && usage) {
      input += usage.input_tokens || 0;
      output += usage.output_tokens || 0;
      emit({ type: 'usage', at: now(), input, output });
    }
    if (type === 'assistant' || type === 'user') {
      for (const part of Array.isArray(obj.message?.content) ? obj.message.content : []) {
        if (part.type === 'tool_use' && part.name === 'Bash')
          calls.set(part.id, { cmd: part.input?.command, at: now() });
        if (part.type === 'tool_result' && calls.has(part.tool_use_id))
          finish(
            part.tool_use_id,
            null,
            Array.isArray(part.content) ? part.content.map((p) => p.text).join('\n') : part.content,
            part.is_error ? 1 : 0,
          );
        if (type === 'assistant' && part.type === 'text')
          emit({ type: 'note', at: now(), output: clean(part.text).slice(-65536) });
      }
    }
    if (type === 'result' && usage)
      emit({
        type: 'usage',
        at: now(),
        input:
          (usage.input_tokens || 0) +
          (usage.cache_read_input_tokens || 0) +
          (usage.cache_creation_input_tokens || 0),
        output: usage.output_tokens || 0,
      });
    if (type === 'result' && obj.is_error) emit({ type: 'error', at: now(), output: clean(obj.result) });
  };
  parse.pending = () => calls.size > 0;
  return parse;
}

export async function record(args, title) {
  if (!args.length) throw Error('Supply a command after --');
  const root = fs.realpathSync(rootOf(process.cwd()));
  init();
  const agent =
    new Map([
      ['codex', 'Codex'],
      ['claude', 'Claude Code'],
    ]).get(path.basename(args[0])) || 'Shell';
  const branch =
    spawnSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).stdout.trim() || 'HEAD';
  let { next: files, skipped } = scan(root);
  const start = Date.now();
  const startedAt = performance.now();
  const now = () => (performance.now() - startedAt) / 1000;
  const session = {
    id: randomUUID(),
    title: clean(title || agent + ' · ' + path.basename(root)),
    project: path.basename(root),
    agent,
    branch,
    started: new Date(start).toISOString(),
    skipped,
    base: [...files].map(([name, f]) => [name, f.ref]),
    events: [{ type: 'note', at: 0, output: 'Recording started', start: true }],
    running: true,
  };
  const target = sessionFile(session.id);
  function save() {
    session.duration = now();
    fs.writeFileSync(target + '.part', JSON.stringify(session), { mode: 0o600 });
    fs.renameSync(target + '.part', target);
  }
  function capture() {
    const { next, skipped } = scan(root, files);
    session.skipped = Math.max(session.skipped, skipped);
    const at = now();
    const edits = [];
    const batch = session.events.length;
    for (const name of new Set([...files.keys(), ...next.keys()])) {
      const before = files.get(name)?.ref,
        after = next.get(name)?.ref;
      if (before?.id !== after?.id || before?.executable !== after?.executable)
        edits.push({ ...edit(name, before, after, at), batch });
    }
    files = next;
    if (edits.length) {
      for (const event of edits) session.events.push(event);
      save();
    }
  }
  save();
  console.error('[Agent Replay] ' + session.id);
  let parsed = false,
    log = '',
    scanError;
  const decode = decoder((event) => {
    parsed = true;
    session.events.push(event);
    save();
  }, now);
  const child = spawn(args[0], args.slice(1), { stdio: ['inherit', 'pipe', 'pipe'] });
  const check = () => {
    try {
      capture();
    } catch (err) {
      scanError = err.message;
    }
  };
  const delay = Math.max(350, Math.min(5000, files.size / 4));
  const timer = setInterval(check, delay);
  function append(line) {
    log = (log + line + '\n').slice(-65536);
  }
  child.stdout.pipe(process.stdout, { end: false });
  child.stderr.pipe(process.stderr, { end: false });
  createInterface({ input: child.stderr }).on('line', append);
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (agent !== 'Shell' && line.startsWith('{')) {
      let obj;
      try {
        obj = JSON.parse(line);
      } catch {
        append(line);
        return;
      }
      if (
        ['item.started', 'item.completed', 'user', 'assistant', 'result', 'turn.completed'].includes(
          obj?.type,
        )
      )
        check();
      if (obj?.type) decode(obj);
    } else append(line);
  });
  const interrupt = () => child.kill('SIGINT');
  const terminate = () => child.kill('SIGTERM');
  process.on('SIGTERM', terminate);
  process.on('SIGINT', interrupt);
  const code = await new Promise((resolve) => {
    let launchError;
    child.on('error', (err) => {
      launchError = err.code === 'ENOENT' ? 127 : 126;
      console.error(err.message);
      append(err.message);
    });
    child.on('close', (code, signal) =>
      resolve(launchError ?? code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1)),
    );
  });
  clearInterval(timer);
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', terminate);
  check();
  if (agent === 'Shell') session.events.push(command(args.join(' '), log, code, now(), now()));
  else if (!parsed || code || decode.pending()) {
    session.events.push({
      type: code || decode.pending() ? 'error' : 'note',
      at: now(),
      output: clean(log) || 'No complete agent result. Check the JSON stream options.',
      exit: code,
    });
  }
  if (scanError)
    session.events.push({ type: 'error', at: now(), output: 'Incomplete capture: ' + clean(scanError) });
  session.running = false;
  session.exit = code;
  save();
  console.error(
    '\n[Agent Replay] Saved ' + session.events.length + ' events. View with agent-replay serve',
  );
  return code;
}
