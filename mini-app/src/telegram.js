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
  try {
    tg.setHeaderColor(BACKGROUND);
    tg.setBackgroundColor(BACKGROUND);
    tg.setBottomBarColor?.(BACKGROUND);
    tg.disableVerticalSwipes?.();
  } catch {
    // старые версии Telegram не поддерживают эти методы
  }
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

// В обычном браузере, а не внутри Telegram: там человек обычно уже вошёл на сайт
export function openLink(url) {
  tg.openLink(url);
}

export function vibrate(type) {
  try {
    tg?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // вибрация недоступна
  }
}
