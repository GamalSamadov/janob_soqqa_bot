import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import Modal from '../components/Modal';
import { SOURCE_LABEL, TYPE_CLASS, TYPE_LABEL, dayLabel, money, num, parseAmount, timeLabel } from '../format';

const TYPES = [
  { id: '', label: 'Все' },
  { id: 'INCOME', label: 'Доходы' },
  { id: 'EXPENSE', label: 'Расходы' },
  { id: 'SAVING', label: 'Накопления' },
];

function todayLocal() {
  return new Date().toLocaleDateString('en-CA');
}

function TransactionForm({ initial, categories, users, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    categoryId: initial ? initial.categoryId || '' : categories.find((c) => c.type === 'EXPENSE')?.id || '',
    amount: initial?.amount || 0,
    date: initial?.date || todayLocal(),
    note: initial?.note || '',
    userId: initial?.userId || users[0]?.id || '',
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, categoryId: Number(form.categoryId), userId: Number(form.userId) || undefined };
      if (initial) await api.updateTransaction(initial.id, payload);
      else await api.createTransaction(payload);
      onSaved(initial ? '✅ Операция обновлена' : '✅ Операция добавлена');
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal title={initial ? 'Изменить операцию' : 'Новая операция'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="form-field full">
            Категория
            <select className="select" value={form.categoryId} onChange={set('categoryId')}>
              {initial && !initial.categoryId && <option value="">{initial.title}</option>}
              {['EXPENSE', 'INCOME', 'SAVING'].map((type) => (
                <optgroup key={type} label={TYPE_LABEL[type]}>
                  {categories.filter((c) => c.type === type).map((c) => (
                    <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="form-field">
            Сумма, сум
            <input
              className="input"
              inputMode="numeric"
              value={form.amount ? num(form.amount) : ''}
              placeholder="0"
              onChange={(e) => setForm((f) => ({ ...f, amount: parseAmount(e.target.value) }))}
            />
          </label>
          <label className="form-field">
            Дата
            <input className="input" type="date" value={form.date} onChange={set('date')} />
          </label>
          <label className="form-field full">
            Комментарий
            <input className="input" value={form.note} maxLength={120} placeholder="Необязательно" onChange={set('note')} />
          </label>
          {!initial && users.length > 1 && (
            <label className="form-field full">
              Пользователь
              <select className="select" value={form.userId} onChange={set('userId')}>
                {users.map((u) => <option key={u.id} value={u.id}>{u.firstName || u.username || `ID ${u.telegramId}`}</option>)}
              </select>
            </label>
          )}
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-light" onClick={onClose}>Отмена</button>
          <button className="btn btn-primary" disabled={saving || !form.amount}>{saving ? 'Сохраняю…' : 'Сохранить'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Transactions({ onToast }) {
  const [filters, setFilters] = useState({ type: '', categoryId: '', from: '', to: '', search: '' });
  const [rows, setRows] = useState(null);
  const [categories, setCategories] = useState([]);
  const [users, setUsers] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [fresh, setFresh] = useState(new Set());
  const [editing, setEditing] = useState(null);
  const maxId = useRef(null);

  const load = useCallback(async () => {
    const res = await api.transactions(filters);
    if (maxId.current !== null) {
      const newIds = res.transactions.filter((t) => t.id > maxId.current).map((t) => t.id);
      if (newIds.length) setFresh(new Set(newIds));
    }
    maxId.current = Math.max(maxId.current || 0, res.lastId);
    setRows(res.transactions);
    setUpdatedAt(new Date());
  }, [filters]);

  useEffect(() => {
    Promise.all([api.categories(), api.users()]).then(([c, u]) => {
      setCategories(c.categories);
      setUsers(u.users);
    });
  }, []);

  useEffect(() => {
    load().catch(() => {});
    const timer = setInterval(() => load().catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, [load]);

  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  const remove = async (tx) => {
    if (!window.confirm(`Удалить операцию на ${money(tx.amount)}?`)) return;
    await api.deleteTransaction(tx.id);
    onToast('🗑 Операция удалена');
    load();
  };

  const exportCsv = async () => {
    const response = await api.exportCsv(filters);
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `janob-soqqa-${todayLocal()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const list = rows || [];
  const sum = (type) => list.filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Операции</h1>
          <p className="page-sub">
            <span className="live"><span className="live-dot" />Обновляется каждые 5 секунд{updatedAt && ` · ${updatedAt.toLocaleTimeString('ru-RU')}`}</span>
          </p>
        </div>
        <div className="toolbar" style={{ margin: 0 }}>
          <button className="btn btn-light" onClick={exportCsv}>⬇ Экспорт CSV</button>
          <button className="btn btn-primary" onClick={() => setEditing('new')}>+ Добавить операцию</button>
        </div>
      </div>

      <div className="toolbar">
        <div className="segmented">
          {TYPES.map((t) => (
            <button key={t.id} className={filters.type === t.id ? 'active' : ''} onClick={() => setFilters((f) => ({ ...f, type: t.id }))}>
              {t.label}
            </button>
          ))}
        </div>
        <select className="select" value={filters.categoryId} onChange={set('categoryId')}>
          <option value="">Все категории</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
        </select>
        <input className="input" type="date" value={filters.from} onChange={set('from')} title="С даты" />
        <input className="input" type="date" value={filters.to} onChange={set('to')} title="По дату" />
        <input className="input" placeholder="Поиск по комментарию" value={filters.search} onChange={set('search')} />
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Дата</th>
              <th>Категория</th>
              <th>Группа</th>
              <th>Комментарий</th>
              <th>Источник</th>
              {users.length > 1 && <th>Пользователь</th>}
              <th style={{ textAlign: 'right' }}>Сумма</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((tx) => (
              <tr key={tx.id} className={fresh.has(tx.id) ? 'fresh' : ''}>
                <td className="num">{dayLabel(tx.date)} <span className="muted">{timeLabel(tx.createdAt)}</span></td>
                <td>
                  <div className="cell-cat">
                    <span className="emoji-box" style={{ background: tx.category?.color || '#f3f4f6' }}>{tx.category?.emoji || '📦'}</span>
                    {tx.title}
                  </div>
                </td>
                <td><span className={`pill ${TYPE_CLASS[tx.type]}`}>{tx.group}</span></td>
                <td className="muted">{tx.note || '—'}</td>
                <td className="muted">{SOURCE_LABEL[tx.source] || tx.source}</td>
                {users.length > 1 && <td>{tx.user?.firstName || tx.user?.username || '—'}</td>}
                <td className={`num ${TYPE_CLASS[tx.type]}`} style={{ textAlign: 'right', fontWeight: 700 }}>
                  {tx.type === 'INCOME' ? '+' : tx.type === 'EXPENSE' ? '−' : '→ '}{num(tx.amount)}
                </td>
                <td>
                  <div className="row-actions">
                    <button className="btn btn-light btn-sm" onClick={() => setEditing(tx)} aria-label="Изменить">✏️</button>
                    <button className="btn btn-danger btn-sm" onClick={() => remove(tx)} aria-label="Удалить">🗑</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows === null && <div className="empty">Загружаю…</div>}
        {rows?.length === 0 && <div className="empty">Операций не найдено</div>}
        {list.length > 0 && (
          <div className="table-foot">
            <span>{list.length} операций</span>
            <span>
              <span className="income">+{money(sum('INCOME'))}</span> · <span className="expense">−{money(sum('EXPENSE'))}</span> · <span className="saving">отложено {money(sum('SAVING'))}</span>
            </span>
          </div>
        )}
      </div>

      {editing && (
        <TransactionForm
          initial={editing === 'new' ? null : editing}
          categories={categories}
          users={users}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            onToast(message);
            load();
          }}
        />
      )}
    </>
  );
}
