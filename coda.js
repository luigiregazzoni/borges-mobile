/* Coda di Borges sul telefono: i file restano qui finche' Google Drive non conferma di averli ricevuti. */
const FORMATI = ['pdf', 'epub', 'doc', 'docx', 'rtf', 'odt', 'txt', 'htm', 'html', 'djvu', 'lcpdf'];
const PER_TIPO = {
  'application/pdf': 'pdf', 'application/epub+zip': 'epub', 'application/msword': 'doc', 'text/plain': 'txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'text/html': 'html',
  'application/vnd.oasis.opendocument.text': 'odt', 'application/rtf': 'rtf', 'text/rtf': 'rtf'
};
const MASSIMO = 35 * 1024 * 1024;   // oltre, Google non accetta l'invio
const INDIRIZZO = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/;

function apri() {
  return new Promise((si, no) => {
    const r = indexedDB.open('borges', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('file', { keyPath: 'id' });
      r.result.createObjectStore('dati');
    };
    r.onsuccess = () => si(r.result);
    r.onerror = () => no(r.error);
  });
}

async function archivio(nome, modo, azione) {
  const db = await apri();
  try {
    return await new Promise((si, no) => {
      const t = db.transaction(nome, modo);
      const r = azione(t.objectStore(nome));
      t.oncomplete = () => si(r && r.result);
      t.onabort = t.onerror = () => no(t.error);
    });
  } finally {
    db.close();
  }
}

const tutti = async () => (await archivio('file', 'readonly', a => a.getAll())).sort((x, y) => x.quando - y.quando);
const salva = f => archivio('file', 'readwrite', a => a.put(f));
const togli = id => archivio('file', 'readwrite', a => a.delete(id));
const leggiDato = k => archivio('dati', 'readonly', a => a.get(k));
const scriviDato = (k, v) => archivio('dati', 'readwrite', a => a.put(v, k));

/** Mette in coda un file condiviso. Stati: attesa, inviato, errore. */
async function accoda(file) {
  let nome = (file.name || 'documento').trim();
  const est = nome.includes('.') ? nome.split('.').pop().toLowerCase() : '';
  if (!FORMATI.includes(est) && PER_TIPO[file.type]) nome += '.' + PER_TIPO[file.type];
  const f = { id: crypto.randomUUID(), nome, tipo: file.type, byte: file.size, quando: Date.now(), stato: 'attesa', errore: '' };
  if (!FORMATI.includes(nome.split('.').pop().toLowerCase())) {
    Object.assign(f, { stato: 'errore', errore: 'Formato non accettato: non è stato salvato.' });
  } else if (file.size > MASSIMO) {
    Object.assign(f, { stato: 'errore', errore: 'Supera 35 MB: condividilo con Google Drive, nella cartella «Borges in arrivo».' });
  } else if (!file.size) {
    Object.assign(f, { stato: 'errore', errore: 'Il file è vuoto o non è ancora stato scaricato sul telefono.' });
  } else {
    f.dati = await file.arrayBuffer();   // copia dei byte: il file originale puo' sparire
  }
  await salva(f);
  return f;
}

function base64(dati) {
  return new Promise((si, no) => {
    const r = new FileReader();
    r.onload = () => si(r.result.slice(r.result.indexOf(',') + 1));
    r.onerror = () => no(r.error);
    r.readAsDataURL(new Blob([dati]));
  });
}

/** Notifica di Android, se l'utente l'ha consentita. Non deve mai fermare l'invio. */
async function notifica(titolo, testo, etichetta, altro) {
  try {
    if (!('Notification' in self) || Notification.permission !== 'granted') return;
    const reg = self.registration || await navigator.serviceWorker.ready;
    await reg.showNotification(titolo, { body: testo, icon: 'borges-blu-192.png', lang: 'it', silent: true, tag: etichetta, ...altro });
  } catch (e) { /* notifiche non disponibili */ }
}

/** Tiene una notifica fissa finche' ci sono documenti in attesa: cosi' si sa quando bisogna rientrare. */
async function segnaAttesa() {
  const n = (await tutti()).filter(f => f.stato === 'attesa').length;
  if (n === (await leggiDato('segnalati') || 0)) return;   // gia' detto, anche se la notifica e' stata chiusa
  await scriviDato('segnalati', n);
  if (n) {
    await notifica(n === 1 ? '1 documento non ancora inviato' : n + ' documenti non ancora inviati',
      'Quando hai rete, tocca qui per inviare.', 'attesa', { requireInteraction: true });
    return;
  }
  try {
    const reg = self.registration || await navigator.serviceWorker.ready;
    for (const x of await reg.getNotifications({ tag: 'attesa' })) x.close();
  } catch (e) { /* notifiche non disponibili */ }
}

/** Invia i file in attesa. daSolo: spedizione in sottofondo, senza app aperta.
    Restituisce quanti ne restano; un errore di rete li lascia in coda. */
async function invia(daSolo) {
  return navigator.locks.request('borges-invio', async () => {
    const indirizzo = await leggiDato('indirizzo');
    const password = await leggiDato('password');
    const coda = (await tutti()).filter(f => f.stato === 'attesa');
    if (!indirizzo || !password) return coda.length;
    let restano = coda.length, passwordErrata = false;
    const arrivati = [], rifiutati = [];
    for (const f of coda) {
      let r;
      try {
        // text/plain evita una richiesta preliminare che Google non accetta
        const x = await fetch(indirizzo, {
          method: 'POST', credentials: 'omit', signal: AbortSignal.timeout(daSolo ? 150000 : 600000), headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ password, id: f.id, nome: f.nome, tipo: f.tipo, byte: f.byte, dati: await base64(f.dati) })
        });
        r = await x.json();
      } catch (e) {
        await salva({ ...f, errore: navigator.onLine ? 'Google non ha risposto: riprovo.' : '' });
        break;
      }
      if (r.ok) {
        await salva({ ...f, dati: null, stato: 'inviato', daSolo: !!daSolo, errore: '', quando: Date.now() });
        restano--;
        arrivati.push(f.nome);
      } else if (r.password) {
        passwordErrata = true;
        await scriviDato('password', '');   // l'app la chiede di nuovo; i documenti restano in coda
        await salva({ ...f, errore: 'In attesa della password: ' + r.errore + '.' });
        break;
      } else if (r.riprova) {
        await salva({ ...f, errore: 'Non riuscito: ' + r.errore + '. Riprovo.' });
      } else {
        await salva({ ...f, stato: 'errore', errore: 'Rifiutato: ' + r.errore + '.' });
        restano--;
        rifiutati.push(f.nome);
      }
    }
    if (arrivati.length) {
      await notifica(arrivati.length === 1 ? 'Arrivato su Drive' : arrivati.length + ' documenti arrivati su Drive',
        arrivati.join('\n'), 'arrivo-' + Date.now());
    }
    if (rifiutati.length) await notifica('Documento non salvato', rifiutati.join('\n') + '\nApri Borges per i dettagli.', 'rifiuto');
    if (passwordErrata) await notifica('Borges: password da inserire', 'I documenti sono in attesa. Apri Borges e scrivi la password.', 'password');
    await segnaAttesa();
    for (const f of (await tutti()).filter(f => f.stato === 'inviato').slice(0, -20)) await togli(f.id);
    return restano;
  });
}
