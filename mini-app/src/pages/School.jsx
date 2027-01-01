import { ArrowUpRight } from 'lucide-react';
import { useApp, useSchool } from '../context';
import { t } from '../i18n';
import { openLink } from '../telegram';
import { DeleteButton, Header, KeyForm, Money } from '../ui';

const SITE = 'https://app.janob.io';

// Онлайн-школа, из которой доход приходит сам. Подключают её один раз, ключом. Ключ удалили — нужен новый, и всё продолжится с того же места
export default function School() {
  const { state: { school: status }, change } = useApp();
  const account = useSchool();
  return (
    <>
      <Header title={t.school.title} />
      {status ? (
        <section className="card hero">
          <small>{t.school.waiting}</small>
          <strong><Money value={account.balance} currency={account.currency} /></strong>
          <small>{t.school.status[status]}</small>
        </section>
      ) : <p>{t.school.about}</p>}
      {(!status || status === 'refused') && (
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
      {status && <DeleteButton label={t.disconnect} sure={t.disconnectSure} warning={t.school.closing} onDelete={() => change('DELETE', '/school')} />}
    </>
  );
}
