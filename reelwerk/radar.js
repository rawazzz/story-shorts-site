// Reelwerk Trend Radar: reads the radar tables in Supabase (filled by tools/radar/radar.py + the Claude research runs).
// Nothing here is simulated: every number, status and activity row comes from the database.
'use strict';
const R = { data: null, err: null, loading: false };
const STATUS_DE = { newly_discovered: 'Neu entdeckt', tracking: 'Wird beobachtet', growing: 'Wächst', trending: 'Stark im Trend', peaking: 'Am Höhepunkt', declining: 'Fällt', saturated: 'Gesättigt', archived: 'Archiviert' };
const STATUS_CLS = { growing: 'ok', trending: 'ok', peaking: 'warn', declining: 'off', saturated: 'off', archived: '' };
const CONF_DE = { low: 'niedrig', medium: 'mittel', high: 'hoch' };
const KIND_DE = { fact: 'Fakt', estimate: 'Schätzung', hypothesis: 'Hypothese' };
const RUN_DE = { queued: 'Eingeplant', running: 'Läuft', completed: 'Fertig', failed: 'Fehler', waiting: 'Wartet' };
const RUN_CLS = { running: 'warn', completed: 'ok', failed: 'off', waiting: 'warn', queued: '' };
const AGENTS = [
  ['orchestrator', 'Master Orchestrator'], ['trend_scout', 'Trend Scout'], ['trend_analyst', 'Trend Analyst'], ['competitor_intel', 'Competitor Intelligence'],
  ['creative_director', 'Creative Director'], ['story_architect', 'Story Architect'], ['scriptwriter', 'Scriptwriter'], ['video_production', 'Video Production'], ['performance_analyst', 'Performance Analyst']];
