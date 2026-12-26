import icons from './icons.js';
import { analyze, candidates } from './model.js';

const $ = (s) => document.querySelector(s);
const zh = localStorage.lang ? localStorage.lang === 'zh' : navigator.language.startsWith('zh');
const t = (en, cn) => (zh ? cn : en);
document.documentElement.lang = zh ? 'zh-CN' : 'en';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const icon = (name, size = 17) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const colored = (name, color) => `<span style="color:var(--${color})">${icon(name)}</span>`;
const format = (n) => n.toLocaleString('en-US');
const time = (n) =>
  session?.duration < 10
    ? n.toFixed(2) + 's'
    : [Math.floor(n / 60), Math.floor(n % 60)].map((x) => String(x).padStart(2, '0')).join(':');
const types = {
  edit: ['file-pen-line', t('File edits', '文件修改')],
  command: ['terminal', t('Commands', '命令')],
  test: ['circle-check-big', t('Tests', '测试')],
  error: ['circle-x', t('Errors', '错误')],
  note: ['message-square-text', t('Messages', '消息')],
  usage: ['coins', t('Tokens', '用量')],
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
}
function failure(error) {
  modal(t('Could not complete action', '操作失败'), esc(error.message));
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
button('#close', 'x', t('Close', '关闭'), () => dialog.close());
button('#language', 'languages', t('简体中文', 'English'), () => {
  localStorage.lang = zh ? 'en' : 'zh';
  location.reload();
});
button('#keys', 'keyboard', t('Keyboard shortcuts', '快捷键'), () =>
  modal(
    t('Keyboard shortcuts', '快捷键'),
    [
      ['Space', t('Play or pause', '播放或暂停')],
      ['← / →', t('Previous / next event', '上一条 / 下一条')],
      ['/', t('Search events', '搜索事件')],
      ['Esc', t('Close dialog or full view', '退出弹窗或全屏')],
    ]
      .map(([key, label]) => `<div class="item"><span>${label}</span><kbd>${key}</kbd></div>`)
      .join(''),
  ),
);
button(
  '#sessions',
  'layers',
  t('Sessions', '录制记录'),
  async () => {
    const { items } = await api('');
    popup(
      $('#sessions'),
      items
        .map(
          (item) =>
            `<button data-session="${item.id}"><span class="grow truncate">${esc(item.title)}<small>${esc(item.project)} · ${item.id === 'demo' ? 'Demo' : new Date(item.started).toLocaleString()}</small></span>${item.id === session.id ? icon('check') : ''}</button>`,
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
  t('New recording', '新建录制'),
  () => {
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
      t('New recording', '新建录制'),
      `<p>${t('Run one of these commands in your Git project on this machine. Replace the example task with your own.', '在本机 Git 项目中运行以下任意命令。请将示例任务换成实际需求。')}</p>` +
        commands
          .map(
            (cmd, i) =>
              `<h3>${['Codex', 'Claude Code', 'Shell'][i]}</h3><pre>${esc(cmd)}</pre><button class="button" data-copy="${esc(cmd)}">${icon('copy', 14)} ${t('Copy command', '复制命令')}</button>`,
          )
          .join('') +
        `<h3>${t('When it finishes', '录制结束后')}</h3><p>${t('Open Sessions to load the recording. Source files and command output are stored locally. Review sensitive data before sharing.', '打开录制记录即可回放。源码与命令输出保存在本机，分享前请检查敏感信息。')}</p>`,
    );
  },
  true,
);
button('#prev', 'skip-back', t('Previous event', '上一步'), () => step(-1));
button('#next', 'skip-forward', t('Next event', '下一步'), () => step(1));
button('#search', 'search', t('Search events', '搜索事件'), () => {
  $('#searchRow').hidden = !$('#searchRow').hidden;
  $('#query').value = '';
  feed();
  if (!$('#searchRow').hidden) $('#query').focus();
});
$('#query').placeholder = t('Search files, commands, output…', '搜索文件、命令、输出…');
$('#query').oninput = feed;
button('#filter', 'list-filter', t('Filter events', '筛选事件'), () => {
  popup(
    $('#filter'),
    ['', ...Object.keys(types)]
      .map(
        (k) =>
          `<button data-filter="${k}"><span class="grow">${types[k]?.[1] || t('All events', '全部事件')}</span>${k === filter ? icon('check') : ''}</button>`,
      )
      .join(''),
  );
});
$('#speed').innerHTML = [0.5, 1, 1.5, 2, 5, 10, 30, 60]
  .map((n) => `<option value="${n}" ${n === 1 ? 'selected' : ''}>${n}×</option>`)
  .join('');
$('#speed').setAttribute('aria-label', t('Playback speed', '播放速度'));
$('.speed').insertAdjacentHTML('beforeend', icon('chevron-down', 13));
$('#legend').innerHTML = ['edit', 'command', 'test', 'error']
  .map((k) => `<span><i style="background:var(--${k})"></i>${types[k][1]}</span>`)
  .join('');
scrub.setAttribute('aria-label', t('Session timeline', '录制时间轴'));

async function load(id) {
  pause();
  session = await api('/' + id);
  localStorage.sessionId = id;
  events = session.events;
  stats = analyze(events);
  index = -1;
  filter = '';
  $('#filter').classList.remove('active');
  $('#query').value = '';
  $('#title').textContent = session.title;
  $('#badge').hidden = id !== 'demo' && !session.running;
  $('#badge').textContent = id === 'demo' ? t('Demo', '示例') : t('Recording', '录制中');
  $('#meta').innerHTML = [
    ['folder', session.project],
    ['git-branch', session.branch],
    ['bot', session.agent],
    [
      'calendar-days',
      new Date(session.started).toLocaleString(zh ? 'zh-CN' : 'en-US', {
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
    ['files', 'files', 'edit', stats.files.size, t('files changed', '个文件')],
    ['commands', 'terminal', 'command', stats.commands.length, t('commands', '条命令')],
    ['errors', 'circle-x', 'error', stats.errors.length, t('errors', '个错误')],
    [
      'tests',
      'circle-check-big',
      'test',
      stats.passed ?? stats.tests.length,
      stats.passed == null ? t('test runs', '次测试') : t('tests passed', '项测试通过'),
    ],
    ['repeats', 'repeat-2', 'orange', stats.repeats.length, t('repeats', '次重复')],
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
  select(id === 'demo' ? events.findIndex((e) => e.name === 'src/lib/checkout.ts') : 0);
}

function kind(e) {
  return e.exit ? 'error' : e.type;
}
function label(e) {
  if (e.type === 'edit')
    return !e.after
      ? t('Deleted file', '删除文件')
      : !e.before
        ? t('Created file', '新建文件')
        : t('Edited file', '修改文件');
  if (e.type === 'test') return e.exit ? t('Tests failed', '测试失败') : t('Tests passed', '测试通过');
  if (e.cmd) return e.exit ? t('Command failed', '命令失败') : t('Ran command', '执行命令');
  if (e.start) return t('Session started', '开始录制');
  return {
    note: t('Agent message', '助手消息'),
    usage: t('Token usage', 'Token 用量'),
    error: t('Agent error', '助手错误'),
  }[e.type];
}
function subtitle(e) {
  return e.type === 'usage' ? format(e.input + e.output) + ' tokens' : e.cmd || e.name || e.output;
}
function feed() {
  const q = $('#query').value.toLowerCase();
  let count = 0;
  $('#feed').innerHTML =
    events
      .map((e, i) => {
        if (
          filter &&
          !(filter === 'command' ? e.cmd : filter === 'error' ? kind(e) === 'error' : e.type === filter)
        )
          return '';
        if (q && ![label(e), subtitle(e), e.output].join(' ').toLowerCase().includes(q)) return '';
        count++;
        const k = kind(e);
        return `<button data-go="${i}" class="event ${index === i ? 'active' : ''}" aria-current="${index === i}"><span class="chip" style="--c:var(--${k})">${icon(types[k][0], 18)}</span><span class="grow"><b>${label(e)}</b><small>${esc(subtitle(e))}</small></span><time>${time(e.at)}</time></button>`;
      })
      .join('') || `<div class="info muted">${t('No matching events', '无匹配事件')}</div>`;
  $('#eventsTitle').textContent = filter ? types[filter][1] : t('Events', '事件');
  $('#count').textContent = count;
}
function select(i, at = events[i]?.at) {
  position = at;
  $('#elapsed').textContent = time(position);
  const ratio = position / (session.duration || 1);
  $('#marker').style.left = ratio * 100 + '%';
  scrub.setAttribute('aria-valuenow', position);
  scrub.setAttribute('aria-valuetext', time(position));
  if (index === i) return;
  index = i;
  $('#prev').disabled = !i;
  $('#next').disabled = i === events.length - 1;
  feed();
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
function step(n) {
  pause();
  const target = Math.min(events.length - 1, Math.max(0, index + n));
  if (!$('#feed [data-go="' + target + '"]')) {
    filter = '';
    $('#query').value = '';
    $('#filter').classList.remove('active');
  }
  select(target);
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
  button('#play', 'play', t('Play', '播放'), play);
}
function play() {
  if (position >= session.duration) select(0);
  playing = true;
  last = performance.now();
  button('#play', 'pause', t('Pause', '暂停'), pause);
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
  scrub.setPointerCapture(e.pointerId);
  seek(cursor(e) * session.duration);
};
scrub.onpointermove = (e) => {
  const ratio = cursor(e);
  $('#hover').style.cssText = 'display:block;left:' + ratio * 100 + '%';
  $('#hover').textContent = time(ratio * session.duration);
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
  return (
    `<h3>${t('Possible causes', '可能相关的修改')}</h3><p>${t('Edits since the last successful run of this test command, or since recording began. A path in the output is a clue, not proof.', '列出同一测试命令上次通过后或录制开始后的改动。输出中出现的路径仅作为线索，不能证明因果。')}</p>` +
    (items
      .map(({ index, match }) => link(index, match ? t('· Path in output', '· 输出中出现此路径') : ''))
      .join('') || `<p>${t('No earlier edits found in this interval.', '此区间没有更早的修改。')}</p>`)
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
      ? `<div class="row filename" title="${esc(e.name)}">${e.name.endsWith('.ts') ? '<span class="ts">TS</span>' : colored('file-pen-line', 'edit')}<span class="truncate">${esc(e.name)}</span></div><span class="delta"><span class="add">+${e.added}</span> <span class="del">−${e.removed}</span></span><div class="grow"></div><div class="toggle"><button data-view="diff" class="${mode ? 'on' : ''}">${t('Diff', '差异')}</button><button data-view="code" class="${mode ? '' : 'on'}">${t('Code', '源码')}</button></div>`
      : `${colored(types[kind(e)][0], kind(e))}<strong class="grow">${label(e)}</strong><small class="muted">${time(e.at)}</small>`) +
    '<button id="expand" class="icon"></button>';
  button(
    '#expand',
    full ? 'minimize-2' : 'maximize-2',
    full ? t('Exit full view', '退出全屏') : t('Expand', '展开'),
    () => {
      $('.detail').classList.toggle('full');
      detail();
    },
  );
  const content = $('#content');
  content.scrollTo(0, 0);
  if (isEdit) {
    content.textContent = '';
    const data = await api('/' + session.id + '/detail/' + i);
    if (serial !== request) return;
    content.innerHTML =
      (!mode && !e.after
        ? `<div class="hunk">${t('Deleted · previous contents', '已删除 · 删除前内容')}</div>`
        : '') + codeHtml(mode ? data.patch : data.code, mode);
  } else {
    const result = e.cmd
      ? `<div class="row">${colored(e.exit ? 'circle-x' : 'circle-check-big', e.exit ? 'error' : 'test')} &nbsp; Exit ${Number(e.exit)} ${e.duration != null ? ' · ' + e.duration.toFixed(2) + 's' : ''} ${e.type === 'test' && (e.passed || e.failed) ? ' · ' + e.passed + t(' passed · ', ' 通过 · ') + e.failed + t(' failed', ' 失败') : ''}</div><div class="cmd">$ ${esc(e.cmd)}</div>`
      : '';
    content.innerHTML = `<div class="info">${result}${e.type === 'usage' ? usage(e) : '<pre>' + esc(e.output || t('No output', '无输出')) + '</pre>'}${kind(e) === 'error' ? suspects(i) : ''}</div>`;
  }
}
function usage(e) {
  return e
    ? `<p>${t('Cumulative usage reported by the agent', '助手已报告的累计用量')}</p><pre>${t('Input', '输入')}    ${format(e.input)}\n${t('Output', '输出')}   ${format(e.output)}\n${t('Total', '合计')}    ${format(e.input + e.output)}</pre>`
    : `<p>${t('This command did not report token usage.', '此命令没有报告 Token 用量。')}</p>`;
}
const names = {
  files: t('Files changed', '文件修改'),
  commands: t('Commands', '执行命令'),
  errors: t('Errors', '错误'),
  tests: t('Test runs', '测试记录'),
  repeats: t('Repeated commands', '重复命令'),
  tokens: t('Token usage', 'Token 用量'),
};
function stat(key) {
  const indices = key === 'files' ? [...stats.files.values()].flat().sort((a, b) => a - b) : stats[key];
  let summary = '';
  if (key === 'tokens') summary = usage(stats.usage);
  if (key === 'files')
    summary = `<p>+${stats.added} −${stats.removed} · ${t('Across all recorded edits', '累计修改行数')}</p>`;
  if (key === 'repeats')
    summary = `<p>${t('Exact command repeats after the first run. Some may be necessary checks.', '同一命令首次执行后的重复运行，可能包含必要验证。')}</p>`;
  if (key === 'tests')
    summary = `<p>${t('The timeline summary uses the latest run. Counts come from test runner output.', '时间轴汇总使用最近一次测试的结果，计数来自测试输出。')}</p>`;
  modal(
    names[key],
    summary +
      indices
        .map((i) => {
          const e = events[i];
          let desc =
            key === 'repeats' && stats.unchanged.includes(i)
              ? t(' · No intervening edits', ' · 期间没有代码改动')
              : '';
          if (e.type === 'test' && (e.passed || e.failed))
            desc += ' · ' + e.passed + t(' passed', ' 通过') + ' · ' + e.failed + t(' failed', ' 失败');
          if (e.duration != null) desc += ' · ' + e.duration.toFixed(1) + 's';
          return link(i, desc);
        })
        .join('') +
      (!indices.length && !summary ? `<p>${t('No events', '没有记录')}</p>` : ''),
  );
}
button(
  '#insights',
  'chart-no-axes-combined',
  t('Insights', '分析'),
  () => {
    const repeated = stats.repeats.map((i) => events[i]);
    const duration = repeated.reduce((n, e) => n + (e.duration || 0), 0);
    const lastError = stats.errors.at(-1);
    modal(
      t('Session insights', '录制分析'),
      `<h3>${names.repeats}</h3><p>${repeated.length} ${t('repeated runs', '次重复运行')}${duration ? ' · ' + duration.toFixed(1) + t('s measured', ' 秒已计时') : ''}. ${stats.unchanged.length + t(' repeats had no intervening file edits.', ' 次重复执行期间没有文件改动。')}</p><button class="item" data-stat="repeats"><span>${t('Review repeats', '查看重复运行')}</span>${icon('arrow-right')}</button>` +
        (lastError != null
          ? `<h3>${t('Most recent failure', '最近一次失败')}</h3>${link(lastError)}${suspects(lastError)}`
          : `<p>${t('No failures recorded.', '没有失败记录。')}</p>`) +
        `<h3>${names.tokens}</h3>${usage(stats.usage)}`,
    );
  },
  true,
);
button(
  '#restore',
  'history',
  t('Restore snapshot', '恢复快照'),
  () => {
    const step = index,
      id = session.id;
    const count = events
      .slice(0, step + 1)
      .reduce(
        (n, e) => (e.type === 'edit' ? n + Number(!e.before) - Number(!e.after) : n),
        session.files,
      );
    modal(
      t('Restore snapshot', '恢复快照'),
      `<p>${esc(session.title)} · ${time(events[step].at)} · ${t('Step', '步骤')} ${step + 1}</p><h3>${count} ${t('files in a new directory', '个文件将写入新目录')}</h3><p>${t('Your working tree stays unchanged. Ignored untracked files, excluded paths, symlinks and files over 2 MiB are omitted.', '当前工作区保持不变。快照不包含被忽略的未跟踪文件、排除的路径、符号链接和超过 2 MiB 的文件。')}</p><pre>${esc(label(events[step]))} · ${esc(subtitle(events[step]))}</pre><button id="confirm" class="button dark">${icon('history')}${t('Restore to new directory', '恢复到新目录')}</button>`,
    );
    $('#confirm').onclick = async () => {
      $('#confirm').disabled = true;
      const result = await api('/' + id + '/restore/' + step, 'POST');
      modal(
        t('Snapshot restored', '快照已恢复'),
        `<p>${result.count} ${t('files restored to', '个文件已恢复至')}</p><pre>${esc(result.dir)}</pre><button class="button" data-copy="${esc(result.dir)}">${icon('copy')}${t('Copy path', '复制路径')}</button>`,
      );
    };
  },
  true,
);
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.session) {
    menu.hidden = true;
    await load(d.session);
  }
  if (d.filter != null) {
    menu.hidden = true;
    filter = d.filter;
    $('#filter').classList.toggle('active', !!filter);
    feed();
  }
  if (d.go != null) {
    pause();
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
    await navigator.clipboard.writeText(d.copy);
    b.innerHTML = icon('check') + t('Copied', '已复制');
  }
});
document.addEventListener('keydown', (e) => {
  if (dialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    menu.hidden = true;
    if ($('.detail.full')) $('#expand').click();
    else if (!$('#searchRow').hidden) $('#search').click();
    return;
  }
  if (['INPUT', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === ' ' && (!e.target.matches('button') || e.target.matches('.event,#prev,#next'))) {
    e.preventDefault();
    playing ? pause() : play();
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
await load(initial.items.find((item) => item.id === localStorage.sessionId)?.id || initial.items[0].id);
