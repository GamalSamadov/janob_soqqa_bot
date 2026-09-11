const TOKEN_KEY = 'soqqa:admin-token';

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // хранилище недоступно
  }
}

async function request(path, { method = 'GET', body, raw = false } = {}) {
  const response = await fetch(`/api/admin${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401 && path !== '/login') {
    setToken('');
    window.dispatchEvent(new Event('admin-logout'));
  }
  if (raw && response.ok) return response;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Сервер недоступен. Запущен ли backend?');
  return data;
}

function query(params) {
  const search = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const api = {
  login: (password) => request('/login', { method: 'POST', body: { password } }),
  dashboard: (month) => request(`/dashboard${query({ month })}`),
  transactions: (filters) => request(`/transactions${query(filters)}`),
  createTransaction: (data) => request('/transactions', { method: 'POST', body: data }),
  updateTransaction: (id, data) => request(`/transactions/${id}`, { method: 'PUT', body: data }),
  deleteTransaction: (id) => request(`/transactions/${id}`, { method: 'DELETE' }),
  exportCsv: (filters) => request(`/transactions/export${query(filters)}`, { raw: true }),
  categories: () => request('/categories'),
  createCategory: (data) => request('/categories', { method: 'POST', body: data }),
  updateCategory: (id, data) => request(`/categories/${id}`, { method: 'PUT', body: data }),
  deleteCategory: (id) => request(`/categories/${id}`, { method: 'DELETE' }),
  users: () => request('/users'),
};
