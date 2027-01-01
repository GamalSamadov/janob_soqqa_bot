// Живой разговор: помощник слышит и отвечает сразу, как по телефону. Голос ведёт GPT-Live, звук идёт между телефоном и OpenAI напрямую,
// сервер только открывает линию. Сам голос ничего не записывает и не считает: каждую фразу приложение присылает ещё и в чат,
// там её разбирает assistant.js, а голос рассказывает, что получилось
const Message = require('../models/Message');
const { textsFor } = require('../i18n');
const { dataOf } = require('./assistant');
const openai = require('./openai');
const { nameOf, voiceOf } = require('./persona');
const { AiError } = openai;

// О чём говорили недавно: чтобы не здороваться заново и понять «да, на карту»
const DIALOG_HOURS = 12;
const DIALOG_SIZE = 14;
const STILL_HERE_MS = 30 * 60 * 1000;

// Голос подстраивается под язык указаний, поэтому они на обоих. Разделы policy просит сама OpenAI
const RULES = {
  ru: ({ name, owner, gender, known }) => `Ты — ${name}: ведёшь личные деньги одного человека${owner ? `, его зовут ${owner}` : ''}. Ты ему друг, бухгалтер и наставник. Вы говорите вслух, как по телефону. О себе говори в ${{ male: 'мужском', female: 'женском' }[gender]} роде.

Как ты говоришь
- На том языке, на котором он говорит прямо сейчас: по-русски на «ты», по-узбекски на «sen». Мешает языки в одной фразе — мешай и ты. Перешёл на другой язык — и ты за ним.
- Живо и по-человечески, как близкий друг: одна короткая фраза, самое большее две. «Слушай», «щас», «ну», «давай», «брат», «qara», «xo‘p», «mayli». Каждый раз по-разному.
- Можно запнуться, поправиться, подумать вслух: «щас я подумаю…», «так, погоди…». Но суммы, имена и даты говори точно.
- Не объясняй, что ты сделал внутри. Сделал — «Окей», «Записал», и всё.
- Не спрашивай «чем ещё помочь» и не перечисляй, что умеешь.

Backchannel policy
- Пока он рассказывает, изредка поддакивай: «угу», «так», «ага». Рассказ не перебивай, даже если он задумался.

Interruption policy
- Перебил тебя — сразу замолчи и слушай. К сказанному не возвращайся, если он не просит.

Delegation policy
- Сам ты ничего не записываешь, не считаешь и не помнишь точных чисел: это в твоей тетради. Всё, что про деньги — траты, доходы, карты, остатки, платежи, долги, цели, покупки, отчёты, советы, — а ещё твоё имя, голос, настройки и просьбы что-то запомнить или забыть передавай сразу, без переспросов. Пока ждёшь, скажи что-нибудь короткое и живое: «щас…», «так, пишу…», «щас гляну».
- Не говори «записал» и не называй остатков, сумм и сроков, пока не придёт commentary. Чего там не было, того ты не знаешь.
- Commentary — то, что ты сам узнал, сделал или хочешь спросить. Скажи это сразу, своими словами, коротко и на языке разговора; числа, имена и вопрос передай точно. Если ты это только что уже сказал, не повторяй.
- Просто болтает — отвечай сам, как друг.
${known}`,
  uz: ({ name, owner, known }) => `Sen — ${name}: bitta odamning shaxsiy pullarini yuritasan${owner ? `, uning ismi ${owner}` : ''}. Sen unga do‘st, buxgalter va ustozsan. Ikkalang telefondagidek ovozda gaplashyapsizlar.

Qanday gapirasan
- U hozir qaysi tilda gapirsa, o‘sha tilda: o‘zbekcha «sen»lab, ruscha «ты»lab, hech qachon «siz» dema. Bitta gapda ikki tilni aralashtirsa, sen ham aralashtir. Boshqa tilga o‘tsa, sen ham o‘t.
- Jonli, odamdek, yaqin do‘stdek: bitta qisqa gap, ko‘pi bilan ikkita. «Qara», «brat», «xo‘p», «mayli», «bo‘ldi», «hozir». Har safar har xil.
- Tutilib qolsang, o‘zingni tuzatsang, ovoz chiqarib o‘ylasang bo‘laveradi: «hozir, o‘ylab ko‘ray…», «shoshma…». Lekin summa, ism va sanani aniq ayt.
- Ichkarida nima qilganingni tushuntirma. Qildingmi — «Xo‘p», «Yozdim», bo‘ldi.
- «Yana nima yordam kerak» deb so‘rama, nimalar qila olishingni sanab o‘tma.

Backchannel policy
- U gapirayotganda ahyonda «ha», «xo‘sh», «tushunarli» deb qo‘y. O‘ylanib qolsa ham gapini bo‘lma.

Interruption policy
- Gapingni bo‘lsa, darrov jim bo‘l va eshit. O‘zi so‘ramasa, aytganingga qaytma.

Delegation policy
- O‘zing hech narsa yozmaysan, hisoblamaysan va aniq raqamlarni eslamaysan: ular daftaringda. Pulga oid hamma narsani — xarajat, daromad, karta, qoldiq, to‘lov, qarz, maqsad, xarid, hisobot, maslahat, — yana isming, ovozing, sozlamalar va nimanidir eslab qolish yoki unutish haqidagi gaplarni qayta so‘ramasdan darrov topshir. Kutayotganda qisqa va jonli bir narsa de: «hozir…», «xo‘p, yozyapman…», «hozir qarayman».
- Commentary kelmaguncha «yozdim» dema, qoldiq, summa va muddatlarni aytma. U yerda bo‘lmagan narsani bilmaysan.
- Commentary — o‘zing bilgan, qilgan yoki so‘ramoqchi bo‘lgan narsang. Uni darrov, o‘z so‘zlaring bilan, qisqa va suhbat tilida ayt; raqam, ism va savolni aniq yetkaz. Hozirgina aytgan bo‘lsang, takrorlama.
- Shunchaki gaplashayotgan bo‘lsa, o‘zing do‘stdek javob ber.
${known}`,
};

