const tg = window.Telegram?.WebApp;
const BACKGROUND = '#202124';

export const initData = tg?.initData || '';
export const insideTelegram = Boolean(initData);
export const languageCode = tg?.initDataUnsafe?.user?.language_code;
// В старых версиях Telegram своей кнопки «Назад» нет, тогда рисуем её сами
export const hasBackButton = insideTelegram && Boolean(tg.isVersionAtLeast?.('6.1'));

export function initTelegram() {
  if (!tg) return;
  tg.ready();
  tg.expand();
  paintTelegram(BACKGROUND);
  try {
    tg.disableVerticalSwipes?.();
    openFullscreen();
  } catch {
    // старые версии Telegram не поддерживают эти методы
  }
}

// Шапка Telegram и полоска снизу — под цвет экрана. Вернёт, как всё поставить обратно
export function paintTelegram(color) {
  try {
    tg.setHeaderColor(color);
    tg.setBackgroundColor(color);
    tg.setBottomBarColor?.(color);
  } catch {
    // старые версии Telegram не поддерживают эти методы
  }
  return () => color !== BACKGROUND && paintTelegram(BACKGROUND);
}

// На телефоне убираем шапку Telegram: от неё остаются только кнопки «Закрыть» и «⋯», место под них — в styles.css.
// На компьютере не просим: окно растянулось бы на весь монитор
function openFullscreen() {
  if (!['ios', 'android'].includes(tg.platform) || !tg.isVersionAtLeast('8.0')) return;
  const mark = () => document.documentElement.toggleAttribute('data-fullscreen', tg.isFullscreen);
  tg.onEvent('fullscreenChanged', mark);
  tg.onEvent('fullscreenFailed', mark); // после перезагрузки страницы: экран уже полный
  tg.requestFullscreen();
}

export function onBackButton(handler) {
  if (!hasBackButton) return undefined;
  tg.BackButton.onClick(handler);
  tg.BackButton.show();
  return () => {
    tg.BackButton.offClick(handler);
    tg.BackButton.hide();
  };
}

// Вернулись в приложение: из браузера или из другого чата, где оно было свёрнуто
export function onReturn(handler) {
  const check = () => document.visibilityState === 'visible' && handler();
  document.addEventListener('visibilitychange', check);
  tg?.onEvent?.('activated', check);
  return () => {
    document.removeEventListener('visibilitychange', check);
    tg?.offEvent?.('activated', check);
  };
}

// В обычном браузере, а не внутри Telegram: там человек обычно уже вошёл на сайт
// Ссылки самого Telegram открываются в нём же, остальные — в браузере
export function openLink(url) {
  if (new URL(url).host === 't.me') tg.openTelegramLink(url);
  else tg.openLink(url);
}

export function vibrate(type) {
  try {
    tg?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // вибрация недоступна
  }
}

// Лёгкий толчок: карту взяли или она встала на новое место
export function tick() {
  try {
    tg?.HapticFeedback?.selectionChanged();
  } catch {
    // вибрация недоступна
  }
}
