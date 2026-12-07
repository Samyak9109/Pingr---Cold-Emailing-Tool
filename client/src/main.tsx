import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { OnboardingProvider } from './hooks/useOnboarding';
import { TaskProvider } from './hooks/useTasks';
import { ToastProvider } from './hooks/useToast';
import './index.css';

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <TaskProvider><BrowserRouter><OnboardingProvider><App /></OnboardingProvider></BrowserRouter></TaskProvider>
      </ToastProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
