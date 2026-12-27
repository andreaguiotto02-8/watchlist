'use strict';

/* ---------- Dati (salvati solo sul telefono) ---------- */

const VERSIONE_APP = '1.10.0'; // aumentare a ogni pubblicazione (anche in sw.js)
const CHIAVE = 'watchlist.dati.v1';
const CHIAVE_LENOVO = 'watchlist.lenovo.v1'; // piattaforme, consigli e avvisi preparati dal Lenovo
const CHIAVE_TUTORIAL = 'watchlist.tutorial.visto';
const SENZA_SEZIONE = 'Senza sezione';
const CHIAVE_ELENCO = 'watchlist.vista.elenco'; // se presente: Da vedere/Visti come elenco invece che copertine

// Icone a linea (stesso stile in tutte le app).
const IC = {
  home: '<path d="M3 11l9-8 9 8v10H3z"/>',
  davedere: '<path d="M6 4h12v16l-6-4-6 4z"/>',
  visti: '<path d="M4 12l5 5L20 6"/>',
  altro: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  perte: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6L12 16.7 6.6 19.6l1.1-6L3.2 9.4l6.1-.8z"/>',
  piu: '<path d="M12 5v14M5 12h14"/>',
  saghe: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4"/>'
};
// Barra: Home · Da vedere · Visti · Altro (uguale ovunque).
const VOCI = [
  { id: 'home', nome: 'Home' }, { id: 'davedere', nome: 'Da vedere' },
  { id: 'visti', nome: 'Visti' }, { id: 'altro', nome: 'Altro' }
];
// Schermate secondarie: titolo e voce della barra a cui appartengono.
const SOTTO = {
  perte: ['Per te', 'home'], novita: ['Novità', 'altro'], piattaforme: ['Le mie piattaforme', 'altro'],
  copia: ['Salva una copia', 'altro'], fonti: ['Da dove vengono i dati', 'altro'], archivio: ['Copia automatica', 'altro'],
  // terzo valore = schermata a cui riporta «Indietro» (se diversa dalla voce della barra)
  stasera: ['Cosa guardo stasera?', 'home'], saghe: ['Saghe', 'home'], saga: ['Saga', 'home', 'saghe'],
  scheda: ['Scheda', 'davedere', 'davedere']
};

const stato = { saga: null, schedaId: null, sera: { modo: 'capita', ids: [] }, vista: 'home', genere: null, soloMie: false, tutti: false, cerca: '', aperti: new Set(), inModifica: null };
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

const guardando = t => !t.visto && !!t.guardando;
const daVedere = t => !t.visto && !t.guardando;

/* ---------- Conferma con «Annulla» dopo ogni salvataggio ---------- */

let annullaFn = null, timerToast = null;

function toast(testo, annulla) {
  annullaFn = annulla || null;
  document.getElementById('toast-t').textContent = testo;
  document.getElementById('toast-annulla').hidden = !annulla;
  document.getElementById('toast').hidden = false;
  clearTimeout(timerToast);
  timerToast = setTimeout(chiudiToast, 5000);
}
function chiudiToast() { document.getElementById('toast').hidden = true; annullaFn = null; }

// Fotografia della lista prima di un'azione: «Annulla» la rimette com'era.
// Un visto o un episodio messo e poi annullato viene registrato come "tolto",
// così la copia nell'archivio non lo rimette.
function conAnnulla(testo, azione) {
  const prima = JSON.stringify(dati);
  azione();
  toast(testo, () => {
    const vecchi = JSON.parse(prima);
    const ora = new Map(dati.titoli.map(t => [t.id, t]));
    for (const v of vecchi.titoli) {
      const n = ora.get(v.id);
      if (!n) continue;
      if (n.visto && !v.visto) segnaTolto(v, 'visto');
      (n.stagioni || []).forEach((s, i) => s.episodi.forEach((e, j) => {
        const p = v.stagioni && v.stagioni[i] && v.stagioni[i].episodi[j];
        if (e && !p) segnaTolto(v, `${i + 1}-${j + 1}`);
      }));
    }
    dati = vecchi;
    Uso.tasto('annulla-fatto');
    salvaERidisegna();
  });
}

/* ---------- Azioni ---------- */

// Serie "seguita": il Lenovo avvisa quando esce una puntata o stagione nuova
// (quelle in "Cosa guardo ora" sono sempre seguite).
function toggleSegui(t) {
  conAnnulla(t.segui ? 'Avvisi tolti' : 'Ti avviso delle puntate nuove', () => { t.segui = !t.segui; salvaERidisegna(); });
}

function toggleGuardando(t) {
  const inizia = !t.guardando;
  conAnnulla(inizia ? 'Ora è in «Cosa guardo ora», in Home' : 'Tolto da «Cosa guardo ora»', () => {
    t.guardando = inizia;
    if (inizia && !t.iniziato) t.iniziato = adesso();
    salvaERidisegna();
  });
}

function impostaVisto(t, valore) {
  if (!valore && t.visto) {
    if (!confirm(`Togliere "${t.titolo}" dai visti?`)) return ridisegna();
    conAnnulla('Tolto dai visti', () => { t.visto = null; segnaTolto(t, 'visto'); salvaERidisegna(); });
  } else if (valore) {
    Uso.inizia('segna-visto');
    conAnnulla('Segnato come visto', () => { t.visto = adesso(); t.guardando = false; salvaERidisegna(); });
    Uso.ok('segna-visto');
  }
}

function toggleEpisodio(t, si, ei) {
  const s = t.stagioni[si];
  if (s.episodi[ei]) {
    if (!confirm(`Togliere la spunta all'episodio ${ei + 1} della stagione ${s.numero}?`)) return ridisegna();
    conAnnulla('Spunta tolta', () => { s.episodi[ei] = null; segnaTolto(t, `${si + 1}-${ei + 1}`); salvaERidisegna(); });
    return;
  }
  Uso.inizia('segna-episodio');
  conAnnulla(`Visto S${s.numero} E${ei + 1}`, () => {
    s.episodi[ei] = adesso();
    iniziaAGuardare(t);
    proponiSerieVista(t);
    salvaERidisegna();
  });
  Uso.ok('segna-episodio');
}

// Spuntare un episodio mette la serie in "Cosa guardo ora" (Home): si va lì,
// così la serie (con gli episodi aperti) non sparisce sotto le dita.
function iniziaAGuardare(t) {
  if (t.visto || t.guardando) return;
  t.guardando = true;
  if (!t.iniziato) t.iniziato = adesso();
  if (stato.vista === 'davedere') vai('home');
}

function segnaStagione(t, si) {
  conAnnulla(`Stagione ${t.stagioni[si].numero} segnata`, () => {
    const ora = adesso();
    t.stagioni[si].episodi = t.stagioni[si].episodi.map(e => e || ora);
    iniziaAGuardare(t);
    proponiSerieVista(t);
    salvaERidisegna();
  });
}

// Togliere le spunte di una stagione intera chiede sempre conferma (linea rossa).
function togliStagione(t, si) {
  const s = t.stagioni[si];
  if (!confirm(`Togliere la spunta a tutti gli episodi della stagione ${s.numero}?`)) return ridisegna();
  conAnnulla('Spunte della stagione tolte', () => {
    s.episodi = s.episodi.map((v, ei) => { if (v) segnaTolto(t, `${si + 1}-${ei + 1}`); return null; });
    salvaERidisegna();
  });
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

function apriModulo(t, testo, saga) {
  stato.inModifica = t ? t.id : null;
  form.reset();
  document.getElementById('modulo-titolo').textContent = t ? 'Modifica' : 'Aggiungi titolo';
  document.getElementById('btn-elimina').hidden = !t;
  if (t) {
    form.titolo.value = t.titolo;
    form.tipo.value = t.tipo;
    form.sezione.value = t.sezione || '';
    form.generi.value = (t.generi || []).join(', ');
    form.episodi.value = (t.stagioni || []).map(s => s.episodi.length).join(', ');
    form.note.value = t.note || '';
    form.saga.value = t.saga || '';
  } else {
    if (testo) form.titolo.value = testo;
    if (saga) form.saga.value = saga;
    Uso.inizia('aggiungi-titolo');
  }
  // Nuovo titolo: bastano nome e tipo. In modifica i dettagli sono già aperti.
  document.getElementById('altri-dettagli').open = !!t || !!saga;
  const sezioni = [...new Set(dati.titoli.map(x => x.sezione).filter(Boolean))].sort();
  document.getElementById('elenco-sezioni').replaceChildren(...sezioni.map(s => el('option', { value: s })));
  document.getElementById('elenco-saghe').replaceChildren(...nomiSaghe().map(s => el('option', { value: s })));
  aggiornaCampoEpisodi();
  dlg.showModal();
  form.titolo.focus();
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
  }

  conAnnulla(esistente ? 'Modifiche salvate' : `Aggiunto «${titolo}» in Da vedere`, () => {
    if (conteggi && t.stagioni) {
      (t.stagioni || []).forEach((s, i) => s.episodi.forEach((v, j) => {
        if (v && j >= (conteggi[i] || 0)) segnaTolto(t, `${i + 1}-${j + 1}`);
      }));
    }
    const titoloCambiato = esistente && esistente.titolo !== titolo;
    const generiPrima = (t.generi || []).join('|');
    const episodiPrima = (t.stagioni || []).map(s => s.episodi.length).join('|');

    t.titolo = titolo;
    t.tipo = form.tipo.value;
    t.sezione = form.sezione.value.trim();
    t.generi = leggiGeneri(form.generi.value);
    t.note = form.note.value.trim();
    const saga = form.saga.value.trim().replace(/\s+/g, ' ');
    if (saga) { if (t.saga !== saga) t.sagaN = (t.anno || 9999); t.saga = saga; } else { delete t.saga; delete t.sagaN; }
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
  });
  if (!esistente) Uso.ok('aggiungi-titolo');
  if (!t.fonte) arricchisci(t);
});

