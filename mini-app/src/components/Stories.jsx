import { useEffect, useMemo, useState } from 'react';
import { money } from '../format';
import { haptic, onBackButton } from '../telegram';

const SEEN_KEY = 'soqqa:stories:seen';

function readSeen() {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function saveSeen(set) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...set].slice(-60)));
  } catch {
    // хранилище недоступно
  }
}

function pct(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

function buildStories(stats) {
  const weekChange = stats.prevWeek.expense > 0
    ? Math.round(((stats.week.expense - stats.prevWeek.expense) / stats.prevWeek.expense) * 100)
    : null;
  const top = [...stats.byCategory].filter((c) => c.type === 'EXPENSE' && c.week > 0).sort((a, b) => b.week - a.week)[0];
  const cushion = Math.max(stats.prevMonth.expense, stats.month.expense) * 3;

  return [
    {
      id: `week-${stats.today}`,
      name: 'Твоя неделя',
      emoji: '📊',
      bg: '#eef4ff',
      title: 'Твоя неделя',
      text: 'Последние 7 дней в цифрах:',
      rows: [
        ['💰 Доход', money(stats.week.income)],
        ['💸 Расход', money(stats.week.expense)],
        ['📉 К прошлой неделе', weekChange === null ? '—' : `${weekChange > 0 ? '▲' : '▼'} ${Math.abs(weekChange)}%`],
        ['🏆 Больше всего', top ? `${top.emoji} ${top.name}` : '—'],
      ],
    },
    {
      id: 'rule-50-30-20',
      name: '50/30/20',
      emoji: '⚖️',
      bg: '#fff4e0',
      title: 'Правило 50/30/20',
      text: '50% дохода — на нужды, 30% — на желания, 20% — в копилку. Простое правило, которое держит бюджет в балансе.',
      rows: stats.month.income > 0
        ? [
            ['🏠 Нужды у тебя', `${pct(stats.needs, stats.month.income)}%`],
            ['🎉 Желания у тебя', `${pct(stats.wants, stats.month.income)}%`],
          ]
        : [],
    },
    {
      id: 'coffee-factor',
      name: 'Кофе-фактор',
      emoji: '☕',
      bg: '#fdf2e9',
      title: 'Кофе-фактор',
      text: 'Кофе за 25 000 каждый день — это 750 000 в месяц и 9 000 000 в год. Мелкие траты незаметно съедают бюджет.',
      rows: [],
    },
    {
      id: 'safety-cushion',
      name: 'Подушка',
      emoji: '🛟',
      bg: '#e8f7f0',
      title: 'Подушка безопасности',
      text: 'Отложи 3–6 месячных расходов на случай болезни или потери работы. Это спокойствие, а не просто деньги.',
      rows: cushion > 0 ? [['🎯 Твоя цель на 3 месяца', money(cushion)]] : [],
    },
    {
      id: 'rule-24h',
      name: '24 часа',
      emoji: '⏳',
      bg: '#f3effe',
      title: 'Правило 24 часов',
      text: 'Хочешь купить что-то дорогое не из списка? Подожди сутки. Если желание не прошло — покупай спокойно.',
      rows: [],
    },
    {
      id: 'pay-yourself',
      name: 'Себе первым',
      emoji: '👑',
      bg: '#fdeef4',
      title: 'Сначала заплати себе',
      text: 'В день дохода сразу отложи 10–20% в копилку и живи на остаток. Так копить легко и незаметно.',
      rows: [],
    },
  ];
}

export default function Stories({ stats }) {
  const stories = useMemo(() => buildStories(stats), [stats]);
  const [seen, setSeen] = useState(readSeen);
  const [open, setOpen] = useState(null);
  const [paused, setPaused] = useState(false);

  const markSeen = (id) => {
    setSeen((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev).add(id);
      saveSeen(next);
      return next;
    });
  };

  useEffect(() => {
    if (open === null) return undefined;
    markSeen(stories[open].id);
    return onBackButton(() => setOpen(null));
  }, [open, stories]);

  const go = (next) => {
    haptic('select');
    if (next < 0) return;
    if (next >= stories.length) setOpen(null);
    else setOpen(next);
  };

  const story = open !== null ? stories[open] : null;

  return (
    <>
      <div className="stories">
        {stories.map((s, i) => (
          <button key={s.id} className={`story ${seen.has(s.id) ? 'seen' : ''}`} onClick={() => go(i)}>
            <span className="story-ring"><span className="story-inner" style={{ background: s.bg }}>{s.emoji}</span></span>
            <span className="story-name">{s.name}</span>
          </button>
        ))}
      </div>

      {story && (
        <div
          className={`story-viewer ${paused ? 'paused' : ''}`}
          style={{ background: story.bg }}
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
        >
          <div className="story-bars">
            {stories.map((s, i) => (
              <div key={s.id} className={`story-bar ${i < open ? 'done' : ''} ${i === open ? 'active' : ''}`}>
                <span key={`${s.id}-${open}`} onAnimationEnd={() => i === open && go(open + 1)} />
              </div>
            ))}
          </div>
          <div className="story-top">
            <span>{story.emoji} {story.name}</span>
            <button className="story-close" onClick={() => setOpen(null)} aria-label="Закрыть">✕</button>
          </div>
          <button className="story-tap left" onClick={() => go(open - 1)} aria-label="Назад" />
          <button className="story-tap right" onClick={() => go(open + 1)} aria-label="Дальше" />
          <div className="story-body" key={story.id}>
            <div className="story-emoji">{story.emoji}</div>
            <h2 className="story-title">{story.title}</h2>
            <p className="story-text">{story.text}</p>
            {story.rows.map(([label, value]) => (
              <div className="story-stat" key={label}><span>{label}</span><b>{value}</b></div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
