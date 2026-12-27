const $ = id => document.getElementById(id);
let installazione = null, orologio = 0;

function avviso(t, male) {
  $('avviso').textContent = t;
  $('avviso').className = male ? 'errore' : '';
}

const quando = t => new Date(t).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function mostra() {
  const indirizzo = await leggiDato('indirizzo'), file = (await tutti()).reverse();
  const attesa = file.filter(f => f.stato === 'attesa').length;
  const collegato = indirizzo && await leggiDato('password');
  $('collega').hidden = !!collegato;
  if (indirizzo && !collegato && !$('indirizzo').value) $('indirizzo').value = indirizzo;
  $('cambia').hidden = !collegato;
  const permesso = 'Notification' in window ? Notification.permission : '';
  $('notifiche').hidden = !collegato || permesso !== 'default';
  $('bloccate').hidden = !collegato || permesso !== 'denied';
  $('invia').hidden = !attesa || !collegato;
  const rifiuto = await leggiDato('rifiuto'), ultimo = await leggiDato('sottofondo');
  $('stato').textContent = !collegato ? '' : rifiuto ? 'Invio ad app chiusa non disponibile: ' + rifiuto
    : 'Ultimo invio tentato ad app chiusa: ' + (ultimo ? quando(ultimo) : 'mai');
  $('titolo').textContent = attesa ? (attesa === 1 ? '1 documento in attesa' : attesa + ' documenti in attesa') : 'Documenti';
  $('elenco').replaceChildren(...file.map(f => {
    const li = document.createElement('li'), s = document.createElement('small');
    li.className = f.stato;
    li.append(f.nome, s);
    const ora = quando(f.quando);
    s.textContent = f.stato === 'inviato' ? 'Arrivato su Drive, ' + ora + (f.daSolo ? ', partito da solo' : '')
      : f.stato === 'errore' ? f.errore
      : f.errore || (navigator.onLine ? 'In attesa di invio' : 'In attesa della rete');
    if (f.stato === 'errore') {
      const b = document.createElement('button');
      b.className = 'piano';
      b.textContent = 'Togli dall\'elenco';
      b.addEventListener('click', async () => { await togli(f.id); mostra(); });
      li.append(b);
    }
    return li;
  }));
  if (!file.length) {
    const li = document.createElement('li');
    li.textContent = 'Ancora nessun documento.';
    $('elenco').append(li);
  }
}

async function manda() {
  clearTimeout(orologio);
  if (!await leggiDato('indirizzo')) return;
  // la richiesta di invio in sottofondo fatta durante la condivisione puo' essere rifiutata: si rifa' da qui
  const inAttesa = async () => (await tutti()).some(f => f.stato === 'attesa');
  if (await inAttesa()) {
    try { await (await navigator.serviceWorker.ready).sync.register('invia'); await scriviDato('rifiuto', ''); }
    catch (e) { await scriviDato('rifiuto', String(e && e.message || e)); }   // resta l'invio con l'app aperta
  }
  if (navigator.onLine) await invia(); else await segnaAttesa();
  await mostra();
  // appena torna la rete il primo tentativo puo' fallire: con l'app aperta si riprova
  if (await inAttesa()) orologio = setTimeout(manda, 10000);
}

$('salva').addEventListener('click', async () => {
  const u = $('indirizzo').value.trim();
  if (!INDIRIZZO.test(u)) return avviso('Indirizzo non valido: deve cominciare con https://script.google.com/macros/s/ e finire con /exec.', true);
  const password = $('password').value.trim();
  if (!password) return avviso('Scrivi la password.', true);
  avviso('Controllo il collegamento…');
  try {
    const r = await (await fetch(u, {
      method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ controllo: true, password })
    })).json();
    if (r.borges !== 2) return avviso('Lo script Google è ancora la versione vecchia: va aggiornato e distribuito.', true);
    if (!r.ok) return avviso('Collegamento rifiutato: ' + r.errore + '.', true);
  } catch (e) {
    return avviso(navigator.onLine ? 'Google non risponde come previsto. Controlla che l\'accesso all\'app web sia «Chiunque».' : 'Per collegare Drive serve la rete.', true);
  }
  await scriviDato('indirizzo', u);
  await scriviDato('password', password);
  $('indirizzo').value = $('password').value = '';
  avviso('Collegato a Google Drive.');
  manda();
});
$('notifiche').addEventListener('click', async () => { await Notification.requestPermission(); mostra(); });
$('cambia').addEventListener('click', async () => { await scriviDato('password', ''); mostra(); });
$('invia').addEventListener('click', async () => {
  $('invia').disabled = true;
  avviso(navigator.onLine ? 'Invio in corso…' : 'Sei senza rete: i documenti partiranno appena torna.');
  await manda();
  $('invia').disabled = false;
  if (navigator.onLine) avviso('');
});
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installazione = e; $('installa').hidden = false; });
$('installa').addEventListener('click', () => { installazione.prompt(); $('installa').hidden = true; });
addEventListener('online', manda);
addEventListener('offline', mostra);
document.addEventListener('visibilitychange', () => { if (!document.hidden) manda(); });

(async () => {
  const esito = new URLSearchParams(location.search).get('esito');
  if (esito) history.replaceState(null, '', './');
  if ('serviceWorker' in navigator) {
    await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    navigator.serviceWorker.addEventListener('message', mostra);
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  await mostra();
  if (esito === 'ricevuto') avviso(navigator.onLine ? 'Ricevuto.' : 'Ricevuto. Partirà quando torna la rete.');
  else if (esito) avviso('Nessun file ricevuto: Borges accetta documenti, non collegamenti.', true);
  manda();
})();
