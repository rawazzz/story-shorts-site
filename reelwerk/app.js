// Reelwerk: control app for the Blue Explains content system (PWA, no build step).
// Cloud mode (config.js has url + key): login, data from Supabase (tables videos, stories, publish_status; bucket "videos").
// Local mode (no key): data/videos.json + data/stories.json from tools/app_data.py, publish status on this device only.
'use strict';
const CFG = window.REELWERK || {};
const SB = CFG.url && CFG.key && window.supabase ? window.supabase.createClient(CFG.url, CFG.key) : null;
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view'), title = $('#title');
const D = { videos: [], stories: [], built: '' };
const PLAT = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' };
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : '';

// ---------- publish status (database in cloud mode, this device in local mode) ----------
const ST_KEY = 'reelwerk.status.v1';
let STATUS = {};
const status = () => STATUS;
async function setStatus(id, plat, val) {
  STATUS[id] = STATUS[id] || {}; if (val) STATUS[id][plat] = val; else delete STATUS[id][plat];
  if (!SB) { localStorage.setItem(ST_KEY, JSON.stringify(STATUS)); return; }
  const r = val ? await SB.from('publish_status').upsert({ video_id: id, platform: plat, published_at: val })
                : await SB.from('publish_status').delete().match({ video_id: id, platform: plat });
  if (r.error) toast('Speichern ging nicht: ' + r.error.message);
}
const doneOn = id => Object.keys(status()[id] || {});

// ---------- helpers ----------
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, ms); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; }
}
function openSheet(html) { $('#sheet-body').innerHTML = html; $('#sheet').hidden = false; $('#sheet .sheet-card').scrollTop = 0; }
function closeSheet() { $('#sheet').hidden = true; $('#sheet-body').innerHTML = ''; }
$('#sheet .close').onclick = closeSheet;
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

