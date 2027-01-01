// Разговор с помощником. Лента одна на чат и на живой разговор, поэтому всё сказанное вслух остаётся в чате текстом
import { useMemo, useRef, useSyncExternalStore } from 'react';
import { request } from '../api';
import { useApp } from '../context';

// older — с какого сообщения начинается прежний разговор, waiting — сколько раз помощник ещё должен ответить
let feed = { messages: [], older: null, isLoaded: false, waiting: 0 };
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

let drafts = 0;

function talkOf(app) {
  const quietly = async (work) => {
    try {
      return await work();
    } catch (error) {
      app.current.notify({ text: error.message });
      return null;
    }
  };

  return {
    load: () => quietly(async () => {
      const { messages, older } = await request('GET', '/chat');
      // пока грузилось, уже что-то сказали: эти слова придут вместе с ответом
      if (!feed.waiting) set({ messages, older, isLoaded: true });
    }),

    loadOlder: () => quietly(async () => {
      const { messages, older } = await request('GET', `/chat?until=${feed.older}`);
      set({ messages: [...messages, ...feed.messages], older });
    }),

    // Свои слова видны сразу. Ответ приходит вместе со свежими деньгами, вернётся он же, а если не вышло — null.
    // wav — сказанное голосом: сначала станет словами. aloud — ответ прозвучит вслух
    say: async ({ text = '', wav, photo, preview, aloud = false }) => {
      const draft = { id: `draft-${drafts += 1}`, mine: true, text, spoken: Boolean(wav), photo: preview, receipt: [] };
      set({ messages: [...feed.messages, draft], waiting: feed.waiting + 1 });
      const heard = wav ? await quietly(() => request('POST', '/chat/hear', wav)) : { text };
      if (heard?.text && wav) swap(draft.id, [{ ...draft, text: heard.text }]);
      const next = heard && await app.current.change('POST', '/chat', { text: heard.text, spoken: draft.spoken, aloud, photo, preview });
      swap(draft.id, next ? next.messages : [], { waiting: feed.waiting - 1 });
      return next && next.messages.at(-1);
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
