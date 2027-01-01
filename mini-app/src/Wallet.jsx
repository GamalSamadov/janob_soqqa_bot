import { useEffect, useRef, useState } from 'react';
import { ChevronUp, Plus } from 'lucide-react';
import { useApp } from './context';
import { LentCard, openDebts } from './debts';
import { t } from './i18n';
import { tick } from './telegram';
import { BankCard } from './ui';
import { SLIP, useReorder } from './useReorder';

const LAST = 1e6; // новые карты встают в конец
const NEXT = 30; // столько пикселей вести пальцем до соседней карты
const WHOLE = 180; // а через все — не больше этого
const SMALLEST = 6; // дальше этого места карты уже не мельчают

// Развёрнуты ли карты, помнит телефон
const OPENED = 'cards-opened';
const memory = {
  read: () => { try { return localStorage.getItem(OPENED) === '1'; } catch { return false; } },
  write: (opened) => { try { localStorage.setItem(OPENED, opened ? '1' : ''); } catch { /* хранить негде, в следующий раз будут сложены */ } },
};

// Где сейчас деньги: счета картами, как в банке, и то, что дано в долг. Сложены стопкой, по нажатию видны все сразу
export default function Wallet() {
  const { state, open, change } = useApp();
  const [opened, setOpened] = useState(memory.read);
  const [order, setOrder] = useState(null); // как только что переставили
  const place = ({ id, position }) => (order ? order.indexOf(id) + 1 || LAST : position ?? LAST);
  const cards = [
    ...state.accounts.map((account) => ({ id: `a${account.id}`, position: account.position, face: <BankCard account={account} />, show: () => open('account', { id: account.id }) })),
    ...openDebts(state, true).map((debt) => ({ id: `d${debt.id}`, position: debt.position, face: <LentCard debt={debt} />, show: () => open('debt', { id: debt.id }) })),
  ].sort((a, b) => place(a) - place(b));

  const toggle = (value) => {
    memory.write(value);
    setOpened(value);
  };
  const move = async (from, to) => {
    const ids = cards.map(({ id }) => id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    setOrder(ids);
    if (!(await change('PUT', '/cards', { order: ids }))) setOrder(null);
  };

  if (cards.length > 1 && !opened) return <Pile cards={cards} onOpen={() => toggle(true)} />;
  return (
    <section className="wallet" aria-label={t.accounts}>
      {cards.length > 1 && (
        <div className="wallet-top">
          {/* кто уже переставлял карты, знает как */}
          <small>{!order && cards.every(({ position }) => position === null) ? t.holdToMove : t.accounts}</small>
          <button type="button" className="chip" aria-expanded onClick={() => toggle(false)}>{t.collapse}<ChevronUp size={18} /></button>
        </div>
      )}
      <Grid cards={cards} onMove={move} />
    </section>
  );
}

// Сложенные карты: одна сверху, от остальных виден край. Ведут пальцем вправо — одна за другой открываются следующие,
// каждая на своём месте, влево — предыдущие, как перемотка видео. Нажатие раскрывает все
function Pile({ cards, onOpen }) {
  const [chosen, setChosen] = useState(0);
  const box = useRef(null);
  const press = useRef({}); // { x, y, from, at, moved }: где коснулись, какая карта была сверху, какая теперь, листают ли
  const last = cards.length - 1;
  const top = Math.min(chosen, last); // карт могло стать меньше
  const step = Math.min(NEXT, WHOLE / last);

  const show = (at) => {
    if (at === press.current.at) return;
    press.current.at = at;
    setChosen(at);
    tick();
  };
  const hold = ({ clientX, clientY, button }) => { if (!button) press.current = { x: clientX, y: clientY, from: top, at: top, moved: false }; };
  const drag = ({ clientX, clientY, currentTarget, pointerId }) => {
    const { x, y, from, moved } = press.current;
    if (x == null) return;
    const aside = Math.abs(clientX - x);
    if (!moved && (aside < SLIP || aside < Math.abs(clientY - y))) return;
    if (!moved) currentTarget.setPointerCapture(pointerId);
    press.current.moved = true;
    const place = from + (clientX - x) / step;
    const inside = Math.max(0, Math.min(last, place));
    if (inside !== place) press.current.x = clientX - (inside - from) * step; // дальше края: назад карты пойдут сразу
    show(Math.round(inside));
  };
  const release = () => { press.current.x = null; };
  // начали листать — страница стоит, даже если палец ушёл вверх или вниз. Не через React: его touchmove прокрутку не остановит
  useEffect(() => {
    const element = box.current;
    const stay = (event) => { if (press.current.moved && event.cancelable) event.preventDefault(); };
    element.addEventListener('touchmove', stay, { passive: false });
    return () => element.removeEventListener('touchmove', stay);
  }, []);

  return (
    <button
      ref={box} type="button" className="pile" style={{ '--last': last }} aria-expanded={false} aria-label={t.showCards(cards.length)}
      onPointerDown={hold} onPointerMove={drag} onPointerUp={release} onPointerCancel={release} onClick={() => press.current.moved || onOpen()}
    >
      {cards.map(({ id, face }, index) => {
        const at = index - top;
        return <span key={id} className={at ? '' : 'top'} style={{ '--place': index, '--at': Math.max(-SMALLEST, Math.min(SMALLEST, at)), zIndex: -Math.abs(at) }}>{face}</span>;
      })}
    </button>
  );
}

function Grid({ cards, onMove }) {
  const { open } = useApp();
  const box = useRef(null);
  const styleOf = useReorder(box, cards.length, onMove);
  return (
    <div className="cards" ref={box}>
      {cards.map(({ id, face, show }, index) => <button key={id} type="button" style={styleOf(index)} onClick={show}>{face}</button>)}
      <button type="button" className="add" aria-label={t.addAccount} onClick={() => open('accountForm')}><Plus size={22} /></button>
    </div>
  );
}