// ---------- screens ----------
const TABS = {
  home() {
    title.textContent = 'Start';
    const ready = D.videos.filter(v => doneOn(v.id).length === 0);
    const last = D.videos[0];
    const ep = D.stories.flatMap(s => s.episodes.map(e => ({ s, e }))).filter(x => /Produktion/.test(x.e.status));
    return `
      ${!isStandalone() && isIOS() ? `<div class="card"><b>Reelwerk installieren</b><ol class="steps mute"><li>Unten in Safari auf <b>Teilen</b> tippen</li><li><b>Zum Home-Bildschirm</b> wählen</li><li>Reelwerk vom Home-Bildschirm öffnen</li></ol></div>` : ''}
      <div class="stats">
        <div class="stat"><b>${ready.length}</b><span class="mute">Videos bereit</span></div>
        <div class="stat"><b>${D.stories.length}</b><span class="mute">Story-Serien</span></div>
      </div>
      <h2>In Arbeit</h2>
      ${ep.length ? ep.map(x => `<div class="card row" data-story="${esc(x.s.id)}"><div class="grow"><b>${esc(x.s.title)} · Part ${x.e.n}</b><div class="mute small">${esc(x.e.status)}</div></div><span class="pill warn">läuft</span></div>`).join('') : '<div class="card mute">Gerade nichts in Produktion.</div>'}
      <h2>Schnell</h2>
      <div class="btns">
        <button class="btn" data-go="publish">${ready.length} Videos veröffentlichen</button>
        <button class="btn ghost" data-go="stories">Storys ansehen</button>
      </div>
      <h2>System</h2>
      <div class="card small">
        <div class="row"><span class="grow">Neuestes Video</span><span class="mute">${last ? fmtDate(last.date) : '–'}</span></div>
        <div class="row" style="margin-top:8px"><span class="grow">Daten aktualisiert</span><span class="mute">${D.built ? new Date(D.built).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–'}</span></div>
      </div>`;
  },
  stories() {
    title.textContent = 'Storys';
    if (!D.stories.length) return '<div class="empty">Noch keine Story-Serie.</div>';
    return D.stories.map(s => `
      <div class="card" data-story="${esc(s.id)}" style="cursor:pointer">
        <div class="row"><b class="grow">${esc(s.title)}</b><span class="pill">${s.episodes.length} Parts</span></div>
        <div class="mute small" style="margin-top:6px">${esc(s.logline)}</div>
        <div style="margin-top:8px">${s.genre.map(g => `<span class="pill">${esc(g)}</span>`).join(' ')}</div>
      </div>`).join('');
  },
  publish() {
    title.textContent = 'Veröffentlichen';
    const f = TABS.publish.filter || 'offen';
    const list = D.videos.filter(v => f === 'offen' ? doneOn(v.id).length === 0 : doneOn(v.id).length > 0);
    return `
      <div class="seg"><button data-filter="offen" class="${f === 'offen' ? 'on' : ''}">Bereit</button><button data-filter="fertig" class="${f === 'fertig' ? 'on' : ''}">Veröffentlicht</button></div>
      ${list.length ? `<div class="card list">${list.map(v => `
        <div class="item" data-video="${esc(v.id)}">
          <video class="thumb" src="${esc(Object.values(v.files)[0].src)}#t=1.5" preload="metadata" muted playsinline></video>
          <div class="grow"><div class="title2">${esc(v.title_de)}</div>
            <div class="mute small" style="margin-top:4px">${fmtDate(v.date)} · ${Object.keys(v.files).map(k => k.toUpperCase()).join(' + ')}</div>
            <div style="margin-top:4px">${doneOn(v.id).map(p => `<span class="pill ok">${PLAT[p]}</span>`).join(' ')}</div></div>
        </div>`).join('')}</div>` : `<div class="empty">${!D.videos.length ? 'Noch keine fertigen Videos (Reelwerk zeigt nur Videos ab dem 1. Dezember).' : f === 'offen' ? 'Alles veröffentlicht. 🎉' : 'Noch nichts als veröffentlicht markiert.'}</div>`}`;
  },
  settings() {
    title.textContent = 'Mehr';
    return `
      <h2>App</h2>
      <div class="card small"><div class="row"><span class="grow">Version</span><span class="mute">0.2</span></div>
        <div class="row" style="margin-top:8px"><span class="grow">Daten</span><span class="mute">${SB ? 'Server (Supabase)' : 'lokal, nur dieses Gerät'}</span></div>
        ${USER ? `<div class="row" style="margin-top:8px"><span class="grow">Angemeldet</span><span class="mute">${esc(USER.email)}</span></div>` : ''}
        <div class="row" style="margin-top:8px"><span class="grow">Installiert</span><span class="mute">${isStandalone() ? 'ja' : 'nein (im Browser)'}</span></div></div>
      <h2>So funktioniert Veröffentlichen</h2>
      <div class="card small mute">Tippe beim Video auf <b>TikTok</b> oder <b>Instagram</b>: Die passende Caption wird kopiert und das iPhone-Teilen-Menü öffnet sich mit dem Video. Dort die App wählen, Caption einfügen, posten. Danach hier auf „Als veröffentlicht markieren“.</div>
      <h2>Noch nicht verbunden</h2>
      <div class="card small mute">Video-Analyse, Produktions-Aufträge aus der App und Statistik folgen in den nächsten Phasen. Der Trend Radar läuft (siehe Radar). Die App zeigt nur, was wirklich funktioniert.</div>
      <div class="btns">${SB ? '<button class="btn ghost" id="logout">Abmelden</button>' : '<button class="btn ghost" id="reset">Veröffentlicht-Status auf diesem Gerät löschen</button>'}</div>`;
  },
};

