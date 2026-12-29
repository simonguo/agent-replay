import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import os from 'node:os';

export const home = path.resolve(
  process.env.AGENT_REPLAY_HOME || path.join(os.homedir(), '.agent-replay'),
);
export const sessions = path.join(home, 'sessions');
export const sessionFile = (id) => path.join(sessions, id + '.json');
export const limit = 2 * 1024 * 1024;
const excluded =
  /(^|\/)(?:\.git|\.agent-replay|node_modules|\.env(?:\..*)?|\.npmrc|\.netrc|\.ssh|\.aws|\.pypirc|id_(?:rsa|ed25519)|credentials(?:\..*)?|secrets?(?:\..*)?|[^/]+\.(?:key|pem|p12|pfx))($|\/)/i;

export function safe(name) {
  return (
    !!name &&
    !excluded.test(name) &&
    !name.includes('\\') &&
    !name.includes(':') &&
    name.split('/').every((s) => s && s !== '.' && s !== '..')
  );
}

export function checkStorageVolume() {
  const volume = process.env.AGENT_REPLAY_STORAGE_VOLUME;
  if (!volume) return;
  const expected = process.env.AGENT_REPLAY_STORAGE_UUID;
  try {
    const mount = fs.statSync(volume);
    if (mount.dev !== fs.statSync(path.dirname(volume)).dev) {
      if (!expected) return;
      const info = execFileSync('/usr/sbin/diskutil', ['info', '-plist', volume], { stdio: ['ignore', 'pipe', 'ignore'] });
      const uuid = execFileSync('/usr/bin/plutil', ['-extract', 'VolumeUUID', 'raw', '-o', '-', '-'], { input: info, encoding: 'utf8' }).trim();
      if (uuid === expected) return;
    }
  } catch {
    // The configured volume may be offline.
  }
  throw Error('Mount the configured Agent Replay storage volume first.');
}

export function init() {
  checkStorageVolume();
  for (const dir of [sessions, path.join(home, 'blobs')])
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  blob('');
}

function location(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid content ID');
  return path.join(home, 'blobs', id);
}
export function blob(content, executable = false, budget) {
  const id = createHash('sha256').update(content).digest('hex');
  const file = location(id);
  if (!fs.existsSync(file)) {
    if (budget) {
      budget.available -= Math.max(4096, content.length);
      if (budget.available < 0) throw Error('Insufficient space for checkpoints. Free space on the storage volume.');
    }
    const pending = file + '.' + process.pid + '.part';
    try {
      fs.writeFileSync(pending, content, { mode: 0o600 });
      fs.renameSync(pending, file);
    } finally {
      fs.rmSync(pending, { force: true });
    }
  }
  return { id, executable };
}

export function rootOf(cwd) {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
}

export function scan(root, previous = new Map(), budget) {
  const names = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
  const next = new Map();
  let skipped = 0;
  for (const name of names) {
    const file = path.join(root, name);
    if (!safe(name) || file === home || file.startsWith(home + path.sep)) {
      skipped++;
      continue;
    }
    try {
      const stat = fs.lstatSync(file, { bigint: true });
      if (!stat.isFile() || stat.size > limit) {
        skipped++;
        continue;
      }
      const stamp = [stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join('/');
      const cached = previous.get(name);
      if (cached?.stamp === stamp && (!budget || (cached.ref?.id && fs.existsSync(location(cached.ref.id))))) {
        next.set(name, cached);
        continue;
      }
      if (fs.realpathSync(file) !== file) {
        skipped++;
        continue;
      }
      const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      try {
        const data = fs.readFileSync(fd);
        if (data.length > limit) {
          skipped++;
          continue;
        }
        next.set(name, { stamp, ref: blob(data, !!(stat.mode & 0o111n), budget) });
      } finally {
        fs.closeSync(fd);
      }
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    }
  }
  return { next, skipped };
}

export function diff(before, after) {
  const empty = blob('');
  const files = [before || empty, after || empty].map((ref) => location(ref.id));
  let raw = '';
  try {
    execFileSync(
      'git',
      ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '-U5', ...files],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (error) {
    if (error.status !== 1) throw error;
    raw = error.stdout;
  }
  const start = raw.search(/^@@ /m);
  const patch =
    start >= 0
      ? raw.slice(start).replace(/\n$/, '')
      : raw
        ? 'Binary file changed'
        : before && after
          ? 'File mode changed'
          : 'Empty file';
  return {
    patch,
    added: (patch.match(/^\+/gm) || []).length,
    removed: (patch.match(/^-/gm) || []).length,
  };
}

export function edit(name, before, after, at) {
  const { added, removed } = diff(before, after);
  return { type: 'edit', at, name, before, after, added, removed };
}

export function detail(event) {
  const ref = event.after || event.before;
  const content = fs.readFileSync(location(ref.id));
  return {
    ...diff(event.before, event.after),
    code: content.includes(0) ? 'Binary file' : content.toString(),
  };
}

export function snapshot(session, index) {
  if (!Number.isInteger(index) || index < 0 || index >= session.events.length)
    throw Error('Invalid step');
  // All paths observed in one scan describe the same point in time.
  const batch = session.events[index].batch;
  while (batch && session.events[index + 1]?.batch === batch) index++;
  const tree = new Map(session.base);
  for (const event of session.events.slice(0, index + 1)) {
    if (event.type !== 'edit') continue;
    if (event.after) tree.set(event.name, event.after);
    else tree.delete(event.name);
  }
  return tree;
}

export function restore(session, index, destination) {
  return restoreTree(snapshot(session, index), destination, 'step-' + (index + 1));
}

export function readBlob(id) {
  const file = location(id);
  if (!fs.lstatSync(file).isFile()) throw Error('Invalid snapshot file');
  const data = fs.readFileSync(file);
  if (createHash('sha256').update(data).digest('hex') !== id) throw Error('Damaged snapshot');
  return data;
}

export function restoreTree(tree, destination, label) {
  for (const [name, ref] of tree) {
    if (!safe(name) || !fs.existsSync(location(ref.id))) throw Error('Unsafe or incomplete snapshot');
    readBlob(ref.id);
  }
  let dir;
  if (destination) {
    dir = path.resolve(destination);
    fs.mkdirSync(dir, { mode: 0o700 });
  } else {
    const parent = path.join(home, 'restored');
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    dir = fs.mkdtempSync(path.join(parent, label + '-'));
  }
  try {
    for (const [name, ref] of tree) {
      const target = path.join(dir, name);
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      fs.copyFileSync(location(ref.id), target, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(target, ref.executable ? 0o700 : 0o600);
    }
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return { dir, count: tree.size };
}
