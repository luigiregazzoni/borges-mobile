/* Riceve i file dal menu Condividi, anche senza rete, e li invia quando la rete torna. */
importScripts('coda.js');
const VERSIONE = 'borges-1';
const PAGINE = ['./', 'index.html', 'coda.js', 'app.js', 'manifest.webmanifest', 'icona-192.png', 'icona-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(PAGINE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('borges-') && k !== VERSIONE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function avvisa() {
  for (const c of await self.clients.matchAll()) c.postMessage('aggiorna');
}

async function ricevi(richiesta) {
  let esito = 'niente';
  try {
    const dati = await richiesta.formData();
    for (const f of dati.getAll('file')) {
      if (typeof f === 'string') continue;
      await accoda(f);
      esito = 'ricevuto';
    }
  } catch (e) {
    esito = 'errore';
  }
  try { await self.registration.sync.register('invia'); } catch (e) { /* invio all'apertura dell'app */ }
  return Response.redirect('./?esito=' + esito, 303);
}

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname.endsWith('/ricevi')) return e.respondWith(ricevi(e.request));
  if (e.request.method === 'GET') {
    // prima la copia sul telefono: l'app si apre anche offline
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
  }
});

self.addEventListener('sync', e => {
  if (e.tag !== 'invia') return;
  e.waitUntil(invia().then(async restano => {
    await avvisa();
    if (restano && await leggiDato('indirizzo')) throw new Error('restano file da inviare');   // il telefono riprova
  }));
});
