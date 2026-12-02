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
    const opt = x => x.then(r => r.error ? { err: r.error.message } : { data: r.data });
    const [st, br, vp] = await Promise.all([opt(SB.from('radar_state').select('*')), opt(SB.from('radar_breakouts').select('*').order('at', { ascending: false }).limit(40)), opt(SB.from('radar_videos').select('id,platform,url,title,trend_id'))]);
    const state = Object.fromEntries((st.data || []).map(r => [r.key, r.data]));
    R.data = { trends, runs, sched, jobs, concepts, state, stateErr: st.err, breakouts: br.data || [], videos: vp.data || [], at: new Date() }; R.err = null;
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
    ${intelHTML(D2)}
    <div class="btns" style="grid-template-columns:1fr 1fr"><button class="btn" data-rq="radar_refresh">↻ Messung jetzt</button><button class="btn ghost" data-rq="radar_discovery">Neue Trends suchen</button></div>
    <div class="mute small" style="margin-top:4px">Der Radar arbeitet selbstständig alle 2 Std. und um 06:05. „Messung jetzt“ startet zusätzlich einen Lauf.</div>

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
    ${live.length ? live.filter(t => R.plat === 'alle' || (mom(t).plattformen || t.platforms || []).includes(R.plat)).sort((a, b) => (mom(b).score || 0) - (mom(a).score || 0)).map(trendCard).join('') || '<div class="card mute">Keine Trends mit Daten von dieser Plattform.</div>' : '<div class="card mute">Noch keine Trends.</div>'}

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
const REC_CLS = { 'SOFORT PRODUZIEREN': 'ok', 'VORBEREITEN': 'warn', 'BEOBACHTEN': '', 'NICHT WEITERVERFOLGEN': 'off' };
const mom = t => t.momentum && t.momentum.gemessen ? t.momentum : ((R.data?.state?.momentum_lokal || {})[t.id] || {});
function trendCard(t) {
  const m = mom(t);
  return `<div class="card" data-trend="${esc(t.id)}" style="cursor:pointer">
    <div class="row"><b class="grow">${esc(t.name)}</b><span style="text-align:right"><span style="font-size:24px;font-weight:800">${m.score ?? '–'}</span><span class="mute" style="font-size:12px">/100 ${m.delta != null ? arrow(m.delta) : ''}</span><div class="mute" style="font-size:11px">Trend Momentum</div></span></div>
    ${m.gemessen ? `<div class="row small" style="margin-top:6px;flex-wrap:wrap;gap:6px"><span class="pill ${REC_CLS[m.empfehlung] || ''}">${esc(m.empfehlung)}</span><span class="pill">${esc(m.phase)}</span><span class="pill">Sättigung ${esc(m.saettigung)}</span><span class="pill">Konkurrenz ${esc(m.konkurrenz)}</span><span class="pill">Restchance ${m.restchance ?? '–'}*</span><span class="pill">Sicherheit ${esc(m.konfidenz)}</span></div>
      <div class="mute" style="font-size:12px;margin-top:4px">${esc(m.geschwindigkeit || 'keine Geschwindigkeit messbar')} · Trendalter ${m.trendalter_tage} Tage · ${m.videos} Videos · Story-Potenzial ${m.story_potenzial ?? '–'}/10* · KI-Animation ${m.ki_eignung}/10* · gemessen ${ago(m.gemessen)}</div>` : '<div class="mute small" style="margin-top:4px">Noch kein Momentum: braucht mindestens zwei eigene Messungen.</div>'}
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
      ${(() => { const m = mom(t); if (!m.gemessen) return ''; const L2 = { speed: 'Geschwindigkeit', accel: 'Beschleunigung', creators: 'Unabhängige Creator', fresh: 'Frische', engagement: 'Interaktion' };
        return `<h2>Trend Momentum ${m.score ?? '–'}/100 (${esc(m.phase)}, Sicherheit ${esc(m.konfidenz)})</h2><div class="card small">${Object.entries(m.komponenten).map(([k, c]) => `<div class="row" style="padding:3px 0"><span class="grow">${L2[k] || k} (${c.gewicht} %)<div class="mute" style="font-size:12px">${esc(c.messung)} · gemessen</div></span><b>${c.wert}</b></div>`).join('')}
          ${m.fehlend.length ? `<div class="mute">Fehlt (nicht geschätzt): ${m.fehlend.map(k => L2[k] || k).join(', ')}</div>` : ''}
          <div class="mute" style="margin-top:6px">Trendalter ${m.trendalter_tage} Tage · Konkurrenz ${esc(m.konkurrenz)} (${m.creator_14t} Creator in 14 Tagen) · Sättigung ${esc(m.saettigung)} · Restchance ${m.restchance ?? '–'} (${esc(m.restchance_art)}) · Empfehlung ${esc(m.empfehlung)}</div></div>`; })()}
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

// ---------- Autonomous Trend Intelligence (02.12.2026): live status, platforms, overnight, notifications, opportunities ----------
R.plat = 'alle';
const PLAT_DE = { alle: 'Alle', tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' };
function intelHTML(D2) {
  const S = D2.state || {}, w = S.worker || {}, live = S.live || {}, sch = Object.fromEntries(D2.sched.map(s => [s.job, s]));
  const nxt = [sch.cycle, sch.morning].filter(x => x && x.next_run).sort((a, b) => new Date(a.next_run) - new Date(b.next_run))[0];
  const lastOk = [sch.cycle?.last_ok, sch.morning?.last_ok].filter(Boolean).sort().pop();
  const runningNow = D2.runs.find(r => r.status === 'running' && r.agent === 'trend_scout');
  const fresh = w.zeit && Date.now() - new Date(w.zeit) < 3 * 3600e3;
  const notes = (S.notifications || {}).items || [], seen = localStorage.getItem('reelwerk.radar.seen') || '';
  const nNew = notes.filter(n => n.zeit > seen).length;
  const src = S.sources || {};
  const srcRow = k => { const x = src[k] || {}; const cls = x.status === 'ok' ? 'ok' : x.status === 'fehler' ? 'off' : 'warn';
    return `<div style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="row"><b class="grow">${PLAT_DE[k]}</b><span class="pill ${cls}">${esc(x.status || 'noch nicht gelaufen')}</span></div>
      <div class="mute" style="font-size:12px">${esc(x.coverage || '')}${x.quota && x.quota !== '–' ? ' · Quote ' + esc(x.quota) : ''}${x.last_ok ? ' · zuletzt ok ' + ago(x.last_ok) : ''}${x.error ? '<br><span style="color:#ff8a80">' + esc(x.error) + '</span>' : ''}</div></div>`; };
  const mg = S.morgen, op = (S.opportunities || {}).top || [];
  const tn = id => (D2.trends.find(t => t.id === id) || {}).name || id;
  const plat = R.plat, br = D2.breakouts.filter(b => plat === 'alle' || (D2.videos.find(v => v.id === b.video_id) || {}).platform === plat);
  const vids = D2.videos.filter(v => plat === 'alle' || v.platform === plat);
  return `
    ${D2.stateErr ? `<div class="card small" style="border:1px solid #ffb74d">Die neuen Radar-Tabellen fehlen noch (app/supabase/radar_v2.sql im Supabase SQL Editor ausführen). Bis dahin fehlen Status, Momentum und Chancen in der App; gemessen wird trotzdem.</div>` : ''}
    <h2>Live Trend Radar</h2>
    <div class="card small">
      <div class="row"><b class="grow">Systemstatus</b><span class="pill ${w.status === 'ok' && fresh ? 'ok' : w.status === 'fehler' ? 'off' : 'warn'}">${w.status === 'läuft' ? 'recherchiert gerade' : w.status === 'ok' ? (fresh ? 'aktiv' : 'überfällig') : w.status === 'fehler' ? 'Fehler' : 'noch kein Lauf'}</span></div>
      <div class="row" style="padding:3px 0"><span class="grow mute">Letzter Lauf</span><span>${ago(w.zeit)} · ${esc(w.runner || '–')}${w.fehler ? ' · ' + esc(w.fehler) : ''}</span></div>
      <div class="row" style="padding:3px 0"><span class="grow mute">Letzte erfolgreiche Recherche</span><span>${when(lastOk)}</span></div>
      <div class="row" style="padding:3px 0"><span class="grow mute">Nächste geplante Recherche</span><span>${nxt ? when(nxt.next_run) : '–'}</span></div>
      <div class="row" style="padding:3px 0"><span class="grow mute">Gerade untersucht</span><span>${runningNow ? esc(runningNow.task) : '–'}</span></div>
      <div class="stats" style="margin-top:8px;grid-template-columns:repeat(3,1fr)">
        <div class="stat"><b>${live.analysierte_videos ?? '–'}</b><span class="mute">Videos analysiert</span></div>
        <div class="stat"><b>${live.verfolgte_trends ?? D2.trends.filter(t => t.tracking).length}</b><span class="mute">Trends verfolgt</span></div>
        <div class="stat"><b>${live.durchbrueche ?? '–'}</b><span class="mute">Durchbrüche</span></div></div>
      <div style="margin-top:8px"><span class="mute">Stark wachsend:</span> ${(live.stark_wachsend || []).map(id => `<span class="pill ok">${esc(tn(id))}</span>`).join(' ') || '–'}</div>
      <div style="margin-top:4px"><span class="mute">Sinkendes Interesse:</span> ${(live.sinkend || []).map(id => `<span class="pill off">${esc(tn(id))}</span>`).join(' ') || '–'}</div>
    </div>
    ${notes.length ? `<h2>Benachrichtigungen ${nNew ? `<span class="pill warn">${nNew} neu</span>` : ''}</h2><div class="card small">${notes.slice(0, 6).map(n => `<div style="padding:5px 0;border-bottom:1px solid var(--line)">${n.zeit > seen ? '🔔 ' : ''}${esc(n.text)}${n.link ? ` <a href="${esc(n.link)}" target="_blank" rel="noopener" style="color:var(--accent)">ansehen</a>` : ''}<div class="mute" style="font-size:12px">${ago(n.zeit)}</div></div>`).join('')}<button class="pill" data-rseen="1" style="margin-top:6px">als gelesen markieren</button></div>` : ''}
    ${mg ? `<h2>Über Nacht (seit ${when(mg.seit)})</h2><div class="card small">
      <div><b>Neue Trends:</b> ${mg.neue_trends.length ? mg.neue_trends.map(esc).join(', ') : 'keine'}</div>
      <div style="margin-top:4px"><b>Gehen gerade los:</b> ${mg.durchbrueche.length ? mg.durchbrueche.map(b => `<a href="${esc(b.video)}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(b.trend || 'ohne Trend')}</a> (${esc(b.warum)})`).join('; ') : 'nichts Auffälliges gemessen'}</div>
      <div style="margin-top:4px"><b>Steigen:</b> ${mg.steigend.map(x => `${esc(x.trend)} +${x.delta}`).join(', ') || '–'} · <b>Fallen:</b> ${mg.fallend.map(x => `${esc(x.trend)} ${x.delta}`).join(', ') || '–'}</div>
      <div style="margin-top:4px"><b>Neue Story-Konzepte:</b> ${mg.neue_konzepte.map(esc).join(', ') || 'keine'}</div>
      <div class="mute" style="margin-top:4px">Morgenanalyse ${when(mg.zeit)}</div></div>` : ''}
    ${postingHTML(S.posting)}
    <h2>Next Video Opportunities</h2>
    ${op.length ? op.map((o, i) => `<div class="card"><div class="row"><b class="grow">${i + 1}. ${esc(o.titel)}</b><span style="font-size:22px;font-weight:800">${o.chance_score}</span></div>
      <div class="row small" style="margin-top:4px;flex-wrap:wrap;gap:6px"><span class="pill">Trend ${o.trend_score ?? '–'}/100 · ${esc(o.phase || '–')}</span><span class="pill">Viral-Potenzial ${esc(o.viral_potenzial)}*</span><span class="pill">Konkurrenz ${esc(o.konkurrenz || '–')}</span><span class="pill">Aufwand ${esc({ low: 'gering', medium: 'mittel', high: 'hoch' }[o.aufwand] || '–')}</span><span class="pill">${esc(o.plattform || '–')}</span>${o.chance_score >= 70 && o.empfehlung === 'SOFORT PRODUZIEREN' ? '<span class="pill ok">in der Produktionswarteschlange</span>' : ''}</div>
      <div class="small" style="margin-top:6px"><b>Hook:</b> ${esc(o.hook)} <span class="mute">(Hook-Check ${o.hook_check.score}/10: ${esc(o.hook_check.belege)})</span></div>
      <div class="small" style="margin-top:4px"><b>Story:</b> ${esc(o.story)}</div>
      ${(() => { const tt = ((S.posting || {}).trend_timing || []).find(x => x.titel === o.titel); return tt ? `<div class="small" style="margin-top:4px">🕒 <b>Posten:</b> ${esc(tt.empfehlung)} <span class="mute">(${esc(tt.grund)})</span></div>` : ''; })()}
      <div class="mute small" style="margin-top:4px">${esc(o.begruendung || '')}</div></div>`).join('') + '<div class="mute small">* Schätzung. Chance = 35 % Trend Momentum + 20 % Priorität + 15 % Restchance + 15 % Aufwand + 15 % Hook-Check. Veröffentlicht wird nur nach deiner Freigabe.</div>' : '<div class="card mute small">Noch keine Chancen berechnet (läuft mit dem nächsten Zyklus).</div>'}
    <div class="seg" style="margin-top:16px">${Object.keys(PLAT_DE).map(k => `<button data-rplat="${k}" class="${R.plat === k ? 'on' : ''}">${PLAT_DE[k]}</button>`).join('')}</div>
    <div class="card small">${plat === 'alle' ? ['tiktok', 'instagram', 'youtube'].map(srcRow).join('') : srcRow(plat)}
      <div class="row" style="margin-top:6px"><span class="grow mute">Videos im Radar${plat === 'alle' ? '' : ' (' + PLAT_DE[plat] + ')'}</span><b>${vids.length}</b></div>
      <div class="row"><span class="grow mute">Durchbrüche (beschleunigende Videos)</span><b>${br.length}</b></div>
      ${br.slice(0, 4).map(b => { const v = D2.videos.find(x => x.id === b.video_id) || {}; return `<div style="margin-top:4px"><a href="${esc(v.url || '#')}" target="_blank" rel="noopener" style="color:var(--accent)">${esc((v.title || b.video_id).slice(0, 70))}</a><div class="mute" style="font-size:12px">${esc(b.reason || '')} · ${ago(b.at)}</div></div>`; }).join('')}
    </div>`;
}
document.addEventListener('click', e => {
  const p = e.target.closest('[data-rplat], [data-rseen]'); if (!p) return;
  if (p.dataset.rplat) { R.plat = p.dataset.rplat; paintRadar(); }
  else { const items = ((R.data?.state?.notifications || {}).items || []); if (items[0]) localStorage.setItem('reelwerk.radar.seen', items[0].zeit); paintRadar(); }
});
setInterval(async () => { if (tab === 'radar' && R.data && $('#sheet').hidden) { await loadRadar(); const y = scrollY; paintRadar(); scrollTo(0, y); } }, 60000);   // live: reload every minute while open

// ---------- POSTING TIME OPTIMIZER (02.12.2026): advisor only, times in Europe/Berlin ----------
R.postPlat = 'tiktok';
function postingHTML(P) {
  if (!P) return '<h2>Best Posting Time</h2><div class="card mute small">Wird mit dem nächsten Radar-Zyklus berechnet.</div>';
  const k = R.postPlat, x = P.plattformen[k], dg = x.datengrundlage;
  return `<h2>Wann posten? (live)</h2>${postingNowHTML(P, PNOW_PLAT)}<h2>Best Posting Time</h2>
    <div class="seg">${Object.entries(P.plattformen).map(([id, p]) => `<button data-pplat="${id}" class="${id === k ? 'on' : ''}">${esc(p.label.replace(' Reels', '').replace(' Shorts', ''))}</button>`).join('')}</div>
    <div class="card small">
      <div class="stats" style="grid-template-columns:1fr 1fr">
        <div class="stat"><span class="mute">Beste Uhrzeit heute</span><b>${x.heute ? esc(x.heute.zeit) : '–'}</b><span class="mute">Score ${x.heute ? x.heute.score : '–'}/10</span></div>
        <div class="stat"><span class="mute">Beste Uhrzeit morgen</span><b>${x.morgen ? esc(x.morgen.zeit) : '–'}</b><span class="mute">Score ${x.morgen ? x.morgen.score : '–'}/10</span></div></div>
      <div style="margin-top:8px"><b>Zeitfenster heute</b>${x.top_heute.map((t, i) => `<div class="row" style="padding:3px 0"><span class="grow">${i + 1}. ${esc(t.zeit)} Uhr</span><b>${t.score}/10</b></div>`).join('') || '<div class="mute">heute keine Fenster mehr</div>'}</div>
      <div style="margin-top:6px"><b>Zeitfenster morgen</b>${x.top_morgen.map((t, i) => `<div class="row" style="padding:3px 0"><span class="grow">${i + 1}. ${esc(t.zeit)} Uhr</span><b>${t.score}/10</b></div>`).join('')}</div>
      <div style="margin-top:6px"><b>Beste Wochentage:</b> ${x.beste_tage.map(d => `${esc(d.tag)} ${d.score}`).join(' · ')}</div>
      <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap"><span class="pill ${x.vorlaeufig ? 'warn' : 'ok'}">${x.vorlaeufig ? 'vorläufig' : 'persönlich'}</span><span class="pill">Vertrauen ${esc(x.vertrauen)}</span></div>
      <div class="mute" style="margin-top:6px">Datengrundlage: ${dg.eigene_posts_mit_zahlen} eigene Videos mit Zahlen (${dg.eigene_posts} veröffentlicht) · ${dg.radar_videos} gemessene Radar-Videos von ${dg.radar_creator} Creatorn · ${esc(dg.allgemein)}. ${esc(x.hinweis)}.</div>
      <div class="mute" style="margin-top:6px">Alle Zeiten Europe/Berlin · berechnet ${when(P.zeit)} · <b>Nur Empfehlung:</b> Reelwerk veröffentlicht nichts und plant keine Uploads.</div>
    </div>`;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-pplat]'); if (b) { R.postPlat = b.dataset.pplat; paintRadar(); } });
