import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CalendarCheck, PenLine, Target, Wallet } from 'lucide-react';
import { problemOf, request } from './api';
import { AppContext } from './context';
import { monthOf, setShown } from './format';
import { setLanguage, t } from './i18n';
import { insideTelegram, onBackButton, onReturn, openLink, vibrate } from './telegram';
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
import Credit from './pages/Credit';
import Profile from './pages/Profile';
import School from './pages/School';
import Chat from './pages/Chat';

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
  assistant: Assistant, profile: Profile, school: School, credit: Credit, chat: Chat,
};
const REFRESH_MS = 60 * 1000;
const CREDIT_MS = 15 * 1000;
const REFUSED_MS = 5 * 1000;
const SCHOOL_MS = 30 * 1000;

// Кнопки бота открывают приложение сразу на нужной вкладке (?tab=day) или странице (?page=voice)
const PAGES = {
  voice: [{ name: 'overview' }, { name: 'settings' }, { name: 'assistant' }],
  profile: [{ name: 'overview' }, { name: 'profile' }],
  school: [{ name: 'overview' }, { name: 'profile' }, { name: 'school' }],
  credit: [{ name: 'overview' }, { name: 'profile' }, { name: 'credit' }],
  debt: [{ name: 'payments' }, { name: 'debtForm' }],
  lent: [{ name: 'overview' }, { name: 'accountForm', props: { lent: true } }],
  talk: [{ name: 'overview' }, { name: 'chat', props: { live: {} } }],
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
  const turn = useRef(0); // растёт, когда запрос начали и когда закончили: ответ, который спросили раньше, уже устарел
  const accept = useCallback((next) => {
    loadedAt.current = Date.now();
    setLanguage(next.settings.language);
    setShown(next.settings.currency);
    setState(next);
  }, []);
  const load = useCallback(async (...args) => {
    setBusy(true);
    turn.current += 1;
    try {
      const next = await request(...args);
      accept(next);
      return next;
    } finally {
      turn.current += 1;
      setBusy(false);
    }
  }, [accept]);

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
  useEffect(() => onReturn(() => {
    const stale = loadedAt.current && Date.now() - loadedAt.current > REFRESH_MS;
    if (stale) load('GET', '/state', undefined, viewedKey && JSON.parse(viewedKey)).catch(() => {});
  }), [load, viewedKey]);

  // Доход онлайн-школы растёт сам, поэтому растёт он и на открытом экране. Обновляем незаметно: что сейчас набирают, то и остаётся
  const hasSchool = Boolean(state?.onlineSchool);
  useEffect(() => {
    if (!hasSchool) return undefined;
    const timer = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      turn.current += 1;
      const mine = turn.current;
      const next = await request('GET', '/state', undefined, viewedKey && JSON.parse(viewedKey)).catch(() => null);
      if (next && mine === turn.current) accept(next);
    }, SCHOOL_MS);
    return () => clearInterval(timer);
  }, [hasSchool, viewedKey, accept]);

  // Сказать внизу экрана. С url — на счёте OpenAI кончились деньги: это должен знать не только тот экран, где это выяснилось
  const refusedAt = useRef(0);
  const notify = useCallback((next) => {
    if (next?.url) {
      refusedAt.current = Date.now();
      setState((known) => (known?.credit ? { ...known, credit: { ...known.credit, status: 'empty', left: 0, minutes: 0 } } : known));
    }
    setNotice(next);
  }, []);

  // Пока на счёте пусто, проверяем, не пополнили ли его: когда открыли приложение или вернулись в него и время от времени. Отказ OpenAI ничего не стоит
  const isBroke = state?.credit?.status === 'empty';
  useEffect(() => {
    if (!isBroke) return undefined;
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - refusedAt.current < REFUSED_MS) return;
      request('POST', '/credit/check').then(({ credit }) => setState((known) => ({ ...known, credit }))).catch(() => {});
    };
    check();
    const timer = setInterval(check, CREDIT_MS);
    const forget = onReturn(check);
    return () => {
      clearInterval(timer);
      forget();
    };
  }, [isBroke]);

  const showMonth = async (month, until = month) => {
    try {
      return await load('GET', '/state', undefined, { month, until });
    } catch (error) {
      notify(problemOf(error));
      return null;
    }
  };

  // Вернёт null, если не получилось: форма остаётся заполненной, можно повторить. isQuiet — без толчка в руку, onPart — см. request в api.js
  const change = async (method, path, body, { isQuiet = false, onPart } = {}) => {
    setNotice(null);
    try {
      const next = await load(method, path, body, viewed, onPart);
      if (!isQuiet) vibrate('success');
      return next;
    } catch (error) {
      vibrate('error');
      notify(problemOf(error));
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
    <AppContext.Provider value={{ state, busy, change, showMonth, open, back, go, notify, nested }}>
      <div className="app" onPointerDown={closeKeyboard}>
        {stack.map(({ name, props }, index) => {
          const Screen = SCREENS[name];
          return <main key={`${index}-${name}`} hidden={index < top}><Screen {...props} /></main>;
        })}

        {/* что на счёте OpenAI пусто, чат показывает сам */}
        {notice && !(notice.url && stack[top].name === 'chat') && (
          <div className="notice" role="status">
            <span>{notice.text}</span>
            {notice.undo && <button type="button" onClick={() => { setNotice(null); notice.undo(); }}>{t.undo}</button>}
            {notice.url && <button type="button" onClick={() => { setNotice(null); openLink(notice.url); }}>{t.topUp}</button>}
          </div>
        )}

        {!nested && (
          <nav className="tabbar">
            {TABS.slice(0, 2).map(tab)}
            <button type="button" className="tab-ring" aria-label={t.talk} onClick={() => open('chat')}><img src={ring} alt="" /></button>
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
