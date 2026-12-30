import { Plus } from 'lucide-react';
import { useApp } from '../context';
import { num } from '../format';
import { Bar, Empty, Header, RoundButton } from '../ui';

export default function Goals() {
  const { state, open, go } = useApp();
  const { goals, total } = state;
  const active = goals.filter((goal) => !goal.done);
  const bought = goals.filter((goal) => goal.done);

  return (
    <>
      <Header title="Цели">
        <RoundButton Icon={Plus} label="Добавить цель" onClick={() => open('goal')} />
      </Header>

      {active.length === 0 ? (
        <Empty text="MacBook, машина: то, на что копишь. Здесь видно, сколько уже отложено." action="Добавить цель" onAction={() => open('goal')} />
      ) : (
        <section className="card">
          {active.map((goal) => (
            <div key={goal.id} className="row">
              <button type="button" className="row flow" onClick={() => open('goal', { goal })}>
                <span className="name">{goal.title}<small>{num(goal.saved)} из {num(goal.amount)}</small></span>
                <Bar share={goal.saved / goal.amount} tone="lime" />
              </button>
              <RoundButton Icon={Plus} label={`Отложить: ${goal.title}`} onClick={() => go('day', { preset: { kind: 'goal', goalId: goal.id, title: goal.title } })} />
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <div className="row">
          <span className="name">Инвестиции<small>{num(total.sums.invest)}</small></span>
          <RoundButton Icon={Plus} label="Инвестировать" onClick={() => go('day', { preset: { kind: 'invest' } })} />
        </div>
      </section>

      {bought.length > 0 && (
        <>
          <h2>Куплено</h2>
          <section className="card">
            {bought.map((goal) => (
              <button key={goal.id} type="button" className="row" onClick={() => open('goal', { goal })}>
                <span className="name">{goal.title}</span>
                <span className="number">{num(goal.amount)}</span>
              </button>
            ))}
          </section>
        </>
      )}
    </>
  );
}