const NOT_CONNECTED = { scriptwriter: 'Noch nicht an den Radar angebunden', video_production: 'Noch nicht an den Radar angebunden', performance_analyst: 'Wartet auf Statistik-Anbindung (TikTok/Instagram)' };
const JOB_DE = { radar_refresh: 'Messung aktualisieren', radar_deep: 'Tiefenanalyse', radar_concepts: 'Story-Ideen erzeugen', radar_discovery: 'Neue Trends suchen' };
const when = d => d ? new Date(d).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
const ago = d => { if (!d) return 'nie'; const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 1 ? 'gerade' : m < 60 ? `vor ${m} Min.` : m < 1440 ? `vor ${Math.round(m / 60)} Std.` : `vor ${Math.round(m / 1440)} Tg.`; };
const num = n => n == null ? '–' : n >= 1e6 ? (n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Mio.' : n >= 1e3 ? (n / 1e3).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Tsd.' : String(n);
const arrow = d => d == null ? '' : d > 0.5 ? `<span style="color:var(--green)">▲ ${d}</span>` : d < -0.5 ? `<span style="color:#ff8a80">▼ ${Math.abs(d)}</span>` : '<span class="mute">● 0</span>';

async function loadRadar() {
  if (!SB) { R.err = 'Der Trend Radar braucht die Server-Anmeldung.'; return; }
  R.loading = true;
  try {
    const t = (x) => x.then(r => { if (r.error) throw r.error; return r.data; });
    const [trends, runs, sched, jobs, concepts] = await Promise.all([
      t(SB.from('radar_trends').select('*').order('score', { ascending: false, nullsFirst: false })),
      t(SB.from('agent_runs').select('*').order('started_at', { ascending: false }).limit(60)),
      t(SB.from('radar_schedule').select('*')),
      t(SB.from('jobs').select('*').like('kind', 'radar_%').in('status', ['queued', 'running']).order('created_at')),
      t(SB.from('radar_concepts').select('*').order('priority').order('created_at', { ascending: false }))]);
    R.data = { trends, runs, sched, jobs, concepts, at: new Date() }; R.err = null;
  } catch (e) { R.err = e.message || String(e); }
  R.loading = false;
}
async function queue(kind, payload = {}) {
  const { error } = await SB.from('jobs').insert({ kind, payload, status: 'queued' });
  if (error) return toast('Auftrag ging nicht: ' + error.message);
  const s = R.data?.sched?.find(x => x.job === (kind === 'radar_refresh' ? 'measure' : kind === 'radar_discovery' ? 'discovery' : 'deep_analysis'));
  toast(kind === 'radar_refresh' ? 'Eingeplant: der Worker misst innerhalb von 15 Min.' : `Eingeplant für den nächsten Recherchelauf (${when(s?.next_run)})`, 3500);
  await loadRadar(); if (tab === 'radar') paintRadar();
}

TABS.radar = function () {
  title.textContent = 'Trend Radar';
  if (!R.data && !R.loading) loadRadar().then(() => tab === 'radar' && paintRadar());
  return R.data ? radarHTML() : (R.err ? `<div class="empty">${esc(R.err)}</div>` : '<div class="empty">Lade Radar …</div>');
};
function paintRadar() { view.innerHTML = radarHTML(); }

function radarHTML() {
  if (R.err && !R.data) return `<div class="empty">${esc(R.err)}</div>`;
  const D2 = R.data, S = Object.fromEntries(D2.sched.map(s => [s.job, s]));
  const live = D2.trends.filter(t => t.tracking), arch = D2.trends.filter(t => !t.tracking);
  const running = D2.runs.filter(r => r.status === 'running');
  const latest = Object.fromEntries(AGENTS.map(([a]) => [a, D2.runs.find(r => r.agent === a)]));
  const m = S.measure;
  return `
    ${R.err ? `<div class="card small" style="color:#ff8a80">Aktualisieren ging nicht: ${esc(R.err)} · Stand ${when(D2.at)}</div>` : ''}
    <div class="btns" style="grid-template-columns:1fr 1fr"><button class="btn" data-rq="radar_refresh">↻ Messung jetzt</button><button class="btn ghost" data-rq="radar_discovery">Neue Trends suchen</button></div>

    <h2>Recherche gerade</h2>
    <div class="card small">
      ${running.length ? running.map(r => `<div class="row" style="padding:4px 0"><span class="pill warn">Läuft</span><span class="grow">${esc(agentName(r.agent))}: ${esc(r.task)}</span><span class="mute">${ago(r.started_at)}</span></div>`).join('') : `<div class="mute">Gerade läuft nichts. Nächster Lauf: <b>${esc(nextJob(S))}</b></div>`}
    </div>
    <div class="card small">
      <div class="row"><b class="grow">TikTok (Messung über öffentliche Seiten)</b>${m?.last_error && (!m.last_ok || m.last_run > m.last_ok) ? '<span class="pill off">Fehler</span>' : m?.last_ok ? '<span class="pill ok">ok</span>' : '<span class="pill">noch nie</span>'}</div>
      <div class="mute">Letzte erfolgreiche Messung: ${when(m?.last_ok)}${m?.last_error ? ` · Letzter Fehler: ${esc(m.last_error)}` : ''}</div>
      <div class="row" style="margin-top:8px"><b class="grow">Instagram</b><span class="pill warn">Wartet auf Integration</span></div>
      <div class="mute">Ohne Login/API nicht messbar. Bis dahin nur Websuche-Quellen.</div>
    </div>

    <h2>Aktuell beobachtet (${live.length})</h2>
    ${live.length ? live.map(trendCard).join('') : '<div class="card mute">Noch keine Trends.</div>'}

    <h2>Was sollen wir als Nächstes machen?</h2>
    ${D2.concepts.filter(c => c.status !== 'dropped').map(c => conceptCard(c, D2)).join('') || '<div class="card mute">Noch keine Vorschläge.</div>'}

    <h2>Nächste Schritte</h2>
    <div class="card small">
      ${D2.jobs.map(j => `<div class="row" style="padding:5px 0"><span class="pill ${j.status === 'running' ? 'warn' : ''}">${j.status === 'running' ? 'Läuft' : 'Auftrag'}</span><span class="grow">${esc(JOB_DE[j.kind] || j.kind)}${j.payload?.trend_name ? ': ' + esc(j.payload.trend_name) : ''}</span><span class="mute">${ago(j.created_at)}</span></div>`).join('')}
      ${D2.sched.slice().sort((a, b) => new Date(a.next_run) - new Date(b.next_run)).map(s => `<div class="row" style="padding:5px 0"><span class="pill">${when(s.next_run)}</span><span class="grow">${esc(s.label)}<div class="mute" style="font-size:12px">${esc(s.runner || '')}${s.last_error ? ' · Fehler: ' + esc(s.last_error) : ''}</div></span></div>`).join('')}
    </div>

    <h2>Agenten</h2>
    <div class="card small">${AGENTS.map(([a, n]) => { const r = latest[a];
      return `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>${n}</b><div class="mute" style="font-size:12px">${r ? esc(r.task) + (r.message ? ' · ' + esc(r.message) : '') + (r.error ? ' · ' + esc(r.error.slice(0, 120)) : '') : esc(NOT_CONNECTED[a] || 'Noch nie gelaufen')}</div></div>
        <div style="text-align:right">${r ? `<span class="pill ${RUN_CLS[r.status]}">${RUN_DE[r.status]}</span><div class="mute" style="font-size:12px">${ago(r.finished_at || r.started_at)}</div>` : `<span class="pill ${NOT_CONNECTED[a] ? 'warn' : ''}">${NOT_CONNECTED[a] ? 'Wartet' : 'Bereit'}</span>`}</div></div>`; }).join('')}</div>

    ${arch.length ? `<h2>Nicht mehr verfolgt</h2>${arch.map(trendCard).join('')}` : ''}
    <div class="mute small" style="text-align:center;margin-top:10px">Stand ${when(D2.at)} · <button class="pill" data-rreload="1">neu laden</button></div>`;
}
const agentName = a => (AGENTS.find(x => x[0] === a) || [a, a])[1];
function nextJob(S) { const n = Object.values(S).filter(s => s.next_run).sort((a, b) => new Date(a.next_run) - new Date(b.next_run))[0]; return n ? `${n.label}, ${when(n.next_run)}` : 'kein Lauf geplant'; }
function trendCard(t) {
  return `<div class="card" data-trend="${esc(t.id)}" style="cursor:pointer">
    <div class="row"><b class="grow">${esc(t.name)}</b><span style="font-size:22px;font-weight:700">${t.score ?? '–'}</span></div>
    <div class="row small" style="margin-top:4px;flex-wrap:wrap;gap:6px"><span class="pill ${STATUS_CLS[t.status] || ''}">${STATUS_DE[t.status]}</span><span class="pill">${esc(t.category)}</span>${t.platforms.map(p => `<span class="pill">${p === 'tiktok' ? 'TikTok' : 'Instagram'}</span>`).join('')}<span class="mute">${arrow(t.score_delta)} · Sicherheit ${CONF_DE[t.confidence]}</span></div>
    <div class="small" style="margin-top:6px">${esc(t.relevance || '')}</div>
    <div class="mute" style="font-size:12px;margin-top:6px">Entdeckt ${when(t.first_seen)} · geprüft ${ago(t.last_checked)}${t.last_error ? ' · Fehler: ' + esc(t.last_error) : ''}</div></div>`;
}
function conceptCard(c, D2) {
  const t = D2.trends.find(x => x.id === c.trend_id);
  const st = { idea: 'Idee', in_production: 'In Produktion', produced: 'Produziert', dropped: 'Verworfen' }[c.status];
  return `<div class="card"><div class="row"><b class="grow">${esc(c.title)}</b><span class="pill ${c.priority === 1 ? 'ok' : ''}">Priorität ${c.priority ?? '–'}</span></div>
    <div class="small" style="margin-top:6px">${esc(c.logline)}</div>
    <div class="mute small" style="margin-top:6px">${esc(c.reason || '')}</div>
    ${c.opportunity ? `<div class="mute small" style="margin-top:4px">Chance: ${esc(c.opportunity)}</div>` : ''}
    ${reviewHTML(c.review, true)}
    <div class="row small" style="margin-top:8px;flex-wrap:wrap;gap:6px"><span class="pill">${esc(st)}</span><span class="pill">Aufwand ${esc({ low: 'gering', medium: 'mittel', high: 'hoch' }[c.complexity] || '–')}</span><span class="pill">${esc(c.platform || '')}</span>${t ? `<span class="pill" data-trend="${esc(t.id)}">Trend: ${esc(t.name)} · ${t.score ?? '–'}</span>` : ''}</div></div>`;
}

async function trendSheet(id) {
  const t = R.data.trends.find(x => x.id === id); if (!t) return;
  openSheet(`<div class="empty">Lade „${esc(t.name)}“ …</div>`);
  const get = x => x.then(r => { if (r.error) throw r.error; return r.data; });
  try {
    const [obs, hist, vids, creators] = await Promise.all([
      get(SB.from('radar_observations').select('*').eq('trend_id', id).order('at', { ascending: false })),
      get(SB.from('radar_score_history').select('*').eq('trend_id', id).order('at', { ascending: false }).limit(20)),
      get(SB.from('radar_videos').select('*').eq('trend_id', id)),
      get(SB.from('radar_creators').select('*').contains('trend_ids', [id]))]);
    const snaps = vids.length ? await get(SB.from('radar_video_snapshots').select('*').in('video_id', vids.map(v => v.id)).order('at', { ascending: false })) : [];
    const lastSnap = Object.fromEntries(vids.map(v => [v.id, snaps.find(s => s.video_id === v.id)]));
    const top = vids.filter(v => lastSnap[v.id]).sort((a, b) => (lastSnap[b.id].views || 0) - (lastSnap[a.id].views || 0)).slice(0, 6);
    const comp = hist[0]?.components || {};
    const P = t.patterns || {};
    const LBL = { growth: 'Wachstum (25 %)', spread: 'Verbreitung (20 %)', recency: 'Aktualität (15 %)', engagement: 'Interaktion (15 %)', story: 'Story-Potenzial (15 %)', saturation: 'Wenig Konkurrenz (10 %)' };
    openSheet(`
      <div style="font-size:21px;font-weight:700;padding-right:40px">${esc(t.name)}</div>
      <div class="row small" style="margin:6px 0;flex-wrap:wrap;gap:6px"><span class="pill ${STATUS_CLS[t.status] || ''}">${STATUS_DE[t.status]}</span><span class="pill">Score ${t.score ?? '–'} ${arrow(t.score_delta)}</span><span class="pill">Sicherheit ${CONF_DE[t.confidence]}</span><span class="pill">Konkurrenz ${esc({ low: 'gering', medium: 'mittel', high: 'hoch' }[t.saturation] || '–')} (Schätzung)</span></div>
      <div class="small">${esc(t.description || '')}</div>
      <h2>Warum es Aufmerksamkeit bekommt</h2><div class="card small">${esc(t.why || '–')}</div>
      <h2>Für Blue Explains</h2><div class="card small">${esc(t.relevance || '–')}</div>
      <div class="btns" style="grid-template-columns:1fr 1fr"><button class="btn" data-rq="radar_deep" data-tid="${esc(t.id)}">Tiefenanalyse</button><button class="btn ghost" data-rq="radar_concepts" data-tid="${esc(t.id)}">Story-Ideen</button></div>
      <div class="btns"><button class="btn ghost" data-track="${esc(t.id)}" data-on="${t.tracking ? 0 : 1}">${t.tracking ? 'Nicht mehr verfolgen' : 'Wieder verfolgen'}</button></div>
      <h2>Score-Bestandteile (letzte Messung ${when(hist[0]?.at)})</h2>
      <div class="card small">${Object.keys(LBL).map(k => { const c = comp[k] || {}; return `<div class="row" style="padding:4px 0"><span class="grow">${LBL[k]}<div class="mute" style="font-size:12px">${esc(c.raw || '')} ${c.basis ? '· ' + esc(c.basis) : ''}</div></span><b>${c.value ?? '–'}</b></div>`; }).join('')}
        ${t.score == null ? '<div class="mute" style="margin-top:6px">Kein Score: es gibt noch keine Messwerte (nur Quellen).</div>' : ''}</div>
      <h2>Beispiel-Videos (gemessen)</h2>
      <div class="card small">${top.length ? top.map(v => { const s = lastSnap[v.id]; return `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><a href="${esc(v.url)}" target="_blank" rel="noopener" style="color:var(--accent)">${esc((v.title || v.url).slice(0, 90))}</a>
        <div class="mute" style="font-size:12px">${num(s.views)} Views · ${num(s.likes)} Likes · ${num(s.comments)} Kommentare · ${num(s.shares)} Shares · gemessen ${when(s.at)}${v.posted_at ? ' · gepostet ' + when(v.posted_at) : ''}</div></div>`; }).join('') : '<div class="mute">Noch keine messbaren Videos.</div>'}</div>
      <h2>Creator</h2>
      <div class="card small">${creators.length ? creators.map(c => `<div class="row" style="padding:4px 0"><a class="grow" href="${esc(c.url)}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(c.handle)}</a><span class="mute" style="font-size:12px">${c.last_error ? 'Fehler: ' + esc(c.last_error) : 'geprüft ' + ago(c.last_checked)}</span></div>${c.note ? `<div class="mute" style="font-size:12px">${esc(c.note)}</div>` : ''}`).join('') : '<div class="mute">Kein lesbarer Creator.</div>'}</div>
      <h2>Muster</h2>
      <div class="card small">${['story', 'visual', 'editing'].filter(k => P[k]?.length).map(k => `<div style="margin:4px 0"><b>${{ story: 'Story', visual: 'Bild/Animation', editing: 'Schnitt' }[k]}:</b> ${P[k].map(esc).join(' · ')}</div>`).join('') || '<div class="mute">–</div>'}</div>
      <h2>Erkenntnisse und Quellen</h2>
      ${['fact', 'estimate', 'hypothesis'].map(k => { const L = obs.filter(o => o.kind === k); return L.length ? `<div class="card small"><b>${KIND_DE[k]}e</b>${L.map(o => `<div style="margin-top:6px">${esc(o.text)}<div class="mute" style="font-size:12px">${when(o.at)} · ${esc(agentName(o.agent || ''))}${o.source_url ? ` · <a href="${esc(o.source_url)}" target="_blank" rel="noopener" style="color:var(--accent)">Quelle</a>` : ''}</div></div>`).join('')}</div>` : ''; }).join('') || '<div class="card mute small">Noch keine.</div>'}
      <h2>Verlauf</h2>
      <div class="card small">${hist.map(h => `<div class="row" style="padding:3px 0"><span class="grow">${when(h.at)}</span><span class="mute">${STATUS_DE[h.status] || ''}</span><b style="width:48px;text-align:right">${h.score ?? '–'}</b></div>`).join('') || '<div class="mute">–</div>'}</div>
      <div class="mute small" style="margin-top:8px">Zuletzt geprüft ${when(t.last_checked)} · entdeckt ${when(t.first_seen)}</div>`);
  } catch (e) { openSheet(`<div class="empty">Laden ging nicht: ${esc(e.message || e)}</div>`); }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-rq], [data-trend], [data-track], [data-rreload]'); if (!b) return;
  if (b.dataset.rq) { e.stopPropagation(); const t = R.data?.trends.find(x => x.id === b.dataset.tid); await queue(b.dataset.rq, t ? { trend_id: t.id, trend_name: t.name } : {}); }
  else if (b.dataset.track) {
    const { error } = await SB.from('radar_trends').update({ tracking: b.dataset.on === '1' }).eq('id', b.dataset.track);
    if (error) return toast('Ging nicht: ' + error.message);
    toast(b.dataset.on === '1' ? 'Wird wieder verfolgt' : 'Wird nicht mehr verfolgt (ab der nächsten Messung archiviert)');
    await loadRadar(); closeSheet(); paintRadar();
  }
  else if (b.dataset.rreload) { await loadRadar(); paintRadar(); toast('Neu geladen'); }
  else if (b.dataset.trend) trendSheet(b.dataset.trend);
});
