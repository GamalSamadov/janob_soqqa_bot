import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { closeApp, haptic, insideTelegram } from './telegram';
import Onboarding from './components/Onboarding';
import Home from './components/Home';
import Catalog from './components/Catalog';
import DayCart from './components/DayCart';
import Profile from './components/Profile';
import CategorySheet from './components/CategorySheet';
import BottomNav from './components/BottomNav';

const ONBOARDED_KEY = 'soqqa:onboarded';
const draftKey = (day) => `soqqa:draft:${day}`;

function storage(action, key, value) {
  try {
    if (action === 'get') return JSON.parse(localStorage.getItem(key) || 'null');
    if (action === 'set') localStorage.setItem(key, JSON.stringify(value));
    if (action === 'clean') {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('soqqa:draft:') && k !== key)
        .forEach((k) => localStorage.removeItem(k));
    }
  } catch {
    return null;
  }
  return null;
}

export default function App() {
  const [status, setStatus] = useState(insideTelegram ? 'loading' : 'no-telegram');
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('home');
  const [draft, setDraft] = useState([]);
  const [sheet, setSheet] = useState(null);
  const [toast, setToast] = useState('');
  const [showOnboarding, setShowOnboarding] = useState(false);

  const refresh = useCallback(async () => {
    const next = await api.me();
    setData(next);
    return next;
  }, []);

  useEffect(() => {
    if (!insideTelegram) return;
    api.me()
      .then((next) => {
        const day = next.stats.today;
        storage('clean', draftKey(day));
        setDraft(storage('get', draftKey(day)) || []);
        setData(next);
        setShowOnboarding(!next.user.onboarded && !storage('get', ONBOARDED_KEY));
        setStatus('ready');
      })
      .catch((err) => {
        setError(err.message);
        setStatus('error');
      });
  }, []);

  useEffect(() => {
    if (data) storage('set', draftKey(data.stats.today), draft);
  }, [draft, data]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  const categoriesById = useMemo(
    () => new Map((data?.stats.byCategory || []).map((c) => [c.id, c])),
    [data],
  );

  const addToDraft = useCallback((category, amount, note = '') => {
    setDraft((items) => [...items, { key: `${Date.now()}-${Math.random()}`, categoryId: category.id, amount, note }]);
    haptic('success');
    setToast(`${category.emoji} Добавлено в итог дня`);
  }, []);

  const removeFromDraft = useCallback((key) => {
    setDraft((items) => items.filter((item) => item.key !== key));
    haptic('light');
  }, []);

  const finishOnboarding = useCallback(() => {
    storage('set', ONBOARDED_KEY, true);
    setShowOnboarding(false);
    api.onboarded().catch(() => {});
  }, []);

  const confirmDay = useCallback(async (saveToPiggy) => {
    const items = draft.map(({ categoryId, amount, note }) => ({ categoryId, amount, note }));
    await api.confirmDay(items, saveToPiggy);
    setDraft([]);
    haptic('success');
    setStatus('done');
    if (insideTelegram) setTimeout(closeApp, 1600);
  }, [draft]);

  const openTab = useCallback((next) => {
    setTab(next);
    haptic('select');
    window.scrollTo({ top: 0 });
  }, []);

  if (status === 'no-telegram') {
    return (
      <div className="fullscreen-msg">
        <div className="big">💰</div>
        <h2>Janob Soqqa</h2>
        <p>Это приложение работает внутри Telegram.<br />Открой бота и нажми кнопку «💰 Открыть».</p>
      </div>
    );
  }
  if (status === 'loading') return <div className="loader">💰</div>;
  if (status === 'error') {
    return (
      <div className="fullscreen-msg">
        <div className="big">😕</div>
        <h2>Не получилось загрузить</h2>
        <p>{error}</p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Попробовать снова</button>
      </div>
    );
  }
  if (status === 'done') {
    return (
      <div className="fullscreen-msg">
        <div className="big">✅</div>
        <h2>Итог дня принят!</h2>
        <p>Разбор и совет уже ждут тебя в чате с ботом.</p>
        {!insideTelegram && <button className="btn btn-primary" onClick={() => window.location.reload()}>Вернуться</button>}
      </div>
    );
  }
  if (showOnboarding) return <Onboarding onFinish={finishOnboarding} />;

  const { user, stats, advice } = data;
  const openCategory = (category, focus = false) => setSheet({ category, focus });

  return (
    <div className="app">
      {tab === 'home' && <Home user={user} stats={stats} advice={advice} onRecord={() => openTab('catalog')} onGoal={() => openTab('profile')} />}
      {tab === 'catalog' && <Catalog categories={stats.byCategory} onOpen={openCategory} />}
      {tab === 'cart' && (
        <DayCart
          draft={draft}
          categoriesById={categoriesById}
          stats={stats}
          user={user}
          onRemove={removeFromDraft}
          onConfirm={confirmDay}
          onBrowse={() => openTab('catalog')}
        />
      )}
      {tab === 'profile' && (
        <Profile
          user={user}
          stats={stats}
          categoriesById={categoriesById}
          onRepeat={(tx) => {
            const category = categoriesById.get(tx.categoryId);
            if (category) addToDraft(category, tx.amount, tx.note || '');
          }}
          onChanged={refresh}
          onToast={setToast}
        />
      )}

      {sheet && (
        <CategorySheet
          category={sheet.category}
          focus={sheet.focus}
          daysLeft={stats.daysLeft}
          onClose={() => setSheet(null)}
          onAdd={(amount, note) => {
            addToDraft(sheet.category, amount, note);
            setSheet(null);
          }}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
      <BottomNav tab={tab} onChange={openTab} badge={draft.length} />
    </div>
  );
}
