'use strict';
const $ = id => document.getElementById(id);
const CATS = { all: 'All', s: 'Social', v: 'Video', l: 'Live', a: 'Audio', c: 'Creators' };
const QUALITY = {
  video: [['1080', '1080p'], ['max', 'Highest'], ['720', '720p'], ['480', '480p']],
  audio: [['mp3', 'MP3'], ['m4a', 'M4A']],
};
// Popular sites yt-dlp can't download from, so people get a straight answer.
const UNSUPPORTED = { 'threads.net': 'Threads', 'threads.com': 'Threads', 'spotify.com': 'Spotify', 'mastodon.social': 'Mastodon', 'netflix.com': 'Netflix', 'disneyplus.com': 'Disney+' };
const LINK_ICON = '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/></svg>';
const PERSON = '<svg class="login" viewBox="0 0 24 24"><circle cx="12" cy="7" r="5"/><path d="M2 23c0-6 4-9 10-9s10 3 10 9z"/></svg>';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

/* ---------- Platforms ---------- */
function iconHTML(p, badge) {
  const [r, g, b] = [0, 2, 4].map(i => parseInt(p.color.slice(i, i + 2), 16));
  const ink = r * .299 + g * .587 + b * .114 > 175 ? '#111' : '#fff';
  const bg = p.name === 'Instagram' ? 'linear-gradient(45deg,#fd9a3c,#e1306c 50%,#833ab4)' : '#' + p.color;
  return `<span class="icon" style="background:${bg};color:${ink}">${p.path ? `<svg viewBox="0 0 24 24"><path d="${p.path}"/></svg>` : p.mono}${badge && p.login ? PERSON : ''}</span>`;
}
const onHost = (host, h) => host === h || host.endsWith('.' + h);
function findPlatform(host) {
  let best = null, len = 0; // longest match wins: music.youtube.com over youtube.com
  for (const p of PLATFORMS) for (const h of p.hosts) if (h.length > len && onHost(host, h)) { best = p; len = h.length; }
  return best;
}
let cat = 'all';
function drawGrid() {
  const q = $('search').value.trim().toLowerCase();
  const hits = PLATFORMS.filter(p => (cat === 'all' || p.cat === cat) && (!q || (p.name + ' ' + p.hosts.join(' ')).toLowerCase().includes(q)));
  $('grid').innerHTML = hits.map(p => {
    const href = p.hosts[0] ? 'https://' + p.hosts[0] : 'https://joinpeertube.org';
    const extra = [p.note, p.login && 'often needs sign-in'].filter(Boolean).join(', ');
    return `<a class="app" href="${href}" target="_blank" rel="noopener noreferrer"${extra ? ` title="${extra}" aria-label="${p.name}, ${extra}"` : ''}>${iconHTML(p, true)}<span>${p.name}</span></a>`;
  }).join('');
  $('none').hidden = hits.length > 0;
}
$('count').textContent = PLATFORMS.length;
$('cats').innerHTML = Object.entries(CATS).map(([k, v]) => `<button type="button" data-cat="${k}" aria-pressed="${k === cat}">${v}</button>`).join('');
$('cats').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  cat = b.dataset.cat;
  for (const x of $('cats').children) x.setAttribute('aria-pressed', x === b);
  drawGrid();
};
$('search').oninput = drawGrid;
drawGrid();

