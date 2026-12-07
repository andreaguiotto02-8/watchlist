'use strict';

/* ---------- Dati (salvati solo sul telefono) ---------- */

const VERSIONE_APP = '1.8.0'; // aumentare a ogni pubblicazione (anche in sw.js)
const CHIAVE = 'watchlist.dati.v1';
const CHIAVE_LENOVO = 'watchlist.lenovo.v1'; // piattaforme, consigli e avvisi preparati dal Lenovo
const SENZA_SEZIONE = 'Senza sezione';
const SCHEDE = [
  { id: 'guardando', nome: 'Sto guardando', breve: 'Guardo', vuoto: 'Niente in corso.',
    icona: '<path d="M7 5l12 7-12 7z"/>' },
  { id: 'davedere', nome: 'Da vedere', breve: 'Da vedere', vuoto: 'Lista vuota.',
    icona: '<path d="M6 4h12v16l-6-4-6 4z"/>' },
  { id: 'visti', nome: 'Visti', breve: 'Visti', vuoto: 'Ancora nessun visto.',
    icona: '<path d="M4 12l5 5L20 6"/>' },
  { id: 'tutti', nome: 'Tutti', breve: 'Tutti', vuoto: 'Lista vuota.',
    icona: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>' },
  { id: 'perte', nome: 'Per te', breve: 'Per te', vuoto: '',
    icona: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6L12 16.7 6.6 19.6l1.1-6L3.2 9.4l6.1-.8z"/>' }
];

const stato = { scheda: 'davedere', genere: null, soloMie: false, cerca: '', aperti: new Set(), inModifica: null };
let dati = caricaDati();
let lenovo = caricaLenovo();
let istantanea = fotografa(dati); // per capire quali titoli sono cambiati (data "mod")

function caricaLenovo() {
  try { return JSON.parse(localStorage.getItem(CHIAVE_LENOVO)) || {}; } catch (e) { return {}; }
}

function fotografa(d) {
  const m = new Map();
  for (const t of d.titoli) { const { mod, ...resto } = t; m.set(t.id, JSON.stringify(resto)); }
  return m;
}

function caricaDati() {
  const grezzo = localStorage.getItem(CHIAVE);
  if (!grezzo) return { versione: 1, titoli: [] };
  try {
    const d = JSON.parse(grezzo);
    if (d && Array.isArray(d.titoli)) return d;
  } catch (e) { /* gestito sotto */ }
  // Dati illeggibili: li metto da parte (mai cancellati) e riparto vuoto.
  localStorage.setItem(CHIAVE + '.illeggibile.' + Date.now(), grezzo);
  alert('I dati salvati non erano leggibili: ne ho conservato una copia e riparto da una lista vuota.');
  return { versione: 1, titoli: [] };
}

function salvaDati(daArchivio) {
  if (!daArchivio) {
    // Segna l'ora di modifica dei titoli cambiati e ricorda quelli eliminati (serve a unire
    // bene le versioni di telefono e archivio senza perdere niente).
    const ora = adesso();
    const presenti = new Set();
    for (const t of dati.titoli) {
      presenti.add(t.id);
      const { mod, ...resto } = t;
      if (istantanea.get(t.id) !== JSON.stringify(resto)) t.mod = ora;
    }
    for (const id of istantanea.keys()) {
      if (!presenti.has(id)) (dati.eliminati = dati.eliminati || {})[id] = ora;
    }
  }
  istantanea = fotografa(dati);
  try {
    localStorage.setItem(CHIAVE, JSON.stringify(dati));
  } catch (e) {
    alert('Non riesco a salvare: memoria del telefono piena?');
  }
  if (!daArchivio) programmaSync();
}

// Ricorda che Otto ha tolto (con conferma) un visto o un episodio: così l'unione con
// l'archivio non lo rimette, ma un visto messo dopo vale di nuovo.
function segnaTolto(t, chiave) {
  (t.tolti = t.tolti || {})[chiave] = adesso();
}

function salvaERidisegna() { salvaDati(); ridisegna(); }

const adesso = () => new Date().toISOString();
const nuovoId = () => (crypto.randomUUID ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2));
const vuoto = v => v == null || v === '' || (Array.isArray(v) && v.length === 0);

function conteggioEpisodi(t) {
  let tot = 0, visti = 0;
  for (const s of t.stagioni || []) {
    tot += s.episodi.length;
    visti += s.episodi.filter(Boolean).length;
  }
  return { tot, visti };
}

function inScheda(t, scheda) {
  if (scheda === 'perte') return false;
  if (scheda === 'tutti') return true;
  if (scheda === 'visti') return !!t.visto;
  if (scheda === 'guardando') return !t.visto && !!t.guardando;
  return !t.visto && !t.guardando;
}

/* ---------- Azioni ---------- */

// Serie "seguita": il Lenovo avvisa quando esce una puntata o stagione nuova
// (quelle in "Sto guardando" sono sempre seguite).
function toggleSegui(t) {
  t.segui = !t.segui;
  salvaERidisegna();
}

function toggleGuardando(t) {
  t.guardando = !t.guardando;
  if (t.guardando && !t.iniziato) t.iniziato = adesso();
  salvaERidisegna();
}

function impostaVisto(t, valore) {
  if (!valore && t.visto) {
    if (!confirm(`Togliere "${t.titolo}" dai visti?`)) return ridisegna();
    t.visto = null;
    segnaTolto(t, 'visto');
  } else if (valore) {
    t.visto = adesso();
    t.guardando = false;
  }
  salvaERidisegna();
}

function toggleEpisodio(t, si, ei) {
  const s = t.stagioni[si];
  if (s.episodi[ei]) {
    if (!confirm(`Togliere la spunta all'episodio ${ei + 1} della stagione ${s.numero}?`)) return ridisegna();
    s.episodi[ei] = null;
    segnaTolto(t, `${si + 1}-${ei + 1}`);
  } else {
    s.episodi[ei] = adesso();
    iniziaAGuardare(t);
  }
  proponiSerieVista(t);
  salvaERidisegna();
}

// Spuntare un episodio mette la serie in "Sto guardando": si passa a quella scheda,
// così la serie (con gli episodi aperti) non sparisce sotto le dita.
function iniziaAGuardare(t) {
  if (t.visto || t.guardando) return;
  t.guardando = true;
  if (!t.iniziato) t.iniziato = adesso();
  if (stato.scheda === 'davedere') stato.scheda = 'guardando';
}

function segnaStagione(t, si) {
  const ora = adesso();
  t.stagioni[si].episodi = t.stagioni[si].episodi.map(e => e || ora);
  iniziaAGuardare(t);
  proponiSerieVista(t);
  salvaERidisegna();
}

// Togliere le spunte di una stagione intera chiede sempre conferma (linea rossa).
function togliStagione(t, si) {
  const s = t.stagioni[si];
  if (!confirm(`Togliere la spunta a tutti gli episodi della stagione ${s.numero}?`)) return ridisegna();
  s.episodi = s.episodi.map((v, ei) => { if (v) segnaTolto(t, `${si + 1}-${ei + 1}`); return null; });
  salvaERidisegna();
}

function proponiSerieVista(t) {
  const { tot, visti } = conteggioEpisodi(t);
  if (tot > 0 && visti === tot && !t.visto &&
      confirm(`Hai visto tutti gli episodi di "${t.titolo}". La segno come vista?`)) {
    t.visto = adesso();
    t.guardando = false;
  }
}

function haStorico(t) {
  return !!t.visto || conteggioEpisodi(t).visti > 0;
}

/* ---------- Modulo aggiungi / modifica ---------- */

const dlg = document.getElementById('modulo');
const form = document.getElementById('form-titolo');

function apriModulo(t) {
  stato.inModifica = t ? t.id : null;
  form.reset();
  document.getElementById('modulo-titolo').textContent = t ? 'Modifica' : 'Aggiungi';
  document.getElementById('btn-elimina').hidden = !t;
  if (t) {
    form.titolo.value = t.titolo;
    form.tipo.value = t.tipo;
    form.sezione.value = t.sezione || '';
    form.generi.value = (t.generi || []).join(', ');
    form.episodi.value = (t.stagioni || []).map(s => s.episodi.length).join(', ');
    form.note.value = t.note || '';
  }
  // Nuovo titolo: bastano nome e tipo. In modifica i dettagli sono già aperti.
  document.getElementById('altri-dettagli').open = !!t;
  const sezioni = [...new Set(dati.titoli.map(x => x.sezione).filter(Boolean))].sort();
  document.getElementById('elenco-sezioni').replaceChildren(...sezioni.map(s => el('option', { value: s })));
  aggiornaCampoEpisodi();
  dlg.showModal();
}

function aggiornaCampoEpisodi() {
  document.getElementById('campo-episodi').hidden = form.tipo.value !== 'serie';
}

function leggiGeneri(testo) {
  const visti = new Set();
  return testo.split(',').map(g => g.trim()).filter(Boolean)
    .map(g => g.charAt(0).toUpperCase() + g.slice(1))
    .filter(g => !visti.has(g.toLowerCase()) && visti.add(g.toLowerCase()));
}

function leggiConteggi(testo) {
  return testo.split(/[,;\s]+/).map(n => parseInt(n, 10))
    .filter(n => Number.isFinite(n) && n > 0 && n <= 500).slice(0, 100);
}

function costruisciStagioni(conteggi, vecchie = []) {
  return conteggi.map((n, i) => {
    const v = (vecchie[i] && vecchie[i].episodi) || [];
    return { numero: i + 1, episodi: Array.from({ length: n }, (_, j) => v[j] || null) };
  });
}

function episodiPersi(conteggi, vecchie = []) {
  return vecchie.reduce((tot, s, i) => tot + s.episodi.slice(conteggi[i] || 0).filter(Boolean).length, 0);
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const titolo = form.titolo.value.trim();
  if (!titolo) return;
  const esistente = stato.inModifica && dati.titoli.find(x => x.id === stato.inModifica);
  const t = esistente || { id: nuovoId(), aggiunto: adesso(), visto: null, guardando: false, stagioni: [], piattaforme: [] };

  let conteggi = null;
  if (form.tipo.value === 'serie') {
    conteggi = leggiConteggi(form.episodi.value);
    const persi = episodiPersi(conteggi, t.stagioni);
    if (persi > 0 && !confirm(`Così perderesti ${persi} episodi già spuntati. Continuare?`)) return;
    if (persi > 0) {
      (t.stagioni || []).forEach((s, i) => s.episodi.forEach((v, j) => {
        if (v && j >= (conteggi[i] || 0)) segnaTolto(t, `${i + 1}-${j + 1}`);
      }));
    }
  }

  const titoloCambiato = esistente && esistente.titolo !== titolo;
  const generiPrima = (t.generi || []).join('|');
  const episodiPrima = (t.stagioni || []).map(s => s.episodi.length).join('|');

  t.titolo = titolo;
  t.tipo = form.tipo.value;
  t.sezione = form.sezione.value.trim();
  t.generi = leggiGeneri(form.generi.value);
  t.note = form.note.value.trim();
  if (conteggi) t.stagioni = costruisciStagioni(conteggi, t.stagioni);
  // Se diventa "film" le stagioni restano salvate: nessuno storico perso.

  // Se Otto cambia a mano generi o episodi, da lì in poi sono suoi: la fonte non li tocca più.
  if (t.fonte) {
    const togli = [];
    if (t.generi.join('|') !== generiPrima) togli.push('generi');
    if (conteggi && t.stagioni.map(s => s.episodi.length).join('|') !== episodiPrima) togli.push('stagioni');
    t.fonte.campi = t.fonte.campi.filter(k => !togli.includes(k));
  }
  if (titoloCambiato && !t.fonte) t.fonteCercata = null;

  if (!esistente) {
    dati.titoli.push(t);
    mostraNuovo();
  }
  dlg.close();
  salvaERidisegna();
  if (!t.fonte) arricchisci(t);
});

