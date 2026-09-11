import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import Modal from '../components/Modal';
import { KIND_LABEL, TYPE_CLASS, TYPE_LABEL, money, num, parseAmount } from '../format';

const EMPTY = {
  emoji: '💸',
  name: '',
  type: 'EXPENSE',
  kind: 'want',
  monthlyLimit: 0,
  color: '#f3f4f6',
  imageUrl: '',
  description: '',
  keywords: '',
  sortOrder: 0,
  isActive: true,
};

function CategoryForm({ initial, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({ ...EMPTY, ...(initial || {}), imageUrl: initial?.imageUrl || '', description: initial?.description || '', kind: initial?.kind || 'want', color: (initial?.color || '#f3f4f6').toLowerCase() }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, sortOrder: Number(form.sortOrder) || 0 };
      if (initial) await api.updateCategory(initial.id, payload);
      else await api.createCategory(payload);
      onSaved(initial ? '✅ Категория сохранена' : '✅ Категория добавлена');
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal title={initial ? 'Изменить категорию' : 'Новая категория'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="form-field">
            Эмодзи
            <input className="input" value={form.emoji} maxLength={8} onChange={set('emoji')} />
          </label>
          <label className="form-field">
            Название
            <input className="input" value={form.name} maxLength={40} placeholder="Например, Кофе" onChange={set('name')} autoFocus />
          </label>
          <label className="form-field">
            Тип
            <select className="select" value={form.type} onChange={set('type')}>
              <option value="EXPENSE">Расход</option>
              <option value="INCOME">Доход</option>
              <option value="SAVING">Копилка</option>
            </select>
          </label>
          {form.type === 'EXPENSE' ? (
            <label className="form-field">
              Вид расхода
              <select className="select" value={form.kind} onChange={set('kind')}>
                <option value="need">Нужды (обязательное)</option>
                <option value="want">Желания (можно сократить)</option>
              </select>
            </label>
          ) : <div />}
          {form.type === 'EXPENSE' && (
            <label className="form-field">
              Лимит на месяц, сум
              <input
                className="input"
                inputMode="numeric"
                placeholder="0 — без лимита"
                value={form.monthlyLimit ? num(form.monthlyLimit) : ''}
                onChange={(e) => setForm((f) => ({ ...f, monthlyLimit: parseAmount(e.target.value) }))}
              />
            </label>
          )}
          <label className="form-field">
            Цвет фона
            <input className="input" type="color" value={form.color} onChange={set('color')} style={{ padding: 4 }} />
          </label>
          <label className="form-field full">
            Картинка (ссылка)
            <input className="input" value={form.imageUrl} placeholder="https://… — если пусто, будет эмодзи" onChange={set('imageUrl')} />
          </label>
          <label className="form-field full">
            Описание
            <input className="input" value={form.description} maxLength={200} onChange={set('description')} />
          </label>
          <label className="form-field full">
            Ключевые слова
            <input className="input" value={form.keywords} placeholder="такси, бензин, метро" onChange={set('keywords')} />
            <small>Бот сам определяет категорию по этим словам: «такси 15к» → эта категория</small>
          </label>
          <label className="form-field">
            Порядок в списке
            <input className="input" type="number" value={form.sortOrder} onChange={set('sortOrder')} />
          </label>
          <label className="check" style={{ alignSelf: 'end', height: 40 }}>
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />
            Показывать в Mini App
          </label>
        </div>
        {error && <div className="form-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn btn-light" onClick={onClose}>Отмена</button>
          <button className="btn btn-primary" disabled={saving || !form.name.trim()}>{saving ? 'Сохраняю…' : 'Сохранить'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Categories({ onToast }) {
  const [categories, setCategories] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => api.categories().then((res) => setCategories(res.categories)), []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (c) => {
    const note = c._count.transactions ? `\n\nОпераций в ней: ${c._count.transactions}. Они останутся, но без категории.` : '';
    if (!window.confirm(`Удалить категорию «${c.name}»?${note}`)) return;
    await api.deleteCategory(c.id);
    onToast('🗑 Категория удалена');
    load();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Категории</h1>
          <p className="page-sub">То, что видно в Mini App: доходы, расходы, копилка и лимиты</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>+ Новая категория</button>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Категория</th>
              <th>Тип</th>
              <th>Вид</th>
              <th style={{ textAlign: 'right' }}>Лимит / мес.</th>
              <th>Ключевые слова</th>
              <th style={{ textAlign: 'right' }}>Операций</th>
              <th>Статус</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(categories || []).map((c) => (
              <tr key={c.id}>
                <td>
                  <div className="cell-cat">
                    <span className="emoji-box" style={{ background: c.color }}>{c.imageUrl ? <img src={c.imageUrl} alt="" /> : c.emoji}</span>
                    <div>
                      <b>{c.name}</b>
                      {c.description && <div className="muted" style={{ fontSize: 12 }}>{c.description}</div>}
                    </div>
                  </div>
                </td>
                <td><span className={`pill ${TYPE_CLASS[c.type]}`}>{TYPE_LABEL[c.type]}</span></td>
                <td className="muted">{c.kind ? KIND_LABEL[c.kind] : '—'}</td>
                <td className="num" style={{ textAlign: 'right' }}>{c.monthlyLimit > 0 ? money(c.monthlyLimit) : <span className="muted">—</span>}</td>
                <td className="muted" style={{ maxWidth: 260, fontSize: 13 }}>{c.keywords || '—'}</td>
                <td className="num" style={{ textAlign: 'right' }}>{c._count.transactions}</td>
                <td>{c.isActive ? <span className="pill income">Активна</span> : <span className="pill">Скрыта</span>}</td>
                <td>
                  <div className="row-actions">
                    <button className="btn btn-light btn-sm" onClick={() => setEditing(c)} aria-label="Изменить">✏️</button>
                    <button className="btn btn-danger btn-sm" onClick={() => remove(c)} aria-label="Удалить">🗑</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {categories === null && <div className="empty">Загружаю…</div>}
        {categories?.length === 0 && <div className="empty">Категорий нет. Добавь первую!</div>}
      </div>

      {editing && (
        <CategoryForm
          initial={editing === 'new' ? null : editing}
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
