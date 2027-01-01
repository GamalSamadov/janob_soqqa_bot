import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useAccounts, useApp } from '../context';
import { BASE, digitsOf, money, shown, signOf } from '../format';
import { t } from '../i18n';
import { AmountField, Choice, Currency, DeleteButton, Field, Header, Submit, Toggle } from '../ui';
import { DebtFields } from './DebtForm';

const LENT = 'lent';

// Где лежат деньги: на карте, наличными или у того, кому их дали в долг
export default function AccountForm({ account, lent }) {
  const { change, go } = useApp();
  const [kind, setKind] = useState(account?.kind || (lent ? LENT : 'card'));
  const kinds = account ? t.accountKinds : { ...t.accountKinds, [LENT]: t.debts.lent.more };
  const remove = async () => {
    if (await change('DELETE', `/accounts/${account.id}`)) go('overview');
  };

  return (
    <>
      <Header title={account ? t.account : t.add} />
      <Choice label={t.accountKind} options={Object.entries(kinds).map(([id, text]) => ({ id, text }))} value={kind} onPick={setKind} />
      {kind === LENT ? <DebtFields lent /> : <AccountFields account={account} kind={kind} />}
      {account && <DeleteButton warning={t.closeWarning} onDelete={remove} />}
    </>
  );
}

function AccountFields({ account, kind }) {
  const { state, change, back } = useApp();
  const accounts = useAccounts();
  // в банке видно и замороженное под цели, поэтому остаток здесь вместе с ним
  const inBank = account && Number((account.balance + account.frozen).toFixed(digitsOf(account.currency)));
  const [form, setForm] = useState(account ? { ...account, balance: inBank } : { title: '', currency: shown, digits: '', balance: 0, isMain: false });
  const set = (fields) => setForm((old) => ({ ...old, ...fields }));
  const { currency, digits, balance, isMain } = form;
  const cash = currency === BASE ? t.accountKinds.cash : `${t.accountKinds.cash} ${signOf(currency)}`;
  const title = form.title.trim() || (kind === 'cash' ? cash : '');
  const pickCurrency = (id) => set({ currency: id });
  // свои валюты сразу видно, любая другая — за плюсом
  const codes = [...new Set([...state.currencies.own.map(({ id }) => id), currency])];

  const submit = async (event) => {
    event.preventDefault();
    const body = { title, kind, digits, isMain };
    // остаток отправляем, только если его исправили: иначе он начал бы считаться заново
    const saved = account
      ? await change('PUT', `/accounts/${account.id}`, { ...body, ...(balance !== inBank && { balance }) })
      : await change('POST', '/accounts', { ...body, currency, balance });
    if (saved) back();
  };

  return (
    <form className="stack" onSubmit={submit}>
      {!account && (
        <Choice label={t.currency} options={codes.map((id) => ({ id, text: signOf(id) }))} value={currency} onPick={pickCurrency}>
          <Currency className="chip add" value={currency} onPick={pickCurrency}><Plus size={18} /></Currency>
        </Choice>
      )}
      <Field label={t.accountTitle}>
        <input className="box" maxLength={30} placeholder={kind === 'cash' ? cash : 'Uzcard'} value={form.title} onChange={(event) => set({ title: event.target.value })} />
      </Field>
      {kind === 'card' && (
        <Field label={t.digits}>
          {/* вставили номер целиком — оставляем последние 4 цифры */}
          <input className="box" inputMode="numeric" autoComplete="off" placeholder="0000" value={digits || ''} onChange={(event) => set({ digits: event.target.value.replace(/\D/g, '').slice(-4) })} />
        </Field>
      )}
      {/* здесь валюта — это валюта самого счёта: число не пересчитываем, а у старого счёта она уже не меняется */}
      <AmountField label={t.balanceNow} hint={account?.frozen > 0 && t.withFrozen(money(account.frozen, currency))} value={balance} currency={currency} onChange={(value) => set({ balance: value })} onCurrency={account ? undefined : pickCurrency} />
      {accounts.length > 0 && !account?.isMain && <Toggle label={t.isMain} hint={t.isMainHint} value={isMain} onChange={(value) => set({ isMain: value })} />}
      <Submit disabled={!title}>{t.save}</Submit>
    </form>
  );
}