// ---------- Pre-Publish Review (owner rule 2026-12-01: shown before every share) ----------
function reviewHTML(r, compact = false) {
  if (!r) return `<div class="card small" style="margin-top:12px;border:1px solid #ff8a80"><b style="color:#ff8a80">Keine Pre-Publish Review</b><div class="mute">Ohne Prüfung nicht posten.</div></div>`;
  const cls = { 'Sofort posten': 'ok', 'Noch optimieren': 'warn', 'Lieber warten': 'off' }[r.empfehlung] || '';
  const row = (k, v) => `<div class="row" style="padding:3px 0;align-items:flex-start"><span class="mute" style="width:42%">${k}</span><span class="grow">${v}</span></div>`;
  const chk = c => c ? `${c.ok ? '✅' : '❌'} ${esc(c.note)}` : '–';
  const list = a => (a || []).map(esc).join('<br>');
  return `<div class="card small" style="margin-top:12px">
    <div class="row"><b class="grow">Pre-Publish Review</b><span class="pill ${cls}">${esc(r.empfehlung)}</span></div>
    ${row('Erfolgsquote', `<b>${esc(r.erfolgsquote)}</b> – ${esc(r.begruendung)}`)}
    ${compact ? '' : row('Zielgruppe', esc(r.zielgruppe))}
    ${row('Stärken', list(r.staerken))}${row('Schwächen', list(r.schwaechen))}
    ${row('Sättigung', esc(r.saettigung))}${row('Hook', esc(r.hook))}${row('Retention-Risiko', esc(r.retention_risiko))}
    ${compact ? '' : row('Hooks im Verlauf', list(r.hooks_im_verlauf)) + row('Stimme', chk(r.voice_check)) + row('Details', chk(r.details_check)) + row('Kamera ohne Cuts', chk(r.kamera_ohne_cuts))}
  </div>`;
}

