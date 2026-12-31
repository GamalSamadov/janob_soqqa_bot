import { Plus } from 'lucide-react';
import { useApp } from '../context';
import { num, short } from '../format';
import { t } from '../i18n';
import { Bar, Empty, Header, RoundButton } from '../ui';

export default function Goals() {
  const { state, open, go } = useApp();
  const { goals, total } = state;
  const active = goals.filter((goal) => !goal.done);
  const bought = goals.filter((goal) => goal.done);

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
                <span className="name">{goal.title}<small>{t.savedOf(num(goal.saved, goal.currency), short(goal.amount, goal.currency))}</small></span>
                <Bar share={goal.saved / goal.amount} tone="lime" />
              </button>
              <RoundButton Icon={Plus} label={t.putAside(goal.title)} onClick={() => go('day', { preset: { kind: 'goal', goalId: goal.id, title: goal.title } })} />
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <div className="row">
          <span className="name">{t.kinds.invest}<small>{num(total.sums.invest)}</small></span>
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
                <span className="number">{short(goal.amount, goal.currency)}</span>
              </button>
            ))}
          </section>
        </>
      )}
    </>
  );
}
