import icons from './icons.js';
import { analyze, candidates } from './model.js';

const $ = (s) => document.querySelector(s);
import { languages, translate, detect } from './locales.js';
const hosted = document.documentElement.hasAttribute('data-demo');
const lang = detect(localStorage.getItem('ar.lang') || localStorage.lang || navigator.language);
const t = (key) => translate(lang, key);
document.documentElement.lang = lang;
const sample = hosted ? await fetch('./sample.json').then((r) => r.json()) : null;
const github = 'https://github.com/simonguo/agent-replay';
const prefs = hosted ? 'ar.demo.' : 'ar.local.';
const toast = (msg) => {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 2200);
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const icon = (name, size = 17) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const colored = (name, color) => `<span style="color:var(--${color})">${icon(name)}</span>`;
const format = (n) => n.toLocaleString(lang);
const time = (n) =>
  session?.duration < 10
    ? n.toFixed(2) + 's'
    : [Math.floor(n / 60), Math.floor(n % 60)].map((x) => String(x).padStart(2, '0')).join(':');
const types = {
  edit: ['file-pen-line', t('File edits')],
  command: ['terminal', t('Commands')],
  test: ['circle-check-big', t('Tests')],
  error: ['circle-x', t('Errors')],
  note: ['message-square-text', t('Messages')],
  usage: ['coins', t('Tokens')],
};
let session,
  events,
  stats,
  token,
  index = -1,
  position = 0,
  playing = false,
  last = 0,
  filter = '',
  view = 'diff',
  frame,
  request = 0;
const dialog = $('dialog'),
  menu = $('#menu'),
  scrub = $('#scrub');
