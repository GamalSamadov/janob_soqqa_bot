import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { useApp } from '../context';
import { capital } from '../format';
import { t } from '../i18n';
import { openLink } from '../telegram';
import { accountName, DeleteButton, Header, KeyForm } from '../ui';

const SITE = 'https://app.janob.io';

// Онлайн-школа, из которой доход сам приходит на его карты. Подключают её один раз, ключом. Ключ удалили — нужен новый, и всё продолжится с того же места
export default function School() {
  const { state: { onlineSchool: school, accounts }, change } = useApp();
  return (
    <>
      <Header title={t.school.title} />
      <p>{school ? t.school.status[school.status] : t.school.about}</p>
      {(!school || school.status === 'refused') && (
        <>
          <section className="card">
            <button type="button" className="row" onClick={() => openLink(SITE)}>
              <span className="name">1. {t.school.createKey}<small>{t.school.where}</small></span>
              <ArrowUpRight size={20} />
            </button>
          </section>
          <KeyForm label={`2. ${t.school.pasteKey}`} placeholder="janob_…" path="/school" />
          <p className="hint">{t.school.privacy}</p>
        </>
      )}
      {school?.cards.length > 0 && accounts.length > 0 && (
        <section className="part">
          <h2>{t.school.cards}</h2>
          <div className="card">{school.cards.map((card) => <CardRow key={card.currency} {...card} />)}</div>
        </section>
      )}
      {school && <DeleteButton label={t.disconnect} sure={t.disconnectSure} warning={t.school.closing} onDelete={() => change('DELETE', '/school')} />}
    </>
  );
}

// Школа говорит, в какой валюте пришли деньги, а на какую из его карт — только он
function CardRow({ currency, accountId }) {
  const { state: { accounts, currencies: { own, other } }, change } = useApp();
  const account = accounts.find(({ id }) => id === accountId);
  const name = capital([...own, ...other].find(({ id }) => id === currency).name);
  return (
    <div className="row">
      <span className="name">{name}</span>
      <span className="currency">
        {account ? accountName(account) : t.school.pick}<ChevronDown size={16} />
        <select aria-label={name} value={account?.id ?? ''} onChange={(event) => change('PUT', '/school', { currency, accountId: Number(event.target.value) })}>
          {!account && <option value="" disabled>{t.school.pick}</option>}
          {accounts.map((one) => <option key={one.id} value={one.id}>{accountName(one)}</option>)}
        </select>
      </span>
    </div>
  );
}
