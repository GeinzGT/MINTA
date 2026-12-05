import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // Register in development too, so HTTPS previews on iPhone can be tested offline.
    navigator.serviceWorker.register('/sw.js').catch(error => console.warn('MINTA offline cache unavailable:', error));
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
