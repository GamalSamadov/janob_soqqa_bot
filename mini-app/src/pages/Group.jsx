import { useApp } from '../context';
import { monthTitle, num, percent } from '../format';
import { KIND_LABEL } from '../kinds';
import { Bar, Header, Money, Records } from '../ui';

// allTime — вся история: в ней только суммы по названиям, без отдельных записей
export default function Group({ kind, allTime }) {
  const { state: { today, month, total } } = useApp();
  const period = allTime ? total : month;
  const sum = period.sums[kind];
  const items = period.items.filter((item) => item.kind === kind);
  const byTitle = items.reduce((sums, { title, amount }) => sums.set(title, (sums.get(title) || 0) + amount), new Map());
  const parts = [...byTitle].sort(([, a], [, b]) => b - a);

  return (
    <>
      <Header title={KIND_LABEL[kind]} />
      <p className="total"><Money value={sum} /> <small>{allTime ? 'за всё время' : monthTitle(month.month, today).toLowerCase()}</small></p>
      {(allTime || parts.length > 1) && (
        <section className="card">
          {parts.map(([title, amount]) => (
            <div key={title} className="row flow">
              <span className="name">{title}</span>
              <small>{percent(amount / sum)}</small>
              <span className="number">{num(amount)}</span>
              <Bar share={amount / sum} />
            </div>
          ))}
        </section>
      )}
      {!allTime && items.length > 0 && <Records items={items} withDay />}
    </>
  );
}
