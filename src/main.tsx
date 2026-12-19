import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/cairo';
import '@fontsource-variable/manrope';
import './styles/base.css';
import './styles/dashboard.css';
import './styles/screens.css';
import './styles/access.css';
import App from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
