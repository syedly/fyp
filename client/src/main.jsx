import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './lib/fonts';
import './index.css';
import './motion.css';
import './admin-skin.css';
import './ai-chat.css';
import './insights.css';
import './screens.css';
import './portal.css';
import './student.css';
import './mobile.css';
import { initMotion } from './lib/motion';
import { initMobileLayout } from './lib/mobileLayout';

// After logout the browser's Back button may bring back a frozen copy of a private page. Such a copy is never shown:
// it is hidden when it is stored and loaded again from the start, so the login check runs first.
window.addEventListener('pagehide', (e) => { if (e.persisted) document.documentElement.style.visibility = 'hidden'; });
window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.reload(); });

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

initMotion();
initMobileLayout();
