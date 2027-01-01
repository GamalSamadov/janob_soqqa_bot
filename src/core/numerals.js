// Узбекские числа словами. Написанные цифрами голос читает неверно: «447» звучит как «44 7». Русские — правильно
const ONES = ['', 'bir', 'ikki', 'uch', 'to‘rt', 'besh', 'olti', 'yetti', 'sakkiz', 'to‘qqiz'];
const TENS = ['', 'o‘n', 'yigirma', 'o‘ttiz', 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', 'to‘qson'];
const STEPS = ['', 'ming', 'million', 'milliard', 'trillion'];
const SCALES = { ming: 'ming', mln: 'million', million: 'million', mlrd: 'milliard', milliard: 'milliard' };
const SIGNS = { $: 'dollar', '€': 'yevro', '£': 'funt', '₺': 'lira', '₴': 'grivna', '₽': 'rubl', '₸': 'tenge' };

function wordsOf(number) {
  const parts = STEPS.map((step, i) => {
    const part = Math.floor(number / 1000 ** i) % 1000;
    if (!part) return '';
    if (part === 1 && step === 'ming') return step;
    const hundreds = Math.floor(part / 100);
    return [hundreds > 1 && ONES[hundreds], hundreds && 'yuz', TENS[Math.floor(part / 10) % 10], ONES[part % 10], step].filter(Boolean).join(' ');
  });
  return parts.reverse().filter(Boolean).join(' ') || 'nol';
}

const nth = (words) => `${words}${/[aiou]$/.test(words) ? 'nchi' : 'inchi'}`;

// Сумма с дробью: «bir yarim million», «bir million ikki yuz ming», «ikki butun yuzdan qirq to‘qqiz»
function fractionOf(whole, part, scale) {
  if (/^50?$/.test(part)) return [whole && wordsOf(whole), 'yarim', scale].filter(Boolean).join(' ');
  if (scale) return wordsOf(Math.round(Number(`${whole}.${part}`) * 1000 ** STEPS.indexOf(scale)));
  return Number(part) ? `${wordsOf(whole)} butun ${wordsOf(10 ** part.length)}dan ${wordsOf(Number(part))}` : wordsOf(whole);
}

// «7-yanvar» — седьмое, «5-ta» и «5ta» — пять штук, «15-ga» — к пятнадцатому, «7-8» — от семи до восьми
function joined(words, hyphen, tail) {
  if (!tail) return words + hyphen;
  if (!hyphen || tail.startsWith('ta')) return words + tail;
  return nth(words) + (/^(ga|da|dan|ni|ning|gacha|si\p{L}*)$/u.test(tail) ? '' : ' ') + tail;
}

const SIGN = `[${Object.keys(SIGNS).join('')}]`;
const NUMBER = /(?<![\p{L}\d.,])(\d{1,3}(?:[ \u00a0.,]\d{3})+(?!\d)|\d{1,15}(?!\d))(?:[.,](\d{1,2})(?!\d))?(?: (ming|mln|million|mlrd|milliard)(?!\p{L})|(-?)(\p{L}*))/gu;

// Своих букв, o‘ и g‘, нет ни в турецком, ни в английском, но есть они не в каждой фразе: тогда язык выдают окончания и частые слова
const LATIN = /\p{Script=Latin}/gu;
const CYRILLIC = /\p{Script=Cyrillic}/gu;
const FOREIGN = /[ışğöüçəäßñł]|\b(the|and|for|you|your|of|got|is)\b/iu;
const OWN = /[og][‘’'ʻʼ`]|\p{L}{3}(di|dim|ding|dik|gan|adi|yapti|man|san)\b|\b(ming|yuz|uchun|bilan|mayli|qara|bor|kerak|bugun|ertaga|hozir)\b/iu;
const count = (text, letters) => (text.match(letters) || []).length;
const isUzbek = (text) => count(text, LATIN) > count(text, CYRILLIC) && OWN.test(text) && !FOREIGN.test(text);

// Рядом с лирами ИИ сбивается на турецкие числа
const TURKISH = { elli: 'ellik', otuz: 'o‘ttiz', yirmi: 'yigirma' };

// Тот же текст, но если он узбекский — без цифр
function inWords(text) {
  if (!isUzbek(text)) return text;
  const words = text
    .replace(/\b(elli|otuz|yirmi)\b/g, (word) => TURKISH[word])
    .replace(/(^|\s)[−-](?=\d)/g, '$1minus ')
    .replace(new RegExp(`(${SIGN}) ?(\\d(?:[\\d \\u00a0.,]*\\d)?)`, 'g'), (all, sign, sum) => `${sum} ${SIGNS[sign]}`)
    .replace(new RegExp(`(\\d) ?(${SIGN})`, 'g'), (all, digit, sign) => `${digit} ${SIGNS[sign]}`)
    .replace(/(\d) ?%/g, '$1 foiz')
    .replace(/(?<!\d)(\d{1,2}):(\d{2})(?!\d)/g, (all, hours, minutes) => wordsOf(Number(hours)) + (Number(minutes) ? ` ${wordsOf(Number(minutes))}` : ''))
    .replace(NUMBER, (all, digits, part, scale, hyphen, tail) => {
      const whole = Number(digits.replace(/\D/g, ''));
      if (part) return fractionOf(whole, part, SCALES[scale]) + (scale ? '' : hyphen + tail);
      return scale ? `${wordsOf(whole)} ${SCALES[scale]}` : joined(wordsOf(whole), hyphen, tail);
    });
  return /^\P{L}/u.test(text) ? words[0].toUpperCase() + words.slice(1) : words;
}

module.exports = { inWords };
