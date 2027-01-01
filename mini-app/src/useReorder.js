import { useEffect, useRef, useState } from 'react';
import { tick } from './telegram';

const HOLD_MS = 300;
export const SLIP = 8; // палец на месте всегда немного дрожит

const pointOf = ({ touches, clientX, clientY }) => (touches ? { x: touches[0].clientX, y: touches[0].clientY } : { x: clientX, y: clientY });

// Перестановка карт. Задержали палец на карте — она поднялась и едет за ним, а остальные расступаются. Мышью тянут сразу.
// box — сетка, в которой переставляют первые count элементов. Возвращает стиль для каждого из них
export function useReorder(box, count, onDrop) {
  const [drag, setDrag] = useState(null); // { from, to, dx, dy, cells }
  const latest = useRef(null);
  useEffect(() => { latest.current = { count, onDrop }; });

  useEffect(() => {
    const element = box.current;
    let press = null; // нажали и ещё не отпустили: { from, x, y, timer, isMouse }
    let moving = null; // карта поднята, то же, что в drag

    const show = (next) => { moving = next; setDrag(next); };
    const lift = () => {
      clearTimeout(press.timer);
      const cells = [...element.children].slice(0, latest.current.count).map((child) => { const { left, top } = child.getBoundingClientRect(); return { left, top }; });
      show({ from: press.from, to: press.from, dx: 0, dy: 0, cells });
      tick();
    };
    const drop = () => {
      clearTimeout(press?.timer);
      press = null;
      if (moving) show(null);
    };

    const start = (event) => {
      drop();
      const from = [...element.children].findIndex((child) => child.contains(event.target));
      if (from < 0 || from >= latest.current.count || event.touches?.length > 1 || event.button) return;
      press = { from, ...pointOf(event), isMouse: !event.touches, timer: setTimeout(lift, HOLD_MS) };
    };
    const move = (event) => {
      if (!press) return;
      const { x, y } = pointOf(event);
      const [dx, dy] = [x - press.x, y - press.y];
      if (!moving) {
        if (Math.hypot(dx, dy) < SLIP) return;
        if (!press.isMouse) return drop(); // это прокрутка
        lift();
      }
      event.preventDefault(); // пока карту несут, страница стоит на месте
      const { from, to: before, cells } = moving;
      const distance = ({ left, top }) => Math.hypot(left - cells[from].left - dx, top - cells[from].top - dy);
      const to = cells.reduce((near, cell, index) => (distance(cell) < distance(cells[near]) ? index : near), 0);
      if (to !== before) tick();
      show({ from, to, dx, dy, cells });
    };
    const end = (event) => {
      if (moving) {
        const { from, to } = moving;
        // отпустить карту — не значит открыть её
        if (press.isMouse) {
          const stop = (click) => { click.stopPropagation(); click.preventDefault(); };
          window.addEventListener('click', stop, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', stop, { capture: true }));
        } else if (event.cancelable) event.preventDefault();
        if (to !== from) latest.current.onDrop(from, to);
      }
      drop();
    };
    // долгое нажатие на Android открывает меню
    const quiet = (event) => { if (press) event.preventDefault(); };

    // не через React: он вешает touchmove так, что прокрутку уже не остановить
    const events = [
      [element, 'touchstart', start, { passive: true }], [element, 'touchmove', move, { passive: false }],
      [element, 'touchend', end], [element, 'touchcancel', drop], [element, 'contextmenu', quiet],
      [element, 'mousedown', start], [window, 'mousemove', move], [window, 'mouseup', end],
    ];
    events.forEach(([target, ...args]) => target.addEventListener(...args));
    return () => {
      clearTimeout(press?.timer);
      events.forEach(([target, ...args]) => target.removeEventListener(...args));
    };
  }, [box]);

  return (index) => {
    if (!drag) return undefined;
    const { from, to, dx, dy, cells } = drag;
    if (index === from) return { transform: `translate(${dx}px, ${dy}px) scale(1.05)`, zIndex: 1 };
    const place = index + (index > from && index <= to ? -1 : 0) + (index < from && index >= to ? 1 : 0);
    return { transform: `translate(${cells[place].left - cells[index].left}px, ${cells[place].top - cells[index].top}px)`, transition: 'transform .15s' };
  };
}