// ---------- detail sheets ----------
const prepared = {};   // id|lang -> File (prefetched so the share happens inside the tap)
async function prepare(v, lang) {
  const key = v.id + '|' + lang; if (prepared[key]) return prepared[key];
  const r = await fetch(v.files[lang].src); if (!r.ok) throw new Error('Video nicht gefunden');
  const b = await r.blob();
  return prepared[key] = new File([b], `${v.id}.${lang}.mp4`, { type: 'video/mp4' });
}
function videoSheet(id, lang) {
  const v = D.videos.find(x => x.id === id); if (!v) return;
  lang = lang || (v.files.de ? 'de' : 'en');
  const done = status()[v.id] || {};
  openSheet(`
    <div class="title2" style="font-size:18px;padding-right:40px">${esc(v.title_de)}</div>
    <div class="mute small" style="margin:4px 0 10px">${fmtDate(v.date)} · ${v.files[lang].mb} MB</div>
    ${Object.keys(v.files).length > 1 ? `<div class="seg">${Object.keys(v.files).map(k => `<button data-lang="${k}" class="${k === lang ? 'on' : ''}">${k === 'de' ? 'Deutsch' : 'Englisch'}</button>`).join('')}</div>` : ''}
    <video class="player" src="${esc(v.files[lang].src)}" controls playsinline preload="metadata"></video>
    ${reviewHTML(v.review)}
    <div class="btns">
      <button class="btn tiktok" data-share="tiktok" disabled>TikTok öffnen${v.review?.empfehlung && v.review.empfehlung !== 'Sofort posten' ? ' (trotz Empfehlung)' : ''}</button>
      <button class="btn insta" data-share="instagram" disabled>Instagram öffnen${v.review?.empfehlung && v.review.empfehlung !== 'Sofort posten' ? ' (trotz Empfehlung)' : ''}</button>
    </div>
    <div class="mute small" id="prep" style="margin-top:8px">Video wird vorbereitet …</div>
    ${v.note ? `<div class="pill warn" style="margin-top:10px">${esc(v.note)}</div>` : ''}
    <h2>Caption TikTok / Instagram</h2>
    <div class="caption">${esc(v.captions.tiktok)}</div>
    <div class="btns"><button class="btn ghost" data-copy="tiktok">Caption kopieren</button></div>
    ${v.captions.youtube_title ? `<h2>YouTube (läuft automatisch, privat)</h2><div class="caption">${esc(v.captions.youtube_title)}</div>` : ''}
    <h2>Status</h2>
    <div class="card">${['tiktok', 'instagram', 'youtube'].map(p => `
      <div class="row" style="padding:6px 0"><span class="grow">${PLAT[p]}</span>
        ${done[p] ? `<span class="pill ok">am ${new Date(done[p]).toLocaleDateString('de-DE')}</span> <button class="pill" data-undo="${p}">zurück</button>` : `<button class="pill" data-mark="${p}">als veröffentlicht markieren</button>`}</div>`).join('')}</div>`);
  const body = $('#sheet-body');
  body.dataset.id = v.id; body.dataset.lang = lang;
  prepare(v, lang).then(() => {
    if (body.dataset.id !== v.id) return;
    body.querySelectorAll('[data-share]').forEach(b => b.disabled = false);
    $('#prep').textContent = 'Bereit: Ein Tipp kopiert die Caption und öffnet das Teilen-Menü mit dem Video.';
  }).catch(e => { $('#prep').textContent = 'Video konnte nicht geladen werden: ' + e.message; });
}
async function share(plat) {
  const body = $('#sheet-body'), v = D.videos.find(x => x.id === body.dataset.id), lang = body.dataset.lang;
  const file = prepared[v.id + '|' + lang];
  const cap = v.captions[plat] || v.captions.tiktok;
  const copied = await copy(cap);
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); toast(copied ? `Caption kopiert – in ${PLAT[plat]} einfügen` : `Video geteilt`); }
    catch (e) { if (e.name !== 'AbortError') toast('Teilen ging nicht: ' + e.message); }
  } else {
    // desktop / unsupported browser: download instead
    const a = document.createElement('a'); a.href = v.files[lang].src; a.download = `${v.id}.${lang}.mp4`; a.click();
    toast('Teilen-Menü gibt es hier nicht: Video wird geladen' + (copied ? ', Caption kopiert' : ''));
  }
}
function storySheet(id) {
  const s = D.stories.find(x => x.id === id); if (!s) return;
  const ch = Object.values(s.characters);
  openSheet(`
    <div style="font-size:22px;font-weight:700;padding-right:40px">${esc(s.title)}</div>
    <div class="mute" style="margin:6px 0">${esc(s.logline)}</div>
    <div class="mute small">${esc(s.format)}</div>
    <h2>Parts</h2>
    ${s.episodes.map(e => `<div class="card"><div class="row"><b class="grow">Part ${e.n}: ${esc(e.title)}</b></div>
      <div class="mute small" style="margin-top:4px">${esc(e.status)}</div>
      ${e.summary ? `<div class="small" style="margin-top:6px">${esc(e.summary)}</div>` : ''}
      ${e.options ? Object.entries(e.options).map(([k, o]) => `<div class="small" style="margin-top:6px"><b>Wenn „${esc(k)}“:</b> ${esc(o)}</div>`).join('') : ''}
      ${e.ending ? `<div class="pill" style="margin-top:8px">${esc(e.ending)}</div>` : ''}</div>`).join('')}
    <h2>Figuren</h2>
    ${ch.map(c => `<div class="card"><div class="row">${c.caption_colour ? `<span class="dot" style="background:${esc(c.caption_colour)}"></span>` : ''}<b class="grow">${esc(c.name)}</b>${c.age ? `<span class="mute small">${c.age}</span>` : ''}</div>
      <div class="mute small" style="margin-top:4px">${esc(c.role)}</div>
      ${c.look ? `<div class="small" style="margin-top:6px">👕 ${esc(c.look)}</div>` : ''}
      ${c.voice ? `<div class="small" style="margin-top:4px">🎙 ${esc(c.voice)}</div>` : ''}
      ${c.state ? `<div class="small" style="margin-top:4px">📍 ${esc(c.state)}</div>` : ''}</div>`).join('')}
    <h2>Orte</h2>
    ${Object.entries(s.locations).map(([k, l]) => `<div class="card small"><b>${esc(k)}</b><div class="mute">${esc(l)}</div></div>`).join('')}
    <h2>Regeln der Serie</h2>
    <div class="card small"><ul class="steps">${s.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>
    <h2>Offene Fragen</h2>
    <div class="card small"><ul class="steps">${s.open_questions.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>`);
}

