import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {STANDALONE, STANDALONE_SERVER_MESSAGE} from './config';
import {useFallbackIndexedDb} from './db/localDb';
import './index.css';

async function indexedDbWorks(): Promise<boolean> {
  try {
    if (typeof indexedDB === 'undefined') return false;
    return await new Promise<boolean>((resolve) => {
      const req = indexedDB.open('cattedra_probe');
      const timer = setTimeout(() => resolve(false), 3000);
      req.onsuccess = () => {
        clearTimeout(timer);
        req.result.close();
        resolve(true);
      };
      req.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
    });
  } catch {
    return false;
  }
}

async function boot() {
  if (STANDALONE) {
    // Nessun server: le chiamate /api rispondono con un messaggio chiaro
    const realFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const path = url.startsWith('http') ? new URL(url).pathname : url;
      if (path.startsWith('/api/') || path.startsWith('api/')) {
        return Promise.resolve(
          new Response(JSON.stringify({error: STANDALONE_SERVER_MESSAGE}), {
            status: 503,
            headers: {'Content-Type': 'application/json'},
          }),
        );
      }
      return realFetch(input, init);
    };
    // Se il browser blocca IndexedDB, usa un database in memoria
    if (!(await indexedDbWorks())) {
      const fake = await import('fake-indexeddb');
      useFallbackIndexedDb(fake.indexedDB);
      (window as unknown as {__cattedraMemoryDb?: boolean}).__cattedraMemoryDb = true;
    }
  } else {
    registerSW({immediate: true});
  }
  createRoot(document.getElementById('root')!).render(<App />);
}

void boot();
