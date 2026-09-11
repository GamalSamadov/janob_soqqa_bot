import { useEffect, useState } from 'react';
import { getToken, setToken } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import Categories from './pages/Categories';

const PAGES = [
  { id: 'dashboard', icon: '📊', label: 'Дашборд' },
  { id: 'transactions', icon: '🧾', label: 'Операции' },
  { id: 'categories', icon: '🗂', label: 'Категории' },
];

export default function App() {
  const [authed, setAuthed] = useState(Boolean(getToken()));
  const [page, setPage] = useState('dashboard');
  const [toast, setToast] = useState('');

  useEffect(() => {
    const logout = () => setAuthed(false);
    window.addEventListener('admin-logout', logout);
    return () => window.removeEventListener('admin-logout', logout);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), 2400);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!authed) return <Login onSuccess={() => setAuthed(true)} />;

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand"><span className="brand-logo">💰</span>Janob Soqqa</div>
        {PAGES.map((p) => (
          <button key={p.id} className={`nav-link ${page === p.id ? 'active' : ''}`} onClick={() => setPage(p.id)}>
            <span>{p.icon}</span>{p.label}
          </button>
        ))}
        <div className="sidebar-foot">
          <span>Личный финансовый бот</span>
          <button
            className="btn btn-light btn-sm"
            onClick={() => {
              setToken('');
              setAuthed(false);
            }}
          >
            Выйти
          </button>
        </div>
      </aside>
      <main className="main">
        {page === 'dashboard' && <Dashboard onOpenTransactions={() => setPage('transactions')} />}
        {page === 'transactions' && <Transactions onToast={setToast} />}
        {page === 'categories' && <Categories onToast={setToast} />}
      </main>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
