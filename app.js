const $ = id => document.getElementById(id);
let installazione = null;

function avviso(t, male) {
  $('avviso').textContent = t;
  $('avviso').className = male ? 'errore' : '';
}

async function mostra() {
  const indirizzo = await leggiDato('indirizzo'), file = (await tutti()).reverse();
  const attesa = file.filter(f => f.stato === 'attesa').length;
  $('collega').hidden = !!indirizzo;
  $('cambia').hidden = !indirizzo;
  $('invia').hidden = !attesa || !indirizzo;
  $('titolo').textContent = attesa ? (attesa === 1 ? '1 documento in attesa' : attesa + ' documenti in attesa') : 'Documenti';
  $('elenco').replaceChildren(...file.map(f => {
    const li = document.createElement('li'), s = document.createElement('small');
    li.className = f.stato;
    li.append(f.nome, s);
    const ora = new Date(f.quando).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    s.textContent = f.stato === 'inviato' ? 'Arrivato su Drive, ' + ora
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
  if (!await leggiDato('indirizzo')) return;
  if (navigator.onLine) await invia();
  await mostra();
}

$('salva').addEventListener('click', async () => {
  const u = $('indirizzo').value.trim();
  if (!INDIRIZZO.test(u)) return avviso('Indirizzo non valido: deve cominciare con https://script.google.com/macros/s/ e finire con /exec.', true);
  avviso('Controllo il collegamento…');
  try {
    const r = await (await fetch(u, { credentials: 'omit' })).json();
    if (!r.borges) throw new Error();
  } catch (e) {
    return avviso(navigator.onLine ? 'Google non risponde come previsto. Controlla che l\'accesso all\'app web sia «Chiunque».' : 'Per collegare Drive serve la rete.', true);
  }
  await scriviDato('indirizzo', u);
  $('indirizzo').value = '';
  avviso('Collegato a Google Drive.');
  manda();
});
$('cambia').addEventListener('click', async () => { await scriviDato('indirizzo', ''); mostra(); });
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
    await navigator.serviceWorker.register('sw.js');
    navigator.serviceWorker.addEventListener('message', mostra);
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  await mostra();
  if (esito === 'ricevuto') avviso(navigator.onLine ? 'Ricevuto.' : 'Ricevuto. Partirà quando torna la rete.');
  else if (esito) avviso('Nessun file ricevuto: Borges accetta documenti, non collegamenti.', true);
  manda();
})();