// ---------- events ----------
let tab = 'home';
function render() { view.innerHTML = TABS[tab](); document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab)); scrollTo(0, 0); }
document.addEventListener('click', e => {
  const t = e.target.closest('button, [data-video], [data-story], [data-go]'); if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab; render(); }
  else if (t.dataset.go) { tab = t.dataset.go; render(); }
  else if (t.dataset.filter) { TABS.publish.filter = t.dataset.filter; render(); }
  else if (t.dataset.video) videoSheet(t.dataset.video);
  else if (t.dataset.story) storySheet(t.dataset.story);
  else if (t.dataset.lang) videoSheet($('#sheet-body').dataset.id, t.dataset.lang);
  else if (t.dataset.share) share(t.dataset.share);
  else if (t.dataset.copy) { const v = D.videos.find(x => x.id === $('#sheet-body').dataset.id); copy(v.captions[t.dataset.copy]).then(ok => toast(ok ? 'Caption kopiert' : 'Kopieren ging nicht')); }
  else if (t.dataset.mark || t.dataset.undo) { const id = $('#sheet-body').dataset.id; setStatus(id, t.dataset.mark || t.dataset.undo, t.dataset.mark ? new Date().toISOString() : null); videoSheet(id, $('#sheet-body').dataset.lang); render(); }
  else if (t.id === 'reset') { if (confirm('Veröffentlicht-Status auf diesem Gerät löschen?')) { localStorage.removeItem(ST_KEY); STATUS = {}; render(); toast('Gelöscht'); } }
  else if (t.id === 'logout') { SB.auth.signOut().then(() => location.reload()); }
});

// ---------- data ----------
async function loadLocal() {
  const [v, s] = await Promise.all(['data/videos.json', 'data/stories.json'].map(u => fetch(u, { cache: 'no-cache' }).then(r => r.json())));
  D.videos = v.videos; D.stories = s.stories; D.built = v.meta.built;
  STATUS = JSON.parse(localStorage.getItem(ST_KEY) || '{}');
}
async function loadCloud() {
  const [v, s, p] = await Promise.all([
    SB.from('videos').select('*').order('date', { ascending: false }).order('id', { ascending: false }),
    SB.from('stories').select('bible,updated_at'),
    SB.from('publish_status').select('*')]);
  for (const r of [v, s, p]) if (r.error) throw r.error;
  const paths = v.data.flatMap(x => Object.values(x.files || {}).map(f => f.path)).filter(Boolean);
  const U = {};
  if (paths.length) {
    const sg = await SB.storage.from('videos').createSignedUrls(paths, 6 * 3600);
    if (sg.error) throw sg.error;
    sg.data.forEach(x => { if (x.signedUrl) U[x.path] = x.signedUrl; });
  }
  D.videos = v.data.map(x => ({ ...x, files: Object.fromEntries(Object.entries(x.files || {}).filter(([, f]) => U[f.path]).map(([k, f]) => [k, { ...f, src: U[f.path] }])) }))
    .filter(x => Object.keys(x.files).length);
  D.stories = s.data.map(x => x.bible);
  D.built = s.data.concat(v.data).map(x => x.updated_at || x.created_at).sort().pop() || '';
  STATUS = {}; p.data.forEach(r => { (STATUS[r.video_id] = STATUS[r.video_id] || {})[r.platform] = r.published_at; });
}

// ---------- login ----------
let USER = null;
function loginView(msg = '') {
  title.textContent = 'Anmelden'; document.querySelector('.tabs').hidden = true;
  view.innerHTML = `
    <form id="login" class="card" style="margin-top:20px">
      <label class="mute small">E-Mail</label><input name="email" type="email" autocomplete="username" required>
      <label class="mute small">Passwort</label><input name="pw" type="password" autocomplete="current-password" required>
      <div class="btns"><button class="btn" style="background:var(--accent)">Anmelden</button></div>
      ${msg ? `<div class="small" style="color:#ff8a80;margin-top:10px">${esc(msg)}</div>` : ''}
    </form>`;
  $('#login').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    const { error } = await SB.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pw.value });
    if (error) loginView('Anmeldung fehlgeschlagen: ' + error.message); else boot();
  };
}

// ---------- start ----------
async function boot() {
  try {
    if (SB) {
      const { data } = await SB.auth.getSession();
      if (!data.session) return loginView();
      USER = data.session.user;
      await loadCloud();
    } else await loadLocal();
  } catch (e) { view.innerHTML = `<div class="empty">Daten konnten nicht geladen werden.<br>${esc(e.message)}</div>`; return; }
  document.querySelector('.tabs').hidden = false;
  render();
}
boot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
