import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './app/app.css';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { Crash } from './app/Crash';
import { applyTheme, theme } from './components/ProjectMenu';

applyTheme(theme());
createRoot(document.getElementById('root')!).render(<Crash><App /></Crash>);