// Appena aggiunto un titolo deve vedersi: si passa a "Da vedere" e si tolgono ricerca e filtri.
function mostraNuovo() {
  if (stato.scheda !== 'tutti') stato.scheda = 'davedere';
  stato.cerca = '';
  stato.genere = null;
  stato.soloMie = false;
  document.getElementById('cerca').value = '';
}

form.addEventListener('change', aggiornaCampoEpisodi);
document.getElementById('btn-annulla').addEventListener('click', () => dlg.close());
document.getElementById('btn-elimina').addEventListener('click', () => {
  const t = dati.titoli.find(x => x.id === stato.inModifica);
  if (!t) return;
  const avviso = haStorico(t) ? '\nAttenzione: perderai anche i visti/episodi spuntati.' : '';
  if (!confirm(`Eliminare "${t.titolo}"?${avviso}`)) return;
  dati.titoli = dati.titoli.filter(x => x !== t);
  dlg.close();
  salvaERidisegna();
});
document.getElementById('btn-aggiungi').addEventListener('click', () => apriModulo(null));

/* ---------- Dettagli automatici da fonti esterne (fonti.js) ---------- */

const CAMPI_FONTE = ['copertina', 'descrizione', 'anno', 'link', 'generi', 'piattaforme'];
const RIPROVA_MS = 3600 * 1000;           // titolo non trovato: riprova dopo un'ora
const AGGIORNA_MS = 7 * 24 * 3600 * 1000; // serie in corso: nuovi episodi una volta a settimana
const fontiAttive = () => !!(window.Fonti && Fonti.attivo);
const inLavorazione = new Set();

