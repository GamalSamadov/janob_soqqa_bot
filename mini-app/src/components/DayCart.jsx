import { useState } from 'react';
import { dayLabel, money, num, piggyAmount, plural, signedMoney } from '../format';
import { haptic } from '../telegram';

const AMOUNT_CLASS = { INCOME: 'income', EXPENSE: 'expense', SAVING: 'saving' };

export default function DayCart({ draft, categoriesById, stats, user, onRemove, onConfirm, onBrowse }) {
  const [piggy, setPiggy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const items = draft
    .map((item) => ({ ...item, category: categoriesById.get(item.categoryId) }))
    .filter((item) => item.category);
  const sum = (type) => items.filter((i) => i.category.type === type).reduce((s, i) => s + i.amount, 0);
  const income = sum('INCOME');
  const expense = sum('EXPENSE');
  const saving = sum('SAVING');
  const piggyValue = piggyAmount(income, user.savingsPercent);
  const saved = stats.todayItems;

  const confirm = async () => {
    setSending(true);
    setError('');
    try {
      await onConfirm(piggy);
    } catch (err) {
      haptic('error');
      setError(err.message);
      setSending(false);
    }
  };

  return (
    <div className="screen" style={{ paddingBottom: 'calc(var(--nav-h) + var(--safe-b) + 110px)' }}>
      <h1 className="screen-title">Итог дня</h1>
      <p className="screen-sub">{dayLabel(stats.today)} · проверь записи и подтверди</p>

      {saved.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="row-between">
            <span className="muted" style={{ fontSize: 14 }}>
              Уже сохранено сегодня · {saved.length} {plural(saved.length, ['запись', 'записи', 'записей'])}
            </span>
            <b style={{ fontSize: 14 }}>
              <span className="income">+{num(stats.todayTotals.income)}</span>{' '}
              <span className="expense">−{num(stats.todayTotals.expense)}</span>
            </b>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <div className="empty">
          <div className="empty-emoji">🧾</div>
          <b>Пока пусто</b>
          Добавь доходы и расходы в «Категориях» — они появятся здесь.
          <div style={{ marginTop: 16 }}>
            <button className="btn btn-light" onClick={onBrowse}>🔍 Открыть категории</button>
          </div>
        </div>
      ) : (
        <>
          <h2 className="section-title">Новые записи</h2>
          <div className="list">
            {items.map((item) => (
              <div className="list-row" key={item.key}>
                <div className="list-icon" style={{ background: item.category.color }}>{item.category.emoji}</div>
                <div className="list-main">
                  <div className="list-title">{item.category.name}</div>
                  {item.note && <div className="list-sub">{item.note}</div>}
                </div>
                <div className={`list-amount ${AMOUNT_CLASS[item.category.type]}`}>{signedMoney(item.amount, item.category.type)}</div>
                <button className="icon-btn" aria-label="Убрать" onClick={() => onRemove(item.key)}>✕</button>
              </div>
            ))}
          </div>

          <div className="card totals">
            <div className="row-between"><span>💰 Доход</span><b className="income">+{money(income)}</b></div>
            <div className="row-between"><span>💸 Расход</span><b className="expense">−{money(expense)}</b></div>
            {saving > 0 && <div className="row-between"><span>🐷 В копилку</span><b className="saving">{money(saving)}</b></div>}
            <div className="row-between big"><span>Баланс</span><span>{income - expense >= 0 ? '+' : ''}{money(income - expense)}</span></div>
          </div>
        </>
      )}

      <div className="upsell">
        <div className="upsell-emoji">🐷</div>
        <div className="upsell-text">
          <b>
            {income > 0
              ? `Отложить ${user.savingsPercent}% дохода в копилку?`
              : `Отложить ${money(piggyValue)} в копилку?`}
          </b>
          {income > 0 ? `Это ${money(piggyValue)} — ` : ''}
          {stats.goal ? `шаг к цели «${stats.goal.title}»` : 'шаг к большой цели'}
        </div>
        <button
          className={`switch ${piggy ? 'on' : ''}`}
          role="switch"
          aria-checked={piggy}
          aria-label="Отложить в копилку"
          onClick={() => {
            haptic('select');
            setPiggy((v) => !v);
          }}
        />
      </div>

      {error && <p className="expense center" style={{ marginTop: 14 }}>{error}</p>}

      <div className="sticky-cta">
        <button className="btn btn-primary" disabled={sending} onClick={confirm}>
          {sending ? 'Сохраняю…' : items.length ? 'Подтвердить итог дня' : '🌿 Сегодня без трат — подтвердить'}
        </button>
      </div>
    </div>
  );
}
