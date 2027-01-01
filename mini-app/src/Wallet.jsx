import { useRef, useState } from 'react';
import { ChevronUp, Plus } from 'lucide-react';
import { useApp } from './context';
import { LentCard, openDebts } from './debts';
import { t } from './i18n';
import { tick } from './telegram';
import { BankCard } from './ui';
import { useReorder } from './useReorder';

const LAST = 1e6; // новые карты встают в конец
const MAX_IN_PILE = 7;
const SLIP = 8; // палец на месте всегда немного дрожит
const SWIPE = 36; // потянули меньше — карта вернётся
const AWAY = 264; // уходя влево, карта проезжает свою ширину и ещё немного, как в styles.css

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

// Сложенные карты: одна сверху, от остальных виден край. Потянули её влево — наверху следующая, вправо — предыдущая,
// и так по кругу. Нажатие раскрывает все
function Pile({ cards, onOpen }) {
  const [top, setTop] = useState(0); // какая карта сверху. Растёт и убывает без конца, по нему карты узнают себя на новом месте
  const [shift, setShift] = useState(0); // на сколько её оттянули пальцем
  const press = useRef({}); // { from, x, moved }: где коснулись, откуда карта поехала за пальцем и поехала ли
  const count = Math.min(cards.length, MAX_IN_PILE);

  const hold = ({ clientX, button }) => { if (!button) press.current = { from: clientX, x: clientX, moved: false }; };
  const drag = (event) => {
    const { from, x, moved } = press.current;
    if (x == null) return;
    if (moved) return setShift(Math.max(-AWAY, Math.min(AWAY, event.clientX - x)));
    if (Math.abs(event.clientX - from) < SLIP) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    press.current = { from, x: event.clientX, moved: true };
  };
  const release = ({ type, clientX }) => {
    const { from, x, moved } = press.current;
    press.current.x = null;
    setShift(0);
    // страницу прокручивают — жест отменяет сам телефон
    if (x == null || !moved || type === 'pointercancel' || Math.abs(clientX - from) < SWIPE) return;
    setTop(top - Math.sign(clientX - from));
    tick();
  };

  // кроме видимых карт, по одной с краёв: слева та, что вернётся, в глубине та, что покажется
  const places = Array.from({ length: count + 2 }, (_, index) => index - 1);
  return (
    <button
      type="button" className={`pile ${shift ? 'held' : ''}`} style={{ '--count': count }} aria-expanded={false} aria-label={t.showCards(cards.length)}
      onPointerDown={hold} onPointerMove={drag} onPointerUp={release} onPointerCancel={release} onClick={() => press.current.moved || onOpen()}
    >
      {places.map((place) => {
        const number = top + place;
        const { face } = cards[((number % cards.length) + cards.length) % cards.length];
        return <span key={number} style={{ '--at': place + shift / AWAY, zIndex: -place }}>{face}</span>;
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