/* ---------- Link and options ---------- */
function readLink(text) {
  text = text.trim();
  const found = text.match(/https?:\/\/\S+/i);
  if (found) text = found[0];
  else if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text)) text = 'https://' + text;
  else return null;
  try { return new URL(text); } catch { return null; }
}
function hint(text, bad) { $('hint').textContent = text; $('hint').classList.toggle('bad', !!bad); }
function inspect() {
  const raw = $('url').value, u = readLink(raw), p = u && findPlatform(u.hostname);
  $('clear').hidden = !raw;
  $('paste').hidden = !!raw || !navigator.clipboard?.readText;
  $('badge').innerHTML = p ? iconHTML(p) : LINK_ICON;
  if (!u) return hint('');
  const no = Object.keys(UNSUPPORTED).find(h => onHost(u.hostname, h));
  if (no) return hint(`yt-dlp doesn’t support ${UNSUPPORTED[no]}.`, true);
  if (!p) return hint('Not a listed platform, but it may still work.');
  hint(p.name + (p.login ? '. Often needs sign-in.' : p.note ? `. ${p.note}.` : ''));
}
const kind = () => document.querySelector('[name=kind]:checked').value;
function drawQuality() {
  const saved = store.get('ud-' + kind());
  $('quality').innerHTML = QUALITY[kind()].map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  if (QUALITY[kind()].some(q => q[0] === saved)) $('quality').value = saved;
}
for (const r of document.querySelectorAll('[name=kind]')) r.onchange = () => { store.set('ud-kind', kind()); drawQuality(); };
$('quality').onchange = () => store.set('ud-' + kind(), $('quality').value);
if (store.get('ud-kind') === 'audio') document.querySelector('[value=audio]').checked = true;
drawQuality();

$('url').oninput = inspect;
$('clear').onclick = () => { $('url').value = ''; inspect(); $('url').focus(); };
$('paste').onclick = async () => {
  try { $('url').value = await navigator.clipboard.readText(); inspect(); } catch { $('url').focus(); }
};

async function copy(text, button) {
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch {
    // The Clipboard API is missing on plain http pages.
    const t = document.createElement('textarea');
    t.value = text; t.style.cssText = 'position:fixed;opacity:0';
    button.after(t); t.select(); ok = document.execCommand('copy'); t.remove();
  }
  const label = button.dataset.label ||= button.textContent;
  button.textContent = ok ? 'Copied' : 'Select and copy it by hand';
  setTimeout(() => { button.textContent = label; }, 1600);
}
for (const b of document.querySelectorAll('[data-copy]')) b.onclick = () => copy(b.previousElementSibling.textContent, b);