// Quanti episodi di una stagione vanno tenuti per non perdere nessuna spunta.
const ultimoSpuntato = s => s ? s.episodi.reduce((m, v, i) => v ? i + 1 : m, 0) : 0;

/*
 * Applica i dati trovati. Regole: riempie solo i campi vuoti o quelli già riempiti
 * in automatico; ciò che Otto ha scritto resta com'è; le spunte non si perdono mai.
 */
function applicaDettagli(t, d) {
  const auto = new Set(t.fonte ? t.fonte.campi : []);
  const primaVolta = !t.fonte;
  const campi = [];
  for (const k of CAMPI_FONTE) {
    if (!vuoto(t[k]) && !auto.has(k)) continue; // scritto da Otto
    if (!vuoto(d[k])) { t[k] = d[k]; campi.push(k); }
    else if (auto.has(k)) delete t[k];          // apparteneva alla scelta precedente
  }
  if (t.tipo === 'serie' && Array.isArray(d.stagioni) && d.stagioni.length) {
    // Prima volta: anche se Otto aveva scritto gli episodi a mano (perché i dati non
    // arrivavano) si prendono quelli veri; ogni spunta già messa resta al suo posto.
    if (vuoto(t.stagioni) || auto.has('stagioni') || primaVolta) {
      const vecchie = t.stagioni || [];
      const quante = Math.max(d.stagioni.length, ...vecchie.map((s, i) => ultimoSpuntato(s) ? i + 1 : 0));
      const conteggi = Array.from({ length: quante }, (_, i) => Math.max(d.stagioni[i] || 0, ultimoSpuntato(vecchie[i])));
      t.stagioni = costruisciStagioni(conteggi, vecchie);
      campi.push('stagioni');
    }
  } else if (auto.has('stagioni')) {
    campi.push('stagioni'); // restano com'erano (con le spunte), ancora "automatiche"
  }
  t.fonte = { nome: d.fonteNome, fonte: d.fonte, id: d.id, campi };
  t.dettagliAggiornati = adesso();
}

// Il titolo attuale con quell'id (la lista può essere stata sostituita dall'unione con
// l'archivio mentre si aspettava la fonte). null = eliminato o aperto in modifica.
function titoloAttuale(t) {
  const x = dati.titoli.find(y => y.id === t.id);
  return x && !(dlg.open && stato.inModifica === x.id) ? x : null;
}

// Primo recupero: sceglie da solo il risultato più probabile.
async function arricchisci(t) {
  if (!fontiAttive() || inLavorazione.has(t.id)) return;
  const id = t.id;
  inLavorazione.add(id);
  ridisegna(); // mostra "Cerco stagioni ed episodi…"
  try {
    const scelto = await Fonti.migliore(t.titolo, t.tipo);
    if (!(t = titoloAttuale(t))) return;
    if (!scelto) { t.fonteCercata = adesso(); return salvaERidisegna(); }
    const d = await Fonti.dettagli(scelto);
    if (!(t = titoloAttuale(t)) || t.fonte) return;
    if (d.tipo !== t.tipo) t.tipo = d.tipo; // le stagioni già salvate restano comunque
    applicaDettagli(t, d);
    t.fonteCercata = adesso();
    salvaERidisegna();
  } catch (e) {
    console.warn('Dettagli non recuperati (riproverò)', e);
  } finally {
    inLavorazione.delete(id);
    ridisegna();
  }
}

// Serie in corso: aggiunge in automatico gli episodi nuovi (mai toglie spunte).
async function aggiornaDaFonte(t) {
  if (!fontiAttive() || !t.fonte || inLavorazione.has(t.id)) return;
  const id = t.id;
  inLavorazione.add(id);
  try {
    const d = await Fonti.aggiorna(t.fonte);
    if (!d || !(t = titoloAttuale(t))) return;
    applicaDettagli(t, d);
    salvaERidisegna();
  } catch (e) {
    console.warn('Aggiornamento non riuscito', e);
  } finally {
    inLavorazione.delete(id);
  }
}

// Il Lenovo ha visto uscire una puntata dopo l'ultimo aggiornamento di questa serie.
function novitaDalLenovo(t) {
  const s = lenovo.avvisi && lenovo.avvisi.serie && lenovo.avvisi.serie[t.fonte.id];
  return !!(s && s.ultimo && s.ultimo > (t.dettagliAggiornati || ''));
}

// Gira a ogni apertura dell'app (anche se la copia nell'archivio non funziona).
let arricchimentoInCorso = false;
async function arricchisciTutti() {
  if (!fontiAttive() || arricchimentoInCorso) return;
  arricchimentoInCorso = true;
  try {
    const ora = Date.now();
    for (const { id } of [...dati.titoli]) {
      const t = dati.titoli.find(x => x.id === id);
      if (!t) continue;
      if (!t.fonte) {
        if (!t.fonteCercata || ora - Date.parse(t.fonteCercata) > RIPROVA_MS) await arricchisci(t);
      } else if (t.tipo === 'serie' && t.fonte.fonte === 'tvmaze'
        && (vuoto(t.stagioni)
          || (!t.visto && ora - Date.parse(t.dettagliAggiornati || 0) > AGGIORNA_MS) || novitaDalLenovo(t))) {
        await aggiornaDaFonte(t);
      }
    }
  } finally {
    arricchimentoInCorso = false;
  }
}

/* ---------- Scelta del risultato giusto ("Cambia") ---------- */

const dlgScelta = document.getElementById('scelta');
const formScelta = document.getElementById('form-scelta');
let titoloInScelta = null;
let ricercaN = 0;

function apriScelta(t) {
  if (!fontiAttive()) return;
  titoloInScelta = t;
  formScelta.testo.value = t.titolo;
  dlgScelta.showModal();
  cercaCandidati();
}

