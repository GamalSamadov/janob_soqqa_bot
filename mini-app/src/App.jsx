import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CalendarCheck, PenLine, Target, Wallet } from 'lucide-react';
import { request } from './api';
import { AppContext } from './context';
import { monthOf } from './format';
import { insideTelegram, onBackButton, vibrate } from './telegram';
import Overview from './screens/Overview';
import Day from './screens/Day';
import Payments from './screens/Payments';
import Goals from './screens/Goals';
import Group from './pages/Group';
import RecordPage from './pages/RecordPage';
import PaymentPage from './pages/PaymentPage';
import GoalPage from './pages/GoalPage';
import Settings from './pages/Settings';

const TABS = [
  { id: 'overview', label: 'Обзор', Icon: Wallet },
  { id: 'day', label: 'Записать', Icon: PenLine },
  { id: 'payments', label: 'Платежи', Icon: CalendarCheck },
  { id: 'goals', label: 'Цели', Icon: Target },
];
const SCREENS = {
  overview: Overview, day: Day, payments: Payments, goals: Goals,
  group: Group, record: RecordPage, payment: PaymentPage, goal: GoalPage, settings: Settings,
};
const REFRESH_MS = 60 * 1000;

// Кнопка «Записать» из вечернего вопроса открывает приложение сразу на нужной вкладке
function startTab() {
  const tab = new URLSearchParams(window.location.search).get('tab');
  return TABS.some(({ id }) => id === tab) ? tab : 'overview';
}

export default function App() {
  const [state, setState] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  // Вкладка и страницы, открытые поверх неё: нижние не закрываются, поэтому недописанное не теряется
  const [stack, setStack] = useState(() => [{ name: startTab(), scroll: 0 }]);
  const loadedAt = useRef(0);
  const top = stack.length - 1;
  const nested = top > 0;

  // ── Данные ──
  const load = useCallback(async (...args) => {
    setBusy(true);
    try {
      const next = await request(...args);
      loadedAt.current = Date.now();
      setState(next);
      return next;
    } finally {
      setBusy(false);
    }
  }, []);

  const start = useCallback(() => {
    setProblem('');
    load('GET', '/state').catch((error) => setProblem(error.message));
  }, [load]);

  useEffect(() => {
    if (insideTelegram) start();
  }, [start]);

  // Вернулись в приложение: за это время что-то могли записать через бота
  const viewed = state && state.month.month !== monthOf(state.today) ? state.month.month : undefined;
  useEffect(() => {
    const refresh = () => {
      const stale = loadedAt.current && Date.now() - loadedAt.current > REFRESH_MS;
      if (document.visibilityState === 'visible' && stale) load('GET', '/state', undefined, viewed).catch(() => {});
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [load, viewed]);

  const showMonth = async (month) => {
    try {
      return await load('GET', '/state', undefined, month);
    } catch (error) {
      setNotice({ text: error.message });
      return null;
    }
  };

  // Вернёт null, если не получилось: форма остаётся заполненной, можно повторить
  const change = async (method, path, body) => {
    try {
      const next = await load(method, path, body, state.month.month);
      vibrate('success');
      return next;
    } catch (error) {
      vibrate('error');
      setNotice({ text: error.message });
      return null;
    }
  };

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), notice.undo ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  // ── Переходы ──
  const open = (name, props) => {
    const scroll = window.scrollY;
    setStack((entries) => [...entries.slice(0, -1), { ...entries.at(-1), scroll }, { name, props, scroll: 0 }]);
  };
  const back = useCallback(() => setStack((entries) => (entries.length > 1 ? entries.slice(0, -1) : entries)), []);
  const go = (name, props) => {
    setStack([{ name, props, scroll: 0 }]);
    if (viewed) showMonth(monthOf(state.today));
  };

  useLayoutEffect(() => {
    window.scrollTo(0, stack.at(-1).scroll);
  }, [stack]);
  useEffect(() => (nested ? onBackButton(back) : undefined), [nested, back]);

  if (!insideTelegram) return <Message title="Открой в Telegram" text="Приложение открывается из бота, кнопкой слева от поля ввода." />;
  if (!state && problem) {
    return (
      <Message title="Не загрузилось" text={problem}>
        <button type="button" className="chip" onClick={start}>Ещё раз</button>
      </Message>
    );
  }
  if (!state) return <Loading />;

  // На iPhone клавиатура сама не закрывается, если нажать мимо поля
  const closeKeyboard = ({ target }) => {
    if (!target.closest('input, button, label')) document.activeElement?.blur();
  };

  return (
    <AppContext.Provider value={{ state, busy, change, showMonth, open, back, go, notify: setNotice, nested }}>
      <div className="app" onPointerDown={closeKeyboard}>
        {stack.map(({ name, props }, index) => {
          const Screen = SCREENS[name];
          return <main key={`${index}-${name}`} hidden={index < top}><Screen {...props} /></main>;
        })}

        {notice && (
          <div className="notice" role="status">
            <span>{notice.text}</span>
            {notice.undo && <button type="button" onClick={() => { setNotice(null); notice.undo(); }}>Отменить</button>}
          </div>
        )}

        {!nested && (
          <nav className="tabbar">
            {TABS.map(({ id, label, Icon }) => (
              <button key={id} type="button" aria-current={id === stack[0].name ? 'page' : undefined} onClick={() => go(id)}>
                <Icon size={24} strokeWidth={1.75} />
                {label}
              </button>
            ))}
          </nav>
        )}
      </div>
    </AppContext.Provider>
  );
}

function Message({ title, text, children }) {
  return (
    <div className="message">
      <h1>{title}</h1>
      <p>{text}</p>
      {children}
    </div>
  );
}

// Бесплатный сервер засыпает без запросов, и первый ответ идёт долго: объясняем, чего ждём
function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  return <div className="message"><p>{slow ? 'Сервер просыпается, это займёт до минуты' : 'Загружаю'}</p></div>;
}
