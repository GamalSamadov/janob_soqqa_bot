// Разговор с помощником. Лента одна на чат и на живой разговор, поэтому всё сказанное вслух остаётся в чате текстом
import { useMemo, useRef, useSyncExternalStore } from 'react';
import { problemOf, request } from '../api';
import { useApp } from '../context';
import { t } from '../i18n';
import { vibrate } from '../telegram';

// older — с какого сообщения начинается прежний разговор, waiting — сколько раз помощник ещё должен ответить,
// doing — что он делает прямо сейчас: шаги приходят раньше ответа
let feed = { messages: [], older: null, isLoaded: false, waiting: 0, doing: null };
const watchers = new Set();

function set(part) {
  feed = { ...feed, ...part };
  watchers.forEach((watch) => watch());
}

const subscribe = (watch) => {
  watchers.add(watch);
  return () => watchers.delete(watch);
};

export const useFeed = () => useSyncExternalStore(subscribe, () => feed);

// На место одного сообщения — другие: вместо отправляемого сказанное и ответ, вместо записанного отменённое
const swap = (id, messages, part) => set({ ...part, messages: feed.messages.flatMap((message) => (message.id === id ? messages : [message])) });

// Чем помощник начал живой разговор. Пока ему не ответили, на сервере этих слов нет
const HELLO = 'hello';
const helloOf = () => feed.messages.filter(({ id }) => id === HELLO);

let drafts = 0;
let turn = Promise.resolve(); // сказанное уходит по порядку, даже если вторую фразу распознали раньше первой

function talkOf(app) {
  const quietly = async (work) => {
    try {
      return await work();
    } catch (error) {
      app.current.notify(problemOf(error));
      return null;
    }
  };

  // Не вышло — null, ничего не сказано — пустая строка
  const hear = async (wav, isSilenceFine) => {
    const heard = await quietly(() => request('POST', '/chat/hear', wav));
    if (heard && !heard.text && !isSilenceFine) app.current.notify({ text: t.notHeard });
    return heard && (heard.text || '');
  };

  return {
    load: () => quietly(async () => {
      const { messages, older } = await request('GET', '/chat');
      // пока грузилось, уже что-то сказали: эти слова придут вместе с ответом
      if (!feed.waiting) set({ messages: [...messages, ...helloOf()], older, isLoaded: true });
    }),

    loadOlder: () => quietly(async () => {
      const { messages, older } = await request('GET', `/chat?until=${feed.older}`);
      set({ messages: [...messages, ...feed.messages], older });
    }),

    // Свои слова видны сразу. Ответ приходит вместе со свежими деньгами, вернётся он же, а если не вышло — null.
    // wav — сказанное голосом: сначала станет словами. aloud — ответ прозвучит вслух, live — прямо в живом разговоре:
    // там тишина и эхо (isEcho) не ошибка, их просто пропускаем. hello — чем он начал этот разговор, topic — о чём рассказывают, also() — как ту же фразу расслышала живая линия.
    // photos — снимки: [{ photo, preview }], см. picture.js. onReading — открывает страницу по ссылке, ответ будет не сразу.
    // onLost({ text, photos } или { wav }) — не дошло: сказанное не должно пропасть
    say: async ({ text = '', wav, photos = [], spoken = Boolean(wav), aloud = false, live = false, hello, topic, isEcho = () => false, also = () => '', onReading, onLost }) => {
      const draft = { id: `draft-${drafts += 1}`, mine: true, text, spoken, photos: photos.map(({ preview }) => preview), receipt: [], steps: [] };
      set({ messages: [...feed.messages, draft], waiting: feed.waiting + 1 });
      const before = turn;
      const lose = (words) => {
        onLost?.(words);
        return null;
      };
      const answer = (async () => {
        const words = wav ? await hear(wav, live) : text;
        await before;
        if (words === null) return lose({ wav });
        if (wav && (!words || isEcho(words))) return null;
        if (wav) swap(draft.id, [{ ...draft, text: words }]);
        set({ doing: [] });
        const reply = await app.current.change('POST', '/chat', { text: words, also: also(), topic, spoken, aloud, live, hello, photos }, {
          isQuiet: true,
          onPart({ steps }) {
            set({ doing: steps });
            if (steps.some(({ isNow }) => isNow)) onReading?.();
          },
        });
        if (!reply) return lose({ text: words, photos });
        if (reply.messages.at(-1).receipt.length) vibrate('success'); // толчок — деньги записаны, а не просто ответ
        return reply;
      })();
      turn = answer.catch(() => {});
      const next = await answer;
      const rest = { waiting: feed.waiting - 1, doing: null };
      if (!next) {
        swap(draft.id, [], rest);
        return null;
      }
      if (hello) swap(HELLO, []);
      swap(draft.id, next.messages, rest);
      return next;
    },

    greet: (text) => set({ messages: [...feed.messages.filter(({ id }) => id !== HELLO), ...(text ? [{ id: HELLO, mine: false, text, spoken: true, photos: [], receipt: [], steps: [] }] : [])] }),

    // Голос ответил сам: в чате остаются его слова
    rewrite: async (id, text) => {
      const next = await request('PUT', `/chat/${id}`, { text }).catch(() => null);
      if (next) swap(id, next.messages);
    },

    startNew: async () => {
      const next = await app.current.change('POST', '/chat/new');
      if (next) set({ messages: next.messages, older: next.older });
    },

    undo: async (id) => {
      const next = await app.current.change('POST', `/chat/${id}/undo`);
      if (next) swap(id, next.messages);
    },
  };
}

// Сами действия не меняются, пока открыт экран, а нужное им из приложения всегда свежее
export function useTalk() {
  const app = useRef(null);
  app.current = useApp();
  return useMemo(() => talkOf(app), []);
}
