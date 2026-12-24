import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import './motion.css';
import './admin-skin.css';
import './ai-chat.css';
import './screens.css';
import { initMotion } from './lib/motion';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

initMotion();
