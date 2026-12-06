import { ctx } from '../state.js';
import { esc, fmtDuration, fmtNum, dayKey } from '../../lib/util.js';
import { timeHtml, $ } from '../../shared/ui.js';
import * as S from '../../lib/stats.js';
import { barChart, lineChart } from '../../lib/charts.js';

export const autoRefresh = false;
const st = { ref: null, month: null, year: null };
const pad = (n) => String(n).padStart(2, '0');

const list = (rows, kind) => rows.length
  ? `<ol class="mini-list" style="list-style:decimal inside">${rows.map((r) => `<li><span>${kind === 'track' ? `<a href="#" data-track="${esc(r.trackId)}">${esc(r.name)}</a> <small>${esc((r.artists || []).join(', '))}</small>` : `<a href="#" data-artist="${esc(r.name)}">${esc(r.name)}</a>`}</span><span>${fmtNum(r.plays)}×</span></li>`).join('')}</ol>`
  : '<p class="muted">No plays in this period.</p>';

const kpis = (p) => `<div class="grid" style="margin:8px 0"><div class="card stat"><div class="k">Plays</div><div class="v">${fmtNum(p.plays)}</div></div>
  <div class="card stat"><div class="k">Listening time</div><div class="v" style="font-size:18px">${timeHtml(p.confirmedMs, p.estimatedMs)}</div></div>
  <div class="card stat"><div class="k">Unique songs</div><div class="v">${fmtNum(p.uniqueTracks)}</div></div></div>`;

export function render(root) {
  const now = Date.now();
  const years = S.yearsWithData(ctx.plays);
  if (!st.ref) st.ref = dayKey(now);
  if (!st.month) st.month = st.ref.slice(0, 7);
  if (!st.year) st.year = years[0] || new Date().getFullYear();
  const refTs = new Date(`${st.ref}T12:00:00`).getTime();
  const dayStart = S.startOfDay(refTs), weekStart = S.startOfWeek(refTs);
  const [my, mm] = st.month.split('-').map(Number);
  const monthStart = new Date(my, mm - 1, 1).getTime(), monthEnd = new Date(my, mm, 1).getTime();
  const yearStart = new Date(st.year, 0, 1).getTime(), yearEnd = new Date(st.year + 1, 0, 1).getTime();

  const day = S.periodSummary(ctx.plays, ctx.tracks, dayStart, S.addDays(dayStart, 1), 1);
  const week = S.periodSummary(ctx.plays, ctx.tracks, weekStart, S.addDays(weekStart, 7), 5);
  const month = S.periodSummary(ctx.plays, ctx.tracks, monthStart, monthEnd, 5);
  const year = S.periodSummary(ctx.plays, ctx.tracks, yearStart, yearEnd, 10);
  const daily = S.dailySeries(ctx.plays, ctx.tracks, S.addDays(dayStart, -29), 30);
  const monthly = S.monthlySeries(ctx.plays, ctx.tracks, st.year);
  const mNames = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const hours = S.hourHistogram(ctx.plays), wd = S.weekdayHistogram(ctx.plays);

  root.innerHTML = `<h1>Statistics</h1>
  <div class="toolbar"><label>Day / week of <input type="date" id="ref" value="${st.ref}" max="${dayKey(now)}"></label>
    <label>Month <input type="month" id="month" value="${st.month}"></label>
    <label>Year <select id="year">${(years.length ? years : [st.year]).map((y) => `<option ${y === st.year ? 'selected' : ''}>${y}</option>`).join('')}</select></label></div>
  <section class="card section"><h2>Daily · ${esc(st.ref)}</h2>${kpis(day)}
    <p>Most-played song: ${day.topTracks[0] ? `<a href="#" data-track="${esc(day.topTracks[0].trackId)}">${esc(day.topTracks[0].name)}</a> (${day.topTracks[0].plays}×)` : '<span class="muted">—</span>'}</p>
    <h3>Last 30 days – plays per day</h3>${lineChart(daily.map((d) => ({ label: d.key.slice(5), value: d.plays, title: `${d.key}: ${d.plays} plays, ${fmtDuration(d.ms)}` })), { labelEvery: 5 })}</section>
  <section class="card section"><h2>Weekly · week of ${esc(dayKey(weekStart))}</h2>${kpis(week)}<h3>Top 5 songs</h3>${list(week.topTracks, 'track')}</section>
  <section class="card section"><h2>Monthly · ${esc(st.month)}</h2>${kpis(month)}
    <div class="cols2"><div><h3>Top artists</h3>${list(month.topArtists, 'artist')}</div><div><h3>Top songs</h3>${list(month.topTracks, 'track')}</div></div></section>
  <section class="card section"><h2>Yearly · ${st.year}</h2>${kpis(year)}
    <h3>Listening hours per month</h3>${barChart(monthly.map((m) => ({ label: mNames[m.month], value: +(m.ms / 3600000).toFixed(1), title: `${new Date(st.year, m.month).toLocaleDateString(undefined, { month: 'long' })}: ${(m.ms / 3600000).toFixed(1)} h, ${m.plays} plays` })), { fmt: (v) => `${+v.toFixed(1)}h` })}
    <div class="cols2"><div><h3>Top 10 songs</h3>${list(year.topTracks, 'track')}</div><div><h3>Top 10 artists</h3>${list(year.topArtists, 'artist')}</div></div></section>
  <div class="cols2"><section class="card"><h2>When you listen – hour of day</h2>${barChart(hours.map((v, h) => ({ label: String(h), value: v })), { height: 160, labelEvery: 3 })}</section>
  <section class="card"><h2>Day of week</h2>${barChart(wd.map((v, i) => ({ label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i], value: v })), { height: 160 })}</section></div>
  <p class="note">Times use your browser’s local time zone; weeks start on Monday. Listening time marked “est.” uses track length for plays where no listening time was measured.</p>`;
  const rerender = () => render(root);
  $('#ref', root).addEventListener('change', (e) => { if (e.target.value) { st.ref = e.target.value; st.month = st.ref.slice(0, 7); rerender(); } });
  $('#month', root).addEventListener('change', (e) => { if (e.target.value) { st.month = e.target.value; rerender(); } });
  $('#year', root).addEventListener('change', (e) => { st.year = Number(e.target.value); rerender(); });
}
