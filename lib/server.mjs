import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { init, home, sessions, sessionFile, detail, restore } from './snapshots.mjs';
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
  return fs
    .readdirSync(sessions)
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
export function serve(port) {
  init();
  const sample = demo(),
    token = randomUUID();
  const server = http.createServer((req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const host = '127.0.0.1:' + server.address().port;
    const reply = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return reply({ error: 'Forbidden' }, 403);
    try {
      const route = req.url.split('?')[0];
      const url = route === '/' ? '/index.html' : route;
      const asset = url.match(
        /^\/(index\.html|inter\.woff2|app\.js|style\.css|logo\.svg|icons\.js|model\.js|locales\.js)$/,
      );
      if (asset && req.method === 'GET') {
        res.setHeader('Content-Type', mime[url.split('.').pop()] + '; charset=utf-8');
        return res.end(fs.readFileSync(new URL('../public' + url, import.meta.url)));
      }
      if (url === '/api/sessions' && req.method === 'GET') {
        const { id, title, project, started } = sample;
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
      const session = id === 'demo' ? sample : read(id);
      if (action === 'restore' && req.method === 'POST' && req.headers['x-replay-token'] === token)
        return reply(restore(session, Number(step)));
      if (req.method !== 'GET' || action === 'restore') return reply({ error: 'Forbidden' }, 403);
      if (action === 'detail') return reply(detail(session.events[Number(step)]));
      const { base, ...data } = session;
      return reply({ ...data, files: base.length });
    } catch (error) {
      reply({ error: error.message }, 400);
    }
  });
  return server.listen(port, '127.0.0.1', () =>
    console.log('Agent Replay → http://127.0.0.1:' + server.address().port),
  );
}
