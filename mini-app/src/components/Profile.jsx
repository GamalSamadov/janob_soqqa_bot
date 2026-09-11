import { useEffect, useState } from 'react';
import { api } from '../api';
import { compact, money, num, parseInputAmount, plural, relativeDay, signedMoney } from '../format';
import { confirmDialog, haptic } from '../telegram';

const AMOUNT_CLASS = { INCOME: 'income', EXPENSE: 'expense', SAVING: 'saving' };

function groupByDay(list) {
  const map = new Map();
  for (const tx of list) {
    if (!map.has(tx.date)) map.set(tx.date, []);
    map.get(tx.date).push(tx);
  }
  return [...map.entries()];
}

export default function Profile({ user, stats, onRepeat, onChanged, onToast }) {
  const [history, setHistory] = useState(null);
  const [form, setForm] = useState({
    goalTitle: user.goalTitle || '',
    goalAmount: user.goalAmount || 0,
    reminderTime: user.reminderTime,
    remindersOn: user.remindersOn,
    monthlyBudget: user.monthlyBudget || 0,
    savingsPercent: user.savingsPercent,
  });
  const [saving, setSaving] = useState(false);

  const loadHistory = () => api.transactions(60).then((res) => setHistory(res.transactions)).catch(() => setHistory([]));

  useEffect(() => {
    loadHistory();
  }, []);

  const changed = Object.keys(form).some((key) => (form[key] ?? '') !== (user[key] ?? (key === 'goalTitle' ? '' : 0)));

  const save = async () => {
    setSaving(true);
    try {
      await api.updateSettings(form);
      await onChanged();
      haptic('success');
      onToast('✅ Настройки сохранены');
    } catch (err) {
      haptic('error');
      onToast(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (tx) => {
    if (!(await confirmDialog(`Удалить запись «${tx.category?.name || 'Без категории'}» на ${money(tx.amount)}?`))) return;
    await api.removeTransaction(tx.id);
    haptic('light');
    await Promise.all([loadHistory(), onChanged()]);
    onToast('🗑 Запись удалена');
  };

  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || 'Без имени';
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="screen">
      <div className="profile-head">
        <div className="avatar">{name[0].toUpperCase()}</div>
        <h1 className="screen-title" style={{ fontSize: 22 }}>{name}</h1>
        {user.username && <span className="muted">@{user.username}</span>}
      </div>

      <div className="tiles" style={{ marginTop: 18 }}>
        <div className="tile center">
          <div className="tile-value">🔥 {stats.streak}</div>
          <div className="tile-label">{plural(stats.streak, ['день', 'дня', 'дней'])} подряд</div>
        </div>
        <div className="tile center">
          <div className="tile-value">🌿 {stats.noSpendDays}</div>
          <div className="tile-label">без трат</div>
        </div>
        <div className="tile center">
          <div className="tile-value">🐷 {compact(stats.savedTotal)}</div>
          <div className="tile-label">в копилке</div>
        </div>
      </div>

      <h2 className="section-title">🎯 Цель накоплений</h2>
      <div className="card">
        <div className="field">
          <label>Название</label>
          <input value={form.goalTitle} placeholder="Например, iPhone" maxLength={60} onChange={set('goalTitle')} />
        </div>
        <div className="field">
          <label>Сумма цели</label>
          <input
            inputMode="numeric"
            placeholder="0"
            value={form.goalAmount ? num(form.goalAmount) : ''}
            onChange={(e) => setForm((f) => ({ ...f, goalAmount: parseInputAmount(e.target.value) }))}
          />
        </div>
        {stats.goal && (
          <>
            <div className="goal-bar"><span style={{ width: `${stats.goal.pct}%` }} /></div>
            <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
              Накоплено {money(stats.goal.saved)} из {money(stats.goal.amount)} · {stats.goal.pct}%
            </p>
          </>
        )}
      </div>

      <h2 className="section-title">⚙️ Настройки</h2>
      <div className="card">
        <div className="field">
          <label>Ежедневный вопрос<small>бот спросит про доход и расход</small></label>
          <input type="time" value={form.reminderTime} onChange={set('reminderTime')} />
        </div>
        <div className="field">
          <label>Напоминания</label>
          <button
            className={`switch ${form.remindersOn ? 'on' : ''}`}
            role="switch"
            aria-checked={form.remindersOn}
            aria-label="Напоминания"
            onClick={() => setForm((f) => ({ ...f, remindersOn: !f.remindersOn }))}
          />
        </div>
        <div className="field">
          <label>Бюджет на месяц<small>0 — считать от дохода</small></label>
          <input
            inputMode="numeric"
            placeholder="0"
            value={form.monthlyBudget ? num(form.monthlyBudget) : ''}
            onChange={(e) => setForm((f) => ({ ...f, monthlyBudget: parseInputAmount(e.target.value) }))}
          />
        </div>
        <div className="field">
          <label>Откладывать<small>процент от дохода</small></label>
          <select value={form.savingsPercent} onChange={(e) => setForm((f) => ({ ...f, savingsPercent: Number(e.target.value) }))}>
            {[0, 5, 10, 15, 20, 25, 30, 40, 50].map((p) => <option key={p} value={p}>{p}%</option>)}
          </select>
        </div>
      </div>
      {changed && (
        <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={saving} onClick={save}>
          {saving ? 'Сохраняю…' : 'Сохранить'}
        </button>
      )}

      <h2 className="section-title">📜 Мои записи <small>60 дней</small></h2>
      {history === null && <div className="empty">Загружаю…</div>}
      {history?.length === 0 && (
        <div className="empty"><div className="empty-emoji">📭</div><b>Записей пока нет</b>Начни с «Итога дня» — и здесь появится история.</div>
      )}
      {history && groupByDay(history).map(([day, list]) => {
        const inc = list.filter((t) => t.type === 'INCOME').reduce((s, t) => s + t.amount, 0);
        const exp = list.filter((t) => t.type === 'EXPENSE').reduce((s, t) => s + t.amount, 0);
        return (
          <div key={day}>
            <div className="day-head">
              <span>{relativeDay(day, stats.today)}</span>
              <span><span className="income">+{num(inc)}</span> · <span className="expense">−{num(exp)}</span></span>
            </div>
            <div className="list">
              {list.map((tx) => (
                <div className="list-row" key={tx.id}>
                  <div className="list-icon" style={{ background: tx.category?.color || '#f3f4f6' }}>{tx.category?.emoji || '📦'}</div>
                  <div className="list-main">
                    <div className="list-title">{tx.category?.name || 'Без категории'}</div>
                    <div className="list-sub">
                      <span className={AMOUNT_CLASS[tx.type]}>{signedMoney(tx.amount, tx.type)}</span>
                      {tx.note ? ` · ${tx.note}` : ''}
                    </div>
                  </div>
                  {tx.category && <button className="repeat-btn" onClick={() => onRepeat(tx)}>Повторить</button>}
                  <button className="icon-btn" aria-label="Удалить" onClick={() => remove(tx)}>🗑</button>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
