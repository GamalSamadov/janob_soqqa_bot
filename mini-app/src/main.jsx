import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import App from './App';
import { guessLanguage } from './i18n';
import { initTelegram, languageCode } from './telegram';
import './styles.css';

initTelegram();
guessLanguage(languageCode);

createRoot(document.getElementById('root')).render(<App />);
