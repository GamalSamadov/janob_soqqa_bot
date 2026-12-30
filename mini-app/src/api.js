import { initData } from './telegram';

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Сервер на любой запрос отвечает всем, что нужно экрану, за указанный месяц (YYYY-MM)
export async function request(method, path, body, month) {
  let response;
  try {
    response = await fetch(`/api/client${path}${month ? `?month=${month}` : ''}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `tma ${initData}`,
        'X-Timezone': timezone,
        'ngrok-skip-browser-warning': '1',
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Нет связи с сервером');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Сервер не отвечает, попробуй ещё раз');
  return data;
}
