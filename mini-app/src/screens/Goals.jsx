import { Plus } from 'lucide-react';
import { useApp } from '../context';
import { convert, money, num, shown } from '../format';
import { t } from '../i18n';
import { Amount, Bar, Empty, Header, RoundButton, Total } from '../ui';

export default function Goals() {
  const { state, open, go } = useApp();
  const { goals, rates, total } = state;
  const active = goals.filter((goal) => !goal.done);
  const bought = goals.filter((goal) => goal.done);
  const progress = ({ saved, amount }, currency) => t.savedOf(num(saved, currency), money(amount, currency));
  const near = ({ saved, amount, currency }) => ({ saved: convert(saved, currency, shown, rates), amount: convert(amount, currency, shown, rates) });

  return (
    <>
      <Header title={t.tabs.goals}>
        <RoundButton Icon={Plus} label={t.addGoal} onClick={() => open('goal')} />
      </Header>

      {active.length === 0 ? (
        <Empty text={t.goalsEmpty} action={t.addGoal} onAction={() => open('goal')} />
      ) : (
        <section className="card">
          {active.map((goal) => (
            <div key={goal.id} className="row">
              <button type="button" className="row flow" onClick={() => open('goal', { goal })}>
                <span className="name">
                  {goal.title}<small>{progress(goal, goal.currency)}</small>
                  {goal.currency !== shown && <small>≈ {progress(near(goal), shown)}</small>}
                </span>
                <Bar share={goal.saved / goal.amount} tone="lime" />
              </button>
              <RoundButton Icon={Plus} label={t.putAside(goal.title)} onClick={() => go('day', { preset: { kind: 'goal', goalId: goal.id, title: goal.title } })} />
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <div className="row">
          <span className="name">{t.kinds.invest}<small><Total value={total.sums.invest} /></small></span>
          <RoundButton Icon={Plus} label={t.invest} onClick={() => go('day', { preset: { kind: 'invest' } })} />
        </div>
      </section>

      {bought.length > 0 && (
        <>
          <h2>{t.bought}</h2>
          <section className="card">
            {bought.map((goal) => (
              <button key={goal.id} type="button" className="row" onClick={() => open('goal', { goal })}>
                <span className="name">{goal.title}</span>
                <Amount value={goal.amount} currency={goal.currency} />
              </button>
            ))}
          </section>
        </>
      )}
    </>
  );
}
