import { useState } from "react";
import { rs } from "../lib/fmt";

type Chart = { labels: string[]; values: number[]; unit?: string; label_name?: string };

const fmtVal = (c: Chart, v: number) => (c.unit === "PKR" || !c.unit ? rs(v) : `${Math.round(v).toLocaleString("en-US")} ${c.unit}`);

/** One series of magnitudes by category: one hue, no legend, value at the bar tip (top 3 only), hover tooltip,
 * table view. Bars <= 24px, 4px rounded data end, square at the baseline. Values come straight from the API. */
export function Bars({ chart, title }: { chart: Chart; title?: string }) {
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const n = chart.labels.length;
  if (!n) return null;
  const max = Math.max(...chart.values, 0) || 1;
  const rowH = 32, labW = 190, valW = 120, W = 680, plotW = W - labW - valW, H = n * rowH + 6, bar = Math.min(20, rowH - 10);
  return (
    <figure className="mt-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <figcaption className="text-sm font-semibold">{title}</figcaption>
        <button className="btn btn-quiet btn-sm" onClick={() => setTable(!table)}>{table ? "Chart view" : "Table view"}</button>
      </div>
      {table ? (
        <table className="tbl"><thead><tr><th>{chart.label_name || "Name"}</th><th className="text-right">Value</th></tr></thead>
          <tbody>{chart.labels.map((l, i) => <tr key={i}><td>{l}</td><td className="num text-right">{fmtVal(chart, chart.values[i])}</td></tr>)}</tbody></table>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title || "bar chart"} className="w-full">
            {chart.labels.map((l, i) => {
              const y = i * rowH + 3, w = Math.max(2, (plotW * Math.max(0, chart.values[i])) / max), by = y + (rowH - bar) / 2;
              return (
                <g key={i} className="chart-row" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  <rect x={0} y={y} width={W} height={rowH} fill="transparent" />
                  <text x={labW - 10} y={y + rowH / 2 + 4} textAnchor="end" fontSize="12.5" fill="#2a3245">{l.length > 26 ? l.slice(0, 25) + "…" : l}</text>
                  <path className="chart-mark" d={`M${labW},${by} h${w - 4} a4,4 0 0 1 4,4 v${bar - 8} a4,4 0 0 1 -4,4 h-${w - 4} z`} />
                  {(i < 3 || n <= 6 || hover === i) && (
                    <text x={labW + w + 8} y={y + rowH / 2 + 4} fontSize="12.5" fill="#131929" className="num">{fmtVal(chart, chart.values[i])}</text>
                  )}
                </g>
              );
            })}
            <line x1={labW} x2={labW} y1={0} y2={H} stroke="#dde2e0" />
          </svg>
          {hover !== null && (
            <div className="pointer-events-none absolute right-2 top-0 rounded-md bg-ink px-2.5 py-1.5 text-xs text-white shadow">
              <b>{chart.labels[hover]}</b><br />{fmtVal(chart, chart.values[hover])}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

/** Daily sales: a 2px line with a 10% wash, the last point marked and labelled, hover shows the day. */
export function Spark({ series, height = 64 }: { series: { date: string; value: number }[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (series.length < 2) return null;
  const W = 320, H = height, pad = 6, max = Math.max(...series.map((s) => s.value)) || 1;
  const x = (i: number) => pad + (i * (W - pad * 2)) / (series.length - 1);
  const y = (v: number) => H - pad - (v / max) * (H - pad * 2);
  const d = series.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(s.value).toFixed(1)}`).join(" ");
  const last = series.length - 1, h = hover ?? last;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Daily sales, last ${series.length} days`}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          setHover(Math.max(0, Math.min(last, Math.round(((e.clientX - r.left) / r.width) * last))));
        }} onMouseLeave={() => setHover(null)}>
        <path d={`${d} L${x(last)},${H - pad} L${x(0)},${H - pad} Z`} fill="#0f9e6e" opacity="0.1" />
        <path d={d} fill="none" stroke="#0f9e6e" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && <line x1={x(h)} x2={x(h)} y1={pad} y2={H - pad} stroke="#8a929e" strokeWidth="1" />}
        <circle cx={x(h)} cy={y(series[h].value)} r="4" fill="#0f9e6e" stroke="#fff" strokeWidth="2" />
      </svg>
      <p className="num mt-1 text-xs text-muted">{series[h].date}: <b className="text-ink">{rs(series[h].value)}</b></p>
    </div>
  );
}
