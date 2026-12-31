/* Riceve i file dal menu Condividi, anche senza rete, e li invia quando la rete torna. */
importScripts('coda.js');
const VERSIONE = 'borges-7';
const PAGINE = ['./', 'index.html', 'coda.js', 'app.js', 'manifest.webmanifest', 'borges-blu-192.png', 'borges-blu-512.png', 'borges-blu-pieno-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(PAGINE.map(p => new Request(p, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const vecchie = (await caches.keys()).filter(k => k.startsWith('borges-') && k !== VERSIONE);
    for (const k of vecchie) await caches.delete(k);
    await self.clients.claim();
    // aggiornamento: le finestre aperte passano subito alla versione nuova
    if (vecchie.length) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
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
  if (!navigator.onLine) await segnaAttesa();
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
  e.waitUntil((async () => {
    await scriviDato('sottofondo', Date.now());
    let restano = 1;
    // appena torna la rete i primi tentativi possono fallire: meglio insistere subito che aspettare Android
    for (const pausa of [0, 5000, 15000, 30000]) {
      await new Promise(r => setTimeout(r, pausa));
      restano = await invia(true);
      if (!restano) break;
    }
    await avvisa();
    if (restano && await leggiDato('indirizzo') && await leggiDato('password')) throw new Error('restano file da inviare');   // il telefono riprova
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(c => c.length ? c[0].focus() : self.clients.openWindow('./')));
});
