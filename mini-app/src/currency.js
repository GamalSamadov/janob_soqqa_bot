// Знаки и копейки валют: те же, что в src/core/currency.js на сервере, за этим следит test/logic.test.js.
// Названия присылает сервер: телефон знает их не на всех языках
export const BASE = 'UZS';

// Знак, который есть в любом телефоне. Остальные валюты подписываем кодом: «350 AED»
export const SIGNS = {
  USD: '$', EUR: '€', RUB: '₽', TRY: '₺', UAH: '₴', KZT: '₸', AZN: '₼', GEL: '₾', AMD: '֏', PLN: 'zł', CZK: 'Kč', HUF: 'Ft',
  GBP: '£', ILS: '₪', INR: '₹', JPY: '¥', KRW: '₩', THB: '฿', VND: '₫', PHP: '₱',
};
// Копейки этих валют ничего не стоят, ими не пользуются
const WHOLE = 'UZS KZT AMD HUF RSD ISK DZD LBP IQD IRR SYP YER SDG PKR BDT JPY KRW MNT VND IDR KHR LAK MMK ARS VES'.split(' ');
const IN_THOUSANDTHS = 'KWD BHD OMR JOD TND LYD'.split(' ');

export function digitsOf(currency) {
  if (WHOLE.includes(currency)) return 0;
  return IN_THOUSANDTHS.includes(currency) ? 3 : 2;
}
