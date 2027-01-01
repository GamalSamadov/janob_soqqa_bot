import { useApp } from '../context';
import { DebtList, openDebts } from '../debts';
import { num, percent, periodTitle, shown } from '../format';
import { t } from '../i18n';
import { sumOf } from '../kinds';
import { Bar, Header, Records, Total } from '../ui';

// allTime — вся история: в ней только суммы по названиям, без отдельных записей
export default function Group({ kind, allTime }) {
  const { state } = useApp();
  const { today, month, total } = state;
  const debts = kind === 'debt' ? openDebts(state) : [];
  const period = allTime ? total : month;
  const sum = sumOf(period.sums, kind);
  const items = period.items.filter((item) => item.kind === kind);
  const byTitle = items.reduce((sums, { title, amount }) => sums.set(title, (sums.get(title) || 0) + amount), new Map());
  const parts = [...byTitle].sort(([, a], [, b]) => b - a);

  return (
    <>
      <Header title={t.kinds[kind]} />
      {debts.length > 0 && <DebtList debts={debts} />}
      {kind === 'debt' && <h2>{t.debts.mine.less}</h2>}
      <p className="total"><Total value={sum} /> <small>{allTime ? t.forAllTime : periodTitle(month, today).toLowerCase()}</small></p>
      {(allTime || parts.length > 1) && (
        <section className="card">
          {parts.map(([title, amount]) => (
            <div key={title} className="row flow">
              <span className="name">{title}</span>
              <small>{percent(amount / sum)}</small>
              <span className="number">{num(amount, shown)}</span>
              <Bar share={amount / sum} />
            </div>
          ))}
        </section>
      )}
      {!allTime && items.length > 0 && <Records items={items} withDay />}
    </>
  );
}