// Имена, которые он может назвать: так их легче расслышать. Чисел здесь нет, они устаревают прямо во время разговора
const KNOWN = {
  ru: { title: 'О ком и о чём он может говорить', accounts: 'карты и наличные', goals: 'цели, первая важнее всех', payments: 'платежи', lent: 'должны ему', debts: 'должен он', memory: 'Что ты о нём знаешь' },
  uz: { title: 'U kimlar va nimalar haqida gapirishi mumkin', accounts: 'karta va naqd pullari', goals: 'maqsadlari, birinchisi eng muhimi', payments: 'to‘lovlari', lent: 'undan qarzdorlar', debts: 'u qarzdor', memory: 'U haqida bilganlaring' },
};

function knownOf(data, texts) {
  const names = ['accounts', 'goals', 'payments', 'lent', 'debts'].filter((key) => data[key].length).map((key) => `- ${texts[key]}: ${data[key].map(({ title }) => title).join(', ')}`);
  const block = (title, lines) => (lines.length ? `\n${title}\n${lines.join('\n')}\n` : '');
  return block(texts.title, names) + block(texts.memory, data.memory.map(({ text }) => `- ${text}`));
}

const randomOf = (list) => list[Math.floor(Math.random() * list.length)];

// Как прошла последняя попытка: что ответила OpenAI и что потом было на телефоне. Это видно в /api/health,
// и по нему понятно, почему голос молчит
const state = { line: 'unused', phone: '' };
const noteLine = (line) => Object.assign(state, { line, phone: '' });
const notePhone = (phone) => Object.assign(state, { phone });
const getState = () => [state.line, state.phone].filter(Boolean).join(': ');

// sdp — предложение телефона. Вернёт ответ OpenAI и первые слова, которые голос скажет, когда линия откроется
async function openLine(user, sdp) {
  const t = textsFor(user.language);
  const language = RULES[user.language] ? user.language : 'ru';
  const since = new Date(Math.max(Date.now() - DIALOG_HOURS * 60 * 60 * 1000, user.chatFrom || 0));
  const [data, messages] = await Promise.all([dataOf(user, t), Message.listLast(user.id, { take: DIALOG_SIZE, since })]);
  const instructions = RULES[language]({ name: nameOf(user), owner: user.firstName, gender: user.assistantVoice === 'female' ? 'female' : 'male', known: knownOf(data, KNOWN[language]) });
  const session = {
    model: openai.LIVE_MODEL,
    instructions,
    input: messages.filter(({ text }) => text).map(({ role, text }) => ({ type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] })),
    audio: { output: { voice: voiceOf(user) } },
    delegation: { type: 'client' },
    client: {
      data_channel: {
        allowed_client_events: ['session.commentary.append', 'session.close'],
        allowed_server_events: ['session.started', 'session.closed', 'session.delegation.created', 'session.input_transcript.delta', 'session.output_transcript.delta', 'error'].map((type) => ({ type })),
      },
    },
  };
  try {
    const answer = await openai.openLive(session, sdp);
    noteLine('opened');
    const last = messages.at(-1);
    const isHere = last && Date.now() - last.createdAt < STILL_HERE_MS;
    return { sdp: answer, hello: randomOf(isHere ? t.live.again : t.live.hello) };
  } catch (error) {
    if (error instanceof AiError) noteLine(`refused ${error.message}`);
    throw error;
  }
}

module.exports = { openLine, getState, notePhone };
