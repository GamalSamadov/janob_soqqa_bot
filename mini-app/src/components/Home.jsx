import { useState } from 'react';
import Stories from './Stories';
import WeekChart from './WeekChart';
import { compact, dayLabel, money, num, plural, weekdayLabel } from '../format';
import { haptic } from '../telegram';

export default function Home({ user, stats, advice, onRecord, onGoal }) {
  const [tipIndex, setTipIndex] = useState(0);
  const name = user.firstName || 'друг';
  const a = stats.allowance;
  const t = stats.todayTotals;
  const spentPct = a && a.daily > 0 ? Math.min(100, (t.expense / a.daily) * 100) : t.expense > 0 ? 100 : 0;

  return (
    <div className="screen">
      <header className="header">
        <div className="avatar">{name[0].toUpperCase()}</div>
        <div>
          <div className="hello">Привет, {name} 👋</div>
          <div className="hello-sub">
            {weekdayLabel(stats.today)}, {dayLabel(stats.today)}
            {stats.streak > 0 && ` · 🔥 ${stats.streak} ${plural(stats.streak, ['день', 'дня', 'дней'])} подряд`}
          </div>
        </div>
      </header>

      <Stories stats={stats} />

      <section className="hero">
        <div className="hero-label">{a ? 'Сегодня можно потратить' : 'Дневной лимит'}</div>
        {a ? (
          <div className="hero-value">{num(Math.max(0, a.leftToday))} <small>сум</small></div>
        ) : (
          <div className="hero-value" style={{ fontSize: 22, lineHeight: 1.3 }}>Запиши доход или задай бюджет в профиле</div>
        )}
        {a && (
          <div className={`hero-meter ${a.leftToday < 0 ? 'over' : ''}`}>
            <span style={{ width: `${spentPct}%` }} />
          </div>
        )}
        <div className="hero-today">
          <span>💰 +{num(t.income)}</span>
          <span>💸 −{num(t.expense)}</span>
          {a && a.leftToday < 0 && <span>⚠️ сверх на {num(-a.leftToday)}</span>}
        </div>
        <button className="btn btn-white" onClick={onRecord}>📝 Записать день</button>
        {stats.checkedToday && <div className="badge-done">✅ Итог дня подведён</div>}
      </section>

      {advice.length > 0 && (
        <section className="advice">
          <div className="advice-head">
            <span>💡 Совет дня</span>
            {advice.length > 1 && (
              <button
                className="link-btn"
                onClick={() => {
                  haptic('select');
                  setTipIndex((i) => (i + 1) % advice.length);
                }}
              >
                Ещё →
              </button>
            )}
          </div>
          <p className="advice-text">{advice[tipIndex]}</p>
        </section>
      )}

      <h2 className="section-title">Последние 7 дней</h2>
      <WeekChart days={stats.last7} today={stats.today} />

      <h2 className="section-title">Этот месяц <small>осталось {stats.daysLeft} {plural(stats.daysLeft, ['день', 'дня', 'дней'])}</small></h2>
      <div className="tiles">
        <div className="tile">
          <div className="tile-label">Доход</div>
          <div className="tile-value income">{compact(stats.month.income)}</div>
        </div>
        <div className="tile">
          <div className="tile-label">Расход</div>
          <div className="tile-value expense">{compact(stats.month.expense)}</div>
        </div>
        <div className="tile">
          <div className="tile-label">Остаётся</div>
          <div className="tile-value">{stats.savingsRate === null ? '—' : `${stats.savingsRate}%`}</div>
        </div>
      </div>

      <h2 className="section-title">Копилка</h2>
      {stats.goal ? (
        <button className="card" style={{ width: '100%', textAlign: 'left' }} onClick={onGoal}>
          <div className="row-between">
            <b>🐷 {stats.goal.title}</b>
            <b>{stats.goal.pct}%</b>
          </div>
          <div className="goal-bar"><span style={{ width: `${stats.goal.pct}%` }} /></div>
          <div className="row-between" style={{ marginTop: 8, fontSize: 13 }}>
            <span className="muted">Накоплено {money(stats.goal.saved)}</span>
            <span className="muted">из {compact(stats.goal.amount)}</span>
          </div>
        </button>
      ) : (
        <button className="card" style={{ width: '100%', textAlign: 'left' }} onClick={onGoal}>
          <div className="row">
            <span style={{ fontSize: 30 }}>🐷</span>
            <div>
              <b>Поставь цель</b>
              <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                {stats.savedTotal > 0 ? `В копилке уже ${money(stats.savedTotal)}. ` : ''}Я посчитаю, когда ты её достигнешь.
              </div>
            </div>
          </div>
        </button>
      )}
    </div>
  );
}
