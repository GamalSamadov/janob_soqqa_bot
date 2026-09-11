import { tg } from './telegram';

async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(`/api/client${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `tma ${tg?.initData || ''}`,
      'ngrok-skip-browser-warning': '1',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Не удалось связаться с сервером');
  return data;
}

export const api = {
  me: () => request('/me'),
  onboarded: () => request('/onboarded', { method: 'POST' }),
  categories: () => request('/categories'),
  transactions: (days = 60) => request(`/transactions?days=${days}`),
  removeTransaction: (id) => request(`/transactions/${id}`, { method: 'DELETE' }),
  confirmDay: (items, saveToPiggy) => request('/day/confirm', { method: 'POST', body: { items, saveToPiggy } }),
  updateSettings: (data) => request('/settings', { method: 'PATCH', body: data }),
};