/* ---------- Command (no helper connected) ---------- */
function buildCommand(u, type, quality) {
  // Encode what a shell would expand inside double quotes.
  const link = u.href.replace(/[`$!'"\\]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const opts = type === 'audio'
    ? `-x --audio-format ${quality}`
    : `-S "res${quality === 'max' ? '' : ':' + quality},vcodec:h264,acodec:aac" --merge-output-format mp4`;
  return `yt-dlp --no-playlist ${opts} "${link}"`;
}
$('copyCommand').onclick = e => copy($('command').textContent, e.currentTarget);
$('toConnect').onclick = () => { $('commandSheet').close(); openConnect(); };

/* ---------- Helper connection ---------- */
let helper = null; // { base, key }
const parseHelper = text => {
  try {
    const u = new URL(/^https?:/i.test(text) ? text : 'http://' + text);
    const key = new URLSearchParams(u.hash.slice(1)).get('key');
    return key && { base: u.origin, key };
  } catch { return null; }
};
async function api(path, options = {}, h = helper) {
  const r = await fetch(h.base + path, { ...options, headers: { 'X-Key': h.key, 'Content-Type': 'application/json' } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `The helper answered with error ${r.status}.`), { status: r.status });
  return data;
}
function setHelper(h) {
  helper = h;
  $('status').classList.toggle('on', !!h);
  $('status').querySelector('span').textContent = h ? 'Connected' : 'Connect';
  $('go').textContent = h ? 'Download' : 'Get command';
  $('setup').hidden = !!h;
  $('forget').hidden = !h;
}
async function connect(h) {
  await api('/api/ping', {}, h);
  store.set('ud-helper', JSON.stringify(h));
  setHelper(h);
}
function conMsg(text, bad) { $('conMsg').textContent = text; $('conMsg').classList.toggle('bad', !!bad); }
function openConnect() { conMsg(helper ? `Connected to ${helper.base}` : ''); $('connectSheet').showModal(); }
$('status').onclick = openConnect;
$('forget').onclick = () => { store.set('ud-helper', null); setHelper(null); conMsg('Disconnected.'); };
$('connectForm').onsubmit = async e => {
  e.preventDefault();
  const h = parseHelper($('server').value.trim());
  if (!h) return conMsg('Paste the whole link, including the part after #key=.', true);
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(h.base);
  if (location.protocol === 'https:' && h.base.startsWith('http:') && !local) {
    return conMsg('Browsers block this secure page from reaching that address. Open the helper’s link directly instead: it shows this same page.', true);
  }
  conMsg('Connecting…');
  try { await connect(h); $('server').value = ''; $('connectSheet').close(); } catch (err) {
    conMsg(err.status === 401 ? 'That key is wrong. Copy the link again from the helper.' : 'Couldn’t reach the helper. Check that it’s running and allow local network access if your browser asks.', true);
  }
};

/* ---------- Downloads ---------- */
$('form').onsubmit = async e => {
  e.preventDefault();
  const u = readLink($('url').value);
  if (!u) { hint('Paste a full link first.', true); return $('url').focus(); }
  const type = kind(), quality = $('quality').value;
  if (!helper) {
    $('command').textContent = buildCommand(u, type, quality);
    return $('commandSheet').showModal();
  }
  $('go').disabled = true;
  try {
    const { id } = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ url: u.href, type, quality }) });
    track(id, u);
    $('url').value = ''; inspect();
  } catch (err) {
    hint(err.status ? err.message : 'Couldn’t reach the helper. Is it still running?', true);
  } finally { $('go').disabled = false; }
};
const size = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(0) + ' MB' : Math.ceil(n / 1e3) + ' KB';
const el = (tag, props) => Object.assign(document.createElement(tag), props);

function track(id, u) {
  const h = helper, li = el('li', { className: 'job' });
  const title = el('b', { textContent: findPlatform(u.hostname)?.name || u.hostname });
  const note = el('small', { textContent: 'Starting…' }), bar = el('progress', { max: 100 });
  bar.setAttribute('aria-label', 'Download progress');
  li.append(title, note, bar);
  $('joblist').prepend(li);
  $('jobs').hidden = false;
  let misses = 0;
  const fail = text => { bar.remove(); li.classList.add('error'); note.textContent = text; };
  const poll = async () => {
    let j;
    try { j = await api('/api/jobs/' + id, {}, h); misses = 0; } catch (err) {
      if (err.status || ++misses > 8) return fail(err.status ? err.message : 'Lost contact with the helper.');
      note.textContent = 'Reconnecting…';
      return setTimeout(poll, 2000);
    }
    if (j.title) title.textContent = j.title;
    if (j.state === 'error') return fail(j.error);
    if (j.state === 'done') {
      bar.remove();
      note.textContent = 'Ready. Save it within an hour.';
      j.files.forEach((f, i) => li.append(el('a', {
        className: 'save', href: `${h.base}/api/files/${id}/${i}`, download: f.name,
        textContent: (j.files.length > 1 ? `Save ${i + 1}` : 'Save') + ` · ${size(f.size)}`,
      })));
      return;
    }
    if (j.state === 'downloading' && j.percent != null) bar.value = j.percent; else bar.removeAttribute('value');
    note.textContent = { queued: 'Waiting…', starting: 'Finding media…', processing: 'Finishing…' }[j.state]
      || 'Downloading' + (j.percent != null ? ` ${Math.round(j.percent)}%` : '…');
    setTimeout(poll, 700);
  };
  poll();
}

/* ---------- Start ---------- */
{
  // A link can arrive from the Android share menu or a shortcut: ?url=https://…
  const q = new URLSearchParams(location.search), shared = q.get('url') || q.get('text');
  if (shared) $('url').value = readLink(shared)?.href || '';
  inspect();
  // The key stays in the address so that a Home Screen icon made from it keeps working.
  let h = parseHelper(location.href);
  if (!h) try { h = JSON.parse(store.get('ud-helper')); } catch { /* ignore */ }
  if (h) connect(h).catch(() => setHelper(null));
}
