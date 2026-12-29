import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { blob, checkStorageVolume, diff, home, init, readBlob, restoreTree, rootOf, scan } from './snapshots.mjs';
import { verifyCopies } from './verify.mjs';

const directory = path.join(home, 'checkpoints');
const reserveBytes = 256 * 1024 * 1024;

export function worktree(cwd) {
  const root = fs.realpathSync(rootOf(cwd));
  if (root === home || home.startsWith(root + path.sep) || root.startsWith(home + path.sep)) {
    throw Error('Choose checkpoint storage outside the Git worktree.');
  }
  return root;
}

function projectFile(root) {
  const key = createHash('sha256').update(root).digest('hex');
  return path.join(directory, key + '.json');
}

function readState(root) {
  const file = projectFile(root);
  if (!fs.existsSync(file)) return { root, enabled: false, entries: [] };
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (state.root !== root || !Array.isArray(state.entries)) throw Error('Invalid checkpoint index.');
  return state;
}

function describe(state) {
  return {
    worktree: state.root, enabled: state.enabled, storage: home, restored: path.join(home, 'restored'),
    entries: state.entries.map(({ tree, ...entry }) => entry),
  };
}

export function checkpoints(root) {
  checkStorageVolume();
  return describe(readState(root));
}

export function reviewCheckpoints(session, entries) {
  const turns = new Set(session.events.map((event) => event.turn));
  return entries.filter((entry) => entry.threadId === session.threadId && (!entry.turnId || turns.has(entry.turnId)));
}

function replace(file, data) {
  const pending = file + '.' + randomUUID() + '.part';
  try {
    fs.writeFileSync(pending, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(pending, file);
  } finally {
    fs.rmSync(pending, { force: true });
  }
}

// Publish a nonempty directory atomically. A stale owner can only lose its
// own marker, even when two processes recover an interrupted hook at once.
function releaseLock(dir, marker) {
  fs.rmSync(path.join(dir, marker), { force: true });
  try {
    fs.rmdirSync(dir);
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
  }
}

async function lock(dir) {
  const pending = fs.mkdtempSync(dir + '.');
  const marker = process.pid + '-' + randomUUID();
  const deadline = Date.now() + 15000;
  try {
    fs.writeFileSync(path.join(pending, marker), '');
    for (;;) {
      try {
        fs.renameSync(pending, dir);
        return () => releaseLock(dir, marker);
      } catch (error) {
        if (!['ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
        let owner;
        try {
          [owner] = fs.readdirSync(dir);
          if (owner) process.kill(Number(owner.split('-')[0]), 0);
        } catch (reason) {
          if (reason.code === 'ESRCH') releaseLock(dir, owner);
          if (reason.code === 'ENOENT') continue;
        }
        if (Date.now() >= deadline) throw Error('A checkpoint is still being saved. Try again.');
        await delay(75);
      }
    }
  } catch (error) {
    fs.rmSync(pending, { recursive: true, force: true });
    throw error;
  }
}

function cachedFiles(cache, tree) {
  try {
    const saved = JSON.parse(fs.readFileSync(cache, 'utf8'));
    if (saved.tree === tree) return new Map(saved.files);
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError || error instanceof TypeError)) throw error;
  }
}

function capture(state, kind, { threadId, turnId, label }) {
  const { bavail, bsize } = fs.statfsSync(home);
  const budget = { available: bavail * bsize - reserveBytes };
  if (budget.available < 0) throw Error('Insufficient space for checkpoints. Free space on the storage volume.');
  const cache = projectFile(state.root) + '.cache';
  const previous = cachedFiles(cache, state.entries.at(-1)?.tree);
  const { next, skipped } = scan(state.root, previous, budget);
  const refs = [...next].map(([name, file]) => [name, file.ref]);
  const tree = blob(Buffer.from(JSON.stringify(refs)), false, budget).id;
  const entry = {
    id: state.entries.length + 1, saved: new Date().toISOString(), kind,
    files: next.size, skipped, tree, threadId, turnId, label: label?.trim().slice(0, 120),
  };
  if (!previous || tree !== state.entries.at(-1)?.tree) replace(cache, { tree, files: [...next] });
  state.entries.push(entry);
}

export async function updateCheckpoints(root, action, metadata = {}) {
  const automatic = ['before', 'after', 'interrupt'].includes(action);
  if (!automatic && !['enable', 'pause', 'save'].includes(action)) throw Error('Unknown checkpoint action.');
  if (automatic && !fs.existsSync(projectFile(root))) return;
  if (worktree(root) !== root) throw Error('Select the original worktree.');
  init();
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = projectFile(root);
  const release = await lock(file + '.lock');
  try {
    const state = readState(root);
    if (automatic && !state.enabled) return;
    if (automatic && metadata.turnId && state.entries.some((item) =>
      item.kind === action && item.threadId === metadata.threadId && item.turnId === metadata.turnId)) return;
    if (action === 'pause') state.enabled = false;
    else if (action === 'enable') {
      if (state.enabled) return describe(state);
      capture(state, 'baseline', metadata);
      state.enabled = true;
    } else capture(state, action, metadata);
    replace(file, state);
    if (!automatic) return describe(state);
  } finally {
    release();
  }
}

function entryAt(state, id) {
  const entry = state.entries[id - 1];
  if (!Number.isInteger(id) || entry?.id !== id) throw Error('Select an existing checkpoint in this worktree.');
  return entry;
}

function treeAt(state, id) {
  const entry = entryAt(state, id);
  const tree = new Map(JSON.parse(readBlob(entry.tree).toString()));
  if (tree.size !== entry.files) throw Error('Incomplete checkpoint.');
  return tree;
}

function changes(before, after) {
  const result = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(name), b = after.get(name);
    if (a?.id === b?.id && a?.executable === b?.executable) continue;
    result.push({ name, change: !a ? 'add' : !b ? 'delete' : 'update' });
  }
  return result;
}

export function compareCheckpoints(root, from, to, index) {
  checkStorageVolume();
  const state = readState(root);
  const before = treeAt(state, from), after = treeAt(state, to);
  const files = changes(before, after);
  if (index === undefined) return files;
  if (!files[index]) throw Error('Select a changed file.');
  const { name } = files[index];
  for (const ref of [before.get(name), after.get(name)]) if (ref) readBlob(ref.id);
  return diff(before.get(name), after.get(name));
}

export function restoreCheckpoint(root, id) {
  checkStorageVolume();
  return restoreTree(treeAt(readState(root), id), undefined, 'checkpoint-' + id);
}

export function verifyCheckpoints(root, from, to, args, report) {
  checkStorageVolume();
  const state = readState(root);
  entryAt(state, from);
  entryAt(state, to);
  if (from > to) throw Error('Select checkpoints in chronological order.');
  function* copies() {
    let previous;
    for (let id = from; id <= to; id++) {
      const tree = treeAt(state, id);
      const files = previous ? changes(previous, tree).map((file) => file.name) : [];
      yield { step: id, files, copy: (dir) => restoreTree(tree, dir) };
      previous = tree;
    }
  }
  return verifyCopies(copies(), args, report);
}
