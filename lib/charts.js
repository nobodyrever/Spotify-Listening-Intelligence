// Dependency-free SVG charts (MV3 forbids remotely hosted scripts).
import { esc } from './util.js';

const W = 640, PADL = 38, PADB = 24, PADT = 10, PADR = 8;

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
function axis(max, H, fmt) {
  let s = '';
  for (let i = 0; i <= 4; i++) {
    const y = PADT + ((H - PADT - PADB) * (4 - i)) / 4;
    s += `<line x1="${PADL}" x2="${W - PADR}" y1="${y}" y2="${y}" class="grid"/><text x="${PADL - 6}" y="${y + 4}" class="axl" text-anchor="end">${esc(fmt((max * i) / 4))}</text>`;
  }
  return s;
}

/** data: [{label, value, title?}] */
export function barChart(data, { height = 200, fmt = (v) => (Number.isInteger(v) ? v : +v.toFixed(1)), labelEvery = 1, cls = '' } = {}) {
  if (!data.length) return '<p class="muted">No data.</p>';
  const max = niceMax(Math.max(...data.map((d) => d.value)));
  const plotW = W - PADL - PADR, bw = plotW / data.length, ph = height - PADT - PADB;
  let bars = '', labels = '';
  data.forEach((d, i) => {
    const h = (d.value / max) * ph, x = PADL + i * bw + bw * 0.15;
    bars += `<rect class="bar" x="${x.toFixed(1)}" y="${(PADT + ph - h).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(h, 0).toFixed(1)}" rx="2"><title>${esc(d.title || `${d.label}: ${fmt(d.value)}`)}</title></rect>`;
    if (i % labelEvery === 0) labels += `<text x="${(x + bw * 0.35).toFixed(1)}" y="${height - 7}" class="axl" text-anchor="middle">${esc(d.label)}</text>`;
  });
  return `<svg class="chart ${cls}" viewBox="0 0 ${W} ${height}" role="img">${axis(max, height, fmt)}${bars}${labels}</svg>`;
}

export function lineChart(data, { height = 200, fmt = (v) => (Number.isInteger(v) ? v : +v.toFixed(1)), labelEvery = 1 } = {}) {
  if (data.length < 2) return barChart(data, { height, fmt });
  const max = niceMax(Math.max(...data.map((d) => d.value)));
  const plotW = W - PADL - PADR, ph = height - PADT - PADB;
  const pts = data.map((d, i) => [PADL + (i * plotW) / (data.length - 1), PADT + ph - (d.value / max) * ph]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${PADT + ph} L${pts[0][0].toFixed(1)},${PADT + ph} Z`;
  let labels = '';
  data.forEach((d, i) => { if (i % labelEvery === 0) labels += `<text x="${pts[i][0].toFixed(1)}" y="${height - 7}" class="axl" text-anchor="middle">${esc(d.label)}</text>`; });
  const dots = pts.map((p, i) => `<circle class="dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3"><title>${esc(data[i].title || `${data[i].label}: ${fmt(data[i].value)}`)}</title></circle>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${height}" role="img">${axis(max, height, fmt)}<path class="area" d="${area}"/><path class="line" d="${line}"/>${dots}${labels}</svg>`;
}
