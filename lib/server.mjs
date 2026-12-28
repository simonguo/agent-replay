import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { init, home, sessions, sessionFile, detail, restore, safe } from './snapshots.mjs';
import { demo } from './demo.mjs';

export function read(id) {
  if (id === 'demo') return demo();
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Unknown session');
  const session = JSON.parse(fs.readFileSync(sessionFile(id), 'utf8'));
  if (
    session.id !== id ||
    !Array.isArray(session.events) ||
    !session.events.length ||
    !Array.isArray(session.base) ||
    typeof session.started !== 'string'
  )
    throw Error('Invalid session');
  return session;
}

export function list() {
  let names;
  try {
    names = fs.readdirSync(sessions);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return names
    .filter((name) => /^[a-f0-9-]{36}\.json$/.test(name))
    .flatMap((name) => {
      try {
        const { id, title, project, started, running } = read(name.slice(0, -5));
        return [{ id, title, project, started, running }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.started.localeCompare(a.started));
}

const mime = {
  woff2: 'font/woff2',
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  svg: 'image/svg+xml',
};
function editorLink(session, event) {
  if (!event || !safe(event.name) || path.isAbsolute(event.name)) return;
  try {
    const root = fs.realpathSync(session.worktree);
    const file = fs.realpathSync(path.join(root, event.name));
    if (file.startsWith(root + path.sep) && safe(path.relative(root, file)) && fs.statSync(file).isFile()) {
      return 'vscode://file' + file.split(path.sep).map(encodeURIComponent).join('/');
    }
  } catch {
    // The working file may have moved or been removed.
  }
}

function checkStorageVolume() {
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

export function serve(port, { history, quiet = false } = {}) {
  let sample;
  const getSample = () => {
    if (!sample) {
      checkStorageVolume();
      init();
      sample = demo();
    }
    return sample;
  };
  if (!history) getSample();
  const token = randomUUID();
  const server = http.createServer((req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const host = '127.0.0.1:' + server.address().port;
    const route = req.url.split('?')[0];
    const isEntryNavigation = req.method === 'GET' && (route === '/' || route === '/index.html') &&
      req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
    const reply = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      (req.headers['sec-fetch-site'] === 'cross-site' && !isEntryNavigation)
    )
      return reply({ error: 'Forbidden' }, 403);
    try {
      const url = route === '/' ? '/index.html' : route;
      const asset = url.match(
        /^\/(index\.html|inter\.woff2|app\.js|style\.css|logo\.svg|icons\.js|model\.js|locales\.js)$/,
      );
      if (asset && req.method === 'GET') {
        res.setHeader('Content-Type', mime[url.split('.').pop()] + '; charset=utf-8');
        return res.end(fs.readFileSync(new URL('../public' + url, import.meta.url)));
      }
      if (url === '/api/sessions' && req.method === 'GET') {
        const { id, title, project, started } = sample || { id: 'demo', title: 'Fix checkout rounding errors', project: 'storefront' };
        const cli = fileURLToPath(new URL('../bin/agent-replay.mjs', import.meta.url));
        return reply({
          items: [...list(), { id, title, project, started }],
          token,
          cli,
          storage: process.env.AGENT_REPLAY_HOME ? home : null,
        });
      }
      const match = url.match(/^\/api\/sessions\/([\w-]+)(?:\/(detail|restore)\/(\d+))?$/);
      if (!match) return reply({ error: 'Not found' }, 404);
      const [, id, action, step] = match;
      if (id.startsWith('history-')) {
        const session = history?.get(id);
        if (!session) return reply({ error: 'This replay has expired. Ask Agent Replay for a fresh link.' }, 404);
        if (req.method !== 'GET' || action === 'restore') return reply({ error: 'This task has no recorded snapshot.' }, 403);
        if (action === 'detail') {
          const event = session.events[Number(step)];
          if (event?.type !== 'edit') return reply({ error: 'No saved patch for this event.' }, 404);
          return reply({ patch: event.patch, editor: editorLink(session, event) });
        }
        const { events, ...data } = session;
        return reply({ ...data, events: events.map(({ patch, ...event }) => ({ ...event, ...(patch !== undefined && { hasPatch: !!patch }) })) });
      }
      const session = id === 'demo' ? getSample() : read(id);
      if (action === 'restore' && req.method === 'POST' && req.headers['x-replay-token'] === token) {
        checkStorageVolume();
        return reply(restore(session, Number(step)));
      }
      if (req.method !== 'GET' || action === 'restore') return reply({ error: 'Forbidden' }, 403);
      if (action === 'detail') return reply(detail(session.events[Number(step)]));
      const { base, ...data } = session;
      return reply({ ...data, files: base.length });
    } catch (error) {
      reply({ error: error.message }, 400);
    }
  });
  return server.listen(port, '127.0.0.1', () => {
    if (!quiet) console.log('Agent Replay → http://127.0.0.1:' + server.address().port);
  });
}
