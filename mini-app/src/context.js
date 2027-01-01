import { createContext, useContext } from 'react';
import { SCHOOL } from './kinds';

// Данные экрана и всё, что с ними можно сделать: см. App.jsx
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

// Счета, деньгами на которых человек распоряжается сам. Школьный среди них не предлагаем: его ведёт программа
export const useAccounts = () => useApp().state.accounts.filter(({ kind }) => kind !== SCHOOL);
export const useSchool = () => useApp().state.accounts.find(({ kind }) => kind === SCHOOL);
