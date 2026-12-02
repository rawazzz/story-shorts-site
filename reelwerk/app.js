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
// Folders for "Veröffentlichen": one per series (story bible), episodes in order; a folder is done when every planned
// episode exists and is marked as published on at least one platform (publish status, saved per video).
function folders() {
  const used = new Set(), out = [];
  for (const st of D.stories) {
    const vids = D.videos.filter(v => v.id.includes(st.id)).map(v => {
      const ep = (st.episodes || []).find(e => e.reel && e.reel.endsWith(v.id)); const m = v.id.match(/-(\d+)$/);
      return Object.assign(v, { _part: ep ? ep.n : m ? +m[1] : null }); }).sort((a, b) => (a._part || 0) - (b._part || 0));
    vids.forEach(v => used.add(v.id));
    const total = Math.max((st.episodes || []).length, st.episodes_planned || 0, vids.length), uploaded = vids.filter(v => doneOn(v.id).length).length;
    out.push({ id: st.id, title: st.title, serie: true, videos: vids, total, uploaded, missing: Math.max(0, total - vids.length), fertig: total > 0 && uploaded >= total });
  }
  const single = D.videos.filter(v => !used.has(v.id)).map(v => Object.assign(v, { _part: null }));
  if (single.length) { const up = single.filter(v => doneOn(v.id).length).length; out.push({ id: '_single', title: 'Einzelvideos', serie: false, videos: single, total: single.length, uploaded: up, missing: 0, fertig: up >= single.length }); }
  return out.filter(f => f.videos.length || f.serie).sort((a, b) => a.fertig - b.fertig);
}

