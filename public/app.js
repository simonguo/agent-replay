import icons from './icons.js';
import { analyze, candidates, commandResult, eventResult, evidenceExcerpt, isCompletedEdit, reviewEvents, sameCommand, testResult } from './model.js';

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
  reviewMode = '',
  reviewRange,
  showAllEvents = false,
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
  if (!response.ok) {
    const error = new Error(data.error);
    error.status = response.status;
    throw error;
  }
  return data;
}
function modal(title, content) {
  pause();
  menu.hidden = true;
  $('#modal-title').textContent = title;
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
button('#allEvents', 'layers', t('Show all events'), () => {
  showAllEvents = !showAllEvents;
  $('#allEvents').setAttribute('aria-pressed', String(showAllEvents));
  feed();
});
$('#allEvents').setAttribute('aria-pressed', 'false');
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
button('#share', 'arrow-up-right', t('Copy link'), async () => {
  const link = new URL(location.href);
  if (reviewMode === 'changes' || session.checkpoints) {
    const route = session.checkpoints ? session.id + checkpointRoute() : link.hash.split('?')[0];
    link.hash = index < 0 ? route : route + '?step=' + (index + 1);
  } else if (reviewMode !== 'overview') link.hash = session.id + '/' + (index + 1);
  try {
    await navigator.clipboard.writeText(link.href);
    toast(hosted ? t('Link copied') : t('Local link copied. It opens on this machine only.'));
  } catch {
    modal(t('Copy link'), '<pre>' + esc(link.href) + '</pre>');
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
            `<button data-session="${item.id}"><span class="grow truncate">${esc(item.title)}<small>${esc(item.project)} · ${item.id === 'demo' ? t('Demo') : new Date(item.started).toLocaleString(lang)}</small></span>${item.id === session?.id ? icon('check') : ''}</button>`,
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
function shownChange(event, i) {
  return isCompletedEdit(event) && (!reviewRange || i > reviewRange[0] && i < reviewRange[1]);
}
function unavailable(message) {
  pause();
  request++;
  session = undefined;
  dialog.close();
  $('main').hidden = true;
  $('#share').hidden = true;
  $('#unavailable').hidden = false;
  $('#unavailable').textContent = message;
}
function expiredReview() {
  unavailable(t('This review link expired. Ask Codex to review the task again for a new link.'));
}
async function load(id, wanted, refresh = false, suffix = '') {
  const serial = ++loadId;
  clearTimeout(refreshTimer);
  if (!refresh) pause();
  let next;
  try {
    next = await api('/' + id + suffix);
  } catch (error) {
    if (serial !== loadId) return;
    if (id.startsWith('history-') && error.status === 404) return expiredReview();
    if (suffix) {
      unavailable(t(error.message));
      const retry = document.createElement('button');
      retry.className = 'button';
      retry.textContent = t('Retry');
      retry.onclick = navigate;
      $('#unavailable').append(' ', retry);
      return;
    }
    if (refresh) {
      refreshTimer = setTimeout(() => load(id, null, true), 4000);
      return;
    }
    throw error;
  }
  if (serial !== loadId) return;
  $('main').hidden = false;
  $('#share').hidden = false;
  $('#unavailable').hidden = true;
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
  $('#badge').hidden = id !== 'demo' && !session.running && !session.history;
  $('#badge').textContent = session.checkpoints ? t('Checkpoints') : id === 'demo' ? t('Demo') : session.history ? t('Session history') : t('Recording');
  $('#restore').hidden = !!session.history;
  $('#insights').hidden = !!session.checkpoints;
  $('#meta').innerHTML = [
    ['folder', session.project],
    ['git-branch', session.branch || (session.history ? session.worktree : '')],
    ['bot', session.agent],
    [
      'calendar-days',
      session.started && new Date(session.started).toLocaleString(lang, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        ...(id === 'demo' ? { timeZone: 'UTC' } : {}),
      }),
    ],
  ]
    .filter(([, text]) => text)
    .map(([name, text]) => `<span>${icon(name, 15)}${esc(text)}</span>`)
    .join('');
  $('#duration').textContent = session.timing === 'turn' ? events.length : time(session.duration);
  scrub.setAttribute('aria-valuemax', timelineEnd());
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
  renderReview();
  draw();
  feed();
  const start =
    Number.isInteger(wanted) && events[wanted] && (reviewMode !== 'changes' || visible.includes(wanted))
      ? wanted
      : session.running
        ? events.length - 1
        : id === 'demo'
          ? events.findIndex((e) => e.name === 'src/lib/checkout.ts')
          : visible[0] ?? 0;
  if ((reviewMode === 'changes' || session.checkpoints) && !visible.length) {
    request++;
    $('#detailHead').textContent = t('Changes');
    $('#content').innerHTML = '<p class="info muted">' + t(session.checkpoints ? 'No differences between these checkpoints' : 'No file changes were saved') + '</p>';
    return;
  }
  if (refresh && !follow) {
    select(previous, position);
    return;
  }
  select(follow ? events.length - 1 : start);
}

function kind(e) {
  return eventResult(e) === 'failed' ? 'error' : e.type;
}
function label(e) {
  if (session.history && e.type === 'edit') {
    if (e.status !== 'completed') return t('Unconfirmed file change');
    return e.change === 'delete' ? t('Deleted file') : e.change === 'add' ? t('Created file') : t('Edited file');
  }
  if (e.type === 'edit')
    return !e.after ? t('Deleted file') : !e.before ? t('Created file') : t('Edited file');
  if (e.type === 'test') {
    if (!e.hasCounts && !e.failed && !e.passed && commandResult(e) === 'failed') return t('Command failed');
    return t({ failed: 'Tests failed', passed: 'Tests passed', unknown: 'Test outcome unavailable' }[testResult(e)]);
  }
  if (e.cmd) return kind(e) === 'error' ? t('Command failed') : t('Ran command');
  if (e.start) return t('Session started');
  if (e.role === 'user') return t('User message');
  return {
    note: t('Agent message'),
    usage: t('Token usage'),
    error: t('Agent error'),
  }[e.type];
}
function reviewLink(route, label, style = 'button') {
  return '<a class="' + style + '" href="#' + session.id + route + '">' + esc(label) + '</a>';
}
function exitLabel(event) {
  return event.exit == null ? t('Unknown exit status') : t('Exit') + ' ' + Number(event.exit);
}
function testSummary(event) {
  if (!event) return t('No test recorded');
  const parts = [];
  if (testResult(event) === 'unknown' && commandResult(event) === 'passed') parts.push(t('Command succeeded'));
  parts.push(label(event), exitLabel(event), '<code>' + esc(event.cmd) + '</code>');
  if (event.hasCounts) parts.push(event.passed + t(' passed'), event.failed + t(' failed'));
  return parts.join(' · ');
}
function lastCommandLink() {
  const index = events.findLastIndex((event) => event.cmd);
  if (index < 0) return '';
  const event = events[index];
  const result = commandResult(event);
  const status = { failed: 'Command failed', passed: 'Command succeeded', unknown: 'Ran command' }[result];
  return reviewLink('/' + (index + 1), t(status) + ' · ' + exitLabel(event));
}
function checkpointRoute() {
  const { from, to } = session.checkpoints;
  return '/checkpoints' + (from && to ? '/' + from + '/' + to : '');
}
function checkpointLabel(entry) {
  const kind = { before: 'Before turn', after: 'After turn', interrupt: 'Interrupted turn', baseline: 'Baseline', save: 'Manual save' };
  return '#' + entry.id + ' · ' + new Date(entry.saved).toLocaleString(lang) + ' · ' + (entry.label || t(kind[entry.kind]));
}
let checkpointHooks;
async function showHookStatus(endpoint, worktree) {
  const status = $('#checkpointStatus');
  const hint = $('#hookHint');
  if (checkpointHooks?.worktree !== worktree) {
    checkpointHooks = { worktree, pending: api(endpoint + 'hooks', 'POST') };
  }
  const { hooks } = await checkpointHooks.pending.catch(() => ({ hooks: 'unknown' }));
  if (hooks === 'ready') {
    status.textContent = t('Automatic checkpoints on');
    return;
  }
  status.textContent = t(hooks === 'review-required' ? 'Automatic saves need approval' : 'Check automatic saves');
  hint.hidden = false;
  hint.textContent = t(hooks === 'review-required'
    ? 'Review Agent Replay in Codex Settings → Hooks to allow automatic saves.'
    : 'Check Agent Replay in Codex Settings → Hooks. You can still save manually.');
  const retry = document.createElement('button');
  retry.textContent = t('Check again');
  retry.onclick = () => {
    checkpointHooks = undefined;
    hint.hidden = true;
    showHookStatus(endpoint, worktree);
  };
  hint.append(' ', retry);
}
function renderCheckpoints() {
  const { enabled, storage, entries, from, to } = session.checkpoints;
  const panel = $('#checkpoints');
  const latest = entries.at(-1);
  const selector = (key, selected, title) => {
    const options = entries.toReversed().map((entry) =>
      '<option value="' + entry.id + '"' + (entry.id === selected ? ' selected' : '') + '>' + esc(checkpointLabel(entry)) + '</option>',
    ).join('');
    return '<div><label>' + title + '<select id="' + key + '">' + options + '</select></label>' +
      '<button data-restore="' + selected + '">' + t('Open independent copy') + ' #' + selected + '</button></div>';
  };
  const pair = entries.length > 1 ? selector('fromCheckpoint', from, t('Compare from')) : '';
  panel.innerHTML = '<div class="row"><strong class="grow" id="checkpointStatus" role="status">' + t(enabled ? 'Checking Codex hooks…' : 'Automatic checkpoints off') + '</strong>' +
    '<button class="button" id="toggleCheckpoints">' + t(enabled ? 'Pause' : 'Enable') + '</button>' +
    '<button class="button dark" id="saveCheckpoint">' + t('Save checkpoint') + '</button></div>' +
    '<p class="muted">' + t('Storage') + ' · ' + esc(storage) + '</p>' +
    '<p id="hookHint" hidden></p>' +
    (latest ? '<p>' + t('Latest checkpoint') + ' ' + esc(checkpointLabel(latest)) + '</p>' +
      '<div class="checkpoint-pair">' + pair + selector('toCheckpoint', to, pair ? t('Compare to') : t('Checkpoint')) + '</div>' :
      '<p>' + t('Save a first version to compare or recover later.') + '</p>');
  panel.onchange = () => {
    location.hash = session.id + '/checkpoints/' + $('#fromCheckpoint').value + '/' + $('#toCheckpoint').value;
  };
  const endpoint = '/' + session.id + '/checkpoints/';
  if (enabled) showHookStatus(endpoint, session.worktree);
  async function update(action, control) {
    control.disabled = true;
    try {
      const current = loadId;
      const { latest } = await api(endpoint + action, 'POST');
      if (current !== loadId) return;
      if (action === 'pause') await navigate();
      else location.hash = session.id + '/checkpoints/' + (to || latest) + '/' + latest;
    } finally {
      control.disabled = false;
    }
  }
  $('#toggleCheckpoints').onclick = (event) => update(enabled ? 'pause' : 'enable', event.currentTarget);
  $('#saveCheckpoint').onclick = (event) => update('save', event.currentTarget);
  for (const control of panel.querySelectorAll('[data-restore]')) {
    control.onclick = () => {
      const entry = entries.find((item) => item.id === Number(control.dataset.restore));
      modal(t('Open independent copy'), '<p>' + esc(checkpointLabel(entry)) + '</p>' +
        '<p>' + entry.files + ' ' + t('files in a new directory') + ' · ' + t('Skipped paths') + ' ' + entry.skipped + '</p>' +
        '<pre>' + esc(session.worktree) + ' → ' + esc(session.checkpoints.restored) + '/checkpoint-' + entry.id + '-…</pre>' +
        '<button class="button dark" id="createCopy">' + t('Restore to new directory') + '</button>');
      $('#createCopy').onclick = async (event) => {
        event.currentTarget.disabled = true;
        const result = await api(endpoint + 'restore/' + entry.id, 'POST');
        modal(t('Snapshot restored'), '<p>' + result.count + ' ' + t('files restored to') + '</p><pre>' + esc(result.dir) + '</pre>' +
          '<div class="row"><a class="button dark" href="' + esc(result.editor) + '">' + t('Open copy in VS Code') + '</a>' +
          '<button class="button" data-copy="' + esc(result.dir) + '">' + t('Copy path') + '</button></div>');
      };
    };
  }
}
function renderReview() {
  const mode = session.history ? reviewMode || 'overview' : '';
  $('main').dataset.review = mode;
  $('#reviewTabs').hidden = !mode || !!session.checkpointOnly;
  $('#reviewSummary').hidden = mode !== 'overview';
  $('#checkpoints').hidden = !session.checkpoints;
  if (!session.checkpoints?.enabled) checkpointHooks = undefined;
  $('.panels').hidden = !!session.checkpoints && session.checkpoints.entries.length < 2;
  if (session.checkpoints) renderCheckpoints();
  $('#allEvents').hidden = mode !== 'process';
  $('#filter').hidden = mode === 'changes' || !!session.checkpoints;
  if (!mode) return;
  const subsection = reviewMode === 'changes' && reviewRange ? t('Between failure and pass') :
    reviewMode === 'process' && session.timing === 'turn' ? t('Playback follows steps. Times show turn starts.') : '';
  $('#reviewTabs').innerHTML = [
    ['', 'overview', 'Overview'], ['/changes', 'changes', 'Changes'], ['/process', 'process', 'Process'],
    ['/checkpoints', 'checkpoints', 'Checkpoints'],
  ].map(([url, key, title]) => '<a href="#' + session.id + url + '"' + (mode === key ? ' aria-current="page"' : '') + '>' + t(title) + '</a>').join('') +
  (subsection ? '<span class="muted review-caption">' + subsection + '</span>' : '');
  if (mode !== 'overview') return;
  const tests = reviewEvents(events);
  const status = t({ completed: 'Task completed', interrupted: 'Task interrupted', failed: 'Task failed', inProgress: 'Task in progress' }[session.status] || 'Task status unavailable');
  const latest = events[tests.lastTest?.index];
  const files = new Set(tests.edits.map((event) => event.name));
  const failure = tests.focus;
  const failed = failure && events[failure.index];
  const passed = failure?.after !== undefined && events[failure.after];
  const edits = [...new Set(tests.afterFailure.map((event) => event.name))];
  const between = tests.canCompare;
  const route = between ? '/changes/' + (failure.index + 1) + '/' + (failure.after + 1) : failed ? '/' + (failure.index + 1) : files.size ? '/changes' : '/process';
  const primary = between ? 'Compare the edits' : failed ? 'View failed test' : files.size ? 'View code changes' : 'View process';
  const failureRows = failed ? '<h2>' + t(passed ? 'Test failed, then passed' : 'Failed test has no successful rerun on record') + '</h2>' +
    '<div class="review-evidence"><div><b>' + label(failed) + '</b><code>' + esc(failed.cmd) + '</code>' +
    (failed.output ? '<pre>' + esc(evidenceExcerpt(failed.output)) + '</pre>' : '') + '</div>' +
    (between ? reviewLink('/' + (failure.index + 1), t('View failed test')) : '') + '</div>' +
    (edits.length ? '<div class="review-evidence"><div><b>' + t(passed ? 'Changes between the two runs' : 'Changes after failure') + '</b><code>' +
    esc(edits.slice(0, 3).join(', ')) + '</code></div>' + (between ? '' : reviewLink('/changes', t('View code changes'))) + '</div>' : '') +
    (passed ? '<div class="review-evidence"><div><b>' + t('Next successful run') + '</b><code>' + esc(passed.cmd) + '</code></div>' +
    reviewLink('/' + (failure.after + 1), t('View output')) + '</div>' : '') : '';
  $('#reviewSummary').innerHTML = '<div class="review-outcome"><div><h2>' + status + '</h2><p>' +
    testSummary(latest) + '</p></div>' + reviewLink(route, t(primary), 'button dark') + '</div>' + failureRows +
    (latest ? '' : lastCommandLink()) +
    '<div class="review-foot muted">' + files.size + ' ' + t('files changed') + ' · ' +
    (session.hasCheckpoints ? reviewLink('/checkpoints', t('Checkpoints'), '') : t('Saved Codex records · no source snapshot')) +
    (session.truncated ? ' · ' + t('Showing part of this conversation') : '') + '</div>';
}
function subtitle(e) {
  if (e.start && session.id !== 'demo') return t('Recording started');
  return e.type === 'usage' ? format(e.input + e.output) + ' tokens' : e.cmd || e.name || e.output;
}
function feed() {
  const q = $('#query').value.toLowerCase();
  visible = [];
  let turn;
  const turns = [...new Set(events.map((event) => event.turn).filter(Boolean))];
  const files = new Set();
  $('#feed').innerHTML =
    events
      .map((e, i) => {
        if (session.history && reviewMode === 'changes') {
          if (!shownChange(e, i) || files.has(e.name)) return '';
          files.add(e.name);
        }
        if (session.history && reviewMode === 'process' && !showAllEvents && !q && !filter && i !== index && e.type === 'command' && commandResult(e) === 'passed') return '';
        if (
          filter &&
          !(filter === 'command' ? e.cmd : filter === 'error' ? kind(e) === 'error' : e.type === filter)
        )
          return '';
        if (q && ![label(e), subtitle(e), e.output].join(' ').toLowerCase().includes(q)) return '';
        visible.push(i);
        const k = kind(e);
        const header = session.history && reviewMode === 'process' && e.turn && e.turn !== turn ? '<div class="turn-label">' + t('Turn') + ' ' + (turns.indexOf(e.turn) + 1) + '</div>' : '';
        turn = e.turn;
        return header + `<button data-go="${i}" class="event ${index === i ? 'active' : ''}" aria-current="${index === i}"><span class="chip" style="--c:var(--${k})">${icon(types[k][0], 18)}</span><span class="grow"><b>${label(e)}</b><small>${esc(subtitle(e).slice(0, 300))}</small></span><time>${time(e.at)}</time></button>`;
      })
      .join('') || `<div class="info muted">${t('No matching events')}</div>`;
  $('#eventsTitle').textContent = session.checkpoints || reviewMode === 'changes' ? t('Changes') : filter ? types[filter][1] : t('Events');
  $('#count').textContent = visible.length;
  updateSteps();
  if (visible.length && index >= 0 && !visible.includes(index) && !playing) select(visible[0]);
}
// Codex only dates whole turns. Use the event order for playback and seeking.
function timelineEnd() {
  return session.timing === 'turn' ? events.length - 1 : session.duration;
}
function eventPosition(i) {
  return session.timing === 'turn' ? i : events[i].at;
}
function eventAt(at) {
  if (session.timing === 'turn') return Math.floor(at);
  return Math.max(0, events.findLastIndex((e) => e.at <= at));
}
function positionLabel(at) {
  return session.timing === 'turn' ? t('Step') + ' ' + (Math.floor(at) + 1) : time(at);
}
function select(i, at = eventPosition(i)) {
  position = at;
  $('#elapsed').textContent = positionLabel(position);
  const ratio = position / (timelineEnd() || 1);
  $('#marker').style.left = ratio * 100 + '%';
  scrub.setAttribute('aria-valuenow', position);
  scrub.setAttribute('aria-valuetext', positionLabel(position));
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
  select(eventAt(at), at);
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
  seek(Math.min(timelineEnd(), position + ((now - last) * Number($('#speed').value)) / 1000));
  last = now;
  if (position >= timelineEnd()) pause();
  else frame = requestAnimationFrame(tick);
}
function pause() {
  playing = false;
  cancelAnimationFrame(frame);
  button('#play', 'play', t('Play'), play);
}
function preparePlayback() {
  if (session.history && !showAllEvents) $('#allEvents').click();
  clearFilters();
}
function play() {
  if (reviewMode && reviewMode !== 'process') return;
  preparePlayback();
  if (position >= timelineEnd()) select(0);
  playing = true;
  last = performance.now();
  button('#play', 'pause', t('Pause'), pause);
  frame = requestAnimationFrame(tick);
}
function draw() {
  if (!session || session.checkpoints) return;
  const c = $('canvas'),
    w = c.clientWidth,
    h = c.clientHeight,
    dpr = devicePixelRatio;
  c.width = w * dpr;
  c.height = h * dpr;
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);
  const style = getComputedStyle(document.documentElement);
  const duration = timelineEnd() || 1;
  const bins = Math.max(1, Math.floor(w / 5));
  const peaks = events.map((e, i) => ({
    x: (eventPosition(i) / duration) * bins,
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
  const gap = session.timing === 'turn' ? Math.ceil(duration / divisions) :
    duration < 10
      ? duration / Math.max(2, Math.floor(w / 100))
      : Math.ceil(duration / divisions / (duration >= 600 ? 60 : 1)) * (duration >= 600 ? 60 : 1);
  const tickLabel = (v) => session.timing === 'turn' ? v + 1 : time(v);
  if (session.timing === 'turn' && events.length === 1) {
    $('#ticks').innerHTML = '<span style="left:0">1</span>';
    return;
  }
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
function cursorPosition(ratio) {
  const at = ratio * timelineEnd();
  return session.timing === 'turn' ? Math.round(at) : at;
}
scrub.onpointerdown = (e) => {
  pause();
  preparePlayback();
  scrub.setPointerCapture(e.pointerId);
  seek(cursorPosition(cursor(e)));
};
scrub.onpointermove = (e) => {
  const ratio = cursor(e);
  $('#hover').style.cssText = 'display:block;left:' + ratio * 100 + '%';
  const at = cursorPosition(ratio);
  const nearest = events[eventAt(at)];
  $('#hover').textContent = positionLabel(at) + (nearest ? ' · ' + label(nearest) : '');
  $('#hover').style.left =
    Math.max(
      0,
      Math.min(
        scrub.clientWidth - $('#hover').offsetWidth,
        ratio * scrub.clientWidth - $('#hover').offsetWidth / 2,
      ),
    ) + 'px';
  if (scrub.hasPointerCapture(e.pointerId)) seek(at);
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
        const match = isDiff && l.match(/^@@ -(\d+).*?\+(\d+)/);
        if (match) {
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
  const successful = (e) => sameCommand(e, events[i]) && eventResult(e) === 'passed';
  const previous = events.findLastIndex((e, n) => n < i && successful(e));
  const next = events.findIndex((e, n) => n > i && successful(e));
  const changes =
    next < 0
      ? ''
      : events
          .slice(i + 1, next)
          .map((e, j) => (isCompletedEdit(e) ? link(i + 1 + j) : ''))
          .join('');
  const baseline = session.history && previous >= 0 ? '<h3>' + t('Previous successful run') + '</h3>' + link(previous) : '';
  let recovery = next < 0 ? '' : `<h3>${t('Next successful run')}</h3>${changes}${link(next)}`;
  if (session.history && next >= 0 && events.slice(i + 1, next).some((e) => isCompletedEdit(e) && e.hasPatch)) {
    recovery += reviewLink('/changes/' + (i + 1) + '/' + (next + 1), t('Compare the edits'));
  }
  if (session.history && next < 0 && events[i].type === 'test') recovery = '<p>' + t('Failed test has no successful rerun on record') + '</p>';
  return (
    `<h3>${t('Possible causes')}</h3><p>${t('Edits since this command last succeeded or recording began. Paths in the output are clues, not proof.')}</p>` +
    (items.map(({ index, match }) => link(index, match ? t('· Path in output') : '')).join('') ||
      `<p>${t('No earlier edits found in this interval.')}</p>`) +
    baseline + recovery
  );
}
async function detail() {
  const i = index,
    e = events[i],
    serial = ++request;
  const isEdit = e.type === 'edit';
  const revisions = isEdit && reviewMode === 'changes'
    ? events.flatMap((event, n) => shownChange(event, n) && event.name === e.name ? [n] : [])
    : [i];
  let added = 0, removed = 0;
  if (isEdit) {
    for (const step of revisions) {
      added += events[step].added;
      removed += events[step].removed;
    }
  }
  const full = $('.detail').classList.contains('full');
  const mode = session.history || view === 'diff';
  $('#detailHead').innerHTML =
    (isEdit
      ? `<div class="row filename" title="${esc(e.name)}">${e.name.endsWith('.ts') ? '<span class="ts">TS</span>' : colored('file-pen-line', 'edit')}<span class="truncate">${esc(e.name)}</span></div><span class="delta"><span class="add">+${added}</span> <span class="del">−${removed}</span></span><div class="grow"></div><div class="toggle"><button data-view="diff" class="${mode ? 'on' : ''}">${t('Diff')}</button><button data-view="code" class="${mode ? '' : 'on'}">${t('Code')}</button></div>`
      : `${colored(types[kind(e)][0], kind(e))}<strong class="grow">${label(e)}</strong><small class="muted">${time(e.at)}</small>`) +
    '<button id="expand" class="icon"></button>';
  button('#expand', full ? 'minimize-2' : 'maximize-2', full ? t('Exit full view') : t('Expand'), () => {
    $('.detail').classList.toggle('full');
    detail();
  });
  const content = $('#content');
  if (session.history && isEdit) $('#detailHead .toggle').hidden = true;
  content.scrollTo(0, 0);
  if (isEdit) {
    content.textContent = '';
    if (session.history) {
      $('.delta').hidden = revisions.some((step) => !events[step].hasPatch);
      if (revisions.length > 1) $('.delta').title = t('Across all recorded edits');
      for (const [revision, step] of revisions.entries()) {
        let data;
        try {
          data = await api('/' + session.id + (session.checkpoints ? checkpointRoute() : '') + '/detail/' + step);
        } catch (error) {
          if (serial !== request) return;
          if (error.status === 404) return expiredReview();
          throw error;
        }
        if (serial !== request) return;
        const editor = revision === 0 && data.editor?.startsWith('vscode://file/') ? '<a class="button" href="' + esc(data.editor) + '">' + t('Open current file in VS Code') + '</a>' : '';
        if (session.checkpoints) {
          $('#detailHead .delta').hidden = false;
          $('#detailHead .add').textContent = '+' + data.added;
          $('#detailHead .del').textContent = '−' + data.removed;
          content.innerHTML = codeHtml(data.patch, true);
          return;
        }
        const source = label(events[step]) + (data.patch ? ' · ' + t('Saved Codex patch') : '') + (revisions.length > 1 ? ' · ' + t('Step') + ' ' + (step + 1) : '');
        content.insertAdjacentHTML('beforeend', '<div class="review-source muted">' + source + editor + '</div>' +
          (data.patch ? codeHtml(data.patch, true) : '<p class="info muted">' + t('No patch was saved') + '</p>'));
      }
      return;
    }
    const data = await api('/' + session.id + '/detail/' + i);
    if (serial !== request) return;
    content.innerHTML =
      (!mode && !e.after ? `<div class="hunk">${t('Deleted · previous contents')}</div>` : '') +
      codeHtml(mode ? data.patch : data.code, mode);
  } else {
    const exit = exitLabel(e);
    const result = e.cmd
      ? `<div class="row">${colored(kind(e) === 'error' ? 'circle-x' : 'terminal', kind(e))} &nbsp; ${exit} ${e.duration != null ? ' · ' + e.duration.toFixed(2) + 's' : ''} ${e.type === 'test' && (e.passed || e.failed) ? ' · ' + e.passed + t(' passed · ') + e.failed + t(' failed') : ''}</div><div class="cmd">$ ${esc(e.cmd)}</div>`
      : '';
    const output = e.output || t(session.history && e.cmd && !e.hasOutput ? 'No output was saved' : 'No output');
    const cwd = session.history && e.cwd ? '<p class="muted">' + esc(e.cwd) + '</p>' : '';
    content.innerHTML = `<div class="info">${result}${cwd}${e.type === 'usage' ? usage(e) : '<pre>' + esc(e.start ? subtitle(e) : output) + '</pre>'}${kind(e) === 'error' ? suspects(i) : ''}</div>`;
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
    if (session && !session.history) history.replaceState(null, '', location.pathname + location.search);
    location.reload();
    return;
  }
  if (menu.contains(b)) menu.hidden = true;
  if (d.session) {
    menu.hidden = true;
    reviewMode = '';
    reviewRange = undefined;
    history.replaceState(null, '', location.pathname + location.search);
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
    if (dialog.open && session.history && reviewMode !== 'process') {
      dialog.close();
      location.hash = session.id + '/' + (Number(d.go) + 1);
      return;
    }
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
  if (!session || dialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    menu.hidden = true;
    if ($('.detail.full')) $('#expand').click();
    else if (!$('#searchRow').hidden) $('#search').click();
    else clearFilters();
    return;
  }
  if (reviewMode === 'overview' || ['INPUT', 'SELECT'].includes(e.target.tagName)) return;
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
  dialog.close();
  const [route, params] = location.hash.slice(1).split('?');
  const [id, step, from, to] = route.split('/');
  $('.detail').classList.remove('full');
  if (!hosted && /^history-[a-f0-9-]{36}$/.test(id)) {
    if (step === 'checkpoints') {
      reviewMode = 'checkpoints';
      reviewRange = undefined;
      const range = Number(from) > 0 && Number(to) > 0 ? '/' + Number(from) + '/' + Number(to) : '';
      const selected = new URLSearchParams(params).get('step');
      await load(id, selected ? Number(selected) - 1 : undefined, false, '/checkpoints' + range);
      return;
    }
    reviewMode = step === 'changes' ? 'changes' : step ? 'process' : 'overview';
    reviewRange = reviewMode === 'changes' && from && to && Number(from) > 0 && Number(to) > Number(from) ? [Number(from) - 1, Number(to) - 1] : undefined;
    const target = reviewMode === 'changes' ? new URLSearchParams(params).get('step') : step;
    const wanted = /^\d+$/.test(target || '') ? Number(target) - 1 : undefined;
    if (reviewMode === 'process' && Number.isInteger(wanted)) showAllEvents = true;
    $('#allEvents').setAttribute('aria-pressed', String(showAllEvents));
    await load(id, wanted);
    return;
  }
  reviewMode = '';
  reviewRange = undefined;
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
