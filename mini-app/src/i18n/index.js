// Тексты приложения. Набор текстов у языков одинаковый, это проверяет test/i18n.test.js. У бота свои: src/i18n
import ru from './ru';
import uz from './uz';

export const LANGUAGES = { ru, uz };
const STORED = 'language';

// t меняется вместе с языком, поэтому тексты берём прямо при отрисовке, а не заранее в константы
export let t = ru;

export function setLanguage(language) {
  if (!LANGUAGES[language] || t === LANGUAGES[language]) return;
  t = LANGUAGES[language];
  document.documentElement.lang = language;
  try {
    localStorage.setItem(STORED, language);
  } catch {
    // хранилище недоступно: до ответа сервера покажем язык Telegram
  }
}

// Язык пользователя знает сервер. Пока он не ответил, берём прошлый язык или язык Telegram
export function guessLanguage(telegramCode) {
  let stored = null;
  try {
    stored = localStorage.getItem(STORED);
  } catch {
    // хранилище недоступно
  }
  setLanguage(stored || (String(telegramCode).startsWith('uz') ? 'uz' : 'ru'));
}