// Appena aggiunto un titolo deve vedersi: si apre "Da vedere" senza ricerca né filtri.
function mostraNuovo() {
  stato.cerca = '';
  stato.genere = null;
  stato.soloMie = false;
  vai('davedere');
}

form.addEventListener('change', aggiornaCampoEpisodi);
document.getElementById('btn-annulla').addEventListener('click', () => {
  if (!stato.inModifica) Uso.abbandono('aggiungi-titolo');
  dlg.close();
});
document.getElementById('btn-elimina').addEventListener('click', () => {
  const t = dati.titoli.find(x => x.id === stato.inModifica);
  if (!t) return;
  const avviso = haStorico(t) ? '\nAttenzione: perderai anche i visti/episodi spuntati.' : '';
  if (!confirm(`Eliminare "${t.titolo}"?${avviso}`)) return;
  conAnnulla(`Eliminato «${t.titolo}»`, () => {
    dati.titoli = dati.titoli.filter(x => x !== t);
    dlg.close();
    salvaERidisegna();
  });
});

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
    Uso.errore('fonte');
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
    return el('button', { type: 'button', class: 'candidato' + (attuale ? ' attuale' : ''), 'data-u': 'scelta-risultato', onclick: () => scegli(c) },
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
    conAnnulla('Dettagli cambiati', () => {
      t.tipo = d.tipo; // le stagioni già salvate (e le spunte) restano comunque
      applicaDettagli(t, d);
      t.fonteCercata = adesso();
      dlgScelta.close();
      salvaERidisegna();
    });
  } catch (e) {
    Uso.errore('fonte');
    box.replaceChildren(el('p', { class: 'muto' }, 'La fonte non risponde. Riprova più tardi.'));
  }
}

formScelta.addEventListener('submit', e => { e.preventDefault(); cercaCandidati(); });
document.getElementById('btn-chiudi-scelta').addEventListener('click', () => { ricercaN++; dlgScelta.close(); });

/* ---------- Copia di sicurezza ---------- */