function button(selector, name, label, fn, show = false) {
  const b = $(selector);
  b.innerHTML = icon(name, show ? 16 : 18) + (show ? label : '');
  b.title = label;
  b.setAttribute('aria-label', label);
  b.onclick = fn;
}
async function api(url, method = 'GET') {
  if (hosted) {
    if (!url) return { items: [sample.session] };
    if (url === '/demo') return sample.session;
    if (url.startsWith('/demo/detail/')) return sample.details[url.split('/').pop()];
    throw Error('Unavailable in demo');
  }
  const response = await fetch('/api/sessions' + url, {
    method,
    headers: method === 'POST' ? { 'X-Replay-Token': token } : {},
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}
function modal(title, content) {
  pause();
  menu.hidden = true;
  $('h2').textContent = title;
  $('#dialogContent').innerHTML = content;
  dialog.showModal();
  dialog.scrollTop = 0;
}
function failure(error) {
  modal(t('Could not complete action'), esc(error.message));
}
window.addEventListener('unhandledrejection', (e) => failure(e.reason));
function popup(anchor, html) {
  menu.innerHTML = html;
  menu.hidden = false;
  const rect = anchor.getBoundingClientRect();
  menu.style.left = Math.max(6, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top =
    (rect.bottom + menu.offsetHeight + 8 > innerHeight
      ? Math.max(8, rect.top - menu.offsetHeight - 6)
      : rect.bottom + 6) + 'px';
}
document.addEventListener('pointerdown', (e) => {
  if (!menu.contains(e.target)) menu.hidden = true;
});
window.addEventListener('resize', () => (menu.hidden = true));
button('#close', 'x', t('Close'), () => dialog.close());
button('#language', 'languages', t('Language'), () => {
  popup(
    $('#language'),
    Object.entries(languages)
      .map(
        ([code, name]) =>
          `<button lang="${code}" data-lang="${code}"><span class="grow">${name}</span>${lang === code ? icon('check') : ''}</button>`,
      )
      .join(''),
  );
});
function setTheme(dark) {
  document.documentElement.classList.toggle('night', dark);
  button('#theme', dark ? 'sun' : 'moon', dark ? t('Light mode') : t('Dark mode'), () => {
    localStorage.setItem('ar.theme', dark ? 'light' : 'dark');
    setTheme(!dark);
    draw();
  });
}
setTheme(
  localStorage.getItem('ar.theme')
    ? localStorage.getItem('ar.theme') === 'dark'
    : matchMedia('(prefers-color-scheme: dark)').matches,
);
button('#share', 'arrow-up-right', t('Copy link to step'), async () => {
  const link = new URL(location.href);
  link.hash = session.id + '/' + (index + 1);
  try {
    await navigator.clipboard.writeText(link.href);
    toast(hosted ? t('Link copied') : t('Local link copied. It opens on this machine only.'));
  } catch {
    modal(t('Copy link to step'), '<pre>' + esc(link.href) + '</pre>');
  }
});
$('#github').hidden = !hosted;
button('#keys', 'keyboard', t('Keyboard shortcuts'), () =>
  modal(
    t('Keyboard shortcuts'),
    [
      ['Space', t('Play or pause')],
      ['← / →', t('Previous / next event')],
      ['/', t('Search events')],
      ['Esc', t('Close dialog or full view')],
    ]
      .map(([key, label]) => `<div class="item"><span>${label}</span><kbd>${key}</kbd></div>`)
      .join(''),
  ),
);
button(
  '#sessions',
  'layers',
  hosted ? t('Highlights') : t('Sessions'),
  async () => {
    if (hosted) {
      popup($('#sessions'), [5, 11, 12, 22].map((i) => link(i)).join(''));
      return;
    }
    const { items } = await api('');
    popup(
      $('#sessions'),
      items
        .map(
          (item) =>
            `<button data-session="${item.id}"><span class="grow truncate">${esc(item.title)}<small>${esc(item.project)} · ${item.id === 'demo' ? t('Demo') : new Date(item.started).toLocaleString(lang)}</small></span>${item.id === session.id ? icon('check') : ''}</button>`,
        )
        .join(''),
    );
  },
  true,
);
$('#sessions').innerHTML += icon('chevron-down', 14);
button(
  '#new',
  'plus',
  hosted ? t('Try locally') : t('New recording'),
  () => {
    if (hosted) {
      const install = 'git clone ' + github + '.git && cd agent-replay && npm start';
      modal(
        t('Try locally'),
        `<p>${t('This demo only contains sample data. Install Node.js 22+ and Git, then run the following command.')}</p><pre>${install}</pre><button class="button" data-copy="${install}">${icon('copy')} ${t('Copy command')}</button><h3>${t('Record a project')}</h3><p>${t('Open the local viewer at 127.0.0.1:4317 and select New recording.')}</p>`,
      );
      return;
    }
    const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
    const prefix =
      (initial.storage ? 'AGENT_REPLAY_HOME=' + quote(initial.storage) + ' ' : '') +
      'node ' +
      quote(initial.cli);
    const commands = [
      'agent-replay record -- codex exec --json "Fix the failing tests"',
      'agent-replay record -- claude -p "Fix the failing tests" --output-format stream-json --verbose',
      'agent-replay record -- npm test',
    ].map((cmd) => cmd.replace('agent-replay', () => prefix));
    modal(
      t('New recording'),
      `<p>${t('Run one of these commands in your Git project on this machine. Replace the example task with your own.')}</p>` +
        commands
          .map(
            (cmd, i) =>
              `<h3>${['Codex', 'Claude Code', 'Shell'][i]}</h3><pre>${esc(cmd)}</pre><button class="button" data-copy="${esc(cmd)}">${icon('copy', 14)} ${t('Copy command')}</button>`,
          )
          .join('') +
        `<h3>${t('When it finishes')}</h3><p>${t('Open Sessions to load the recording. Source files and command output are stored locally. Review sensitive data before sharing.')}</p>`,
    );
  },
  true,
);
button('#prev', 'skip-back', t('Previous event'), () => step(-1));
button('#next', 'skip-forward', t('Next event'), () => step(1));
button('#search', 'search', t('Search events'), () => {
  $('#searchRow').hidden = !$('#searchRow').hidden;
  $('#query').value = '';
  feed();
  if (!$('#searchRow').hidden) $('#query').focus();
});
$('#query').placeholder = t('Search files, commands, output…');
$('#query').oninput = () => {
  pause();
  feed();
};
button('#filter', 'list-filter', t('Filter events'), () => {
  popup(
    $('#filter'),
    ['', ...Object.keys(types)]
      .map(
        (k) =>
          `<button data-filter="${k}"><span class="grow">${types[k]?.[1] || t('All events')}</span>${k === filter ? icon('check') : ''}</button>`,
      )
      .join(''),
  );
});
$('#speed').innerHTML = [0.5, 1, 1.5, 2, 5, 10, 30, 60]
  .map((n) => `<option value="${n}" ${n === 1 ? 'selected' : ''}>${n}×</option>`)
  .join('');
$('#speed').value = localStorage.getItem(prefs + 'speed') || '1';
$('#speed').onchange = () => localStorage.setItem(prefs + 'speed', $('#speed').value);
$('#speed').setAttribute('aria-label', t('Playback speed'));
$('.speed').insertAdjacentHTML('beforeend', icon('chevron-down', 13));
$('#legend').innerHTML = ['edit', 'command', 'test', 'error']
  .map((k) => `<span><i style="background:var(--${k})"></i>${types[k][1]}</span>`)
  .join('');
scrub.setAttribute('aria-label', t('Session timeline'));

let loadId = 0,
  refreshTimer,
  visible = [];
async function load(id, wanted, refresh = false) {
  const serial = ++loadId;
  clearTimeout(refreshTimer);
  if (!refresh) pause();
  let next;
  try {
    next = await api('/' + id);
  } catch (error) {
    if (refresh && serial === loadId) {
      refreshTimer = setTimeout(() => load(id, null, true), 4000);
      return;
    }
    throw error;
  }
  if (serial !== loadId) return;
  if (next.running) refreshTimer = setTimeout(() => load(id, null, true), 2000);
  if (refresh && next.running && next.events.length === events.length) return;
  const follow = refresh && index === events.length - 1 && !dialog.open && !filter && !$('#query').value;
  const previous = index;
  session = next;
  localStorage.setItem(prefs + 'session', id);
  events = session.events;
  stats = analyze(events);
  if (!refresh) {
    index = -1;
    filter = '';
    $('#filter').classList.remove('active');
    $('#query').value = '';
  }
  $('#title').textContent = id === 'demo' ? t('Fix checkout rounding errors') : session.title;
  $('#badge').hidden = id !== 'demo' && !session.running;
  $('#badge').textContent = id === 'demo' ? t('Demo') : t('Recording');
  $('#meta').innerHTML = [
    ['folder', session.project],
    ['git-branch', session.branch],
    ['bot', session.agent],
    [
      'calendar-days',
      new Date(session.started).toLocaleString(lang, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        ...(id === 'demo' ? { timeZone: 'UTC' } : {}),
      }),
    ],
  ]
    .map(([name, text]) => `<span>${icon(name, 15)}${esc(text)}</span>`)
    .join('');
  $('#duration').textContent = time(session.duration);
  scrub.setAttribute('aria-valuemax', session.duration);
  const metrics = [
    ['files', 'files', 'edit', stats.files.size, t('files changed')],
    ['commands', 'terminal', 'command', stats.commands.length, t('commands')],
    ['errors', 'circle-x', 'error', stats.errors.length, t('errors')],
    [
      'tests',
      'circle-check-big',
      'test',
      stats.passed ?? stats.tests.length,
      stats.passed == null ? t('test runs') : t('tests passed'),
    ],
    ['repeats', 'repeat-2', 'orange', stats.repeats.length, t('repeats')],
    [
      'tokens',
      'coins',
      'ink',
      stats.usage ? format(stats.usage.input + stats.usage.output) : '—',
      'tokens',
    ],
  ];
  $('#stats').innerHTML = metrics
    .map(
      ([k, name, c, value, label]) =>
        `<button data-stat="${k}">${colored(name, c)}<span><b>${value}</b> ${label}</span></button>`,
    )
    .join('<span class="divider"></span>');
  draw();
  feed();
  const start =
    Number.isInteger(wanted) && events[wanted]
      ? wanted
      : session.running
        ? events.length - 1
        : id === 'demo'
          ? events.findIndex((e) => e.name === 'src/lib/checkout.ts')
          : 0;
  if (refresh && !follow) {
    select(previous, position);
    return;
  }
  select(follow ? events.length - 1 : start);
}

function kind(e) {
  return e.exit ? 'error' : e.type;
}
function label(e) {
  if (e.type === 'edit')
    return !e.after ? t('Deleted file') : !e.before ? t('Created file') : t('Edited file');
  if (e.type === 'test') return e.exit ? t('Tests failed') : t('Tests passed');
  if (e.cmd) return e.exit ? t('Command failed') : t('Ran command');
  if (e.start) return t('Session started');
  return {
    note: t('Agent message'),
    usage: t('Token usage'),
    error: t('Agent error'),
  }[e.type];
}
function subtitle(e) {
  if (e.start && session.id !== 'demo') return t('Recording started');
  return e.type === 'usage' ? format(e.input + e.output) + ' tokens' : e.cmd || e.name || e.output;
}
function feed() {
  const q = $('#query').value.toLowerCase();
  visible = [];
  $('#feed').innerHTML =
    events
      .map((e, i) => {
        if (
          filter &&
          !(filter === 'command' ? e.cmd : filter === 'error' ? kind(e) === 'error' : e.type === filter)
        )
          return '';
        if (q && ![label(e), subtitle(e), e.output].join(' ').toLowerCase().includes(q)) return '';
        visible.push(i);
        const k = kind(e);
        return `<button data-go="${i}" class="event ${index === i ? 'active' : ''}" aria-current="${index === i}"><span class="chip" style="--c:var(--${k})">${icon(types[k][0], 18)}</span><span class="grow"><b>${label(e)}</b><small>${esc(subtitle(e).slice(0, 300))}</small></span><time>${time(e.at)}</time></button>`;
      })
      .join('') || `<div class="info muted">${t('No matching events')}</div>`;
  $('#eventsTitle').textContent = filter ? types[filter][1] : t('Events');
  $('#count').textContent = visible.length;
  updateSteps();
  if (visible.length && index >= 0 && !visible.includes(index) && !playing) select(visible[0]);
}
function select(i, at = events[i]?.at) {
  position = at;
  $('#elapsed').textContent = time(position);
  const ratio = position / (session.duration || 1);
  $('#marker').style.left = ratio * 100 + '%';
  scrub.setAttribute('aria-valuenow', position);
  scrub.setAttribute('aria-valuetext', time(position));
  if (index === i) return;
  const old = $('.event.active');
  old?.classList.remove('active');
  old?.setAttribute('aria-current', 'false');
  index = i;
  updateSteps();
  const next = $('#feed [data-go="' + i + '"]');
  next?.classList.add('active');
  next?.setAttribute('aria-current', 'true');
  if (old === document.activeElement) next?.focus({ preventScroll: true });
  sessionStorage.setItem(prefs + session.id, String(i));
  const active = $('.event.active');
  if (active) {
    const el = $('#feed');
    el.scrollTop +=
      active.getBoundingClientRect().top -
      el.getBoundingClientRect().top -
      Math.max(0, Math.floor((el.clientHeight / active.offsetHeight - 1) / 2)) * active.offsetHeight;
  }
  detail();
}
function seek(at) {
  select(
    Math.max(
      0,
      events.findLastIndex((e) => e.at <= at),
    ),
    at,
  );
}
function updateSteps() {
  $('#prev').disabled = !visible.length || index <= visible[0];
  $('#next').disabled = !visible.length || index >= visible.at(-1);
}
function step(n) {
  pause();
  const target = n < 0 ? visible.findLast((i) => i < index) : visible.find((i) => i > index);
  if (target != null) select(target);
}
function clearFilters() {
  if (!filter && !$('#query').value) return;
  filter = '';
  $('#query').value = '';
  $('#filter').classList.remove('active');
  feed();
}
function tick(now) {
  if (!playing) return;
  seek(Math.min(session.duration, position + ((now - last) * Number($('#speed').value)) / 1000));
  last = now;
  if (position >= session.duration) pause();
  else frame = requestAnimationFrame(tick);
}
function pause() {
  playing = false;
  cancelAnimationFrame(frame);
  button('#play', 'play', t('Play'), play);
}
function play() {
  clearFilters();
  if (position >= session.duration) select(0);
  playing = true;
  last = performance.now();
  button('#play', 'pause', t('Pause'), pause);
  frame = requestAnimationFrame(tick);
}
function draw() {
  if (!session) return;
  const c = $('canvas'),
    w = c.clientWidth,
    h = c.clientHeight,
    dpr = devicePixelRatio;
  c.width = w * dpr;
  c.height = h * dpr;
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);
  const style = getComputedStyle(document.documentElement);
  const duration = session.duration || 1;
  const bins = Math.max(1, Math.floor(w / 5));
  const peaks = events.map((e) => ({
    x: (e.at / duration) * bins,
    c: style.getPropertyValue('--' + kind(e)),
    size: e.type === 'note' || e.type === 'usage' ? 0.4 : e.exit ? 1 : e.type === 'edit' ? 0.94 : 0.8,
  }));
  let j = 0;
  for (let i = 0; i < bins; i++) {
    while (j + 1 < peaks.length && peaks[j + 1].x <= i) j++;
    const a = peaks[j],
      b = peaks[j + 1];
    const p = b && b.x - i < i - a.x ? b : a;
    const distance = Math.abs(p.x - i);
    const amp = Math.exp(-distance / Math.min(7, bins / 32));
    const value =
      4 + (h - 4) * p.size * amp * (0.47 + 0.53 * Math.abs(Math.sin(i * 126.15) * Math.cos(i * 0.57)));
    ctx.fillStyle = distance > 11 ? '#d6dbe4' : p.c;
    ctx.globalAlpha = 0.67 + 0.33 * amp;
    ctx.beginPath();
    ctx.roundRect((i * w) / bins, (h - value) / 2, 3.2, value, 2);
    ctx.fill();
  }
  const divisions = Math.min(Math.max(2, Math.floor(w / 95)), Math.max(2, Math.ceil(duration)));
  const gap =
    duration < 10
      ? duration / Math.max(2, Math.floor(w / 100))
      : Math.ceil(duration / divisions / (duration >= 600 ? 60 : 1)) * (duration >= 600 ? 60 : 1);
  const tickLabel = (v) => time(v);
  let labels = '';
  for (let n = 0; n < duration - gap * 0.52; n += gap)
    labels += `<span style="left:${(n / duration) * 100}%">${tickLabel(n)}</span>`;
  $('#ticks').innerHTML =
    labels +
    Array.from(
      { length: Math.ceil((duration / gap) * 5) },
      (_, i) => `<i style="left:${((i * gap) / duration) * 20}%"></i>`,
    ).join('') +
    `<span style="left:100%">${tickLabel(duration)}</span>`;
}
new ResizeObserver(draw).observe($('canvas'));
function cursor(e) {
  const rect = scrub.getBoundingClientRect();
  return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
}
scrub.onpointerdown = (e) => {
  pause();
  clearFilters();
  scrub.setPointerCapture(e.pointerId);
  seek(cursor(e) * session.duration);
};
scrub.onpointermove = (e) => {
  const ratio = cursor(e);
  $('#hover').style.cssText = 'display:block;left:' + ratio * 100 + '%';
  const at = ratio * session.duration;
  const nearest = events.findLast((e) => e.at <= at);
  $('#hover').textContent = time(at) + (nearest ? ' · ' + label(nearest) : '');
  $('#hover').style.left =
    Math.max(
      0,
      Math.min(
        scrub.clientWidth - $('#hover').offsetWidth,
        ratio * scrub.clientWidth - $('#hover').offsetWidth / 2,
      ),
    ) + 'px';
  if (scrub.hasPointerCapture(e.pointerId)) seek(ratio * session.duration);
};
scrub.onpointerleave = () => ($('#hover').style.display = 'none');

function highlight(text) {
  const pattern =
    /(\/\/.*|#[^!].*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:export|function|return|const|let|class|import|if|else|from|type|def|async|await|new|var|number|string|boolean|true|false|void|interface|throw|for|while)\b|\b\d+(?:\.\d+)?\b|[a-zA-Z_$][\w$]*(?=\())/g;
  return text
    .split(pattern)
    .map((part, i) => {
      if (i % 2 === 0) return esc(part);
      const cls = /^(\/\/|#)/.test(part)
        ? 'comment'
        : /^['"]/.test(part)
          ? 'str'
          : /^\d/.test(part)
            ? 'num'
            : /^[\w$]+$/.test(part) && text.includes(part + '(')
              ? 'fn'
              : 'kw';
      return `<span class="${cls}">${esc(part)}</span>`;
    })
    .join('');
}
function codeHtml(text, isDiff) {
  let old = 1,
    num = 1;
  const lines = text.replace(/\n$/, '').split('\n');
  if (lines.length > 6000 || text.length > 300000) return '<pre>' + esc(text) + '</pre>';
  return (
    '<div class="code">' +
    lines
      .map((l) => {
        if (isDiff && l.startsWith('@@')) {
          const match = l.match(/@@ -(\d+).*?\+(\d+)/);
          old = Number(match[1]);
          num = Number(match[2]);
          return `<div class="hunk">${esc(l)}</div>`;
        }
        const sign = isDiff ? l[0] : ' ';
        if (!['+', '-', ' '].includes(sign)) return `<div class="hunk">${esc(l)}</div>`;
        const plus = sign === '+',
          minus = sign === '-';
        return `<div class="line ${plus ? 'plus' : minus ? 'minus' : ''}">${isDiff ? '<em>' + (plus ? '' : old++) + '</em>' : ''}<em>${minus ? '' : num++}</em><i>${sign}</i><span>${highlight(isDiff ? l.slice(1) : l)}</span></div>`;
      })
      .join('') +
    '</div>'
  );
}
function link(i, desc = '') {
  const e = events[i];
  return `<button class="item" data-go="${i}"><span class="truncate">${esc(subtitle(e))}<small>${label(e)} ${esc(desc)}</small></span><time>${time(e.at)}</time>${icon('chevron-right', 14)}</button>`;
}
function suspects(i) {
  const items = candidates(events, i);
  const next = events.findIndex((e, n) => n > i && e.cmd && e.cmd === events[i].cmd && !e.exit);
  const changes =
    next < 0
      ? ''
      : events
          .slice(i + 1, next)
          .map((e, j) => (e.type === 'edit' ? link(i + 1 + j) : ''))
          .join('');
  const recovery = next < 0 ? '' : `<h3>${t('Next successful run')}</h3>${changes}${link(next)}`;
  return (
    `<h3>${t('Possible causes')}</h3><p>${t('Edits since this command last succeeded or recording began. Paths in the output are clues, not proof.')}</p>` +
    (items.map(({ index, match }) => link(index, match ? t('· Path in output') : '')).join('') ||
      `<p>${t('No earlier edits found in this interval.')}</p>`) +
    recovery
  );
}
async function detail() {
  const i = index,
    e = events[i],
    serial = ++request;
  const isEdit = e.type === 'edit';
  const full = $('.detail').classList.contains('full');
  const mode = view === 'diff';
  $('#detailHead').innerHTML =
    (isEdit
      ? `<div class="row filename" title="${esc(e.name)}">${e.name.endsWith('.ts') ? '<span class="ts">TS</span>' : colored('file-pen-line', 'edit')}<span class="truncate">${esc(e.name)}</span></div><span class="delta"><span class="add">+${e.added}</span> <span class="del">−${e.removed}</span></span><div class="grow"></div><div class="toggle"><button data-view="diff" class="${mode ? 'on' : ''}">${t('Diff')}</button><button data-view="code" class="${mode ? '' : 'on'}">${t('Code')}</button></div>`
      : `${colored(types[kind(e)][0], kind(e))}<strong class="grow">${label(e)}</strong><small class="muted">${time(e.at)}</small>`) +
    '<button id="expand" class="icon"></button>';
  button('#expand', full ? 'minimize-2' : 'maximize-2', full ? t('Exit full view') : t('Expand'), () => {
    $('.detail').classList.toggle('full');
    detail();
  });
  const content = $('#content');
  content.scrollTo(0, 0);
  if (isEdit) {
    content.textContent = '';
    const data = await api('/' + session.id + '/detail/' + i);
    if (serial !== request) return;
    content.innerHTML =
      (!mode && !e.after ? `<div class="hunk">${t('Deleted · previous contents')}</div>` : '') +
      codeHtml(mode ? data.patch : data.code, mode);
  } else {
    const result = e.cmd
      ? `<div class="row">${colored(e.exit ? 'circle-x' : 'circle-check-big', e.exit ? 'error' : 'test')} &nbsp; ${t('Exit')} ${Number(e.exit)} ${e.duration != null ? ' · ' + e.duration.toFixed(2) + 's' : ''} ${e.type === 'test' && (e.passed || e.failed) ? ' · ' + e.passed + t(' passed · ') + e.failed + t(' failed') : ''}</div><div class="cmd">$ ${esc(e.cmd)}</div>`
      : '';
    content.innerHTML = `<div class="info">${result}${e.type === 'usage' ? usage(e) : '<pre>' + esc(e.start ? subtitle(e) : e.output || t('No output')) + '</pre>'}${kind(e) === 'error' ? suspects(i) : ''}</div>`;
  }
}
function usage(e) {
  return e
    ? `<p>${t('Cumulative usage reported by the agent')}</p><pre>${t('Input')}    ${format(e.input)}\n${t('Output')}   ${format(e.output)}\n${t('Total')}    ${format(e.input + e.output)}</pre>`
    : `<p>${t('This command did not report token usage.')}</p>`;
}
const names = {
  files: t('Files changed'),
  commands: t('Commands'),
  errors: t('Errors'),
  tests: t('Test runs'),
  repeats: t('Repeated commands'),
  tokens: t('Token usage'),
};
function stat(key) {
  const indices = key === 'files' ? [...stats.files.values()].flat().sort((a, b) => a - b) : stats[key];
  let summary = '';
  if (key === 'tokens') summary = usage(stats.usage);
  if (key === 'files')
    summary = `<p>+${stats.added} −${stats.removed} · ${t('Across all recorded edits')}</p>`;
  if (key === 'repeats')
    summary = `<p>${t('Exact command repeats after the first run. Some may be necessary checks.')}</p>`;
  if (key === 'tests')
    summary = `<p>${t('The timeline summary uses the latest run. Counts come from test runner output.')}</p>`;
  modal(
    names[key],
    summary +
      indices
        .map((i) => {
          const e = events[i];
          let desc =
            key === 'repeats' && stats.unchanged.includes(i) ? t(' · No intervening edits') : '';
          if (e.type === 'test' && (e.passed || e.failed))
            desc += ' · ' + e.passed + t(' passed') + ' · ' + e.failed + t(' failed');
          if (e.duration != null) desc += ' · ' + e.duration.toFixed(1) + 's';
          return link(i, desc);
        })
        .join('') +
      (!indices.length && !summary ? `<p>${t('No events')}</p>` : ''),
  );
}
button(
  '#insights',
  'chart-no-axes-combined',
  t('Insights'),
  () => {
    const repeated = stats.repeats.map((i) => events[i]);
    const duration = repeated.reduce((n, e) => n + (e.duration || 0), 0);
    const lastError = stats.errors.at(-1);
    modal(
      t('Session insights'),
      `<h3>${names.repeats}</h3><p>${repeated.length} ${t('repeated runs')}${duration ? ' · ' + duration.toFixed(1) + t('s measured') : ''}. ${stats.unchanged.length + t(' repeats had no intervening file edits.')}</p><button class="item" data-stat="repeats"><span>${t('Review repeats')}</span>${icon('arrow-right')}</button>` +
        (lastError != null
          ? `<h3>${t('Most recent failure')}</h3>${link(lastError)}${suspects(lastError)}`
          : `<p>${t('No failures recorded.')}</p>`) +
        `<h3>${names.tokens}</h3>${usage(stats.usage)}`,
    );
  },
  true,
);
button(
  '#restore',
  'history',
  hosted ? t('Download snapshot') : t('Restore snapshot'),
  () => {
    const step = index,
      id = session.id;
    if (hosted) {
      modal(
        t('Download snapshot'),
        `<p>${t('Step')} ${step + 1} · ${time(events[step].at)}</p><pre>${esc(subtitle(events[step]))}</pre><a class="button dark" download href="./step-${step + 1}.zip">${t('Download demo files (.zip)')}</a>`,
      );
      return;
    }
    let end = step;
    while (events[step].batch && events[end + 1]?.batch === events[step].batch) end++;
    const count = events
      .slice(0, end + 1)
      .reduce(
        (n, e) => (e.type === 'edit' ? n + Number(!e.before) - Number(!e.after) : n),
        session.files,
      );
    modal(
      t('Restore snapshot'),
      `<p>${esc($('#title').textContent)} · ${time(events[step].at)} · ${t('Step')} ${step + 1}</p><p>${session.skipped ? t('Excluded paths (peak)') + ' · ' + Number(session.skipped) : ''}</p><h3>${count} ${t('files in a new directory')}</h3><p>${t('Your working tree stays unchanged. Ignored untracked files, excluded paths, symlinks and files over 2 MiB are omitted.')}</p><pre>${esc(label(events[step]))} · ${esc(subtitle(events[step]))}</pre><button id="confirm" class="button dark">${icon('history')}${t('Restore to new directory')}</button>`,
    );
    $('#confirm').onclick = async () => {
      $('#confirm').disabled = true;
      const result = await api('/' + id + '/restore/' + step, 'POST');
      modal(
        t('Snapshot restored'),
        `<p>${result.count} ${t('files restored to')}</p><pre>${esc(result.dir)}</pre><button class="button" data-copy="${esc(result.dir)}">${icon('copy')}${t('Copy path')}</button>`,
      );
    };
  },
  true,
);
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.lang) {
    localStorage.setItem('ar.lang', d.lang);
    history.replaceState(null, '', location.pathname + location.search);
    location.reload();
    return;
  }
  if (menu.contains(b)) menu.hidden = true;
  if (d.session) {
    menu.hidden = true;
    await load(d.session);
  }
  if (d.filter != null) {
    menu.hidden = true;
    pause();
    filter = d.filter;
    $('#filter').classList.toggle('active', !!filter);
    feed();
  }
  if (d.go != null) {
    pause();
    if (!$('#feed [data-go="' + d.go + '"]')) clearFilters();
    if (dialog.open) {
      dialog.close();
      filter = '';
      $('#query').value = '';
      $('#filter').classList.remove('active');
      feed();
      $('.detail').classList.remove('full');
    }
    select(+d.go);
  }
  if (d.stat) stat(d.stat);
  if (d.view) {
    view = d.view;
    detail();
  }
  if (d.copy) {
    try {
      await navigator.clipboard.writeText(d.copy);
    } catch {
      modal(t('Copy command'), '<pre>' + esc(d.copy) + '</pre>');
      return;
    }
    b.innerHTML = icon('check') + t('Copied');
  }
});
document.addEventListener('keydown', (e) => {
  if (dialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    menu.hidden = true;
    if ($('.detail.full')) $('#expand').click();
    else if (!$('#searchRow').hidden) $('#search').click();
    else clearFilters();
    return;
  }
  if (['INPUT', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === ' ' && (!e.target.matches('button') || e.target.matches('.event,#prev,#next'))) {
    e.preventDefault();
    playing ? pause() : play();
  }
  if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    pause();
    if (visible.length) select(e.key === 'Home' ? visible[0] : visible.at(-1));
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    step(e.key === 'ArrowLeft' ? -1 : 1);
  }
  if (e.key === '/') {
    e.preventDefault();
    if ($('#searchRow').hidden) $('#search').click();
    else $('#query').focus();
  }
});
const initial = await api('');
token = initial.token;
async function navigate() {
  const [id, step] = location.hash.slice(1).split('/');
  const valid = initial.items.some((item) => item.id === id);
  const selected = valid
    ? id
    : initial.items.find((item) => item.id === localStorage.getItem(prefs + 'session'))?.id ||
      initial.items[0].id;
  const remembered = sessionStorage.getItem(prefs + selected);
  await load(selected, valid ? Number(step) - 1 : remembered === null ? undefined : Number(remembered));
  if (valid) history.replaceState(null, '', location.pathname + location.search);
}
window.addEventListener('hashchange', navigate);
await navigate();