// ---------- live posting time (Rawaz 03.12.): how good is right now, best remaining time today – advisor only ----------
let POSTING = null, PNOW_PLAT = 'tiktok';
function berlinNow() { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { iso: `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`, date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` }; }
function postingNowHTML(P, plat) {
  const x = P && P.plattformen && P.plattformen[plat], k = x && x.kurve; if (!k) return '<div class="card mute small">Posting-Zeit: wird mit dem nächsten Radar-Lauf berechnet.</div>';
  const now = berlinNow(), toMin = s => Date.parse(s + ':00Z') / 60000, i0 = Math.floor((toMin(now.iso) - toMin(k.ab)) / k.schritt_min);
  if (i0 < 0 || i0 >= k.werte.length) return '<div class="card mute small">Posting-Zeit: Daten zu alt – der nächste Radar-Lauf rechnet neu.</div>';
  const slotTime = i => { const d = new Date((toMin(k.ab) + i * k.schritt_min) * 60000); return { date: d.toISOString().slice(0, 10), hm: d.toISOString().slice(11, 16) }; };
  const today = []; for (let i = i0; i < k.werte.length && slotTime(i).date === now.date; i++) today.push(i);
  const cur = k.werte[i0], best = today.reduce((b, i) => k.werte[i] > k.werte[b] ? i : b, i0), bt = slotTime(best), mins = Math.max(0, (best - i0) * k.schritt_min - (toMin(now.iso) - toMin(k.ab)) % k.schritt_min);
  const word = v => v >= 8 ? 'sehr gut' : v >= 6.5 ? 'gut' : v >= 5 ? 'okay' : 'schwach', col = v => v >= 8 ? 'var(--green)' : v >= 6.5 ? '#9be37b' : v >= 5 ? '#f2c94c' : '#ff8a80';
  const inT = mins < 30 ? 'jetzt!' : `in ${Math.floor(mins / 60) ? Math.floor(mins / 60) + ' h ' : ''}${mins % 60} min`;
  // day plan (Rawaz 03.12.: 4 videos a day, not all at 22:00): the 4 best slots from now on, at least 2 h apart; if the day is
  // almost over, the rest comes from tomorrow. Slots already used = videos marked as published today on this platform.
  const pick = [], tomorrow = []; for (let i = today.length ? today[today.length - 1] + 1 : i0; i < k.werte.length && tomorrow.length < 48; i++) tomorrow.push(i);
  for (const pool of [today, tomorrow]) for (const i of pool.slice().sort((a, b) => k.werte[b] - k.werte[a] || a - b)) { if (pick.length === 4) break; if (pick.every(j => Math.abs(j - i) * k.schritt_min >= 120)) pick.push(i); }
  pick.sort((a, b) => a - b);
  const postedToday = Object.values(STATUS).filter(st => st[plat] && String(st[plat]).slice(0, 10) === now.date).length;
  const left = Math.max(0, 4 - postedToday);
  const plan = pick.slice(0, left).map((i, n) => { const st = slotTime(i), m = Math.max(0, (i - i0) * k.schritt_min - (toMin(now.iso) - toMin(k.ab)) % k.schritt_min);
    return `<div class="row" style="padding:4px 0;${n === 0 ? 'font-weight:700' : ''}"><span class="grow">${postedToday + n + 1}. Video · ${st.date === now.date ? '' : 'morgen '}${st.hm} Uhr</span><span class="mute" style="margin-right:8px">${m < 30 ? 'jetzt' : 'in ' + (Math.floor(m / 60) ? Math.floor(m / 60) + ' h ' : '') + (m % 60) + ' min'}</span><b style="color:${col(k.werte[i])}">${k.werte[i]}/10</b></div>`; }).join('');
  const max = Math.max(...today.map(i => k.werte[i]), 1);
  const bars = today.map(i => `<i title="${slotTime(i).hm}" style="flex:1;height:${Math.round(8 + 46 * k.werte[i] / max)}px;background:${pick.includes(i) ? 'var(--green)' : i === i0 ? 'var(--accent)' : 'var(--card2)'};border-radius:3px"></i>`).join('');
  return `<div class="card small" id="postnow">
    <div class="seg" style="margin-bottom:8px">${Object.entries(P.plattformen).map(([id, p]) => `<button data-pnow="${id}" class="${id === plat ? 'on' : ''}">${esc(p.label.replace(' Reels', '').replace(' Shorts', ''))}</button>`).join('')}</div>
    <div class="row"><span class="grow">🕒 <b>Jetzt (${now.hm})</b></span><b style="color:${col(cur)}">${cur}/10 · ${word(cur)}</b></div>
    <div class="row" style="margin-top:6px"><span class="grow">⭐ <b>Beste Zeit heute</b></span><b>${bt.hm} Uhr · ${k.werte[best]}/10</b></div>
    <div class="mute" style="margin-top:2px;text-align:right">${best === i0 ? 'Jetzt ist die beste Zeit für heute – posten!' : inT}</div>
    <div style="margin-top:10px"><b>📅 Dein Plan heute (4 Videos)</b>${postedToday ? `<div class="mute">${postedToday} schon gepostet</div>` : ''}${plan || '<div class="mute">Alle 4 Videos für heute gepostet 🎉</div>'}</div>
    <div style="display:flex;align-items:flex-end;gap:2px;height:56px;margin-top:8px">${bars}</div>
    <div class="row mute" style="margin-top:2px"><span class="grow">${now.hm}</span><span>24:00</span></div>
    <div class="mute" style="margin-top:6px">${x.vorlaeufig ? 'vorläufig (noch keine 5 eigenen Videos mit Zahlen) · ' : ''}Nur Empfehlung – Reelwerk postet nichts.</div></div>`;
}
async function loadPosting() { if (!SB) return; try { const r = await SB.from('radar_state').select('data').eq('key', 'posting'); if (!r.error && r.data[0]) POSTING = r.data[0].data; } catch (e) {} }
setInterval(() => { const el = document.getElementById('postnow'); if (el && POSTING) el.outerHTML = postingNowHTML(POSTING, PNOW_PLAT); }, 30000);   // live: updates every 30 s
document.addEventListener('click', e => { const b = e.target.closest('[data-pnow]'); if (b) { PNOW_PLAT = b.dataset.pnow; const el = document.getElementById('postnow'); if (el) el.outerHTML = postingNowHTML(POSTING, PNOW_PLAT); } });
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
    const F = folders(); if (!TABS.publish.open) { TABS.publish.open = {}; F.forEach(f => { if (f.videos.some(v => !doneOn(v.id).length)) TABS.publish.open[f.id] = true; }); }   // folders with videos to upload start open
    const open = TABS.publish.open;
    const active = F.filter(f => !f.fertig), done = F.filter(f => f.fertig);
    const row = v => `
        <div class="item" data-video="${esc(v.id)}">
          <video class="thumb" src="${esc(Object.values(v.files)[0].src)}#t=1.5" preload="metadata" muted playsinline></video>
          <div class="grow"><div class="title2">${v._part ? `<span class="pill">Part ${v._part}</span> ` : ''}${esc(v.title_de)}</div>
            <div class="mute small" style="margin-top:4px">${fmtDate(v.date)} · ${Object.keys(v.files).map(k => k.toUpperCase()).join(' + ')}</div>
            <div style="margin-top:4px">${doneOn(v.id).length ? doneOn(v.id).map(p => `<span class="pill ok">${PLAT[p]}</span>`).join(' ') : '<span class="pill warn">noch nicht hochgeladen</span>'}</div></div>
        </div>`;
    const folder = f => `
      <div class="card" style="padding:0;overflow:hidden">
        <div class="row" data-folder="${esc(f.id)}" style="padding:14px 16px;cursor:pointer">
          <span style="font-size:26px">${f.fertig ? '✅' : '📁'}</span>
          <div class="grow"><b>${esc(f.title)}</b><div class="mute small">${f.uploaded} von ${f.total} ${f.serie ? 'Folgen' : 'Videos'} hochgeladen${f.missing ? ` · ${f.missing} noch nicht produziert` : ''}</div>
            <div class="dbar" style="height:6px;margin:6px 0 0;background:var(--card2)"><i style="display:block;height:100%;width:${f.total ? 100 * f.uploaded / f.total : 0}%;background:${f.fertig ? 'var(--green)' : 'var(--accent)'};border-radius:99px"></i></div></div>
          <span class="pill ${f.fertig ? 'ok' : ''}">${f.fertig ? 'fertig' : open[f.id] ? '▲' : '▼'}</span></div>
        ${open[f.id] ? `<div class="list" style="padding:0 16px 8px">${f.videos.map(row).join('') || '<div class="mute small" style="padding:8px 0">Noch keine fertige Folge.</div>'}</div>` : ''}
      </div>`;
    if (!D.videos.length) return '<div class="empty">Noch keine fertigen Videos (Reelwerk zeigt nur Videos ab dem 1. Dezember).</div>';
    return `${POSTING ? '<h2>Wann posten?</h2>' + postingNowHTML(POSTING, PNOW_PLAT) : ''}${active.map(folder).join('') || '<div class="empty">Alles hochgeladen. 🎉</div>'}
      ${done.length ? `<h2>Fertig (${done.length})</h2>${done.map(folder).join('')}` : ''}`;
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
  const tot = +r.headers.get('content-length') || 0, rd = r.body && r.body.getReader ? r.body.getReader() : null; let b;
  if (rd) { const parts = []; let got = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length;   // progress for the user
      const el = document.getElementById('prep'); if (el && tot) el.textContent = `Video wird geladen … ${Math.round(100 * got / tot)} %`; }
    b = new Blob(parts, { type: 'video/mp4' }); } else b = await r.blob();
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
      <button class="btn tiktok" data-share="tiktok">TikTok öffnen</button>
      <button class="btn insta" data-share="instagram">Instagram öffnen</button>
      <button class="btn" data-share="youtube" style="background:#e62117;color:#fff">YouTube öffnen</button>
    </div>
    <div class="mute small" id="prep" style="margin-top:8px">Video wird vorbereitet …</div>
    ${v.note ? `<div class="pill warn" style="margin-top:10px">${esc(v.note)}</div>` : ''}
    <h2>Caption TikTok / Instagram</h2>
    <div class="caption">${esc(v.captions.tiktok)}</div>
    <div class="btns"><button class="btn ghost" data-copy="tiktok">Caption kopieren</button></div>
    ${v.captions.youtube_title ? `<h2>YouTube-Titel</h2><div class="caption">${esc(v.captions.youtube_title)}</div><div class="btns"><button class="btn ghost" data-copy="youtube_title">Titel kopieren</button></div>` : ''}
    <h2>Status</h2>
    <div class="card">${['tiktok', 'instagram', 'youtube'].map(p => `
      <div class="row" style="padding:6px 0"><span class="grow">${PLAT[p]}</span>
        ${done[p] ? `<span class="pill ok">am ${new Date(done[p]).toLocaleDateString('de-DE')}</span> <button class="pill" data-undo="${p}">zurück</button>` : `<button class="pill" data-mark="${p}">als veröffentlicht markieren</button>`}</div>`).join('')}</div>`);
  const body = $('#sheet-body');
  body.dataset.id = v.id; body.dataset.lang = lang;
  prepare(v, lang).then(() => {
    if (body.dataset.id !== v.id) return;
    $('#prep').textContent = 'Bereit: Ein Tipp kopiert die Caption und öffnet das Teilen-Menü mit dem Video.';
  }).catch(e => { $('#prep').textContent = 'Video konnte nicht geladen werden: ' + e.message; });
}
async function share(plat) {
  const body = $('#sheet-body'), v = D.videos.find(x => x.id === body.dataset.id), lang = body.dataset.lang;
  const file = prepared[v.id + '|' + lang];
  if (!file) { toast('Video lädt noch – gleich nochmal tippen (Fortschritt unter den Buttons)'); prepare(v, lang).catch(() => {}); return; }   // the share sheet must open inside the tap, so the file has to be ready
  const cap = plat === 'youtube' ? (v.captions.youtube_title || v.captions.tiktok) : (v.captions[plat] || v.captions.tiktok);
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
  const t = e.target.closest('button, [data-video], [data-story], [data-go], [data-folder]'); if (!t) return;   // 03.12.: [data-folder] was missing, folders could not be opened
  if (t.dataset.tab) { tab = t.dataset.tab; render(); if (tab === 'publish' && SB) Promise.all([loadCloud(), loadPosting()]).then(() => { if (tab === 'publish') render(); }).catch(() => {}); }   // newly released videos show up without restarting the app
  else if (t.dataset.go) { tab = t.dataset.go; render(); }
  else if (t.dataset.filter) { TABS.publish.filter = t.dataset.filter; render(); }
  else if (t.dataset.folder) { const o = TABS.publish.open = TABS.publish.open || {}; o[t.dataset.folder] = !o[t.dataset.folder]; const y = scrollY; render(); scrollTo(0, y); }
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
      await loadCloud(); await loadPosting();
    } else await loadLocal();
  } catch (e) { view.innerHTML = `<div class="empty">Daten konnten nicht geladen werden.<br>${esc(e.message)}</div>`; return; }
  document.querySelector('.tabs').hidden = false;
  await loadQuality();
  render();
}
boot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- Quality Control Center + Character Voice Library (02.12.2026) ----------
// Shows only what the production tools really wrote: productions/*.json (status), the Quality-Control-Bot report
// (videos/<name>.qc.json), the Voice Lock (audio/cast.json) and voices/library.json. Nothing here is computed in the app.
const QC = { productions: [], voices: {}, master: null, confirmed: null, err: '' };
const ST_CLS = { 'READY TO PUBLISH': 'ok', 'QUALITY APPROVED': 'ok', 'PUBLISHED': 'ok', 'ISSUES DETECTED': 'off', 'REVISION REQUIRED': 'off', 'UNDER REVIEW': 'warn', 'RE-RENDERING': 'warn', 'RENDERING': 'warn', 'AUDIO GENERATION': 'warn', 'VOICE ASSIGNMENT': 'warn', 'IN PRODUCTION': 'warn' };
const Q_CLS = { 'PASS': 'ok', 'NOT APPLICABLE': 'ok', 'FAIL': 'off', 'NEEDS MANUAL REVIEW': 'warn', 'NOT TESTABLE': 'warn' };
async function loadQuality() {
  QC.err = '';
  try {
    if (!SB) {
      const [q, v] = await Promise.all(['data/quality.json', 'data/voices.json'].map(u => fetch(u, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null)));
      QC.productions = q ? q.productions : []; QC.voices = v ? v.voices : {}; QC.master = v && v.master; QC.confirmed = v && v.master_bestaetigt;
    } else {
      const [q, v] = await Promise.all([SB.from('production_status').select('data').order('id', { ascending: false }), SB.from('voice_library').select('data')]);
      if (q.error || v.error) throw (q.error || v.error);
      QC.productions = q.data.map(r => r.data);
      QC.voices = Object.fromEntries(v.data.map(r => [r.data.id, r.data]));
      const m = Object.values(QC.voices).find(x => x.is_master); QC.master = m && m.id; QC.confirmed = m && m.master_bestaetigt;
      const paths = Object.values(QC.voices).map(x => x.sample_path).filter(Boolean);
      if (paths.length) { const sg = await SB.storage.from('videos').createSignedUrls(paths, 6 * 3600); (sg.data || []).forEach(x => { const vv = Object.values(QC.voices).find(y => y.sample_path === x.path); if (vv) vv.sample = x.signedUrl; }); }
    }
  } catch (e) { QC.err = /does not exist|PGRST205|schema cache/.test(e.message || '') ? 'Die Tabellen für Qualität und Stimmen fehlen noch: app/supabase/quality.sql einmal im Supabase SQL Editor ausführen.' : (e.message || String(e)); }
}
TABS.quality = function () {
  title.textContent = 'Qualität';
  const f = TABS.quality.seg || 'center';
  const seg = `<div class="seg"><button data-qseg="center" class="${f === 'center' ? 'on' : ''}">Quality Control</button><button data-qseg="voices" class="${f === 'voices' ? 'on' : ''}">Stimmen</button></div>`;
  if (QC.err) return seg + `<div class="card small" style="border:1px solid #ffb74d">${esc(QC.err)}</div>`;
  return seg + (f === 'center' ? qcCenter() : voiceLibrary());
};
function qcCenter() {
  if (!QC.productions.length) return '<div class="empty">Noch keine Produktion mit Status.</div>';
  return QC.productions.map(p => {
    const q = p.qc, rel = p.status === 'READY TO PUBLISH' || p.status === 'PUBLISHED';
    const nFail = q ? q.fehler_gesamt : null;
    return `<div class="card" data-qc="${esc(p.video)}" style="cursor:pointer">
      <div class="row"><b class="grow">${esc(p.video)}</b><span class="pill ${ST_CLS[p.status] || ''}">${esc(p.status || '–')}</span></div>
      <div class="mute small" style="margin-top:4px">${esc(p.detail || '')}</div>
      <div class="row small" style="margin-top:8px;gap:6px;flex-wrap:wrap">
        <span class="pill">${p.cast ? p.cast.length + ' Charaktere' : 'Stimmen nicht zugewiesen'}</span>
        <span class="pill ${p.cast && p.cast.every(c => c.locked) ? 'ok' : 'off'}">Voice Lock ${p.cast && p.cast.every(c => c.locked) ? 'aktiv' : 'fehlt'}</span>
        ${q ? `<span class="pill ${q.ergebnis === 'APPROVED' ? 'ok' : 'off'}">QC ${esc(q.ergebnis)}</span><span class="pill">${nFail} Fehler</span>` : '<span class="pill warn">QC noch nicht gelaufen</span>'}
        <span class="pill">${p.ueberarbeitungen || 0} Überarbeitungen</span>
        <span class="pill ${rel ? 'ok' : 'off'}">Upload ${rel ? 'freigegeben' : 'gesperrt'}</span>
      </div></div>`;
  }).join('');
}
function qcSheet(id) {
  const p = QC.productions.find(x => x.video === id); if (!p) return;
  const q = p.qc, row = (k, v) => `<div class="row" style="padding:3px 0;align-items:flex-start"><span class="mute" style="width:42%">${k}</span><span class="grow">${v}</span></div>`;
  openSheet(`
    <div class="title2" style="font-size:18px;padding-right:40px">${esc(id)}</div>
    <div style="margin:6px 0"><span class="pill ${ST_CLS[p.status] || ''}">${esc(p.status)}</span> <span class="mute small">${p.aktualisiert ? new Date(p.aktualisiert).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : ''}</span></div>
    <div class="card small">${row('Produktionsschritt', esc(p.detail || '–'))}${row('Überarbeitungen', p.ueberarbeitungen || 0)}
      ${row('Veröffentlichung', p.status === 'READY TO PUBLISH' ? `freigegeben (sha256 ${esc((p.release || {}).sha256 || '').slice(0, 12)})` : 'gesperrt')}
      ${q ? row('Geprüfte Datei', `${esc(q.datei)}<br><span class="mute">sha256 ${esc(q.sha256.slice(0, 16))}… · ${new Date(q.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span>`) : ''}
      ${row('MASTER VOICE', q && q.master_voice_bestaetigt ? '✅ von Rawaz bestätigt' : '❌ noch nicht bestätigt')}</div>
    <h2>Stimmen (Voice Lock)</h2>
    <div class="card small">${(p.cast || []).map(c => `<div class="row" style="padding:4px 0"><span class="grow"><b>${esc(c.name || c.who)}</b> <span class="mute">${esc(c.rolle || '')} · ${c.zeilen.length} Zeilen</span></span><span class="pill ${c.locked ? 'ok' : 'off'}">${esc(c.voicestudio_id || '–')}</span></div>`).join('') || '<span class="mute">noch nicht zugewiesen</span>'}</div>
    ${p.speech ? `<h2>Natural Speech Flow</h2><div class="card small">${row('Passagen', p.speech.passagen.length + ' (zusammenhängend erzeugt)')}${row('Lange Pausen gekürzt', p.speech.pausen_gekuerzt.length)}${row('Längste Lücke', Math.max(...p.speech.luecken).toFixed(2) + ' s')}${row('Länge', p.speech.gesamt_s + ' s')}</div>` : ''}
    ${q ? `<h2>Bewertung (12 Kategorien, keine Durchschnitte)</h2>
    ${Object.values(q.kategorien).map(c => `<div class="card small">
      <div class="row"><b class="grow">${esc(c.kategorie)}</b><span class="pill ${Q_CLS[c.status] || ''}">${esc(c.status)}</span></div>
      ${c.fehler.map(e => `<div style="margin-top:6px;color:#ff8a80">✗ ${e.zeit ? `<b>${esc(e.zeit)}</b> ` : ''}${esc(e.fehler)}${e.korrektur ? `<div class="mute">→ ${esc(e.korrektur)}</div>` : ''}</div>`).join('')}
      ${c.manuell.concat(c.nicht_testbar, c.nicht_anwendbar || []).map(m => `<div class="mute" style="margin-top:6px">? ${esc(m)}</div>`).join('')}
      ${c.geprueft.length ? `<details style="margin-top:6px"><summary class="mute">geprüft (${c.geprueft.length})</summary>${c.geprueft.map(n => `<div class="mute">• ${esc(n)}</div>`).join('')}</details>` : ''}
    </div>`).join('')}` : '<div class="card mute small">Der Quality-Control-Bot ist für dieses Video noch nicht gelaufen.</div>'}
    <h2>Verlauf</h2>
    <div class="card small">${(p.historie || []).slice().reverse().map(h => `<div class="row" style="padding:3px 0"><span class="mute" style="width:38%">${new Date(h.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span><span class="grow"><b>${esc(h.status)}</b> ${esc(h.detail || '')}</span></div>`).join('')}</div>`);
}
function voiceLibrary() {
  const V = Object.values(QC.voices); if (!V.length) return '<div class="empty">Noch keine Stimmen in der Library.</div>';
  V.sort((a, b) => (b.id === QC.master) - (a.id === QC.master));
  return V.map(v => `<div class="card">
    <div class="row"><b class="grow">${v.id === QC.master ? '⭐ ' : ''}${esc(v.name)}</b><span class="pill ${v.locked ? 'ok' : 'off'}">${v.locked ? '🔒 gesperrt' : 'offen'}</span></div>
    <div class="mute small" style="margin-top:4px">${esc(v.rolle || '')}${v.id === QC.master ? ` · MASTER VOICE ${QC.confirmed ? '(bestätigt)' : '(noch nicht von dir bestätigt)'}` : ''}</div>
    <div class="small" style="margin-top:6px">${esc([v.profil && v.profil.geschlecht, v.profil && v.profil.alter, v.profil && v.profil.persoenlichkeit].filter(Boolean).join(' · '))}</div>
    ${v.sample ? `<audio controls preload="none" src="${esc(v.sample)}" style="width:100%;margin-top:8px"></audio>` : '<div class="mute small" style="margin-top:6px">Keine Hörprobe</div>'}
    <details style="margin-top:6px"><summary class="small">Einstellungen</summary><div class="small mute">
      Voice ID ${esc(v.voicestudio_id)} (${esc(v.voicestudio_name)}) · Modell ${esc(v.tts_model)} · ${esc(v.kind)}<br>
      Seed ${esc(v.seed)} · Tempo ${esc(v.stretch)} · Tonhöhe ${esc(v.messung.f0_median_hz)} Hz (Spanne ${esc(v.messung.f0_spanne_hz)} Hz) · Helligkeit ${esc(v.messung.helligkeit_hz)} Hz<br>
      Akzent ${esc(v.profil && v.profil.akzent || '–')} · Ausdruck ${esc(v.profil && v.profil.ausdruck || '–')}<br>
      ${v.verwendungen.length} Videos${v.zuletzt ? ', zuletzt ' + new Date(v.zuletzt).toLocaleDateString('de-DE') : ''}: ${esc(v.verwendungen.join(', '))}</div></details>
    <details style="margin-top:6px"><summary class="small">Ändern</summary>
      <form class="vchange" data-voice="${esc(v.id)}" style="margin-top:6px"><select name="field"><option value="seed">Seed</option><option value="stretch">Tempo (0,8–1,2)</option><option value="beschreibung">Beschreibung</option><option value="hoerprobe_text">Text der Hörprobe</option></select>
      <input name="value" required placeholder="neuer Wert"><div class="btns"><button class="btn ghost">Änderung anfordern</button></div>
      <div class="mute small">Ändert nur diese Stimme. Der PC wendet es beim nächsten Abgleich an; danach muss das Video neu geprüft werden.</div></form></details>
  </div>`).join('');
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-qseg], [data-qc]'); if (!t) return;
  if (t.dataset.qseg) { TABS.quality.seg = t.dataset.qseg; render(); } else qcSheet(t.dataset.qc);
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('.vchange'); if (!f) return; e.preventDefault();
  if (!SB) { toast(`Lokal: python tools/voice/library.py change ${f.dataset.voice} ${f.field.value} "${f.value.value}"`, 6000); return; }
  const r = await SB.from('voice_change_requests').insert({ voice_id: f.dataset.voice, field: f.field.value, value: f.value.value });
  toast(r.error ? 'Ging nicht: ' + r.error.message : 'Änderung angefordert – nur diese Stimme wird geändert');
});

