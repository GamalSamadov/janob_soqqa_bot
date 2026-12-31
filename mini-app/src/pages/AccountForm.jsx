import { useState } from 'react';
import { useApp } from '../context';
import { BASE, CURRENCIES, signOf } from '../format';
import { t } from '../i18n';
import { AmountField, Choice, DeleteButton, Field, Header, Submit, Toggle } from '../ui';

export default function AccountForm({ account }) {
  const { state, change, back, go } = useApp();
  const [form, setForm] = useState(account || { title: '', kind: 'card', currency: BASE, digits: '', balance: 0, isMain: false });
  const set = (fields) => setForm((old) => ({ ...old, ...fields }));
  const { kind, currency, digits, balance, isMain } = form;
  const cash = currency === BASE ? t.accountKinds.cash : `${t.accountKinds.cash} ${signOf(currency)}`;
  const title = form.title.trim() || (kind === 'cash' ? cash : '');

  const submit = async (event) => {
    event.preventDefault();
    const body = { title, kind, digits, isMain };
    // остаток отправляем, только если его исправили: иначе он начал бы считаться заново
    const saved = account
      ? await change('PUT', `/accounts/${account.id}`, { ...body, ...(balance !== account.balance && { balance }) })
      : await change('POST', '/accounts', { ...body, currency, balance });
    if (saved) back();
  };
  const remove = async () => {
    if (await change('DELETE', `/accounts/${account.id}`)) go('overview');
  };

  return (
    <>
      <Header title={account ? t.account : t.newAccount} />
      <form className="stack" onSubmit={submit}>
        <Choice label={t.accountKind} options={Object.entries(t.accountKinds).map(([id, text]) => ({ id, text }))} value={kind} onPick={(id) => set({ kind: id })} />
        {!account && <Choice label={t.currency} options={CURRENCIES.map((id) => ({ id, text: signOf(id) }))} value={currency} onPick={(id) => set({ currency: id })} />}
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
        <AmountField label={t.balanceNow} value={balance} currency={currency} onChange={(value) => set({ balance: value })} onCurrency={account ? undefined : (id) => set({ currency: id })} />
        {state.accounts.length > 0 && !account?.isMain && <Toggle label={t.isMain} hint={t.isMainHint} value={isMain} onChange={(value) => set({ isMain: value })} />}
        <Submit disabled={!title}>{t.save}</Submit>
      </form>
      {account && <DeleteButton warning={t.closeWarning} onDelete={remove} />}
    </>
  );
}