async function cercaCandidati() {
  const n = ++ricercaN;
  const box = document.getElementById('candidati');
  const testo = formScelta.testo.value.trim();
  if (!testo) return;
  box.replaceChildren(el('p', { class: 'muto' }, 'Cerco…'));
  const t = titoloInScelta;
  const ordine = t.tipo === 'serie' ? ['serie', 'film'] : ['film', 'serie'];
  const risultati = await Promise.allSettled(ordine.map(tipo => Fonti.cerca(testo, tipo)));
  if (n !== ricercaN) return;
  const lista = risultati.flatMap(r => r.status === 'fulfilled' ? r.value.slice(0, 6) : []);
  const errori = risultati.every(r => r.status === 'rejected');
  if (!lista.length) {
    return box.replaceChildren(el('p', { class: 'muto' },
      errori ? 'Le fonti non rispondono. Riprova più tardi.' : 'Nessun risultato. Prova a scrivere il titolo in un altro modo.'));
  }
  box.replaceChildren(...lista.map(c => {
    const attuale = t.fonte && t.fonte.fonte === c.fonte && t.fonte.id === c.id;
    return el('button', { type: 'button', class: 'candidato' + (attuale ? ' attuale' : ''), onclick: () => scegli(c) },
      c.copertina ? el('img', { src: c.copertina, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' })
        : el('span', { class: 'mini-segnaposto' }),
      el('span', { class: 'candidato-testo' },
        el('strong', {}, c.nome, c.anno ? ` (${c.anno})` : ''),
        el('small', {}, `${c.tipo === 'serie' ? 'Serie' : 'Film'} · ${c.fonteNome}${attuale ? ' · scelto ora' : ''}`),
        c.descrizione ? el('small', { class: 'muto' }, c.descrizione.slice(0, 110) + (c.descrizione.length > 110 ? '…' : '')) : null));
  }));
}

async function scegli(c) {
  const t = titoloInScelta;
  const box = document.getElementById('candidati');
  box.replaceChildren(el('p', { class: 'muto' }, 'Carico i dettagli…'));
  try {
    const d = await Fonti.dettagli(c);
    if (!dati.titoli.includes(t)) return dlgScelta.close();
    t.tipo = d.tipo; // le stagioni già salvate (e le spunte) restano comunque
    applicaDettagli(t, d);
    t.fonteCercata = adesso();
    dlgScelta.close();
    salvaERidisegna();
  } catch (e) {
    box.replaceChildren(el('p', { class: 'muto' }, 'La fonte non risponde. Riprova più tardi.'));
  }
}

formScelta.addEventListener('submit', e => { e.preventDefault(); cercaCandidati(); });
document.getElementById('btn-chiudi-scelta').addEventListener('click', () => { ricercaN++; dlgScelta.close(); });

/* ---------- Copia di sicurezza ---------- */

document.getElementById('btn-esporta').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(dati, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `watchlist-${adesso().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

document.getElementById('file-importa').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (!d || !Array.isArray(d.titoli)) throw new Error('formato');
    const ids = new Set(dati.titoli.map(t => t.id));
    const nuovi = d.titoli.filter(t => t && t.id && t.titolo && !ids.has(t.id));
    if (!nuovi.length) return alert('Nessun titolo nuovo nella copia.');
    // Aggiunge soltanto: i titoli già presenti (e il loro storico) non vengono toccati.
    if (!confirm(`Aggiungere ${nuovi.length} titoli dalla copia? Quelli già presenti restano come sono.`)) return;
    dati.titoli.push(...nuovi);
    salvaERidisegna();
  } catch (err) {
    alert('File non valido.');
  }
});

/* ---------- Disegno ---------- */

function el(tag, props = {}, ...figli) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  for (const f of figli.flat()) {
    if (f == null || f === false) continue;
    n.append(f instanceof Node ? f : String(f));
  }
  return n;
}

function ridisegna() {
  // Stesso elenco di voci: in alto sul PC, in basso (con icone) sul telefono.
  const quanti = s => s.id === 'perte' ? consigliVisibili().length : dati.titoli.filter(t => inScheda(t, s.id)).length;
  const vai = s => () => { stato.scheda = s.id; ridisegna(); window.scrollTo(0, 0); };
  const attuale = s => stato.scheda === s.id ? 'page' : null;
  document.getElementById('schede').replaceChildren(...SCHEDE.map(s => el('button', {
    class: 'scheda' + (stato.scheda === s.id ? ' act' : ''), 'aria-current': attuale(s), onclick: vai(s)
  }, s.nome, el('span', { class: 'conta num' }, quanti(s)))));
  document.getElementById('barra').replaceChildren(...SCHEDE.map(s => {
    const b = el('button', { class: 'tab', 'aria-current': attuale(s), onclick: vai(s) });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${s.icona}</svg>`; // testo fisso dell'app
    b.append(el('span', {}, s.breve), el('small', { class: 'conta num' }, quanti(s)));
    return b;
  }));

  aggiornaStatoSync();
  const perTe = stato.scheda === 'perte';
  document.querySelector('.filtri').hidden = perTe;
  if (perTe) {
    document.getElementById('vuoto').hidden = true;
    return document.getElementById('lista').replaceChildren(schedaPerTe());
  }

  // Chip dei generi
  const tuttiGeneri = [...new Set(dati.titoli.flatMap(t => t.generi || []))].sort((a, b) => a.localeCompare(b, 'it'));
  if (stato.genere && !tuttiGeneri.includes(stato.genere)) stato.genere = null;
  const mie = miePiattaforme();
  if (!mie.length) stato.soloMie = false;
  document.getElementById('generi').replaceChildren(...[
    mie.length ? el('button', {
      class: 'chip chip-mie' + (stato.soloMie ? ' on' : ''),
      'aria-pressed': String(stato.soloMie),
      onclick: () => { stato.soloMie = !stato.soloMie; ridisegna(); }
    }, '✓ Sulle mie piattaforme') : null,
    ...(tuttiGeneri.length ? [null, ...tuttiGeneri] : []).map(g =>
      el('button', {
        class: 'chip' + (stato.genere === g ? ' on' : ''),
        onclick: () => { stato.genere = g; ridisegna(); }
      }, g || 'Tutti i generi'))].filter(Boolean));

  // Elenco filtrato e raggruppato per sezione
  const q = stato.cerca.toLowerCase();
  // Cercando si guarda in tutte le liste, non solo nella scheda aperta.
  const elenco = dati.titoli.filter(t => (q || inScheda(t, stato.scheda))
    && (!stato.genere || (t.generi || []).includes(stato.genere))
    && (!stato.soloMie || suMie(t).length)
    && (!q || t.titolo.toLowerCase().includes(q)));

  const gruppi = new Map();
  for (const t of elenco) {
    const s = t.sezione || SENZA_SEZIONE;
    if (!gruppi.has(s)) gruppi.set(s, []);
    gruppi.get(s).push(t);
  }
  const nomi = [...gruppi.keys()].sort((a, b) =>
    a === SENZA_SEZIONE ? 1 : b === SENZA_SEZIONE ? -1 : a.localeCompare(b, 'it'));

  document.getElementById('lista').replaceChildren(...nomi.map(nome =>
    el('section', { class: 'gruppo' },
      nomi.length > 1 || nome !== SENZA_SEZIONE ? el('h2', {}, nome) : null,
      gruppi.get(nome).sort((a, b) => a.titolo.localeCompare(b.titolo, 'it')).map(cartella))));

  const msgVuoto = document.getElementById('vuoto');
  msgVuoto.hidden = elenco.length > 0;
  msgVuoto.textContent = (q || stato.genere) ? 'Nessun titolo con questi filtri.'
    : SCHEDE.find(s => s.id === stato.scheda).vuoto;
  // Cercato un titolo che non c'è: si aggiunge da qui, col nome già scritto.
  if (!elenco.length && q && !dati.titoli.some(t => t.titolo.toLowerCase() === q)) {
    msgVuoto.append(el('button', { class: 'block', onclick: () => {
      apriModulo(null); form.titolo.value = stato.cerca;
    } }, `+ Aggiungi «${stato.cerca}»`));
  }
}

