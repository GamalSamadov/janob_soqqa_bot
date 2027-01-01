import { useState } from 'react';
import { useApp } from '../context';
import { money } from '../format';
import { t } from '../i18n';
import { openLink } from '../telegram';
import { AmountField, Header, Money, Submit } from '../ui';

// Счёт OpenAI, с которого живёт помощник. Остатка OpenAI приложению не сообщает: его считает сервер, а точный человек видит там же, где пополняет
export default function Credit() {
  const { state: { credit }, change, notify, back } = useApp();
  const [left, setLeft] = useState(0);
  if (!credit) return <Header title={t.billing} />;

  const save = async (event) => {
    event.preventDefault();
    if (!(await change('PUT', '/credit', { left }))) return;
    notify({ text: t.saved });
    back();
  };

  return (
    <>
      <Header title={t.billing} />
      <section className="card hero">
        {credit.left === null ? <p>{t.credit.unknown}</p> : (
          <>
            <small>{t.credit.left}</small>
            <strong><Money value={credit.left} currency="USD" /></strong>
            <small>{credit.status === 'empty' ? t.credit.empty : t.credit.enough(credit.minutes)}</small>
          </>
        )}
      </section>
      <Submit onClick={() => openLink(credit.url)}>{t.topUp}</Submit>
      <form className="stack" onSubmit={save}>
        <AmountField label={t.credit.now} value={left} currency="USD" onChange={setLeft} />
        {left > 0 && <Submit>{t.save}</Submit>}
      </form>
      <section className="card">
        {['today', 'month'].map((when) => (
          <div key={when} className="row">
            <span className="name">{t.credit.spent[when]}</span>
            <span className="number">{money(credit[when], 'USD')}</span>
          </div>
        ))}
      </section>
      <p className="hint">{t.credit.hint}</p>
    </>
  );
}