function salvaCopia() {
  const blob = new Blob([JSON.stringify(dati, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `watchlist-${adesso().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Copia salvata nei download del telefono');
}

async function ripristinaCopia(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (!d || !Array.isArray(d.titoli)) throw new Error('formato');
    const ids = new Set(dati.titoli.map(t => t.id));
    const nuovi = d.titoli.filter(t => t && t.id && t.titolo && !ids.has(t.id));
    if (!nuovi.length) return toast('Nessun titolo nuovo nella copia');
    // Aggiunge soltanto: i titoli già presenti (e il loro storico) non vengono toccati.
    if (!confirm(`Aggiungere ${nuovi.length} titoli dalla copia? Quelli già presenti restano come sono.`)) return;
    conAnnulla(`Aggiunti ${nuovi.length} titoli dalla copia`, () => { dati.titoli.push(...nuovi); salvaERidisegna(); });
  } catch (err) {
    Uso.errore('copia');
    toast('Questo file non è una copia della Watchlist');
  }
}

/* ---------- Disegno: strumenti ---------- */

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
const icona = (path, cls) => { const s = el('span', { class: cls || 'ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24">${path}</svg>`; return s; }; // icone fisse dell'app

// Stato vuoto: frase che dice perché + cosa fare + tasto che lo fa.
function statoVuoto(simbolo, frase, cosaFare, tasto) {
  return el('div', { class: 'vuoto' },
    el('div', { class: 'ico-grande', 'aria-hidden': 'true' }, simbolo),
    el('p', { class: 'vuoto-frase' }, frase),
    el('p', { class: 'muto' }, cosaFare),
    tasto);
}

/* ---------- Navigazione ---------- */

let pilaStoria = 0; // quante schermate secondarie sono nella cronologia del telefono (tasto indietro)

function madre(v) { return SOTTO[v] ? SOTTO[v][1] : v; }
function torna(v) { return (SOTTO[v] && SOTTO[v][2]) || madre(v); }

function vai(v, opz = {}) {
  const daSotto = !!SOTTO[stato.vista];
  stato.vista = v;
  if (!SOTTO[v]) stato.cerca = v === 'home' ? stato.cerca : '';
  if (SOTTO[v] && (!daSotto || opz.forzaStoria) && !opz.senzaStoria) { history.pushState({ v }, ''); pilaStoria++; }
  Uso.schermata(v);
  ridisegna();
  window.scrollTo(0, 0);
}

function indietro() {
  if (pilaStoria > 0) history.back();
  else vai(torna(stato.vista));
}
window.addEventListener('popstate', () => {
  if (pilaStoria > 0) pilaStoria--;
  if (SOTTO[stato.vista]) { const dove = torna(stato.vista); vai(dove, { forzaStoria: true }); }
});
document.getElementById('indietro').addEventListener('click', indietro);

/* ---------- Disegno: struttura comune ---------- */

function haNovita() { return localStorage.getItem(CHIAVE_NOVITA) !== VERSIONE_APP && novita.some(n => n.ver === VERSIONE_APP); }
function copiaFerma() { return ['nochiave', 'chiavescaduta', 'noaccesso', 'illeggibile', 'bloccato'].includes(codiceSync()); }

/* ---------- Rete di sicurezza: mai uno schermo vuoto ----------
 * Se una schermata non si riesce a disegnare (dati strani, errore nel codice) compare un messaggio chiaro
 * con «Riprova», la barra resta usabile e l'errore si conta (solo il nome della schermata). */
let tentativiVista = 0;
function segnalaErrore(dove, e) {
  console.error('Watchlist: non riesco a disegnare ' + dove, e);
  try { Uso.errore('vista-' + dove); } catch (x) { /* la misura non deve mai fermare l'app */ }
}
function erroreVista(v) {
  return el('div', { class: 'vuoto errore-vista', role: 'alert' },
    el('div', { class: 'ico-grande', 'aria-hidden': 'true' }, '⚠️'),
    el('p', { class: 'vuoto-frase' }, 'Non riesco a mostrare questa schermata.'),
    el('p', { class: 'muto' }, 'I tuoi titoli sono al sicuro. Tocca «Riprova».'),
    el('button', { class: 'pri', 'data-u': 'errore-riprova', onclick: () => {
      // Al secondo tentativo ricarica l'app intera (prende anche la versione più nuova).
      if (++tentativiVista >= 2) { tentativiVista = 0; location.reload(); } else ridisegna();
    } }, 'Riprova'),
    v !== 'home' ? el('button', { class: 'sec', 'data-u': 'errore-home', onclick: () => vai('home') }, 'Vai alla Home') : null);
}
function controllaSchermata() {
  const main = document.getElementById('vista');
  if (main && !main.children.length) main.replaceChildren(erroreVista(stato.vista));
}
window.addEventListener('error', () => setTimeout(controllaSchermata, 0));
window.addEventListener('unhandledrejection', () => setTimeout(controllaSchermata, 0));

function ridisegna() {
  try { ridisegnaTutto(); }
  catch (e) {
    segnalaErrore(stato.vista, e);
    try { document.getElementById('fab').hidden = true; } catch (x) { /* niente */ }
    document.getElementById('vista').replaceChildren(erroreVista(stato.vista));
  }
}

function ridisegnaTutto() {
  const v = stato.vista;
  const sotto = SOTTO[v];
  const attiva = madre(v);
  document.getElementById('titolo').textContent = v === 'saga' && stato.saga ? stato.saga : sotto ? sotto[0]
    : v === 'home' ? 'Watchlist' : VOCI.find(x => x.id === v).nome;
  document.getElementById('indietro').hidden = !sotto;
  const pallino = haNovita() || copiaFerma();

  // Stesso elenco di voci: barra in alto (parole) sul PC, barra in basso (icone) sul telefono.
  document.getElementById('schede').replaceChildren(...VOCI.map(s => el('button', {
    class: 'scheda' + (attiva === s.id ? ' act' : ''), 'aria-current': attiva === s.id ? 'page' : null,
    'data-u': 'tab-' + s.id, onclick: () => vai(s.id)
  }, s.nome, s.id === 'altro' && pallino ? el('i', { class: 'punto', 'aria-label': 'c\'è una novità' }) : null)));
  document.getElementById('barra').replaceChildren(...VOCI.map(s => {
    const b = el('button', { class: 'tab', 'aria-current': attiva === s.id ? 'page' : null, 'data-u': 'tab-' + s.id, onclick: () => vai(s.id) });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[s.id]}</svg>`; // testo fisso dell'app
    b.append(el('span', {}, s.nome));
    if (s.id === 'altro' && pallino) b.append(el('i', { class: 'punto', 'aria-label': 'c\'è una novità' }));
    return b;
  }));

  const disegni = { stasera: vistaStasera, saghe: vistaSaghe, saga: vistaSaga, scheda: vistaScheda, home: vistaHome, davedere: vistaDaVedere, visti: vistaVisti, altro: vistaAltro, perte: vistaPerTe,
    novita: vistaNovita, piattaforme: vistaPiattaforme, copia: vistaCopia, fonti: vistaFonti, archivio: vistaArchivio };
  const main = document.getElementById('vista');
  // Il campo di ricerca della Home non si ridisegna mentre si scrive (resta il cursore).
  const cerca = document.getElementById('cerca-home');
  const tieniCerca = v === 'home' && cerca && document.activeElement === cerca;
  document.getElementById('fab').hidden = !(v === 'davedere' && dati.titoli.some(daVedere));
  let parti;
  try {
    parti = (tieniCerca ? homeCorpo() : [].concat(disegni[v]())).flat(3).filter(Boolean);
    if (!parti.length) throw new Error('schermata vuota');
  } catch (e) {
    segnalaErrore(v, e);
    main.replaceChildren(erroreVista(v));
    document.getElementById('fab').hidden = true;
    return;
  }
  tentativiVista = 0;
  if (tieniCerca) { document.getElementById('home-corpo').replaceChildren(...parti); aggiornaBottoneAggiungi(); }
  else main.replaceChildren(...parti);
}

/* ---------- Home ---------- */

function vistaHome() {
  const input = el('input', { id: 'cerca-home', type: 'search', placeholder: 'Cerca nella tua lista', autocomplete: 'off',
    'aria-label': 'Cerca un titolo nella tua lista', value: stato.cerca,
    oninput: e => { stato.cerca = e.target.value.trim(); ridisegna(); } });
  const pri = el('button', { id: 'btn-aggiungi', class: 'pri', 'data-u': 'home-aggiungi',
    onclick: () => apriModulo(null, stato.cerca) }, '+ Aggiungi titolo');
  aggiornaBottoneAggiungiDopo(pri);
  return [input, pri, el('div', { id: 'home-corpo' }, homeCorpo())];
}
// Con un testo scritto il bottone dice cosa aggiunge.
function aggiornaBottoneAggiungiDopo(pri) { pri.textContent = stato.cerca ? `+ Aggiungi «${stato.cerca}»` : '+ Aggiungi titolo'; return []; }
function aggiornaBottoneAggiungi() { const b = document.getElementById('btn-aggiungi'); if (b) aggiornaBottoneAggiungiDopo(b); }

function ultimaAttivita(t) {
  let m = t.iniziato || t.mod || '';
  for (const s of t.stagioni || []) for (const e of s.episodi) if (e && e > m) m = e;
  return m;
}

function homeCorpo() {
  const q = stato.cerca.toLowerCase();
  if (q) {
    // Cercando si guarda in tutte le liste e si dice dove sta il titolo.
    const trovati = dati.titoli.filter(t => t.titolo.toLowerCase().includes(q))
      .sort((a, b) => a.titolo.localeCompare(b.titolo, 'it'));
    if (!trovati.length) {
      return [statoVuoto('🔎', `«${stato.cerca}» non è nella tua lista.`, 'Aggiungilo con il tasto arancione qui sopra.',
        el('button', { class: 'sec', 'data-u': 'cerca-svuota', onclick: () => { stato.cerca = ''; ridisegna(); } }, 'Cancella la ricerca'))];
    }
    return [el('p', { class: 'cg' }, trovati.length === 1 ? '1 titolo trovato' : `${trovati.length} titoli trovati`),
      ...trovati.map(t => cartella(t, { dove: true }))];
  }
  const inCorso = dati.titoli.filter(guardando).sort((a, b) => ultimaAttivita(b).localeCompare(ultimaAttivita(a)));
  const parti = [el('div', { class: 'due-tasti' },
    el('button', { class: 'sec', 'data-u': 'home-stasera', onclick: apriStasera }, '🎲 Cosa guardo stasera?'),
    el('button', { class: 'sec', 'data-u': 'home-saga', onclick: apriSagaDlg }, '🎞️ Aggiungi una saga')),
    el('h2', { class: 'cg' }, 'Cosa guardo ora')];
  if (inCorso.length) parti.push(...inCorso.map((t, i) => cartella(t, { primo: i === 0 })));
  else {
    const nDaVedere = dati.titoli.filter(daVedere).length;
    parti.push(statoVuoto('🎬', 'Non stai guardando niente.',
      nDaVedere ? 'Scegli un titolo da vedere e tocca «▶ Inizia a guardare».' : 'Aggiungi un titolo e poi tocca «▶ Inizia a guardare».',
      el('button', { class: 'sec', 'data-u': 'home-scegli', onclick: () => vai('davedere') }, 'Scegli cosa guardare')));
  }
  const n = f => dati.titoli.filter(f).length;
  const nConsigli = consigliVisibili().length;
  const tessera = (id, nome, conta, vuota) => el('button', { class: 'tessera', 'data-u': 'tessera-' + id, onclick: () => vai(id) },
    icona(IC[id]), el('span', { class: 'tessera-nome' }, nome),
    el('span', { class: 'tessera-conta' + (conta ? ' num' : ' muto') }, conta ? String(conta) : vuota));
  const nSaghe = nomiSaghe().length;
  parti.push(el('div', { class: 'tessere' },
    tessera('davedere', 'Da vedere', n(daVedere), 'ancora vuota'),
    tessera('visti', 'Visti', n(t => !!t.visto), 'ancora nessuno'),
    tessera('perte', 'Per te', nConsigli, 'consigli in arrivo'),
    nSaghe ? el('button', { class: 'tessera', 'data-u': 'tessera-saghe', onclick: () => vai('saghe') },
      icona(IC.saghe), el('span', { class: 'tessera-nome' }, 'Saghe'), el('span', { class: 'tessera-conta num' }, String(nSaghe))) : null));
  return parti;
}

/* ---------- Da vedere e Visti ---------- */

function filtri(elenco) {
  // Chip dei generi (solo quelli presenti nella lista mostrata) e "Sulle mie piattaforme".
  const generi = [...new Set(elenco.flatMap(t => t.generi || []))].sort((a, b) => a.localeCompare(b, 'it'));
  if (stato.genere && !generi.includes(stato.genere)) stato.genere = null;
  const mie = miePiattaforme();
  if (!mie.length) stato.soloMie = false;
  const chip = (testo, on, u, click) => el('button', { class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), 'data-u': u, onclick: click }, testo);
  const chips = [
    mie.length ? chip('✓ Sulle mie piattaforme', stato.soloMie, 'filtro-mie', () => { stato.soloMie = !stato.soloMie; ridisegna(); }) : null,
    ...(generi.length > 1 ? generi.map(g => chip(g, stato.genere === g, 'filtro-genere', () => { stato.genere = stato.genere === g ? null : g; ridisegna(); })) : [])
  ].filter(Boolean);
  return chips.length ? el('div', { class: 'chips', 'aria-label': 'Filtri' }, chips) : null;
}

function elencoRaggruppato(elenco, opz) {
  const gruppi = new Map();
  for (const t of elenco) {
    const s = t.sezione || SENZA_SEZIONE;
    if (!gruppi.has(s)) gruppi.set(s, []);
    gruppi.get(s).push(t);
  }
  const nomi = [...gruppi.keys()].sort((a, b) =>
    a === SENZA_SEZIONE ? 1 : b === SENZA_SEZIONE ? -1 : a.localeCompare(b, 'it'));
  return nomi.map(nome => el('section', { class: 'gruppo' },
    nomi.length > 1 || nome !== SENZA_SEZIONE ? el('h2', { class: 'cg' }, nome) : null,
    opz.galleria
      ? el('div', { class: 'griglia' }, gruppi.get(nome).sort((a, b) => a.titolo.localeCompare(b.titolo, 'it')).map(t => tessCopertina(t, opz.da)))
      : gruppi.get(nome).sort((a, b) => a.titolo.localeCompare(b.titolo, 'it')).map(t => cartella(t, opz))));
}

function filtra(elenco) {
  return elenco.filter(t => (!stato.genere || (t.generi || []).includes(stato.genere)) && (!stato.soloMie || suMie(t).length));
}

function vistaDaVedere() {
  const base = dati.titoli.filter(t => stato.tutti || daVedere(t));
  if (!dati.titoli.some(daVedere) && !stato.tutti) {
    return [statoVuoto('📋', dati.titoli.length ? 'Hai già iniziato o visto tutto.' : 'La lista è vuota.',
      'Aggiungi un film o una serie che vuoi vedere.',
      el('button', { class: 'pri', 'data-u': 'vuoto-aggiungi', onclick: () => apriModulo(null) }, '+ Aggiungi titolo')),
      dati.titoli.length ? el('button', { class: 'sec block', 'data-u': 'filtro-tutti', onclick: () => { stato.tutti = true; ridisegna(); } }, 'Mostra tutti i titoli') : null];
  }
  const elenco = filtra(base);
  const scelta = el('div', { class: 'segmenti', role: 'group', 'aria-label': 'Quali titoli' },
    el('button', { class: 'chip' + (!stato.tutti ? ' on' : ''), 'aria-pressed': String(!stato.tutti), 'data-u': 'filtro-davedere', onclick: () => { stato.tutti = false; ridisegna(); } }, 'Da vedere'),
    el('button', { class: 'chip' + (stato.tutti ? ' on' : ''), 'aria-pressed': String(stato.tutti), 'data-u': 'filtro-tutti', onclick: () => { stato.tutti = true; ridisegna(); } }, 'Tutti i titoli'));
  return [scelta, modoVista(), filtri(base),
    elenco.length ? elencoRaggruppato(elenco, { dove: stato.tutti, galleria: !inElenco(), da: 'davedere' })
      : statoVuoto('🔎', 'Nessun titolo con questi filtri.', 'Togli i filtri per vedere tutta la lista.',
        el('button', { class: 'sec', 'data-u': 'filtri-togli', onclick: () => { stato.genere = null; stato.soloMie = false; ridisegna(); } }, 'Togli i filtri')),
    el('div', { class: 'spazio-fab' })];
}

function vistaVisti() {
  const base = dati.titoli.filter(t => !!t.visto);
  if (!base.length) {
    return [statoVuoto('✓', 'Non hai ancora segnato niente come visto.',
      'Quando finisci un titolo, tocca il cerchio accanto al nome.',
      el('button', { class: 'sec', 'data-u': 'vuoto-davedere', onclick: () => vai('davedere') }, 'Apri Da vedere'))];
  }
  const elenco = filtra(base);
  return [modoVista(), filtri(base), elenco.length ? elencoRaggruppato(elenco, { galleria: !inElenco(), da: 'visti' })
    : statoVuoto('🔎', 'Nessun titolo con questi filtri.', 'Togli i filtri per vedere tutti i visti.',
      el('button', { class: 'sec', 'data-u': 'filtri-togli', onclick: () => { stato.genere = null; stato.soloMie = false; ridisegna(); } }, 'Togli i filtri'))];
}

/* ---------- Galleria: copertine grandi ---------- */

const inElenco = () => localStorage.getItem(CHIAVE_ELENCO) === '1';
function modoVista() {
  const scegli = (elenco) => () => { if (elenco) localStorage.setItem(CHIAVE_ELENCO, '1'); else localStorage.removeItem(CHIAVE_ELENCO); ridisegna(); };
  const chip = (testo, on, u, click) => el('button', { class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), 'data-u': u, onclick: click }, testo);
  return el('div', { class: 'segmenti', role: 'group', 'aria-label': 'Come mostrare i titoli' },
    chip('▦ Copertine', !inElenco(), 'galleria-copertine', scegli(false)),
    chip('☰ Elenco', inElenco(), 'galleria-elenco', scegli(true)));
}

// Una copertina nella griglia: un tocco apre la scheda grande.
function tessCopertina(t, da) {
  const { tot, visti } = conteggioEpisodi(t);
  return el('button', { class: 'tess' + (t.visto ? ' visto' : '') + (guardando(t) ? ' in-corso' : ''), 'data-u': 'tess-apri',
    'aria-label': t.titolo + (t.visto ? ' (visto)' : ''), onclick: () => apriScheda(t, da) },
    el('span', { class: 'tess-img' },
      copertina(t),
      t.visto ? el('i', { class: 'tess-visto', 'aria-hidden': 'true' }, '✓') : null,
      t.tipo === 'serie' && tot ? el('i', { class: 'tess-prog', style: `width:${Math.round(visti / tot * 100)}%` }) : null),
    el('span', { class: 'tess-nome' }, t.titolo));
}

function apriScheda(t, da) {
  stato.schedaId = t.id;
  SOTTO.scheda[1] = madre(da); SOTTO.scheda[2] = da;
  vai('scheda');
}

// Copertina grande: per le serie di TVmaze si prova la versione ad alta risoluzione (se manca resta quella piccola).
function copertinaGrande(t) {
  if (!t.copertina) return el('div', { class: 'copertina-grande segnaposto', 'aria-hidden': 'true' }, t.titolo.slice(0, 2).toUpperCase());
  const img = el('img', { class: 'copertina-grande', src: t.copertina.replace('/medium_portrait/', '/original_untouched/'), alt: '', referrerPolicy: 'no-referrer' });
  img.onerror = () => { img.onerror = null; img.src = t.copertina; };
  return img;
}

function vistaScheda() {
  const t = dati.titoli.find(x => x.id === stato.schedaId);
  if (!t) {
    return [statoVuoto('🎬', 'Questo titolo non c\'è più.', 'Torna all\'elenco.',
      el('button', { class: 'sec', 'data-u': 'scheda-torna', onclick: indietro }, 'Indietro'))];
  }
  return [el('div', { class: 'scheda-testa' }, copertinaGrande(t)),
    t.descrizione ? el('p', { class: 'descrizione scheda-descr' }, t.descrizione) : null,
    t.saga ? el('button', { class: 'chip', 'data-u': 'scheda-saga', onclick: () => apriSaga(t.saga) }, `🎞️ Saga: ${t.saga}`) : null,
    cartella(t, { scheda: true })];
}

/* ---------- Saghe ---------- */

const nomiSaghe = () => [...new Set(dati.titoli.map(t => t.saga).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
const filmDellaSagaInLista = nome => dati.titoli.filter(t => t.saga === nome)
  .sort((a, b) => (a.sagaN || 9999) - (b.sagaN || 9999) || (a.anno || 9999) - (b.anno || 9999) || a.titolo.localeCompare(b.titolo, 'it'));
const avanzamento = film => `${film.filter(t => t.visto).length} su ${film.length} visti`;

function apriSaga(nome) { stato.saga = nome; vai('saga'); }

function vistaSaghe() {
  const nomi = nomiSaghe();
  if (!nomi.length) {
    return [statoVuoto('🎞️', 'Non hai ancora nessuna saga.', 'Cerca una saga e aggiungi tutti i suoi film in un colpo solo.',
      el('button', { class: 'pri', 'data-u': 'saghe-aggiungi', onclick: apriSagaDlg }, '+ Aggiungi una saga'))];
  }
  return [el('button', { class: 'sec block', 'data-u': 'saghe-aggiungi', onclick: apriSagaDlg }, '+ Aggiungi una saga'),
    ...nomi.map(nome => {
      const film = filmDellaSagaInLista(nome);
      const primo = film.find(t => t.copertina) || film[0];
      return el('button', { class: 'card saga-riga', 'data-u': 'saga-apri', onclick: () => apriSaga(nome) },
        copertina(primo),
        el('span', { class: 'corpo' }, el('strong', {}, nome), el('span', { class: 'muto' }, ` · ${film.length} film`),
          el('span', { class: 'muto saga-av' }, avanzamento(film)),
          el('span', { class: 'prog' }, el('i', { style: `width:${Math.round(film.filter(t => t.visto).length / film.length * 100)}%` }))));
    })];
}

function vistaSaga() {
  const film = filmDellaSagaInLista(stato.saga);
  if (!film.length) {
    return [statoVuoto('🎞️', 'Questa saga è vuota.', 'Aggiungi un film dal modulo, nel campo «Saga».',
      el('button', { class: 'sec', 'data-u': 'saga-torna', onclick: indietro }, 'Indietro'))];
  }
  return [el('p', { class: 'cg' }, avanzamento(film)),
    el('div', { class: 'prog saga-barra' }, el('i', { style: `width:${Math.round(film.filter(t => t.visto).length / film.length * 100)}%` })),
    ...film.map(t => cartella(t, { dove: false })),
    el('button', { class: 'sec block', 'data-u': 'saga-film-nuovo', onclick: () => apriModulo(null, '', stato.saga) }, '+ Aggiungi un film a mano'),
    el('p', { class: 'muto' }, 'Per togliere un film dalla saga: ⋯ › Modifica › svuota il campo «Saga».')];
}

// Finestra «Aggiungi una saga»: cerca, mostra i film in ordine di uscita, conferma.
const dlgSaga = document.getElementById('saga-dlg');
const sagaCorpo = document.getElementById('saga-corpo');
let sagaN = 0;

function apriSagaDlg() {
  Uso.inizia('aggiungi-saga');
  sagaPassoCerca('');
  dlgSaga.showModal();
}
const chiudiSagaDlg = () => { Uso.abbandono('aggiungi-saga'); dlgSaga.close(); };

function sagaPassoCerca(testo, messaggio) {
  const input = el('input', { type: 'search', maxlength: 80, autocomplete: 'off', value: testo, placeholder: 'es. Harry Potter', 'aria-label': 'Nome della saga' });
  const risultati = el('div', { class: 'candidati' }, messaggio ? el('p', { class: 'muto' }, messaggio) : null);
  const cerca = async () => {
    const q = input.value.trim();
    if (!q) return;
    const mio = ++sagaN;
    risultati.replaceChildren(el('p', { class: 'muto' }, 'Cerco…'));
    try {
      const r = await Fonti.cercaSaghe(q);
      if (mio !== sagaN) return;
      if (!r.length) return risultati.replaceChildren(el('p', { class: 'muto' }, `Nessuna saga trovata per «${q}». Prova con il nome più corto, oppure aggiungi i film uno alla volta e scrivi il nome nel campo «Saga».`));
      risultati.replaceChildren(...r.map(x => el('button', { class: 'candidato', 'data-u': 'saga-scegli', onclick: () => sagaPassoFilm(x, q) },
        el('span', { class: 'candidato-testo' }, el('strong', {}, x.nome), el('small', { class: 'muto' }, `${x.n} film`)))));
    } catch (e) {
      Uso.errore('saga');
      if (mio === sagaN) risultati.replaceChildren(el('p', { class: 'muto' }, 'Non riesco a cercare adesso (serve la rete). Riprova tra poco.'));
    }
  };
  const form = el('form', { class: 'riga-cerca', onsubmit: e => { e.preventDefault(); cerca(); } }, input,
    el('button', { type: 'submit', class: 'pri', 'data-u': 'saga-cerca' }, 'Cerca'));
  sagaCorpo.replaceChildren(el('h2', {}, 'Aggiungi una saga'), form, risultati,
    el('div', { class: 'modulo-azioni' }, el('span', { class: 'spazio' }),
      el('button', { type: 'button', 'data-u': 'saga-chiudi', onclick: chiudiSagaDlg }, 'Chiudi')));
  if (testo) cerca(); else setTimeout(() => input.focus(), 50);
}

async function sagaPassoFilm(saga, testoCercato) {
  sagaCorpo.replaceChildren(el('h2', {}, saga.nome), el('p', { class: 'muto' }, 'Cerco i film…'));
  let film;
  try { film = await Fonti.filmDellaSaga(saga.id); }
  catch (e) { Uso.errore('saga'); return sagaPassoCerca(testoCercato, 'Non riesco a leggere i film adesso. Riprova tra poco.'); }
  if (!film.length) return sagaPassoCerca(testoCercato, 'Questa saga non ha film nell\'elenco.');
  const gia = new Set(dati.titoli.map(t => normalizzaTitolo(t.titolo)));
  const righe = film.map((f, i) => {
    const presente = gia.has(normalizzaTitolo(f.nome));
    const cb = el('input', { type: 'checkbox', checked: !presente, disabled: presente });
    return { f, i, cb, presente, riga: el('label', { class: 'saga-film' }, cb,
      el('span', {}, f.nome, f.anno ? el('small', { class: 'muto' }, ` (${f.anno})`) : null, presente ? el('small', { class: 'muto' }, ' · già in lista') : null)) };
  });
  const tasto = el('button', { type: 'button', class: 'pri', 'data-u': 'saga-conferma' });
  const aggiorna = () => {
    const n = righe.filter(r => r.cb.checked).length;
    tasto.disabled = !n;
    tasto.textContent = n ? `Aggiungi ${n} ${n === 1 ? 'film' : 'film'}` : 'Nessun film scelto';
  };
  righe.forEach(r => r.cb.addEventListener('change', aggiorna));
  tasto.addEventListener('click', () => {
    const scelti = righe.filter(r => r.cb.checked);
    if (!scelti.length) return;
    conAnnulla(`Aggiunti ${scelti.length} film: ${saga.nome}`, () => {
      for (const r of scelti) {
        dati.titoli.push({ id: nuovoId(), aggiunto: adesso(), visto: null, guardando: false, stagioni: [], piattaforme: [],
          titolo: r.f.nome, tipo: 'film', anno: r.f.anno || undefined, sezione: '', generi: [], note: '', saga: saga.nome, sagaN: r.i + 1 });
      }
      salvaDati();
    });
    Uso.ok('aggiungi-saga');
    dlgSaga.close();
    apriSaga(saga.nome);
    arricchisciTutti(); // copertine e descrizioni dei nuovi film
  });
  aggiorna();
  sagaCorpo.replaceChildren(el('h2', {}, saga.nome), el('p', { class: 'muto' }, 'In ordine di uscita. Togli la spunta ai film che non vuoi.'),
    el('div', { class: 'candidati' }, righe.map(r => r.riga)),
    el('div', { class: 'modulo-azioni' },
      el('button', { type: 'button', 'data-u': 'saga-indietro', onclick: () => sagaPassoCerca(testoCercato) }, 'Indietro'),
      el('span', { class: 'spazio' }), tasto));
}
dlgSaga.addEventListener('cancel', () => Uso.abbandono('aggiungi-saga'));

/* ---------- Cosa guardo stasera? ---------- */

const MODI_SERA = [['puntata', 'Una puntata'], ['film', 'Un film'], ['capita', 'Come capita']];

// Tre proposte da «Da vedere» (e dalle serie che stai già guardando): prima i titoli sulle tue piattaforme.
function scegliStasera() {
  const modo = stato.sera.modo;
  const pool = dati.titoli.filter(t => !t.visto && (modo === 'capita' || (modo === 'film' ? t.tipo !== 'serie' : t.tipo === 'serie')));
  const peso = t => (guardando(t) && t.tipo === 'serie' ? 0 : suMie(t).length ? 1 : 2) + Math.random() * 0.9;
  stato.sera.ids = pool.map(t => [peso(t), t.id]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(x => x[1]);
}
function apriStasera() { scegliStasera(); vai('stasera'); }

function guardaQuesto(t) {
  if (!guardando(t)) {
    conAnnulla('Buona visione! Ora è in «Cosa guardo ora»', () => {
      t.guardando = true;
      if (!t.iniziato) t.iniziato = adesso();
      salvaDati();
    });
  }
  Uso.ok('guarda-stasera');
  vai('home');
}

function vistaStasera() {
  const modi = el('div', { class: 'segmenti', role: 'group', 'aria-label': 'Cosa hai voglia di vedere' },
    MODI_SERA.map(([id, nome]) => el('button', { class: 'chip' + (stato.sera.modo === id ? ' on' : ''), 'aria-pressed': String(stato.sera.modo === id),
      'data-u': 'stasera-' + id, onclick: () => { stato.sera.modo = id; scegliStasera(); ridisegna(); } }, nome)));
  const proposte = stato.sera.ids.map(id => dati.titoli.find(t => t.id === id)).filter(t => t && !t.visto);
  if (!proposte.length) {
    return [modi, statoVuoto('🎲', 'Non ho niente da proporti.',
      stato.sera.modo === 'puntata' ? 'Non hai serie da vedere: prova «Come capita».' : dati.titoli.some(daVedere) ? 'Prova con un\'altra scelta qui sopra.' : 'Aggiungi qualche titolo e torna qui.',
      el('button', { class: 'sec', 'data-u': 'stasera-aggiungi', onclick: () => { vai('home'); apriModulo(null); } }, '+ Aggiungi titolo'))];
  }
  return [modi,
    ...proposte.map((t, i) => el('article', { class: 'card titolo stasera' + (suMie(t).length ? ' su-mie' : '') },
      el('button', { class: 'copertina-btn', 'aria-label': 'Apri la scheda di ' + t.titolo, 'data-u': 'stasera-scheda', onclick: () => apriScheda(t, 'stasera') }, copertina(t)),
      el('div', { class: 'corpo' },
        el('h3', {}, t.titolo, t.anno ? el('small', {}, ` (${t.anno})`) : null),
        el('div', { class: 'meta' }, el('span', { class: 'pill' }, t.tipo === 'serie' ? 'Serie' : 'Film'),
          guardando(t) ? el('span', { class: 'pill dove-sta' }, 'Lo stai guardando') : null,
          (t.generi || []).slice(0, 2).map(g => el('span', { class: 'pill genere' }, g))),
        rigaSuMie(t),
        el('div', { class: 'azioni' },
          el('button', { class: (i === 0 ? 'pri ' : 'sec ') + 'stasera-ok', 'data-u': 'stasera-guardo', onclick: () => guardaQuesto(t) }, guardando(t) ? '▶ Continua' : '▶ Guardo questo'))))),
    el('button', { class: 'sec block', 'data-u': 'stasera-altre', onclick: () => { scegliStasera(); ridisegna(); } }, '🎲 Altre idee')];
}

/* ---------- Scheda di un titolo ---------- */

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
// Un titolo con dati strani non deve far sparire tutta la schermata: si mostra solo il suo nome.
function cartella(t, opz = {}) {
  try { return cartellaTitolo(t, opz); }
  catch (e) {
    segnalaErrore('titolo', e);
    return el('article', { class: 'card titolo' }, el('div', { class: 'corpo' },
      el('h3', {}, String((t && t.titolo) || 'Titolo')),
      el('p', { class: 'muto' }, 'Non riesco a mostrare i dettagli di questo titolo.')));
  }
}

function cartellaTitolo(t, opz = {}) {
  const { tot, visti } = conteggioEpisodi(t);
  const aperto = stato.aperti.has(t.id);
  const altro = stato.aperti.has('m:' + t.id);
  const serie = t.tipo === 'serie';
  const prossimo = serie && guardando(t) ? prossimoEpisodio(t) : null;
  return el('article', { class: 'card titolo' + (t.visto ? ' visto' : '') + (guardando(t) ? ' in-corso' : '') + (suMie(t).length ? ' su-mie' : '') + (opz.primo ? ' primo' : '') },
    opz.scheda ? null : copertina(t),
    el('div', { class: 'corpo' },
      el('div', { class: 'testa' },
        el('h3', {}, t.titolo, t.anno ? el('small', {}, ` (${t.anno})`) : null),
        el('button', { class: 'btn-altro', 'aria-label': 'Altre azioni', 'aria-expanded': String(altro), 'data-u': 'titolo-altro', onclick: () => alterna('m:' + t.id) }, '⋯'),
        el('button', {
          class: 'chk' + (t.visto ? ' on' : ''), 'aria-pressed': String(!!t.visto),
          'aria-label': t.visto ? 'Visto: togli' : 'Segna come visto', title: 'Visto', 'data-u': 'titolo-visto',
          onclick: () => impostaVisto(t, !t.visto)
        }, t.visto ? '✓' : '')),
      el('div', { class: 'meta' },
        opz.dove ? el('span', { class: 'pill dove-sta' }, t.visto ? 'Visto' : t.guardando ? 'Lo sto guardando' : 'Da vedere') : null,
        el('span', { class: 'pill' }, serie ? 'Serie' : 'Film'),
        (t.generi || []).slice(0, 3).map(g => el('span', { class: 'pill genere' }, g))),
      serie ? rigaStagioni(t, tot, visti) : null,
      piattaforme(t),
      piattaformeItalia(t, false),
      rigaSuMie(t),
      serie && tot ? el('div', { class: 'prog', title: `${visti}/${tot} episodi` },
        el('i', { style: `width:${Math.round(visti / tot * 100)}%` })) : null,
      el('div', { class: 'azioni' },
        prossimo ? el('button', { class: 'ok prossimo', 'data-u': 'titolo-prossimo', 'aria-label': `Segna visto stagione ${prossimo.stagione} episodio ${prossimo.ei + 1}`,
          onclick: () => toggleEpisodio(t, prossimo.si, prossimo.ei) }, `✓ S${prossimo.stagione} E${prossimo.ei + 1}`) : null,
        t.visto || t.guardando ? null : el('button', { class: 'btn-guardando', 'data-u': 'titolo-inizia', onclick: () => toggleGuardando(t) }, '▶ Inizia a guardare'),
        el('a', { class: 'btn btn-dove', href: urlGiustWatch(t), target: '_blank', rel: 'noopener noreferrer', 'data-u': 'titolo-dove',
          title: 'Apre JustWatch Italia con il titolo già cercato' }, 'Cerca dove vederlo'),
        serie && tot ? el('button', { class: 'btn-episodi', 'aria-expanded': String(aperto), 'data-u': 'titolo-episodi', onclick: () => alterna(t.id) },
          `${aperto ? 'Chiudi' : 'Apri'} episodi ${visti}/${tot}`) : null,
        serie && !tot && fontiAttive() && !inLavorazione.has(t.id)
          ? el('button', { 'data-u': 'titolo-cerca-episodi', onclick: () => { t.fonteCercata = null; arricchisci(t); ridisegna(); } }, 'Cerca episodi') : null),
      el('div', { class: 'altro', hidden: !altro },
        t.descrizione && !opz.scheda ? el('p', { class: 'descrizione' }, t.descrizione) : null,
        altro ? piattaformeItalia(t, true) : null,
        el('div', { class: 'azioni' },
          el('button', { 'data-u': 'titolo-modifica', onclick: () => apriModulo(t) }, '✎ Modifica'),
          guardando(t) ? el('button', { 'data-u': 'titolo-smetti', onclick: () => toggleGuardando(t) }, 'Non la guardo più') : null,
          serie ? bottoneAvvisi(t) : null,
          el('a', { class: 'btn', href: urlGoogle(t), target: '_blank', rel: 'noopener noreferrer', 'data-u': 'titolo-google' }, 'Cerca su Google')),
        rigaFonte(t)),
      t.note ? el('p', { class: 'note' }, t.note) : null,
      aperto ? episodi(t) : null));
}

// "10 stagioni · 236 episodi · visti 12" (o cosa sta succedendo se i dati non ci sono ancora).
function rigaStagioni(t, tot, visti) {
  const n = (t.stagioni || []).filter(s => s.episodi.length).length;
  if (!tot) {
    const testo = inLavorazione.has(t.id) ? 'Cerco stagioni ed episodi…'
      : 'Episodi non ancora trovati: riprovo da solo.';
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
      ? el('a', { class: 'btn', href: t.link, target: '_blank', rel: 'noopener noreferrer' }, 'Dati: ' + t.fonte.nome)
      : el('span', {}, 'Dati: ' + t.fonte.nome);
    return el('div', { class: 'fonte' }, nome,
      el('button', { 'data-u': 'titolo-cambia', onclick: () => apriScelta(t) }, 'Non è questo? Cambia'));
  }
  if (t.fonteCercata) {
    return el('div', { class: 'fonte' }, el('span', {}, 'Nessun dettaglio trovato'),
      el('button', { 'data-u': 'titolo-cambia', onclick: () => apriScelta(t) }, 'Cerca i dettagli'));
  }
  return null;
}

function piattaforme(t) {
  if (vuoto(t.piattaforme)) return null;
  return el('p', { class: 'piattaforme' }, t.piattaforme.map(p =>
    el('span', { class: 'piattaforma' + (p.costoExtra ? ' extra' : '') }, p.nome, p.costoExtra ? ` · ${p.costoExtra}` : '')));
}

function bottoneAvvisi(t) {
  const sempre = guardando(t);
  const attivo = sempre || !!t.segui;
  return el('button', {
    class: 'btn-avvisi' + (attivo ? ' attivo' : ''),
    'aria-pressed': String(attivo),
    disabled: sempre,
    'data-u': 'titolo-avvisi',
    title: sempre ? 'Attivi perché la stai guardando' : 'Avvisami quando esce una puntata o stagione nuova',
    onclick: () => toggleSegui(t)
  }, sempre ? '🔔 Avvisi attivi' : attivo ? '🔕 Togli gli avvisi' : '🔔 Avvisami delle puntate');
}

// Dove guardarlo in Italia: indicazione preparata dal Lenovo con Gemini (senza ricerca web: "da verificare").
const TIPI_OFFERTA = [
  ['abbonamento', 'Incluso in'], ['gratis', 'Gratis su'], ['pubblicita', 'Gratis con pubblicità su'],
  ['noleggio', 'Noleggio (costo extra) su'], ['acquisto', 'Acquisto (costo extra) su']
];

// Il Lenovo a volte scriveva un nome solo come testo ("Disney+") o un elenco vuoto come {}:
// qui diventa sempre un elenco di nomi (era la causa delle schermate vuote della 1.9.0).
function listaOfferte(v) {
  if (typeof v === 'string') return v.trim() ? [v.trim()] : [];
  return Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : [];
}

// dentro=false: sulla scheda solo se c'è un'indicazione; dentro=true: sotto "⋯" anche "non sicuro".
function piattaformeItalia(t, dentro) {
  const tutte = lenovo.piattaforme && lenovo.piattaforme.titoli;
  const p = tutte && tutte[t.id];
  const nonSicuro = () => dentro ? el('p', { class: 'italia muto' }, 'In Italia: non sicuro. Usa «Cerca dove vederlo».') : null;
  // Mai inventare o andare a memoria: senza un'indicazione si scrive "non sicuro".
  if (!p || (p.certezza !== 'sicuro' && p.certezza !== 'da-verificare')) return nonSicuro();
  const righe = TIPI_OFFERTA.filter(([k]) => listaOfferte(p[k]).length).map(([k, nome]) => `${nome} ${listaOfferte(p[k]).join(', ')}`);
  if (dentro) return null; // l'indicazione c'è già sulla scheda
  // Gemini senza ricerca ricorda a memoria: mai mostrato come certo, sempre "da verificare".
  if (p.certezza === 'da-verificare') {
    if (!righe.length) return null;
    return el('p', { class: 'italia da-verificare' }, el('strong', {}, 'In Italia, da verificare: '), righe.join(' · '),
      el('small', { class: 'muto' }, ' (Gemini, può sbagliare)'));
  }
  if (!righe.length) return el('p', { class: 'italia muto' }, 'In Italia: non risulta su nessuna piattaforma');
  return el('p', { class: 'italia' }, el('strong', {}, 'In Italia: '), righe.join(' · '));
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
          ? el('button', { class: 'btn-stagione', 'data-u': 'stagione-segna', onclick: () => segnaStagione(t, si) }, '✓ Segna tutta')
          : el('button', { class: 'btn-stagione fatta', 'data-u': 'stagione-togli', onclick: () => togliStagione(t, si) }, 'Togli le spunte')),
      el('div', { class: 'griglia' }, s.episodi.map((v, ei) =>
        el('button', { class: 'ep' + (v ? ' fatto' : ''), 'aria-pressed': String(!!v), 'data-u': 'episodio',
          'aria-label': `Episodio ${ei + 1}${v ? ', visto' : ''}`, onclick: () => toggleEpisodio(t, si, ei) },
          v ? `✓ ${ei + 1}` : String(ei + 1)))));
  }));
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
    for (const k of ['abbonamento', 'gratis', 'pubblicita']) listaOfferte(g[k]).forEach(n => aggiungi(n, g.certezza === 'sicuro' ? 'fonte' : 'gemini'));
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

function vistaPiattaforme() {
  const scelte = new Set(miePiattaforme());
  return [el('p', { class: 'sub' }, 'Tocca quelle che hai: i titoli che ci sono si colorano di verde.'),
    ...PIATTAFORME_SCELTA.map(p => el('button', {
      class: 'riga riga-mia' + (scelte.has(p.id) ? ' on' : ''), 'aria-pressed': String(scelte.has(p.id)), 'data-u': 'piattaforma',
      onclick: () => {
        const prima = JSON.stringify([...scelte]);
        scelte.has(p.id) ? scelte.delete(p.id) : scelte.add(p.id);
        localStorage.setItem(CHIAVE_MIE, JSON.stringify([...scelte]));
        ridisegna();
        toast(scelte.has(p.id) ? `${p.nome} aggiunta` : `${p.nome} tolta`, () => { localStorage.setItem(CHIAVE_MIE, prima); ridisegna(); });
      }
    }, el('span', {}, p.nome), el('span', { class: 'spunta', 'aria-hidden': 'true' }, scelte.has(p.id) ? '✓' : '')))];
}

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
  conAnnulla(`Aggiunto «${c.titolo}» in Da vedere`, () => { dati.titoli.push(t); salvaERidisegna(); });
  arricchisci(t);
}

function nascondiConsiglio(c) {
  conAnnulla('Consiglio scartato', () => { dati.nascosti = [...(dati.nascosti || []), c.titolo].slice(-300); salvaERidisegna(); });
}

function vistaPerTe() {
  const lista = consigliVisibili();
  const c = lenovo.consigli;
  if (!lista.length) {
    if (!window.Sync || copiaFerma()) {
      return [statoVuoto('⭐', 'I consigli sono fermi: la copia della lista non arriva al computer di casa.',
        'Guarda cosa fare: è una cosa sola.',
        el('button', { class: 'pri', 'data-u': 'perte-risolvi', onclick: () => vai('archivio') }, 'Vedi cosa fare'))];
    }
    const giaTutti = c && c.titoli && c.titoli.length;
    return [statoVuoto('⭐', giaTutti ? 'Hai già aggiunto o scartato tutti i consigli.' : 'Ancora nessun consiglio.',
      giaTutti ? 'Domani ne arrivano di nuovi. Intanto scegli dalla tua lista.' : 'Arrivano entro un giorno. Più titoli segni come visti, più sono precisi.',
      el('button', { class: 'sec', 'data-u': 'perte-davedere', onclick: () => vai('davedere') }, 'Apri Da vedere'))];
  }
  return [el('p', { class: 'sub' }, c && c.aggiornato
    ? `Scelti da ${c.fonte || 'Gemini'} in base ai tuoi visti · ${new Date(c.aggiornato).toLocaleDateString('it-IT')}`
    : 'Scelti in base ai titoli che hai visto.'),
  ...lista.map(x => el('article', { class: 'card titolo consiglio' },
    el('div', { class: 'corpo' },
      el('h3', {}, x.titolo, x.anno ? el('small', {}, ` (${x.anno})`) : null),
      el('div', { class: 'meta' }, el('span', { class: 'pill' }, x.tipo === 'serie' ? 'Serie' : 'Film'),
        x.titoloOriginale && normalizzaTitolo(x.titoloOriginale) !== normalizzaTitolo(x.titolo)
          ? el('span', { class: 'muto' }, x.titoloOriginale) : null),
      x.motivo ? el('p', { class: 'motivo' }, x.motivo) : null,
      el('div', { class: 'azioni' },
        el('button', { class: 'ok', 'data-u': 'perte-aggiungi', onclick: () => aggiungiConsiglio(x) }, '+ Metti in Da vedere'),
        el('button', { 'data-u': 'perte-scarta', onclick: () => nascondiConsiglio(x) }, 'Non mi interessa')))))];
}

/* ---------- Altro e le sue pagine ---------- */

function riga(id, nome, destra, punto) {
  return el('button', { class: 'riga', 'data-u': 'altro-' + id, onclick: () => id === 'come' ? apriTutorial() : vai(id) },
    el('span', {}, nome, punto ? el('i', { class: 'punto in-riga', 'aria-label': 'da guardare' }) : null),
    el('span', { class: 'destra' }, destra || '›'));
}

function vistaAltro() {
  const ferma = copiaFerma();
  const nMie = miePiattaforme().length;
  return [
    riga('come', 'Come funziona'),
    riga('novita', 'Novità', null, haNovita()),
    riga('piattaforme', 'Le mie piattaforme', nMie ? `${nMie} scelte ›` : 'nessuna ›'),
    riga('archivio', 'Copia automatica', ferma ? 'ferma ›' : null, ferma),
    riga('copia', 'Salva una copia'),
    riga('fonti', 'Da dove vengono i dati'),
    el('p', { class: 'versione' }, `Watchlist versione ${VERSIONE_APP}`)
  ];
}

function vistaCopia() {
  return [el('p', { class: 'sub' }, 'Salva tutta la lista in un file sul telefono.'),
    el('button', { class: 'pri', 'data-u': 'copia-salva', onclick: salvaCopia }, 'Salva una copia'),
    el('h2', { class: 'cg' }, 'Hai già una copia?'),
    el('p', { class: 'muto' }, 'Aggiunge solo i titoli che mancano. Quelli che hai restano come sono.'),
    el('label', { class: 'btn block', 'data-u': 'copia-ripristina' }, 'Riprendi i titoli da una copia',
      el('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: ripristinaCopia }))];
}

function vistaFonti() {
  const voci = [];
  if (fontiAttive()) {
    voci.push(el('p', {}, 'Copertine, episodi e descrizioni arrivano da queste fonti gratuite (licenza CC BY-SA):'));
    for (const c of Fonti.crediti) {
      voci.push(el('a', { class: 'riga', href: c.link, target: '_blank', rel: 'noopener noreferrer', 'data-u': 'fonti-link' },
        el('span', {}, c.nome), el('span', { class: 'destra' }, c.cosa)));
    }
  }
  voci.push(el('p', {}, 'Piattaforme in Italia e consigli «Per te»: Gemini.'),
    el('p', {}, 'Le piattaforme di Gemini sono da verificare.'),
    el('p', { class: 'muto' }, 'Per saperlo davvero tocca «Cerca dove vederlo».'));
  return voci;
}

/* ---------- Copia automatica nell'archivio privato (sync.js) ---------- */

const statoSync = { codice: null, quando: null, inCorso: false, ancora: false };
let timerSync = null;
const codiceSync = () => statoSync.codice || (window.Sync && !Sync.haChiave() ? 'nochiave' : null);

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
    else Uso.errore('copia-' + r.stato);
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
    Uso.errore('rete');
    console.warn('Copia nell\'archivio non riuscita (riproverò)', e);
  } finally {
    statoSync.inCorso = false;
  }
  ridisegna();
  if (statoSync.ancora) { statoSync.ancora = false; programmaSync(); }
  else arricchisciTutti(); // anche se la copia non è riuscita: copertine ed episodi non dipendono dall'archivio
}

const INDIRIZZO_CENTRALE = 'https://andreaguiotto02-8.github.io/centrale/index.html';
// Per ogni stato: cosa succede (una frase) e la sola cosa da fare.
const TESTI_SYNC = {
  nochiave: ['La copia automatica è ferma: su questo telefono manca la chiave della Centrale.', 'Apri l\'app Centrale e incolla la chiave.', 'centrale'],
  chiavescaduta: ['La copia automatica è ferma: la chiave della Centrale è scaduta.', 'Apri l\'app Centrale e incolla la chiave nuova.', 'centrale'],
  noaccesso: ['La copia automatica è ferma: la chiave non apre l\'archivio.', 'Nell\'app Centrale tocca «Cambia chiave» e incollala di nuovo.', 'centrale'],
  illeggibile: ['La tua lista è al sicuro sul telefono, ma la copia è ferma.', 'Scrivi a Claude: «sistema la copia della Watchlist».', null],
  bloccato: ['La tua lista è al sicuro sul telefono, ma la copia è ferma.', 'Scrivi a Claude: «sistema la copia della Watchlist».', null],
  rete: ['Copia non riuscita: forse manca la rete.', 'Non devi fare niente: riprovo da sola.', 'riprova']
};

function vistaArchivio() {
  const intro = el('p', { class: 'sub' }, 'La lista si copia da sola nel tuo archivio privato. Serve per avvisi delle puntate e consigli «Per te».');
  if (!window.Sync) return [intro];
  const c = codiceSync();
  if (c === 'ok') {
    return [intro, el('div', { class: 'card esito-ok' }, `Tutto a posto: copia aggiornata alle ${statoSync.quando.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.`)];
  }
  if (!c) return [intro, el('div', { class: 'card' }, statoSync.inCorso ? 'Sto copiando…' : 'Controllo la copia…')];
  const [frase, fare, tasto] = TESTI_SYNC[c] || TESTI_SYNC.rete;
  return [intro, el('div', { class: 'card avviso-giallo' }, el('p', {}, frase), el('p', {}, el('strong', {}, fare))),
    tasto === 'centrale' ? el('a', { class: 'btn pri block', href: INDIRIZZO_CENTRALE, 'data-u': 'archivio-centrale' }, 'Apri l\'app Centrale')
      : tasto === 'riprova' ? el('button', { class: 'pri block', 'data-u': 'archivio-riprova', onclick: () => { statoSync.codice = null; ridisegna(); sincronizzaOra(); } }, 'Riprova adesso') : null];
}

/* ---------- Novità della versione (in Altro, con un pallino: non copre la Home) ---------- */

const CHIAVE_NOVITA = 'watchlist.novita.vista';
let novita = [];

async function caricaNovita() {
  try {
    const r = await fetch('novita.json?t=' + Date.now(), { cache: 'no-store' });
    novita = r.ok ? await r.json() : [];
  } catch (e) { novita = []; }
  // Chi apre l'app per la prima volta (lista vuota) non ha novità da leggere.
  if (!localStorage.getItem(CHIAVE_NOVITA) && !dati.titoli.length) localStorage.setItem(CHIAVE_NOVITA, VERSIONE_APP);
  ridisegna();
}

function vistaNovita() {
  localStorage.setItem(CHIAVE_NOVITA, VERSIONE_APP); // vista: il pallino sparisce
  setTimeout(() => { if (stato.vista === 'novita') aggiornaPallino(); }, 0);
  if (!novita.length) {
    return [statoVuoto('📰', 'Non riesco a leggere le novità adesso.', 'Forse manca la rete. Riprova tra poco.',
      el('button', { class: 'sec', 'data-u': 'novita-riprova', onclick: caricaNovita }, 'Riprova'))];
  }
  return novita.slice(0, 8).map((n, i) => el('section', { class: 'card novita' },
    el('h2', {}, i === 0 ? 'Ultima versione' : `Versione ${n.ver}`, el('small', { class: 'muto' }, ` · ${new Date(n.il).toLocaleDateString('it-IT')}`)),
    el('ul', {}, n.cosa.slice(0, 6).map(c => el('li', {}, c)))));
}
function aggiornaPallino() {
  const p = haNovita() || copiaFerma();
  document.querySelectorAll('#barra .punto, #schede .punto').forEach(x => { if (!p) x.remove(); });
}

/* ---------- Primo avvio: mini-tutorial di 3 schede ---------- */

const SCHEDE_TUTORIAL = [
  ['🎬', 'A cosa serve', 'Tieni insieme i film e le serie da vedere e quelli già visti.'],
  ['➕', 'La cosa che fai di più', 'In Home tocca «Aggiungi titolo»: copertina ed episodi arrivano da soli.'],
  ['⋯', 'Dove trovi il resto', 'Piattaforme, copia della lista e novità sono in «Altro». Lì c\'è anche «Come funziona».']
];
let schedaTutorial = 0;

function apriTutorial() { Uso.schermata('tutorial'); mostraSchedaTutorial(0); }
function mostraSchedaTutorial(i) {
  schedaTutorial = i;
  const [ico, tit, txt] = SCHEDE_TUTORIAL[i];
  document.getElementById('tutorial').hidden = false;
  document.getElementById('t-ico').textContent = ico;
  document.getElementById('t-tit').textContent = tit;
  document.getElementById('t-txt').textContent = txt;
  document.getElementById('t-punti').replaceChildren(...SCHEDE_TUTORIAL.map((_, k) => el('i', { class: k === i ? 'on' : '' })));
  document.getElementById('t-avanti').textContent = i === SCHEDE_TUTORIAL.length - 1 ? 'Ho capito' : 'Avanti';
  document.getElementById('t-salta').hidden = i === SCHEDE_TUTORIAL.length - 1;
  document.getElementById('t-avanti').focus();
}
function chiudiTutorial() {
  document.getElementById('tutorial').hidden = true;
  localStorage.setItem(CHIAVE_TUTORIAL, '1');
  Uso.schermata(stato.vista);
}
document.getElementById('t-avanti').addEventListener('click', () => {
  if (schedaTutorial < SCHEDE_TUTORIAL.length - 1) mostraSchedaTutorial(schedaTutorial + 1); else chiudiTutorial();
});
document.getElementById('t-salta').addEventListener('click', chiudiTutorial);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.getElementById('tutorial').hidden) chiudiTutorial(); });

/* ---------- Eventi comuni ---------- */

document.getElementById('fab').addEventListener('click', () => apriModulo(null));
document.getElementById('toast-annulla').addEventListener('click', () => { const f = annullaFn; chiudiToast(); if (f) f(); });
// Toccando fuori si chiude la scelta (non il modulo: si perderebbe quello che si sta scrivendo).
dlgScelta.addEventListener('click', e => { if (e.target === dlgScelta) { ricercaN++; dlgScelta.close(); } });
dlg.addEventListener('cancel', () => { if (!stato.inModifica) Uso.abbandono('aggiungi-titolo'); });
// Misura d'uso: solo il nome fisso del tasto (data-u), mai testi o titoli.
document.addEventListener('click', e => { const b = e.target.closest('[data-u]'); if (b) Uso.tasto(b.dataset.u); }, true);

/* ---------- Avvio ---------- */

try {
  Uso.init({ app: 'watchlist', versione: VERSIONE_APP, invia: (percorso, json) => window.Sync ? Sync.scriviUso(percorso, json) : Promise.reject() });
} catch (e) { /* la misura non deve mai fermare l'app */ }
if (location.hash === '#perte') vai('perte', { senzaStoria: true }); // link diretto ai consigli
else vai('home');
if (!localStorage.getItem(CHIAVE_TUTORIAL)) apriTutorial();
caricaNovita();
arricchisciTutti(); // subito, senza aspettare l'archivio
if (window.Sync && Sync.haChiave()) sincronizzaOra();
// Uscendo dall'app la copia parte subito (non aspetta gli 8 secondi).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && timerSync) sincronizzaOra();
  else if (document.visibilityState === 'visible') {
    arricchisciTutti();
    if (window.Sync && Sync.haChiave()) programmaSync();
    Uso.invia();
  }
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then(reg => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {}));
  // Arriva una versione nuova mentre l'app è aperta: si ricarica da sola (non mentre si scrive in una finestra).
  const giaControllata = !!navigator.serviceWorker.controller;
  let ricaricata = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!giaControllata || ricaricata || [...document.querySelectorAll('dialog')].some(x => x.open)) return;
    ricaricata = true;
    location.reload();
  });
}