// Il primo episodio non spuntato dopo l'ultimo visto (se non c'è, il primo rimasto indietro).
function prossimoEpisodio(t) {
  const tutti = (t.stagioni || []).flatMap((s, si) => s.episodi.map((v, ei) => ({ v, si, ei, stagione: s.numero })));
  const ultimo = tutti.reduce((m, e, i) => e.v ? i : m, -1);
  return tutti.slice(ultimo + 1).find(e => !e.v) || tutti.find(e => !e.v) || null;
}

function alterna(chiave) {
  stato.aperti.has(chiave) ? stato.aperti.delete(chiave) : stato.aperti.add(chiave);
  ridisegna();
}

// Sulla riga le azioni di tutti i giorni (1 tocco); il resto sta sotto "⋯".
function cartella(t) {
  const { tot, visti } = conteggioEpisodi(t);
  const aperto = stato.aperti.has(t.id);
  const altro = stato.aperti.has('m:' + t.id);
  const serie = t.tipo === 'serie';
  const prossimo = serie && t.guardando && !t.visto ? prossimoEpisodio(t) : null;
  return el('article', { class: 'card titolo' + (t.visto ? ' visto' : '') + (t.guardando ? ' in-corso' : '') + (suMie(t).length ? ' su-mie' : '') },
    copertina(t),
    el('div', { class: 'corpo' },
      el('div', { class: 'testa' },
        el('h3', {}, t.titolo, t.anno ? el('small', {}, ` (${t.anno})`) : null),
        el('button', { class: 'btn-altro', 'aria-label': 'Altro', 'aria-expanded': String(altro), onclick: () => alterna('m:' + t.id) }, '⋯'),
        el('button', {
          class: 'chk' + (t.visto ? ' on' : ''), 'aria-pressed': String(!!t.visto),
          'aria-label': t.visto ? 'Visto: togli' : 'Segna come visto', title: 'Visto',
          onclick: () => impostaVisto(t, !t.visto)
        }, t.visto ? '✓' : '')),
      el('div', { class: 'meta' },
        stato.cerca ? el('span', { class: 'pill dove-sta' }, t.visto ? 'Visto' : t.guardando ? 'Sto guardando' : 'Da vedere') : null,
        el('span', { class: 'pill' }, serie ? 'Serie' : 'Film'),
        (t.generi || []).map(g => el('span', { class: 'pill genere' }, g))),
      serie ? rigaStagioni(t, tot, visti) : null,
      piattaforme(t),
      piattaformeItalia(t),
      rigaSuMie(t),
      serie && tot ? el('div', { class: 'prog', title: `${visti}/${tot} episodi` },
        el('i', { style: `width:${Math.round(visti / tot * 100)}%` })) : null,
      el('div', { class: 'azioni' },
        prossimo ? el('button', { class: 'ok prossimo', onclick: () => toggleEpisodio(t, prossimo.si, prossimo.ei) },
          `✓ S${prossimo.stagione} E${prossimo.ei + 1}`) : null,
        t.visto || t.guardando ? null : el('button', { class: 'btn-guardando', onclick: () => toggleGuardando(t) }, '▶ Sto guardando'),
        el('a', { class: 'btn btn-dove', href: urlGiustWatch(t), target: '_blank', rel: 'noopener noreferrer',
          title: 'Apre JustWatch Italia con il titolo già cercato' }, 'Dove guardarlo'),
        serie && tot ? el('button', { class: 'btn-episodi', 'aria-expanded': String(aperto), onclick: () => alterna(t.id) },
          `Episodi ${visti}/${tot} ${aperto ? '▲' : '▼'}`) : null,
        serie && !tot && fontiAttive() && !inLavorazione.has(t.id)
          ? el('button', { onclick: () => { t.fonteCercata = null; arricchisci(t); ridisegna(); } }, 'Cerca episodi') : null),
      el('div', { class: 'altro', hidden: !altro },
        t.descrizione ? el('p', { class: 'descrizione' }, t.descrizione) : null,
        el('div', { class: 'azioni' },
          el('button', { onclick: () => apriModulo(t) }, '✎ Modifica'),
          !t.visto && t.guardando ? el('button', { onclick: () => toggleGuardando(t) }, 'Non la guardo più') : null,
          serie ? bottoneAvvisi(t) : null,
          el('a', { class: 'btn piccolo', href: urlGoogle(t), target: '_blank', rel: 'noopener noreferrer' }, 'Google')),
        rigaFonte(t)),
      t.note ? el('p', { class: 'note' }, t.note) : null,
      aperto ? episodi(t) : null));
}
// "10 stagioni · 236 episodi · visti 12" (o cosa sta succedendo se i dati non ci sono ancora).
function rigaStagioni(t, tot, visti) {
  const n = (t.stagioni || []).filter(s => s.episodi.length).length;
  if (!tot) {
    const testo = inLavorazione.has(t.id) ? 'Cerco stagioni ed episodi…'
      : 'Stagioni ed episodi non ancora trovati: riprovo da solo (o ⋯ → Modifica).';
    return el('p', { class: 'stagioni-info muto' }, testo);
  }
  return el('p', { class: 'stagioni-info' },
    `${n} ${n === 1 ? 'stagione' : 'stagioni'} · ${tot} episodi`,
    visti ? el('span', { class: 'muto' }, ` · visti ${visti}`) : null);
}

