import { useApp } from '../context';
import { monthTitle, num, percent } from '../format';
import { KIND_LABEL } from '../kinds';
import { Bar, Header, Money, Records } from '../ui';

export default function Group({ kind }) {
  const { state: { today, month } } = useApp();
  const total = month.sums[kind];
  const items = month.items.filter((item) => item.kind === kind);
  const byTitle = items.reduce((sums, { title, amount }) => sums.set(title, (sums.get(title) || 0) + amount), new Map());
  const parts = [...byTitle].sort(([, a], [, b]) => b - a);

  return (
    <>
      <Header title={KIND_LABEL[kind]} />
      <p className="total"><Money value={total} /> <small>{monthTitle(month.month, today).toLowerCase()}</small></p>
      {parts.length > 1 && (
        <section className="card">
          {parts.map(([title, amount]) => (
            <div key={title} className="row flow">
              <span className="name">{title}</span>
              <small>{percent(amount / total)}</small>
              <span className="number">{num(amount)}</span>
              <Bar share={amount / total} />
            </div>
          ))}
        </section>
      )}
      {items.length > 0 && <Records items={items} withDay />}
    </>
  );
}
