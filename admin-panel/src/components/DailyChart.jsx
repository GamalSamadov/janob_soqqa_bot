import { useState } from 'react';
import { compact, dayLabel, money } from '../format';

const W = 760;
const H = 220;
const LEFT = 44;
const BOTTOM = 24;
const GAP = 2;

function niceMax(value) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value);
  return step * power;
}

function columnPath(x, width, value, scale, base) {
  const h = Math.max(value > 0 ? 2 : 0, scale(value));
  if (!h) return null;
  const r = Math.min(4, h, width / 2);
  const y = base - h;
  return `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${base} Z`;
}

export default function DailyChart({ days, today }) {
  const [active, setActive] = useState(null);
  const max = niceMax(Math.max(...days.flatMap((d) => [d.income, d.expense])));
  const plotW = W - LEFT;
  const plotH = H - BOTTOM - 8;
  const base = H - BOTTOM;
  const band = plotW / days.length;
  const bar = Math.min(12, (band - 6 - GAP) / 2);
  const scale = (v) => (v / max) * plotH;
  const totalIncome = days.reduce((s, d) => s + d.income, 0);
  const totalExpense = days.reduce((s, d) => s + d.expense, 0);
  const tip = active !== null ? days[active] : null;

  return (
    <div>
      <div className="legend">
        <span><i style={{ background: 'var(--series-income)' }} />Доход · {money(totalIncome)}</span>
        <span><i style={{ background: 'var(--series-expense)' }} />Расход · {money(totalExpense)}</span>
      </div>
      <div className="chart-wrap">
        {tip && (
          <div className="chart-tip" style={{ left: `${((LEFT + band * active + band / 2) / W) * 100}%`, top: 8 }}>
            <b>{dayLabel(tip.date)}</b><br />
            Доход: {money(tip.income)}<br />
            Расход: {money(tip.expense)}
          </div>
        )}
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Доходы и расходы по дням" onMouseLeave={() => setActive(null)}>
          {[0, 0.5, 1].map((f) => {
            const y = base - plotH * f;
            return (
              <g key={f}>
                <line x1={LEFT} x2={W} y1={y} y2={y} stroke={f === 0 ? '#c3c2b7' : '#e1e0d9'} strokeWidth="1" />
                <text x={LEFT - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#7c828e" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {compact(max * f)}
                </text>
              </g>
            );
          })}
          {days.map((d, i) => {
            const center = LEFT + band * i + band / 2;
            const showLabel = i === 0 || (i + 1) % 5 === 0 || d.date === today;
            return (
              <g key={d.date}>
                {active === i && <rect x={LEFT + band * i + 1} y={8} width={band - 2} height={plotH} rx="6" fill="rgba(17,19,24,.05)" />}
                <path d={columnPath(center - bar - GAP / 2, bar, d.income, scale, base) || ''} fill="var(--series-income)" />
                <path d={columnPath(center + GAP / 2, bar, d.expense, scale, base) || ''} fill="var(--series-expense)" />
                {showLabel && (
                  <text x={center} y={H - 6} textAnchor="middle" fontSize="11" fill={d.date === today ? '#0f1115' : '#7c828e'} fontWeight={d.date === today ? 700 : 400}>
                    {Number(d.date.slice(8))}
                  </text>
                )}
                <rect x={LEFT + band * i} y="0" width={band} height={H} fill="transparent" onMouseEnter={() => setActive(i)} />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
