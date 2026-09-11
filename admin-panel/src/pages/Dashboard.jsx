import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import DailyChart from '../components/DailyChart';
import { TYPE_CLASS, dayLabel, money, monthLabel, num, shiftMonth } from '../format';

function Delta({ cur, prev, goodWhenUp }) {
  if (!prev) return <div className="kpi-delta">нет данных за прошлый месяц</div>;
  const pct = Math.round(((cur - prev) / prev) * 100);
  const good = pct === 0 ? null : (pct > 0) === goodWhenUp;
  return (
    <div className="kpi-delta">
      <span className={good === null ? '' : good ? 'income' : 'expense'}>{pct > 0 ? '▲' : pct < 0 ? '▼' : '•'} {Math.abs(pct)}%</span> к прошлому месяцу
    </div>
  );
}

export default function Dashboard({ onOpenTransactions }) {
  const [month, setMonth] = useState(null);
  const [data, setData] = useState(null);
  const [recent, setRecent] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [dash, tx] = await Promise.all([api.dashboard(month), api.transactions({})]);
      setData(dash);
      setRecent(tx.transactions.slice(0, 8));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [month]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [load]);

  if (error && !data) return <div className="empty">😕 {error}</div>;
  if (!data) return <div className="empty">Загружаю…</div>;

  const { totals, prev } = data;
  const currentMonth = data.today.slice(0, 7);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Дашборд</h1>
          <p className="page-sub">Все деньги за месяц на одном экране · обновляется сам</p>
        </div>
        <div className="segmented">
          <button onClick={() => setMonth(shiftMonth(data.month, -1))}>‹</button>
          <button className="active">{monthLabel(data.month)}</button>
          <button disabled={data.month >= currentMonth} onClick={() => setMonth(shiftMonth(data.month, 1))}>›</button>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">Доход</div>
          <div className="kpi-value income">{money(totals.income)}</div>
          <Delta cur={totals.income} prev={prev.income} goodWhenUp />
        </div>
        <div className="kpi">
          <div className="kpi-label">Расход</div>
          <div className="kpi-value expense">{money(totals.expense)}</div>
          <Delta cur={totals.expense} prev={prev.expense} goodWhenUp={false} />
        </div>
        <div className="kpi">
          <div className="kpi-label">Баланс</div>
          <div className="kpi-value">{totals.balance > 0 ? '+' : ''}{money(totals.balance)}</div>
          <div className="kpi-delta">🐷 в копилку: {money(totals.saving)}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Остаётся от дохода</div>
          <div className="kpi-value">{totals.savingsRate === null ? '—' : `${totals.savingsRate}%`}</div>
          <div className="kpi-delta">{totals.count} операций за месяц</div>
        </div>
      </div>

      <div className="panels">
        <section className="panel">
          <div className="panel-title">Доходы и расходы по дням <small>наведи на столбик</small></div>
          <DailyChart days={data.days} today={data.today} />
        </section>

        <section className="panel">
          <div className="panel-title">Расходы по категориям <small>| — лимит</small></div>
          {data.byCategory.length === 0 && <div className="empty">Расходов пока нет</div>}
          <div className="cat-bars">
            {(() => {
              const max = Math.max(1, ...data.byCategory.map((c) => Math.max(c.amount, c.limit)));
              return data.byCategory.map((c) => {
                const over = c.limit > 0 && c.amount > c.limit;
                return (
                  <div key={c.id}>
                    <div className="cat-bar-head">
                      <span>{c.emoji} {c.name}</span>
                      <span className="num">
                        {over && <span className="status-over">⚠ превышен · </span>}
                        {money(c.amount)}{c.limit > 0 && <span className="muted"> / {num(c.limit)}</span>}
                      </span>
                    </div>
                    <div className="cat-bar-track" title={`${c.name}: ${money(c.amount)}`}>
                      <div className="cat-bar-fill" style={{ width: `${(c.amount / max) * 100}%` }} />
                      {c.limit > 0 && <div className="cat-bar-limit" style={{ left: `calc(${(c.limit / max) * 100}% - 1px)` }} />}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-title">
          Последние операции
          <button className="btn btn-light btn-sm" onClick={onOpenTransactions}>Все операции →</button>
        </div>
        {recent.length === 0 ? (
          <div className="empty">Операций пока нет. Напиши боту, например: «такси 15к»</div>
        ) : (
          <div className="table-wrap">
            <table>
              <tbody>
                {recent.map((tx) => (
                  <tr key={tx.id}>
                    <td className="num muted">{dayLabel(tx.date)}</td>
                    <td>
                      <div className="cell-cat">
                        <span className="emoji-box" style={{ background: tx.category?.color || '#f3f4f6' }}>{tx.category?.emoji || '📦'}</span>
                        {tx.category?.name || 'Без категории'}
                      </div>
                    </td>
                    <td className="muted">{tx.note || ''}</td>
                    <td className={`num ${TYPE_CLASS[tx.type]}`} style={{ textAlign: 'right', fontWeight: 700 }}>
                      {tx.type === 'INCOME' ? '+' : tx.type === 'EXPENSE' ? '−' : '→ '}{num(tx.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
