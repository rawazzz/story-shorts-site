// ---------- REELWERK AI DIRECTOR: Viral Score Dashboard + Live Video Monitor (02.12.2026) ----------
// Shows only what tools/director.py measured (table director / data/director.json). Nothing is scored in the app.
// Live: while the tab is open the data is re-read every 5 s; every value shows when it was last checked.
'use strict';
const DIR = { list: [], sel: null, err: '', worker: null, requests: [], loadedAt: null, timer: null };
const DLAB = { hook: 'Hook', story: 'Story', animation: 'Animation', audio: 'Audio', retention: 'Retention', actions: 'Handlungen', emotion: 'Emotional Impact', shareability: 'Shareability' };
const PH_ICON = { ok: '✅', warn: '⚠️', fail: '❌', offen: '○', laeuft: '⏳' };
const dAgo = iso => { if (!iso) return '–'; const s = (Date.now() - new Date(iso).getTime()) / 1000; return s < 60 ? `vor ${Math.max(0, s | 0)} s` : s < 3600 ? `vor ${(s / 60) | 0} min` : s < 86400 ? `vor ${(s / 3600) | 0} h` : new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }); };
const dBand = v => v == null ? '' : v >= 10 ? 'Höchste Qualitätsstufe (nach unserem System)' : v >= 8 ? 'Sehr starkes Potenzial' : v >= 6 ? 'Solide, verbesserungsbedürftig' : v >= 4 ? 'Unterdurchschnittlich' : 'Schwach';

async function loadDirector() {
  DIR.err = '';
  try {
    if (!SB) {
      const r = await fetch('data/director.json', { cache: 'no-cache' }); const j = r.ok ? await r.json() : { director: [] };
      DIR.list = j.director || []; DIR.worker = null;
    } else {
      const r = await SB.from('director').select('id,data,updated_at').order('id', { ascending: false });
      if (r.error) throw r.error;
      DIR.worker = (r.data.find(x => x.id === '_worker') || {}).updated_at || null;
      DIR.list = r.data.filter(x => x.id !== '_worker').map(x => ({ ...x.data, _cloud: x.updated_at }));
      const rv = DIR.list.filter(d => d.review_kopie).map(d => d.review_kopie.pfad);   // review copies of finished, not yet approved videos
      if (rv.length) { const sg = await SB.storage.from('videos').createSignedUrls(rv, 6 * 3600); (sg.data || []).forEach(x => { const d = DIR.list.find(y => y.review_kopie && y.review_kopie.pfad === x.path); if (d) d._reviewUrl = x.signedUrl; }); }
      const q = await SB.from('director_requests').select('*').order('id', { ascending: false }).limit(20);
      DIR.requests = q.error ? [] : q.data;
    }
    DIR.loadedAt = new Date().toISOString();
    if (!DIR.sel || !DIR.list.find(d => d.video === DIR.sel)) DIR.sel = (DIR.list.find(d => d.review_kopie) || DIR.list.find(d => d.analyse) || DIR.list[0] || {}).video || null;
  } catch (e) { DIR.err = /does not exist|PGRST205|schema cache/.test(e.message || '') ? 'Die Director-Tabellen fehlen noch: app/supabase/director.sql einmal im Supabase SQL Editor ausführen. Bis dahin zeigt die App nichts Live.' : (e.message || String(e)); }
}

