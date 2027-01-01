import { t } from './i18n';
import { initData } from './telegram';

const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Сервер на любой запрос отвечает всем, что нужно экрану. period — за какие месяцы: { month, until }, оба YYYY-MM.
// Записанный голос уходит как есть, остальное — JSON
export async function request(method, path, body, period) {
  const isFile = body instanceof Blob;
  let response;
  try {
    response = await fetch(`/api/client${path}${period ? `?${new URLSearchParams(period)}` : ''}`, {
      method,
      headers: {
        'Content-Type': isFile ? body.type : 'application/json',
        Authorization: `tma ${initData}`,
        'X-Timezone': timezone,
        'ngrok-skip-browser-warning': '1',
      },
      body: isFile ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new Error(t.offline);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || t.noAnswer);
  return data;
}
