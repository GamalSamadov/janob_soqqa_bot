import { useRef, useState } from 'react';
import { ChevronUp, Plus } from 'lucide-react';
import { useApp } from './context';
import { LentCard, openDebts } from './debts';
import { t } from './i18n';
import { BankCard } from './ui';
import { useReorder } from './useReorder';

const LAST = 1e6; // новые карты встают в конец
const MAX_IN_PILE = 7;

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

  if (cards.length > 1 && !opened) {
    const pile = cards.slice(0, MAX_IN_PILE);
    return (
      <button type="button" className="pile" aria-expanded={false} aria-label={t.showCards(cards.length)} style={{ '--last': pile.length - 1 }} onClick={() => toggle(true)}>
        {pile.map(({ id, face }, index) => <span key={id} style={{ '--index': index }}>{face}</span>)}
      </button>
    );
  }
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