function ring(v) {
  const r = 78, c = 2 * Math.PI * r, k = v == null ? 0 : Math.max(0, Math.min(1, v / 10));
  return `<svg class="dring" viewBox="0 0 200 200"><defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c084fc"/><stop offset="1" stop-color="#6d28d9"/></linearGradient></defs>
    <circle cx="100" cy="100" r="${r}" class="dtrack"/><circle cx="100" cy="100" r="${r}" class="dval" stroke-dasharray="${c}" stroke-dashoffset="${c}" data-off="${c * (1 - k)}" transform="rotate(-90 100 100)"/>
    <text x="100" y="104" class="dnum" data-to="${v ?? ''}">${v == null ? '–' : '0.0'}</text><text x="100" y="132" class="dden">/ 10</text></svg>`;
}
function chart(hist) {
  if (!hist || hist.length < 2) return '<div class="mute small">Verlauf entsteht mit jeder weiteren Analyse.</div>';
  const W = 320, H = 110, n = hist.length, x = i => 14 + i * (W - 28) / (n - 1), y = v => H - 12 - (v / 10) * (H - 24);
  const pts = hist.map((h, i) => `${x(i)},${y(h.viral)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" class="dchart">${[2, 4, 6, 8, 10].map(g => `<line x1="10" x2="${W - 6}" y1="${y(g)}" y2="${y(g)}" class="dgrid"/><text x="0" y="${y(g) + 3}" class="dax">${g}</text>`).join('')}
    <polyline points="${pts}" class="dline"/>${hist.map((h, i) => `<circle cx="${x(i)}" cy="${y(h.viral)}" r="3.5" class="ddot"><title>${esc(h.zeit)} · ${esc(h.anlass)} · ${h.viral}</title></circle>`).join('')}</svg>
    <div class="mute small">${esc(new Date(hist[0].zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }))} → ${esc(new Date(hist[n - 1].zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }))} · ${n} Analysen</div>`;
}
function monitor(d) {
  const lv = d.live || {}, fresh = lv.zeit && (Date.now() - new Date(lv.zeit).getTime()) < 60000, a = d.analyse || {};
  const running = fresh && lv.prozent != null && lv.prozent < 100;
  return `<div class="dcard">
    <div class="row"><b class="grow">LIVE VIDEO MONITOR</b><span class="dlive ${fresh ? 'on' : ''}">${fresh ? '● LIVE' : '○ keine neuen Daten'}</span></div>
    <div class="dkv"><span>Phase</span><b>${esc(lv.phase || '–')}</b></div>
    <div class="dkv"><span>Szene</span><b>${esc(lv.szene || '–')}</b></div>
    <div class="dkv"><span>Fortschritt</span><b>${lv.prozent != null ? lv.prozent + ' %' : '–'}</b></div>
    ${lv.prozent != null ? `<div class="dbar"><i style="width:${lv.prozent}%"></i></div>` : ''}
    <div class="dkv"><span>Letztes Ereignis</span><b>${dAgo(lv.zeit)} <span class="mute">(${esc(lv.quelle || '–')})</span></b></div>
    <div class="dkv"><span>Letzte Analyse</span><b>${dAgo(a.zeit)}${a.sha256 ? ` <span class="mute">· Datei ${esc(a.sha256.slice(0, 10))}</span>` : ''}</b></div>
    ${SB ? `<div class="dkv"><span>PC-Worker</span><b>${DIR.worker ? dAgo(DIR.worker) : 'nicht aktiv'}</b></div>` : ''}
    ${running ? '<div class="mute small">Scores werden nach dem Rendern am fertigen Video neu gemessen – während des Renderns gibt es keine Bildanalyse.</div>' : ''}
  </div>`;
}
TABS.director = function () {
  title.textContent = 'AI Director';
  if (DIR.err) return `<div class="dir"><div class="dcard small" style="border:1px solid #a78bfa">${esc(DIR.err)}</div></div>`;
  if (!DIR.list.length) return '<div class="dir"><div class="empty">Noch keine Director-Analyse. Am PC: python tools/director.py analyze &lt;reel&gt;</div></div>';
  const d = DIR.list.find(x => x.video === DIR.sel) || DIR.list.find(x => x.review_kopie && x.freigabe_offen !== false) || DIR.list[0], a = d.analyse;
  const pick = `<div class="dpick">${DIR.list.map(x => `<button data-dsel="${esc(x.video)}" class="${x.video === d.video ? 'on' : ''}">${x.review_kopie && x.freigabe_offen !== false ? '🎬 ' : ''}${esc(x.video.replace(/^\d{4}-\d{2}-\d{2}-/, ''))}<i>${x.analyse ? x.analyse.viral_score : '–'}</i></button>`).join('')}</div>`;
  const reqs = DIR.requests.filter(r => r.video_id === d.video).slice(0, 3);
  return `<div class="dir">${pick}
    ${d.review_kopie && d.freigabe_offen !== false ? `<h2>🎬 Review – wartet auf deine Freigabe</h2><div class="dcard">
      ${d._reviewUrl ? `<video class="player" controls playsinline preload="metadata" src="${esc(d._reviewUrl)}"></video>` : '<div class="mute small">Video wird geladen …</div>'}
      <div class="mute small" style="margin:6px 0">Fertig produziert ${dAgo(d.review_kopie.zeit)} · VIRAL SCORE ${a ? a.viral_score : '–'} · alle automatischen Prüfungen bestanden. Erst nach deiner Freigabe erscheint es unter „Veröffentlichen“.</div>
      <input id="dnote" placeholder="Notiz (optional, z. B. was geändert werden soll)">
      <div class="btns" style="grid-template-columns:1fr 1fr"><button class="btn dbtn" data-dreq="freigabe">✅ Freigeben</button><button class="btn ghost" data-dreq="ablehnen">Ablehnen</button></div></div>` : ''}
    <div class="dhero">${ring(a ? a.viral_score : null)}
      <div class="dhl">VIRAL SCORE</div><div class="mute small">${esc(dBand(a && a.viral_score))}</div>
      ${a ? `<div class="dsub2"><span>Produktionsqualität <b>${a.produktionsqualitaet}</b></span><span>Potenzial-Score <b>${a.potenzial_score}</b></span></div>` : ''}
      ${a && a.deckel.length ? a.deckel.map(c => `<div class="dcap">Gedeckelt auf ${c.max}: ${esc(c.grund)}</div>`).join('') : ''}
      <div class="mute small" style="margin-top:6px">Eine 10 heißt: nach unseren Messkriterien bestmöglich optimiert – keine Garantie für Viralität. ${esc((d.kalibrierung || {}).status || '')}</div>
    </div>
    ${a ? `<div class="dcard">${Object.keys(DLAB).map(k => `<div class="dsc" data-dk="${k}"><span>${DLAB[k]}</span><div class="dbar"><i style="width:${(a.scores[k] ?? 0) * 10}%"></i></div><b>${a.scores[k] ?? 'n/a'}</b></div>`).join('')}
      <div class="mute small">Antippen für jedes Kriterium mit Messwert und Beleg.</div></div>
    <h2>Die 3 größten Schwachstellen</h2>
    ${a.schwaechen.length ? a.schwaechen.map((w, i) => `<div class="dcard dweak"><div class="row"><b class="grow">${i + 1}. ${esc(w.bereich)}: ${esc(w.kriterium)}</b>${w.zeit ? `<span class="pill">${esc(w.zeit)}</span>` : ''}</div>
      <div class="mute small">${esc(w.beleg)} · ${esc(w.art)}</div><div class="dfix">→ ${esc(w.fix || '')}</div></div>`).join('') : '<div class="dcard mute">Keine Schwachstelle gemessen.</div>'}` : ''}
    <div class="btns"><button class="btn dbtn" data-dreq="analyse">Analyse jetzt</button><button class="btn ghost" data-dreq="zyklus">Verbesserungszyklus starten</button></div>
    ${reqs.length ? `<div class="dcard small">${reqs.map(r => `<div class="dkv"><span>${esc(r.aktion)} · ${dAgo(r.created_at)}</span><b>${esc(r.status)}${r.result ? ' – ' + esc(r.result) : ''}</b></div>`).join('')}</div>` : ''}
    <h2>Live</h2>${monitor(d)}
    <h2>Verlauf</h2><div class="dcard">${chart(d.verlauf)}</div>
    <h2>Produktionsphasen (12)</h2><div class="dcard small">${Object.entries(d.phasen || {}).map(([n, p]) => `<div class="dph"><span>${PH_ICON[p.status] || '○'}</span><div class="grow"><b>${n}. ${esc(p.phase)}</b>${p.score != null ? ` <span class="pill">${p.score}</span>` : ''}<div class="mute">${esc(p.befund)}</div>${p.fix ? `<div class="dfix">→ ${esc(p.fix)}</div>` : ''}</div><span class="mute">${dAgo(p.geprueft)}</span></div>`).join('') || '<span class="mute">Noch nicht geprüft.</span>'}</div>
    ${d.uebergabe ? `<h2>Übergabe an Claude (${d.uebergabe.aufgaben.length})</h2><div class="dcard small">${d.uebergabe.aufgaben.slice(0, 8).map(t => `<div style="margin:6px 0"><b>${esc(t.bereich.toUpperCase())} ${t.score ?? ''}/10</b> – ${esc(t.kriterium)}: <span class="mute">${esc(t.beleg)}</span><div class="dfix">→ ${esc(t.aenderung)}</div></div>`).join('')}<div class="mute">${dAgo(d.uebergabe.zeit)}</div></div>` : ''}
    <h2>Bot-Aktivität</h2><div class="dcard small">${(d.aktivitaet || []).slice(-10).reverse().map(x => `<div class="dkv"><span>${dAgo(x.zeit)}</span><b>${esc(x.text)}</b></div>`).join('') || '<span class="mute">–</span>'}</div>
    <h2>Echte Zahlen nach dem Posten</h2>
    <form class="dcard dperf" data-v="${esc(d.video)}"><select name="platform"><option value="tiktok">TikTok</option><option value="instagram">Instagram</option><option value="youtube">YouTube</option></select>
      <input name="views" inputmode="numeric" placeholder="Views" required><input name="likes" inputmode="numeric" placeholder="Likes"><input name="comments" inputmode="numeric" placeholder="Kommentare"><input name="shares" inputmode="numeric" placeholder="Shares">
      <button class="btn ghost">Zahlen speichern</button><div class="mute small">Ab 8 Videos mit Zahlen vergleicht der Director seine Scores mit der Realität (Spearman).</div></form>
    <div class="mute small" style="text-align:center;margin:12px 0">Daten geladen ${dAgo(DIR.loadedAt)}</div>
  </div>`;
};
function dirSheet(k) {
  const d = DIR.list.find(x => x.video === DIR.sel); if (!d || !d.analyse) return;
  openSheet(`<div class="title2" style="font-size:18px">${DLAB[k]}: ${d.analyse.scores[k] ?? 'n/a'}/10</div><div class="mute small">${esc(d.video)} · ${dAgo(d.analyse.zeit)}</div>
    ${d.analyse.details[k].map(i => `<div class="card small"><div class="row"><b class="grow">${esc(i.kriterium)}</b><span class="pill ${i.punkte == null ? '' : i.punkte >= i.max ? 'ok' : i.punkte > 0 ? 'warn' : 'off'}">${i.punkte == null ? 'n. a.' : `${i.punkte}/${i.max}`}</span></div>
      <div class="mute">${esc(i.beleg)}${i.zeit ? ' · ' + esc(i.zeit) : ''} · <i>${esc(i.art)}</i></div>${i.punkte != null && i.punkte < i.max && i.fix ? `<div class="dfix">→ ${esc(i.fix)}</div>` : ''}</div>`).join('')}`);
}
function animateDir() {
  document.querySelectorAll('.dval').forEach(c => requestAnimationFrame(() => { c.style.strokeDashoffset = c.dataset.off; }));
  document.querySelectorAll('.dnum').forEach(t => { const to = parseFloat(t.dataset.to); if (isNaN(to)) return; const t0 = performance.now();
    const step = n => { const k = Math.min(1, (n - t0) / 900); t.textContent = (to * (1 - Math.pow(1 - k, 3))).toFixed(1); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); });
}
// ---------- finished videos waiting for approval, on top of "Veröffentlichen" (Rawaz 03.12.: he looked there and found nothing) ----------
const pubOpen = id => DIR.requests.find(r => r.video_id === id && ['offen', 'laeuft'].includes(r.status));
function pubReviews() {
  const L = DIR.list.filter(d => d.review_kopie); if (!L.length) return '';
  return `<h2>🎬 Wartet auf deine Freigabe (${L.length})</h2>` + L.map(d => { const b = pubOpen(d.video);
    return `<div class="card"><b>${esc(d.video.replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/-/g, ' '))}</b> <span class="pill">${d.analyse ? d.analyse.viral_score : '–'}/10</span>
      ${d._reviewUrl ? `<video class="player" controls playsinline preload="metadata" src="${esc(d._reviewUrl)}#t=1.5"></video>` : '<div class="mute small">Video konnte nicht geladen werden – Tab neu öffnen.</div>'}
      ${b ? '<div class="mute small" style="margin-top:8px">Wird gerade verarbeitet …</div>' : `<input data-pnote="${esc(d.video)}" placeholder="Was soll geändert werden? (nur bei Ablehnen nötig)">
      <div class="btns" style="grid-template-columns:1fr 1fr"><button class="btn dbtn" data-pub="freigabe" data-vid="${esc(d.video)}">✅ Freigeben</button><button class="btn ghost" data-pub="ablehnen" data-vid="${esc(d.video)}">Ablehnen</button></div>`}</div>`; }).join('');
}
const _publish = TABS.publish;
TABS.publish = function () { return pubReviews() + _publish.call(TABS); };
const pubBusy = () => [...document.querySelectorAll('#view video')].some(v => !v.paused || (v.classList.contains('player') && v.currentTime > 2)) || !!(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.pnote);
async function pubRefresh() { await Promise.all([loadDirector(), loadCloud().catch(() => {})]); if (tab === 'publish' && $('#sheet').hidden && !pubBusy()) { const y = scrollY; render(); scrollTo(0, y); } }
document.addEventListener('click', async e => {
  const tb = e.target.closest('[data-tab="publish"]'); if (tb && SB) { pubRefresh(); return; }
  const t = e.target.closest('[data-pub]'); if (!t || !SB) return;
  const id = t.dataset.vid, note = ((document.querySelector(`[data-pnote="${id}"]`) || {}).value || '').trim() || null;
  if (t.dataset.pub === 'ablehnen' && !note) { toast('Bitte kurz notieren, was nicht passt'); return; }
  t.disabled = true;
  const r = await SB.from('director_requests').insert({ video_id: id, aktion: t.dataset.pub, note });
  if (r.error) { t.disabled = false; toast('Ging nicht: ' + r.error.message); return; }
  toast(t.dataset.pub === 'freigabe' ? 'Freigegeben – erscheint gleich unten im Ordner' : 'Abgelehnt – wird überarbeitet');
  await pubRefresh(); let n = 0; const iv = setInterval(async () => { await pubRefresh(); if (++n > 20 || !pubOpen(id)) clearInterval(iv); }, 10000);   // until the PC is done
});
// tab hooks: animate on render, poll every 5 s while the Director tab is open (no sheet open)
const _render = render;
render = function () { if (tab === 'publish' && SB && !DIR.pubLoaded) { DIR.pubLoaded = true; setTimeout(pubRefresh, 0); } if (tab === 'director' && !DIR.loadedAt) { loadDirector().then(render); return; } _render(); if (tab === 'director') { animateDir(); clearInterval(DIR.timer); DIR.timer = setInterval(async () => { if (tab !== 'director' || !$('#sheet').hidden) return; const v = document.querySelector('.dir video'); if ((v && (!v.paused || v.currentTime > 0)) || (document.activeElement && document.activeElement.id === 'dnote')) return; const y = scrollY; await loadDirector(); view.innerHTML = TABS.director(); scrollTo(0, y); document.querySelectorAll('.dval').forEach(c => c.style.strokeDashoffset = c.dataset.off); document.querySelectorAll('.dnum').forEach(t => { if (t.dataset.to) t.textContent = parseFloat(t.dataset.to).toFixed(1); }); }, 5000); } else clearInterval(DIR.timer); };
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-dsel], [data-dk], [data-dreq]'); if (!t) return;
  if (t.dataset.dsel) { DIR.sel = t.dataset.dsel; render(); return; }
  if (t.dataset.dk) { dirSheet(t.dataset.dk); return; }
  if (t.dataset.dreq) {
    if (!SB) { toast(`Lokal am PC: python tools/director.py ${t.dataset.dreq === 'zyklus' ? 'loop' : 'analyze'} ${DIR.sel}`, 6000); return; }
    t.disabled = true;
    const note = ($('#dnote') || {}).value || null;
    if (t.dataset.dreq === 'ablehnen' && !note) { t.disabled = false; toast('Bitte kurz notieren, was nicht passt'); return; }
    const r = await SB.from('director_requests').insert({ video_id: DIR.sel, aktion: t.dataset.dreq, note });
    toast(r.error ? 'Ging nicht: ' + r.error.message : (DIR.worker && Date.now() - new Date(DIR.worker).getTime() < 120000 ? (t.dataset.dreq === 'freigabe' ? 'Freigegeben – in ca. 1 Min. unter „Veröffentlichen“' : 'Angefordert – der PC arbeitet es gleich ab') : 'Angefordert – wird verarbeitet, sobald der PC an ist'), 5000);
    await loadDirector(); render();
  }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('.dperf'); if (!f) return; e.preventDefault();
  const n = k => f[k].value ? parseInt(f[k].value.replace(/\D/g, ''), 10) : null;
  if (!SB) { toast('Nur im Cloud-Modus (eingeloggt) speicherbar'); return; }
  const r = await SB.from('video_performance').upsert({ video_id: f.dataset.v, platform: f.platform.value, views: n('views'), likes: n('likes'), comments: n('comments'), shares: n('shares'), measured_at: new Date().toISOString() });
  toast(r.error ? 'Ging nicht: ' + r.error.message : 'Gespeichert – fließt in die Kalibrierung ein');
});
