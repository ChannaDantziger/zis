import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MantineProvider, createTheme } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import '@mantine/core/styles.css';
import './styles.css';
import { AppRoutes } from './app/App.js';
import { reaction } from 'mobx';
import { adminSessionStore } from './stores/admin-session.store.js';
import { catalogStore } from './features/catalog/catalog.store.js';
import { catalogMediaStore } from './features/catalog/catalog-media.store.js';

const theme = createTheme({
  primaryColor: 'zisBrown',
  colors: { zisBrown: ['#fffdf9', '#f7f2e9', '#efe5d1', '#d5c5b5', '#b8a18a', '#94785f', '#795b43', '#69452e', '#513724', '#322218'] },
  fontFamily: 'Arial, sans-serif', headings: { fontFamily: 'Arial, sans-serif' },
});

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });

reaction(() => adminSessionStore.accessToken, () => {
  queryClient.clear();
  catalogStore.reset();
  catalogMediaStore.reset();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme}>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter><AppRoutes /></BrowserRouter>
      </QueryClientProvider>
    </MantineProvider>
  </StrictMode>,
);
