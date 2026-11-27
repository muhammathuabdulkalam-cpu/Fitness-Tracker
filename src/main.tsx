import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  const registerStepNotifications = () => {
    void navigator.serviceWorker.register('/step-notifications.js').catch(() => {});
  };
  if (document.readyState === 'complete') {
    registerStepNotifications();
  } else {
    window.addEventListener('load', registerStepNotifications, { once: true });
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
