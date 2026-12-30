import { createContext, useContext } from 'react';

// Данные экрана и всё, что с ними можно сделать: см. App.jsx
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
