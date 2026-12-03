import type { Chart } from '../gen/types';

// Graphiques en SVG maison (aucune bibliothèque) : barres groupées, barres empilées, courbes,
// nuage de points, camembert. Dimensions en unités de viewBox : le graphique s'adapte à la largeur.

const W = 640;
const H = 380;
const M = { top: 34, right: 16, bottom: 58, left: 64 };
const PALETTE = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)'];

const fmt = (x: number) => (Number.isInteger(x) ? x.toLocaleString('en-US') : x.toLocaleString('en-US', { maximumFractionDigits: 2 }));

export function ChartSvg({ chart }: { chart: Chart }) {
  return (
    <figure class="chart" data-testid="chart" data-type={chart.type}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${chart.title}. ${describe(chart)}`}>
        <text x={W / 2} y={18} class="chart-title" text-anchor="middle">
          {chart.title}
        </text>
        {chart.type === 'pie' ? <Pie chart={chart} /> : chart.type === 'scatter' ? <Scatter chart={chart} /> : <Axes chart={chart} />}
      </svg>
      {chart.series.length > 1 && chart.type !== 'pie' && (
        <figcaption class="legend">
          {chart.series.map((s, i) => (
            <span key={s.name}>
              <i style={{ background: PALETTE[i] }} />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

/** Description textuelle courte pour les lecteurs d'écran (sans donner les valeurs à lire). */
function describe(c: Chart): string {
  const kind = { bar: 'Bar chart', stacked: 'Stacked bar chart', line: 'Line chart', scatter: 'Scatter plot', pie: 'Pie chart' }[c.type];
  return `${kind}${c.unit ? ` in ${c.unit}` : ''}.`;
}

function Axes({ chart }: { chart: Chart }) {
  const pw = W - M.left - M.right;
  const ph = H - M.top - M.bottom;
  const y = (v: number) => M.top + ph - ((v - chart.yMin) / (chart.yMax - chart.yMin)) * ph;
  const ticks: number[] = [];
  for (let v = chart.yMin; v <= chart.yMax + 1e-9; v += chart.yStep) ticks.push(Math.round(v * 1000) / 1000);
  const n = chart.categories.length;
  const band = pw / n;
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} class="grid" />
          <text x={M.left - 8} y={y(t) + 4} text-anchor="end" class="tick">
            {fmt(t)}
          </text>
        </g>
      ))}
      {chart.yMin > 0 && (
        <text x={M.left - 8} y={H - M.bottom + 16} text-anchor="end" class="tick muted-tick">
          (axis starts at {fmt(chart.yMin)})
        </text>
      )}
      <text transform={`translate(16 ${M.top + ph / 2}) rotate(-90)`} text-anchor="middle" class="axis-label">
        {chart.yLabel}
      </text>
      {chart.categories.map((c, i) => (
        <text key={c} x={M.left + band * (i + 0.5)} y={H - M.bottom + 18} text-anchor="middle" class="tick">
          {c}
        </text>
      ))}
      {chart.xLabel && (
        <text x={M.left + pw / 2} y={H - 10} text-anchor="middle" class="axis-label">
          {chart.xLabel}
        </text>
      )}
      {chart.type === 'bar' &&
        chart.series.map((s, k) =>
          s.values.map((v, i) => {
            const bw = (band * 0.7) / chart.series.length;
            const x = M.left + band * i + band * 0.15 + bw * k;
            return <rect key={`${k}-${i}`} x={x} y={y(v)} width={bw - 2} height={y(chart.yMin) - y(v)} fill={PALETTE[k]} />;
          }),
        )}
      {chart.type === 'stacked' &&
        chart.categories.map((_, i) => {
          let acc = 0;
          return chart.series.map((s, k) => {
            const v0 = acc;
            acc += s.values[i]!;
            return <rect key={`${k}-${i}`} x={M.left + band * i + band * 0.2} y={y(acc)} width={band * 0.6} height={y(v0) - y(acc)} fill={PALETTE[k]} stroke="var(--surface)" stroke-width="1" />;
          });
        })}
      {chart.type === 'line' &&
        chart.series.map((s, k) => (
          <g key={s.name}>
            <polyline fill="none" stroke={PALETTE[k]} stroke-width="3" points={s.values.map((v, i) => `${M.left + band * (i + 0.5)},${y(v)}`).join(' ')} />
            {s.values.map((v, i) => (
              <circle key={i} cx={M.left + band * (i + 0.5)} cy={y(v)} r="4" fill={PALETTE[k]} />
            ))}
          </g>
        ))}
      <line x1={M.left} x2={W - M.right} y1={y(chart.yMin)} y2={y(chart.yMin)} class="axis" />
    </g>
  );
}

function Scatter({ chart }: { chart: Chart }) {
  const pw = W - M.left - M.right;
  const ph = H - M.top - M.bottom;
  const x0 = chart.xMin!;
  const x1 = chart.xMax!;
  const x = (v: number) => M.left + ((v - x0) / (x1 - x0)) * pw;
  const y = (v: number) => M.top + ph - ((v - chart.yMin) / (chart.yMax - chart.yMin)) * ph;
  const yt: number[] = [];
  for (let v = chart.yMin; v <= chart.yMax + 1e-9; v += chart.yStep) yt.push(Math.round(v * 1000) / 1000);
  const xt: number[] = [];
  for (let v = x0; v <= x1 + 1e-9; v += chart.xStep!) xt.push(Math.round(v * 1000) / 1000);
  return (
    <g>
      {yt.map((t) => (
        <g key={`y${t}`}>
          <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} class="grid" />
          <text x={M.left - 8} y={y(t) + 4} text-anchor="end" class="tick">
            {fmt(t)}
          </text>
        </g>
      ))}
      {xt.map((t) => (
        <g key={`x${t}`}>
          <line x1={x(t)} x2={x(t)} y1={M.top} y2={M.top + ph} class="grid" />
          <text x={x(t)} y={H - M.bottom + 18} text-anchor="middle" class="tick">
            {fmt(t)}
          </text>
        </g>
      ))}
      <text transform={`translate(16 ${M.top + ph / 2}) rotate(-90)`} text-anchor="middle" class="axis-label">
        {chart.yLabel}
      </text>
      <text x={M.left + pw / 2} y={H - 10} text-anchor="middle" class="axis-label">
        {chart.xLabel}
      </text>
      {chart.points!.map(([px, py], i) => (
        <circle key={i} cx={x(px)} cy={y(py)} r="5" fill={PALETTE[0]} fill-opacity="0.85" />
      ))}
    </g>
  );
}

function Pie({ chart }: { chart: Chart }) {
  const vs = chart.series[0]!.values;
  const total = vs.reduce((s, x) => s + x, 0);
  const cx = W / 2 - 80;
  const cy = H / 2 + 12;
  const r = 140;
  const colors = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
  let a = -Math.PI / 2;
  return (
    <g>
      {vs.map((v, i) => {
        const a0 = a;
        const a1 = a + (v / total) * 2 * Math.PI;
        a = a1;
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const p0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)];
        const p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
        return <path key={i} d={`M ${cx} ${cy} L ${p0[0]} ${p0[1]} A ${r} ${r} 0 ${large} 1 ${p1[0]} ${p1[1]} Z`} fill={colors[i]} stroke="var(--surface)" stroke-width="2" />;
      })}
      {chart.categories.map((c, i) => (
        <g key={c}>
          <rect x={cx + r + 30} y={cy - r + 8 + i * 30} width="16" height="16" fill={colors[i]} />
          <text x={cx + r + 54} y={cy - r + 21 + i * 30} class="tick legend-text">
            {c}: {fmt(vs[i]!)}
          </text>
        </g>
      ))}
    </g>
  );
}
