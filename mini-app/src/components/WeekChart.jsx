import { useState } from 'react';
import { compact, money, weekdayShort } from '../format';

const H = 120;
const BAR = 12;
const GAP = 2;

export default function WeekChart({ days, today }) {
  const [active, setActive] = useState(null);
  const max = Math.max(1, ...days.flatMap((d) => [d.income, d.expense]));
  const width = 320;
  const band = width / days.length;
  const scale = (v) => (v / max) * (H - 8);
  const totalIncome = days.reduce((s, d) => s + d.income, 0);
  const totalExpense = days.reduce((s, d) => s + d.expense, 0);

  const bar = (x, value, color) => {
    const h = Math.max(value > 0 ? 3 : 0, scale(value));
    if (!h) return null;
    const r = Math.min(4, h);
    const y = H - h;
    return (
      <path
        d={`M${x},${H} V${y + r} Q${x},${y} ${x + r},${y} H${x + BAR - r} Q${x + BAR},${y} ${x + BAR},${y + r} V${H} Z`}
        fill={color}
      />
    );
  };

  const tip = active !== null ? days[active] : null;

  return (
    <div className="chart-card">
      <div className="legend">
        <span><i style={{ background: 'var(--series-income)' }} />Доход {compact(totalIncome)}</span>
        <span><i style={{ background: 'var(--series-expense)' }} />Расход {compact(totalExpense)}</span>
      </div>
      <div className="chart-wrap">
        {tip && (
          <div className="chart-tip" style={{ left: `${((active + 0.5) / days.length) * 100}%`, top: 0 }}>
            <b>{tip.date === today ? 'Сегодня' : weekdayShort(tip.date)}</b><br />
            Доход: {money(tip.income)}<br />
            Расход: {money(tip.expense)}
          </div>
        )}
        <svg viewBox={`0 0 ${width} ${H + 22}`} width="100%" role="img" aria-label="Доходы и расходы за 7 дней" onMouseLeave={() => setActive(null)}>
          {[0.5, 1].map((f) => (
            <line key={f} x1="0" x2={width} y1={H - (H - 8) * f} y2={H - (H - 8) * f} stroke="#e1e0d9" strokeWidth="1" />
          ))}
          <line x1="0" x2={width} y1={H} y2={H} stroke="#c3c2b7" strokeWidth="1" />
          {days.map((d, i) => {
            const center = band * i + band / 2;
            const x1 = center - BAR - GAP / 2;
            const x2 = center + GAP / 2;
            return (
              <g key={d.date}>
                {active === i && <rect x={band * i + 2} y="0" width={band - 4} height={H} rx="8" fill="rgba(17,19,24,.05)" />}
                {bar(x1, d.income, 'var(--series-income)')}
                {bar(x2, d.expense, 'var(--series-expense)')}
                <text x={center} y={H + 16} textAnchor="middle" fontSize="11" fill={d.date === today ? '#0f1115' : '#7c828e'} fontWeight={d.date === today ? 700 : 500}>
                  {d.date === today ? 'Сег' : weekdayShort(d.date)}
                </text>
                <rect
                  x={band * i}
                  y="0"
                  width={band}
                  height={H + 22}
                  fill="transparent"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => setActive(active === i ? null : i)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