function copertina(t) {
  if (t.copertina) {
    return el('img', { class: 'copertina', src: t.copertina, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
  }
  const iniziali = t.titolo.split(/\s+/).slice(0, 2).map(p => p[0] || '').join('').toUpperCase();
  return el('div', { class: 'copertina segnaposto', 'aria-hidden': 'true' }, iniziali);
}

// Credito alla fonte (richiesto dai termini) e tasto per cambiare risultato.
function rigaFonte(t) {
  if (!fontiAttive()) return null;
  if (t.fonte) {
    const nome = t.link && /^https?:\/\//.test(t.link) && t.fonte.campi.includes('link')
      ? el('a', { href: t.link, target: '_blank', rel: 'noopener noreferrer' }, t.fonte.nome)
      : el('span', {}, t.fonte.nome);
    return el('p', { class: 'fonte' }, 'Dati: ', nome, ' · ',
      el('button', { class: 'btn-link piccolo', onclick: () => apriScelta(t) }, 'Non è questo? Cambia'));
  }
  if (t.fonteCercata) {
    return el('p', { class: 'fonte' }, 'Nessun dettaglio trovato · ',
      el('button', { class: 'btn-link piccolo', onclick: () => apriScelta(t) }, 'Cerca'));
  }
  return null;
}

function piattaforme(t) {
  if (vuoto(t.piattaforme)) return null;
  return el('p', { class: 'piattaforme' }, t.piattaforme.map(p => {
    const nome = p.link && /^https?:\/\//.test(p.link)
      ? el('a', { href: p.link, target: '_blank', rel: 'noopener noreferrer' }, p.nome)
      : el('span', {}, p.nome);
    return el('span', { class: 'piattaforma' + (p.costoExtra ? ' extra' : '') },
      nome, p.costoExtra ? ` · ${p.costoExtra}` : '');
  }));
}

function bottoneAvvisi(t) {
  const sempre = !!t.guardando && !t.visto;
  const attivo = sempre || !!t.segui;
  return el('button', {
    class: 'btn-avvisi' + (attivo ? ' attivo' : ''),
    'aria-pressed': String(attivo),
    disabled: sempre,
    title: sempre ? 'Attivi perché la stai guardando' : 'Avvisami quando esce una puntata o stagione nuova',
    onclick: () => toggleSegui(t)
  }, attivo ? '🔔 Avvisi' : '🔕 Avvisi');
}

// Dove guardarlo in Italia: indicazione preparata dal Lenovo con Gemini (senza ricerca web: "da verificare").
const TIPI_OFFERTA = [
  ['abbonamento', 'Incluso in'], ['gratis', 'Gratis su'], ['pubblicita', 'Gratis con pubblicità su'],
  ['noleggio', 'Noleggio (costo extra) su'], ['acquisto', 'Acquisto (costo extra) su']
];

function piattaformeItalia(t) {
  const tutte = lenovo.piattaforme && lenovo.piattaforme.titoli;
  const p = tutte && tutte[t.id];
  // Solo i dati che Gemini ha verificato con la ricerca Google (certezza "sicuro") vengono mostrati.
  // Negli altri casi si scrive "non sicuro": mai inventare o andare a memoria.
  if (!p || (p.certezza !== 'sicuro' && p.certezza !== 'da-verificare')) return el('p', { class: 'italia muto' }, 'In Italia: non sicuro');
  const righe = TIPI_OFFERTA.filter(([k]) => !vuoto(p[k])).map(([k, nome]) => `${nome} ${p[k].join(', ')}`);
  // Gemini senza ricerca ricorda a memoria: mai mostrato come certo, sempre "da verificare".
  if (p.certezza === 'da-verificare') {
    if (!righe.length) return el('p', { class: 'italia muto' }, 'In Italia: non sicuro');
    return el('p', { class: 'italia da-verificare' }, el('strong', {}, 'In Italia, da verificare: '), righe.join(' · '),
      el('small', { class: 'muto' }, ' (Gemini, può sbagliare)'));
  }
  if (!righe.length) return el('p', { class: 'italia muto' }, 'In Italia: non risulta su nessuna piattaforma (dato di Gemini)');
  return el('p', { class: 'italia' }, el('strong', {}, 'In Italia: '), righe.join(' · '),
    el('small', { class: 'muto' }, ' (Gemini con ricerca Google)'));
}

/* ---------- Dove guardarlo + le mie piattaforme ---------- */

const urlGiustWatch = t => 'https://www.justwatch.com/it/cerca?q=' + encodeURIComponent(t.titolo);
const urlGoogle = t => 'https://www.google.com/search?q=' + encodeURIComponent(`${t.titolo} ${t.tipo === 'serie' ? 'serie tv' : 'film'} dove guardare in streaming Italia`);

// Piattaforme tra cui Otto sceglie (una volta). "riconosci" abbina i nomi scritti dalle fonti.
const PIATTAFORME_SCELTA = [
  { id: 'netflix', nome: 'Netflix', riconosci: /netflix/ },
  { id: 'prime', nome: 'Prime Video', riconosci: /prime video|amazon/ },
  { id: 'disney', nome: 'Disney+', riconosci: /disney/ },
  { id: 'hbo', nome: 'HBO Max', riconosci: /\bhbo\b|\bmax\b/ },
  { id: 'apple', nome: 'Apple TV+', riconosci: /apple tv/ },
  { id: 'paramount', nome: 'Paramount+', riconosci: /paramount/ },
  { id: 'now', nome: 'NOW / Sky', riconosci: /\bnow\b|\bsky\b/ },
  { id: 'discovery', nome: 'Discovery+', riconosci: /discovery/ },
  { id: 'rai', nome: 'RaiPlay', riconosci: /rai ?play/ },
  { id: 'mediaset', nome: 'Mediaset Infinity+', riconosci: /mediaset|infinity/ },
  { id: 'youtube', nome: 'YouTube (gratis)', riconosci: /youtube/ }
];
const CHIAVE_MIE = 'watchlist.mie.piattaforme';

function miePiattaforme() {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE_MIE) || '[]');
    return Array.isArray(v) ? v.filter(id => PIATTAFORME_SCELTA.some(p => p.id === id)) : [];
  } catch (e) { return []; }
}

// Dove risulta il titolo: dalla fonte (TVmaze) e dall'indicazione di Gemini. Noleggio/acquisto non contano:
// sono a pagamento extra. "origine" dice quanto fidarsi.
function piattaformeDelTitolo(t) {
  const trovate = [];
  const aggiungi = (nome, origine) => {
    const n = normalizzaTitolo(nome);
    const p = PIATTAFORME_SCELTA.find(x => x.riconosci.test(n));
    if (p && !trovate.some(x => x.id === p.id)) trovate.push({ id: p.id, nome: p.nome, origine });
  };
  (t.piattaforme || []).forEach(p => p && p.nome && aggiungi(p.nome, 'fonte'));
  const g = lenovo.piattaforme && lenovo.piattaforme.titoli && lenovo.piattaforme.titoli[t.id];
  if (g && (g.certezza === 'sicuro' || g.certezza === 'da-verificare')) {
    for (const k of ['abbonamento', 'gratis', 'pubblicita']) (g[k] || []).forEach(n => aggiungi(n, g.certezza === 'sicuro' ? 'fonte' : 'gemini'));
  }
  return trovate;
}

