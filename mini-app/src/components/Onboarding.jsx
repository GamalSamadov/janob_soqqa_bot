import { useRef, useState } from 'react';
import { haptic } from '../telegram';

const SLIDES = [
  {
    emoji: '🤔',
    bg: '#fff4e0',
    title: 'Куда уходят деньги?',
    text: 'Зарплата пришла — а через неделю её уже нет? Janob Soqqa покажет, куда утекают деньги и как их удержать.',
  },
  {
    emoji: '📝',
    bg: '#e8f7f0',
    title: 'Как это работает?',
    text: 'Каждый вечер бот спросит, сколько ты заработал и потратил. Одна минута — и итог дня готов.',
  },
  {
    emoji: '🐷',
    bg: '#fdeef4',
    title: 'Копи больше каждый день',
    text: 'Личный совет каждый день, лимиты, копилка и цели. Маленькие шаги превращаются в большие деньги.',
  },
];

export default function Onboarding({ onFinish }) {
  const [index, setIndex] = useState(0);
  const touchX = useRef(null);
  const slide = SLIDES[index];
  const last = index === SLIDES.length - 1;

  const go = (next) => {
    if (next < 0 || next >= SLIDES.length) return;
    haptic('select');
    setIndex(next);
  };

  return (
    <div
      className="onboarding"
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        if (Math.abs(dx) > 50) go(index + (dx < 0 ? 1 : -1));
        touchX.current = null;
      }}
    >
      <button className="onb-skip" onClick={onFinish}>{last ? '' : 'Пропустить'}</button>
      <div className="onb-slide" key={index}>
        <div className="onb-visual" style={{ background: slide.bg }}>{slide.emoji}</div>
        <h1 className="onb-title">{slide.title}</h1>
        <p className="onb-text">{slide.text}</p>
      </div>
      <div className="dots">
        {SLIDES.map((s, i) => <span key={s.title} className={i === index ? 'active' : ''} />)}
      </div>
      <button className="btn btn-primary" onClick={() => (last ? onFinish() : go(index + 1))}>
        {last ? 'Начать 🚀' : 'Далее'}
      </button>
    </div>
  );
}
