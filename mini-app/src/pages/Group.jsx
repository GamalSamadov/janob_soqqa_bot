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
  // вернули за покупку — в её же группе потрачено меньше
  const placeOf = (item) => item.refundOf || item;
  const items = period.items.filter((item) => placeOf(item).kind === kind);
  const byTitle = new Map();
  for (const item of items) {
    const { title } = placeOf(item);
    byTitle.set(title, (byTitle.get(title) || 0) + (item.refundOf ? -item.amount : item.amount));
  }
  const parts = [...byTitle].filter(([, amount]) => amount).sort(([, a], [, b]) => b - a);
  const share = (amount) => (sum > 0 ? Math.max(0, amount) / sum : 0);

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
              {share(amount) > 0 && <small>{percent(share(amount))}</small>}
              <span className="number">{num(amount, shown)}</span>
              <Bar share={share(amount)} />
            </div>
          ))}
        </section>
      )}
      {!allTime && items.length > 0 && <Records items={items} withDay />}
    </>
  );
}
