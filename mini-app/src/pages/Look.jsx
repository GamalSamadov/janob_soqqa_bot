import { useMemo, useRef, useState } from 'react';
import { useApp } from '../context';
import { LentCard } from '../debts';
import { t } from '../i18n';
import { cutPicture, openPicture, spare } from '../picture';
import { BankCard, Header, Submit, TONES } from '../ui';

const MIDDLE = { x: 0.5, y: 0.5 };
const inside = (value) => Math.min(1, Math.max(0, value));

// Фон карты: картинка с телефона, а без неё цвет
export default function Look({ id, lent }) {
  const { state, change, back, notify } = useApp();
  const [card] = useState(() => (lent ? state.debts : state.accounts).find((item) => item.id === id));
  const [tone, setTone] = useState(card.tone % TONES);
  const [picture, setPicture] = useState(card.picture); // прежняя, null — убрали
  const [chosen, setChosen] = useState(null); // новая, ещё не сохранённая
  const [shift, setShift] = useState(MIDDLE);
  const held = useRef(null);
  const source = useMemo(() => chosen?.toDataURL('image/jpeg', 0.85), [chosen]);
  const room = chosen && spare(chosen, 1);
  const canMove = Boolean(room) && (room.x > 0.02 || room.y > 0.02);

  const choose = async ({ target }) => {
    const [file] = target.files;
    target.value = ''; // чтобы ту же картинку можно было выбрать снова
    if (!file) return;
    try {
      setChosen(await openPicture(file));
      setShift(MIDDLE);
    } catch {
      notify({ text: t.badPicture });
    }
  };
  const paint = (next) => {
    setTone(next);
    setPicture(null);
    setChosen(null);
  };
  const save = async () => {
    const body = { ...(!lent && { tone }), ...(chosen ? { picture: cutPicture(chosen, shift) } : picture !== card.picture && { picture }) };
    if (await change('PUT', `/${lent ? 'debts' : 'accounts'}/${id}/look`, body)) back();
  };

  // Картинку двигают пальцем прямо на карте
  const hold = (event) => {
    if (!canMove) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { x: event.clientX, y: event.clientY, shift, room: spare(chosen, event.currentTarget.offsetWidth) };
  };
  const drag = (event) => {
    if (!held.current) return;
    const { x, y, shift: from, room: free } = held.current;
    setShift({
      x: free.x > 0 ? inside(from.x - (event.clientX - x) / free.x) : 0.5,
      y: free.y > 0 ? inside(from.y - (event.clientY - y) / free.y) : 0.5,
    });
  };
  const release = () => { held.current = null; };

  const Card = lent ? LentCard : BankCard;
  const look = { ...card, tone, picture };
  const photo = chosen && { backgroundImage: `url(${source})`, backgroundPosition: `${shift.x * 100}% ${shift.y * 100}%` };
  const isPlain = !chosen && !picture;

  return (
    <>
      <Header title={t.look} />
      <div className={`whole-card ${canMove ? 'movable' : ''}`} onPointerDown={hold} onPointerMove={drag} onPointerUp={release} onPointerCancel={release}>
        <Card {...(lent ? { debt: look } : { account: look })} photo={photo} />
      </div>
      {canMove && <p className="hint">{t.movePicture}</p>}
      <label className="quiet">
        {isPlain ? t.choosePicture : t.otherPicture}
        <input type="file" accept="image/*" onChange={choose} />
      </label>
      {lent ? !isPlain && <button type="button" className="quiet" onClick={() => paint(tone)}>{t.noPicture}</button> : (
        <div className="field">
          <span>{t.orColor}</span>
          <div className="tones" role="group" aria-label={t.orColor}>
            {Array.from({ length: TONES }, (_, index) => (
              <button key={index} type="button" className={`tone-${index}`} aria-label={t.colorNumber(index + 1)} aria-pressed={isPlain && tone === index} onClick={() => paint(index)} />
            ))}
          </div>
        </div>
      )}
      <Submit onClick={save}>{t.save}</Submit>
    </>
  );
}
