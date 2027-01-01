import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CalendarCheck, PenLine, Target, Wallet } from 'lucide-react';
import { problemOf, request } from './api';
import { AppContext } from './context';
import { monthOf, setShown } from './format';
import { setLanguage, t } from './i18n';
import { insideTelegram, onBackButton, openLink, vibrate } from './telegram';
import { openSound } from './talk/ear';
import ring from './talk/ring.webp';
import Overview from './screens/Overview';
import Day from './screens/Day';
import Payments from './screens/Payments';
import Goals from './screens/Goals';
import Group from './pages/Group';
import RecordPage from './pages/RecordPage';
import PaymentPage from './pages/PaymentPage';
import GoalPage from './pages/GoalPage';
import AccountPage from './pages/AccountPage';
import AccountForm from './pages/AccountForm';
import DebtForm from './pages/DebtForm';
import DebtPage from './pages/DebtPage';
import Look from './pages/Look';
import TransferPage from './pages/TransferPage';
import Settings from './pages/Settings';
import Assistant from './pages/Assistant';
import Profile from './pages/Profile';
import Chat from './pages/Chat';
import Live from './pages/Live';

const TABS = [
  { id: 'overview', Icon: Wallet },
  { id: 'day', Icon: PenLine },
  { id: 'payments', Icon: CalendarCheck },
  { id: 'goals', Icon: Target },
];
const SCREENS = {
  overview: Overview, day: Day, payments: Payments, goals: Goals,
  group: Group, record: RecordPage, payment: PaymentPage, goal: GoalPage, settings: Settings,
  account: AccountPage, accountForm: AccountForm, look: Look, transfer: TransferPage, debt: DebtPage, debtForm: DebtForm,
  assistant: Assistant, profile: Profile, chat: Chat, live: Live,
};
const REFRESH_MS = 60 * 1000;

// Кнопки бота открывают приложение сразу на нужной вкладке (?tab=day) или странице (?page=voice)
const PAGES = {
  voice: [{ name: 'overview' }, { name: 'settings' }, { name: 'assistant' }],
  profile: [{ name: 'overview' }, { name: 'profile' }],
  debt: [{ name: 'payments' }, { name: 'debtForm' }],
  lent: [{ name: 'overview' }, { name: 'accountForm', props: { lent: true } }],
  talk: [{ name: 'overview' }, { name: 'chat' }, { name: 'live' }],
};

function startStack() {
  const params = new URLSearchParams(window.location.search);
  const tab = TABS.find(({ id }) => id === params.get('tab')) || TABS[0];
  return (PAGES[params.get('page')] || [{ name: tab.id }]).map((entry) => ({ ...entry, scroll: 0 }));
}

export default function App() {
  const [state, setState] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  // Вкладка и страницы, открытые поверх неё: нижние не закрываются, поэтому недописанное не теряется
  const [stack, setStack] = useState(startStack);
  const loadedAt = useRef(0);
  const top = stack.length - 1;
  const nested = top > 0;

  // ── Данные ──
  const load = useCallback(async (...args) => {
    setBusy(true);
    try {
      const next = await request(...args);
      loadedAt.current = Date.now();
      setLanguage(next.settings.language);
      setShown(next.settings.currency);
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

  // Месяцы, которые выбрали вместо текущего
  const period = state && { month: state.month.month, until: state.month.until };
  const now = state && monthOf(state.today);
  const viewed = state && !(period.month === now && period.until === now) ? period : undefined;
  const viewedKey = viewed && JSON.stringify(viewed);
  // Вернулись в приложение: за это время что-то могли записать через бота
  useEffect(() => {
    const refresh = () => {
      const stale = loadedAt.current && Date.now() - loadedAt.current > REFRESH_MS;
      if (document.visibilityState === 'visible' && stale) load('GET', '/state', undefined, viewedKey && JSON.parse(viewedKey)).catch(() => {});
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [load, viewedKey]);

  const showMonth = async (month, until = month) => {
    try {
      return await load('GET', '/state', undefined, { month, until });
    } catch (error) {
      setNotice(problemOf(error));
      return null;
    }
  };

  // Вернёт null, если не получилось: форма остаётся заполненной, можно повторить. isQuiet — без толчка в руку
  const change = async (method, path, body, isQuiet = false) => {
    setNotice(null);
    try {
      const next = await load(method, path, body, viewed);
      if (!isQuiet) vibrate('success');
      return next;
    } catch (error) {
      vibrate('error');
      setNotice(problemOf(error));
      return null;
    }
  };

  useEffect(() => {
    if (!notice) return undefined;
    // длинный текст нужно успеть прочитать
    const timer = setTimeout(() => setNotice(null), notice.undo || notice.url ? 6000 : Math.max(3000, notice.text.length * 90));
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
    if (viewed) showMonth(now);
  };

  // Под живым разговором сразу открыт чат: закончили говорить — всё сказанное там текстом
  const startTalk = () => {
    open('chat');
    if (state.voice.on) open('live', { sound: openSound() });
  };

  useLayoutEffect(() => {
    window.scrollTo(0, stack.at(-1).scroll);
  }, [stack]);
  useEffect(() => (nested ? onBackButton(back) : undefined), [nested, back]);

  if (!insideTelegram) return <Message title={t.outside} text={t.outsideText} />;
  if (!state && problem) {
    return (
      <Message title={t.failed} text={problem}>
        <button type="button" className="chip" onClick={start}>{t.again}</button>
      </Message>
    );
  }
  if (!state) return <div className="message"><p>{t.loading}</p></div>;

  // На iPhone клавиатура сама не закрывается, если нажать мимо поля
  const closeKeyboard = ({ target }) => {
    if (!target.closest('input, select, button, label')) document.activeElement?.blur();
  };

  const tab = ({ id, Icon }) => (
    <button key={id} type="button" aria-current={id === stack[0].name ? 'page' : undefined} onClick={() => go(id)}>
      <Icon size={24} strokeWidth={1.75} />
      {t.tabs[id]}
    </button>
  );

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
            {notice.undo && <button type="button" onClick={() => { setNotice(null); notice.undo(); }}>{t.undo}</button>}
            {notice.url && <button type="button" onClick={() => { setNotice(null); openLink(notice.url); }}>{t.topUp}</button>}
          </div>
        )}

        {!nested && (
          <nav className="tabbar">
            {TABS.slice(0, 2).map(tab)}
            <button type="button" className="tab-ring" aria-label={t.talk} onClick={startTalk}><img src={ring} alt="" /></button>
            {TABS.slice(2).map(tab)}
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