const suMie = t => { const mie = miePiattaforme(); return mie.length ? piattaformeDelTitolo(t).filter(p => mie.includes(p.id)) : []; };

function rigaSuMie(t) {
  const s = suMie(t);
  if (!s.length) return null;
  const dubbio = s.every(p => p.origine === 'gemini');
  return el('p', { class: 'su-mie-riga' + (dubbio ? ' da-verificare' : '') },
    `✓ Sulle tue piattaforme: ${s.map(p => p.nome).join(', ')}`,
    el('small', { class: 'muto' }, dubbio ? ' (da verificare: indicazione di Gemini)' : ` (secondo ${t.fonte ? t.fonte.nome : 'la fonte'})`));
}

document.getElementById('btn-mie').addEventListener('click', () => {
  const scelte = new Set(miePiattaforme());
  document.getElementById('elenco-mie').replaceChildren(...PIATTAFORME_SCELTA.map(p =>
    el('label', { class: 'riga-mia' },
      el('input', { type: 'checkbox', checked: scelte.has(p.id), onchange: e => {
        e.target.checked ? scelte.add(p.id) : scelte.delete(p.id);
        localStorage.setItem(CHIAVE_MIE, JSON.stringify([...scelte]));
        ridisegna();
      } }), p.nome)));
  document.getElementById('dlg-mie').showModal();
});

/* ---------- Per te: consigli di Gemini preparati dal Lenovo ---------- */

const normalizzaTitolo = s => String(s || '').toLowerCase().normalize('NFD')
  .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function consigliVisibili() {
  const c = lenovo.consigli && Array.isArray(lenovo.consigli.titoli) ? lenovo.consigli.titoli : [];
  const presenti = new Set(dati.titoli.flatMap(t => [t.titolo, t.fonte && t.fonte.nomeOriginale].map(normalizzaTitolo)));
  const nascosti = new Set((dati.nascosti || []).map(normalizzaTitolo));
  return c.filter(x => x && x.titolo && ![x.titolo, x.titoloOriginale].some(n => n && (presenti.has(normalizzaTitolo(n)) || nascosti.has(normalizzaTitolo(n)))));
}

function aggiungiConsiglio(c) {
  const t = {
    id: nuovoId(), aggiunto: adesso(), visto: null, guardando: false, stagioni: [], piattaforme: [],
    titolo: c.titolo, tipo: c.tipo === 'serie' ? 'serie' : 'film', sezione: '', generi: [],
    note: c.motivo ? 'Consigliato: ' + c.motivo : ''
  };
  dati.titoli.push(t);
  salvaERidisegna();
  arricchisci(t);
}

function nascondiConsiglio(c) {
  dati.nascosti = [...(dati.nascosti || []), c.titolo].slice(-300);
  salvaERidisegna();
}

function schedaPerTe() {
  const lista = consigliVisibili();
  const c = lenovo.consigli;
  const testa = el('p', { class: 'muto perte-testa' }, c && c.aggiornato
    ? `Scelti da ${c.fonte || 'Gemini'} in base a quello che hai visto · aggiornati il ${new Date(c.aggiornato).toLocaleDateString('it-IT')}`
    : 'I consigli li prepara il Lenovo, una volta al giorno, in base ai titoli che hai visto.');
  if (!lista.length) {
    const motivo = !window.Sync || !Sync.haChiave() || ['noaccesso', 'nochiave', 'chiavescaduta'].includes(statoSync.codice)
      ? 'Per avere i consigli serve la copia nel tuo archivio (vedi l\'avviso in alto).'
      : c && c.titoli && c.titoli.length ? 'Hai già aggiunto o scartato tutti i consigli: domani ne arrivano di nuovi.'
        : 'Ancora nessun consiglio: arrivano entro un giorno. Più titoli segni come visti, più sono precisi.';
    return el('section', { class: 'gruppo' }, testa, el('p', { class: 'vuoto' }, motivo));
  }
  return el('section', { class: 'gruppo' }, testa, lista.map(x =>
    el('article', { class: 'card titolo consiglio' },
      el('div', { class: 'corpo' },
        el('h3', {}, x.titolo, x.anno ? el('small', {}, ` (${x.anno})`) : null),
        el('div', { class: 'meta' }, el('span', { class: 'pill' }, x.tipo === 'serie' ? 'Serie' : 'Film'),
          x.titoloOriginale && normalizzaTitolo(x.titoloOriginale) !== normalizzaTitolo(x.titolo)
            ? el('span', { class: 'muto' }, x.titoloOriginale) : null),
        x.motivo ? el('p', { class: 'motivo' }, x.motivo) : null,
        el('div', { class: 'azioni' },
          el('button', { class: 'ok', onclick: () => aggiungiConsiglio(x) }, '+ Da vedere'),
          el('button', { onclick: () => nascondiConsiglio(x) }, 'No, grazie'))))));
}

/* ---------- Copia nell'archivio privato (sync.js) ---------- */

const statoSync = { codice: null, quando: null, inCorso: false, ancora: false };
let timerSync = null;

function programmaSync() {
  if (!window.Sync) return;
  clearTimeout(timerSync);
  timerSync = setTimeout(sincronizzaOra, 8000);
}

async function sincronizzaOra() {
  clearTimeout(timerSync);
  timerSync = null;
  if (!window.Sync) return;
  if (statoSync.inCorso) { statoSync.ancora = true; return; }
  statoSync.inCorso = true;
  try {
    const r = await Sync.sincronizza(dati);
    statoSync.codice = r.stato;
    if (r.stato === 'ok') statoSync.quando = new Date();
    // Se Otto ha cambiato qualcosa mentre si copiava, l'unione tiene anche quello
    // (e la sua modifica parte con la prossima copia, già programmata).
    if (r.dati) { dati = Sync.unisci(dati, r.dati); salvaDati(true); }
    if (r.stato === 'ok') {
      const l = await Sync.leggiLenovo();
      if (l) {
        for (const k of ['piattaforme', 'consigli', 'avvisi']) if (l[k] !== undefined) lenovo[k] = l[k];
        try { localStorage.setItem(CHIAVE_LENOVO, JSON.stringify(lenovo)); } catch (e) { /* solo cache */ }
      }
    }
  } catch (e) {
    statoSync.codice = 'rete';
    console.warn('Copia nell\'archivio non riuscita (riproverò)', e);
  } finally {
    statoSync.inCorso = false;
  }
  ridisegna();
  if (statoSync.ancora) { statoSync.ancora = false; programmaSync(); }
  else arricchisciTutti(); // anche se la copia non è riuscita: copertine ed episodi non dipendono dall'archivio
}

