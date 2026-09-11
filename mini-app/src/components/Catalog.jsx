import { useState } from 'react';
import { compact, money } from '../format';
import { haptic } from '../telegram';

const FILTERS = [
  { id: 'all', label: 'Все' },
  { id: 'EXPENSE', label: '💸 Расходы' },
  { id: 'INCOME', label: '💰 Доходы' },
  { id: 'SAVING', label: '🐷 Копилка' },
  { id: 'need', label: 'Нужды' },
  { id: 'want', label: 'Желания' },
];

const AMOUNT_CLASS = { INCOME: 'income', EXPENSE: 'expense', SAVING: 'saving' };

function matches(category, filter) {
  if (filter === 'all') return true;
  if (filter === 'need' || filter === 'want') return category.kind === filter;
  return category.type === filter;
}

export default function Catalog({ categories, onOpen }) {
  const [filter, setFilter] = useState('all');
  const list = categories.filter((c) => matches(c, filter));

  return (
    <div className="screen">
      <h1 className="screen-title">Категории</h1>
      <p className="screen-sub">Выбери, куда ушли или откуда пришли деньги</p>

      <div className="chips">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            className={`chip ${filter === f.id ? 'active' : ''}`}
            onClick={() => {
              haptic('select');
              setFilter(f.id);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="grid">
        {list.map((c) => {
          const limitClass = c.limitPct >= 100 ? 'over' : c.limitPct >= 80 ? 'warn' : '';
          return (
            <div key={c.id} className="cat-card" role="button" tabIndex={0} onClick={() => onOpen(c)}>
              <div className="cat-visual" style={{ background: c.color }}>
                {c.imageUrl ? <img src={c.imageUrl} alt="" /> : c.emoji}
              </div>
              <div className="cat-body">
                <div className="cat-name">{c.name}</div>
                <div className="cat-prev">
                  прошлый мес. {c.prevMonth > 0 ? <s>{compact(c.prevMonth)}</s> : '—'}
                </div>
                <div className={`cat-now ${c.month > 0 ? AMOUNT_CLASS[c.type] : "muted"}`}>{money(c.month)}</div>
                {c.monthlyLimit > 0 && (
                  <div className={`cat-limit ${limitClass}`} title={`Лимит ${money(c.monthlyLimit)}`}>
                    <span style={{ width: `${Math.min(100, c.limitPct)}%` }} />
                  </div>
                )}
              </div>
              <button
                className="cat-plus"
                aria-label={`Добавить: ${c.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  haptic('light');
                  onOpen(c, true);
                }}
              >
                +
              </button>
            </div>
          );
        })}
      </div>
      {!list.length && <div className="empty"><div className="empty-emoji">🗂</div><b>Здесь пока пусто</b>Добавь категории в админ-панели.</div>}
    </div>
  );
}