const TESTI_SYNC = {
  nochiave: 'Avvisi e consigli fermi. Fai solo questo: apri l\'app Centrale su questo telefono e incolla la chiave.',
  chiavescaduta: 'Avvisi e consigli fermi: la chiave è scaduta. Fai solo questo: apri l\'app Centrale e incolla la chiave nuova.',
  noaccesso: 'Avvisi e consigli fermi. Fai solo questo: nell\'app Centrale tocca «Cambia chiave» e incollala di nuovo.',
  illeggibile: 'La tua lista è al sicuro sul telefono, ma la copia è ferma. Fai solo questo: scrivi a Claude «sistema la copia della Watchlist».',
  bloccato: 'La tua lista è al sicuro sul telefono, ma la copia è ferma. Fai solo questo: scrivi a Claude «sistema la copia della Watchlist».',
  rete: 'Copia non riuscita (manca la rete?): non devi fare niente, riprovo da sola.'
};

function aggiornaStatoSync() {
  const box = document.getElementById('stato-sync');
  if (!box) return;
  const c = statoSync.codice || (window.Sync && !Sync.haChiave() ? 'nochiave' : null);
  box.className = 'stato-sync' + (c && c !== 'ok' ? ' avviso' : '');
  // Se la copia è ferma e serve Otto, l'avviso sta in alto; altrimenti resta in fondo.
  if (['nochiave', 'chiavescaduta', 'noaccesso', 'illeggibile', 'bloccato'].includes(c)) {
    document.querySelector('header.top').after(box);
  } else {
    document.querySelector('.piede details').before(box);
  }
  box.textContent = !window.Sync ? '' : c === 'ok'
    ? `Copia nel tuo archivio privato: aggiornata alle ${statoSync.quando.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`
    : c ? TESTI_SYNC[c] || '' : (Sync.haChiave() ? 'Copia nel tuo archivio privato: controllo…' : TESTI_SYNC.nochiave);
}

function episodi(t) {
  return el('div', { class: 'episodi' }, t.stagioni.map((s, si) => {
    if (!s.episodi.length) return null;
    const visti = s.episodi.filter(Boolean).length;
    return el('div', { class: 'stagione' },
      el('div', { class: 'stagione-testa' },
        el('strong', {}, `Stagione ${s.numero}`),
        el('span', { class: 'muto' }, ` ${visti}/${s.episodi.length}`),
        visti < s.episodi.length
          ? el('button', { class: 'btn-link btn-stagione', onclick: () => segnaStagione(t, si) }, '✓ Segna tutta la stagione')
          : el('button', { class: 'btn-link btn-stagione fatta', onclick: () => togliStagione(t, si) }, 'Stagione vista ✓ · togli')),
      el('div', { class: 'griglia' }, s.episodi.map((v, ei) =>
        el('label', { class: 'ep' + (v ? ' fatto' : '') },
          el('input', { type: 'checkbox', checked: !!v, onchange: () => toggleEpisodio(t, si, ei) }),
          ei + 1))));
  }));
}

/* ---------- Novità della versione ---------- */

const CHIAVE_NOVITA = 'watchlist.novita.vista';
let novita = [];

async function caricaNovita() {
  try {
    const r = await fetch('novita.json?t=' + Date.now(), { cache: 'no-store' });
    novita = r.ok ? await r.json() : [];
  } catch (e) { novita = []; }
  const attuale = novita.find(n => n.ver === VERSIONE_APP);
  const vista = localStorage.getItem(CHIAVE_NOVITA);
  // Chi apre l'app per la prima volta (lista vuota) non riceve l'avviso.
  if (!vista && !dati.titoli.length) return localStorage.setItem(CHIAVE_NOVITA, VERSIONE_APP);
  if (!attuale || vista === VERSIONE_APP || document.querySelector('dialog[open]')) return;
  mostraNovita([attuale]); // da sola, una volta, solo la versione nuova
}

function mostraNovita(versioni) {
  const nuova = versioni.length === 1;
  document.getElementById('titolo-novita').textContent = nuova ? `Novità ${versioni[0].ver}` : 'Novità';
  document.getElementById('elenco-novita').replaceChildren(...(versioni.length ? versioni.map(n =>
    el('section', { class: 'novita' }, nuova ? null : el('h3', {}, `Versione ${n.ver}`, el('small', { class: 'muto' }, ` · ${n.il}`)),
      el('ul', {}, n.cosa.map(c => el('li', {}, c)))))
    : [el('p', { class: 'muto' }, 'Elenco non disponibile adesso.')]));
  const d = document.getElementById('dlg-novita');
  if (!d.open) d.showModal();
  localStorage.setItem(CHIAVE_NOVITA, VERSIONE_APP); // vista: non si riapre da sola
}

document.getElementById('btn-novita').addEventListener('click', () => mostraNovita(novita));
// Toccando fuori si chiudono (non il modulo: si perderebbe quello che si sta scrivendo).
for (const id of ['dlg-novita', 'dlg-mie', 'scelta']) {
  const d = document.getElementById(id);
  d.addEventListener('click', e => { if (e.target === d) { ricercaN++; d.close(); } });
}
document.getElementById('cerca').addEventListener('input', e => { stato.cerca = e.target.value.trim(); ridisegna(); });

/* ---------- Avvio ---------- */

document.getElementById('versione').textContent = 'v' + VERSIONE_APP;
if (fontiAttive()) {
  document.getElementById('crediti').replaceChildren('Copertine e dati: ',
    ...Fonti.crediti.flatMap((c, i) => [i ? ' e ' : '',
      el('a', { href: c.link, target: '_blank', rel: 'noopener noreferrer' }, c.nome), ` (${c.cosa})`]),
    ', licenza CC BY-SA.');
}
document.getElementById('crediti-piattaforme').replaceChildren(
  'Piattaforme in Italia e consigli «Per te»: Gemini, senza ricerca su internet: le piattaforme sono solo un\'indicazione «da verificare». Per saperlo davvero usa «Dove guardarlo» (JustWatch).');

if (dati.titoli.some(t => inScheda(t, 'guardando'))) stato.scheda = 'guardando';
if (location.hash === '#perte') stato.scheda = 'perte'; // link diretto alla scheda "Per te"
ridisegna();
caricaNovita();
arricchisciTutti(); // subito, senza aspettare l'archivio
if (window.Sync && Sync.haChiave()) sincronizzaOra();
// Uscendo dall'app la copia parte subito (non aspetta gli 8 secondi).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && timerSync) sincronizzaOra();
  else if (document.visibilityState === 'visible') {
    arricchisciTutti();
    if (window.Sync && Sync.haChiave()) programmaSync();
  }
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
