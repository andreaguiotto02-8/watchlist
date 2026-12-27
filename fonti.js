'use strict';
/*
 * Recupero automatico dei dettagli da fonti gratuite, senza chiavi.
 *   - Serie: TVmaze (https://www.tvmaze.com/api) – dati CC BY-SA, credito obbligatorio.
 *   - Film:  Wikipedia in italiano (API MediaWiki) – testi CC BY-SA, credito obbligatorio.
 *
 * Interfaccia usata da app.js:
 *   Fonti.cerca(testo, tipo)  -> elenco di candidati (il più probabile per primo)
 *   Fonti.migliore(titolo, tipo) -> il candidato più probabile (anche dell'altro tipo) o null
 *   Fonti.dettagli(candidato) -> candidato completo (per le serie anche stagioni: [24, 24, 25…])
 *   Fonti.aggiorna(rif)       -> come dettagli, partendo solo da { fonte, id } salvati sul titolo
 *
 * Ogni candidato: { fonte, fonteNome, id, tipo, nome, anno, copertina, descrizione,
 *                   generi, link, piattaforme, stagioni? }
 *
 * Regole:
 *   - Solo lettura di informazioni: MAI acquisti, noleggi o pagamenti (linea rossa).
 *   - Nessuna chiave segreta in questo file né in git.
 *   - Se la fonte non risponde si lancia un errore: l'app lo ignora e continua a funzionare.
 *   - L'app usa questi dati solo per riempire campi vuoti: non tocca mai visti,
 *     "Sto guardando" o spunte degli episodi.
 */
(function () {
  const ATTESA_MS = 10000;
  const MAX_DESCRIZIONE = 700;

  async function leggi(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ATTESA_MS);
    try {
      const r = await fetch(url, { signal: ctrl.signal, referrerPolicy: 'no-referrer' });
      if (!r.ok) throw new Error('Risposta ' + r.status);
      return await r.json();
    } finally {
      clearTimeout(timer);
    }
  }

  const normalizza = s => String(s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();

  const accorcia = s => {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > MAX_DESCRIZIONE ? s.slice(0, MAX_DESCRIZIONE - 1).replace(/\s+\S*$/, '') + '…' : s;
  };

  const senzaTag = html => html
    ? (new DOMParser().parseFromString(html.replace(/<\/p>|<br\s*\/?>/gi, ' $&'), 'text/html').body.textContent || '') : '';

  const https = u => (typeof u === 'string' && /^https?:\/\//.test(u)) ? u.replace(/^http:/, 'https:') : null;

  // I risultati con il nome identico a quello cercato vanno per primi.
  function ordina(lista, testo, peso) {
    const q = normalizza(testo);
    return lista
      .map((c, i) => ({ c, i, esatto: normalizza(c.nome) === q }))
      .sort((a, b) => (b.esatto - a.esatto) || (a.esatto && b.esatto ? peso(b.c) - peso(a.c) : 0) || a.i - b.i)
      .map(x => Object.assign(x.c, { esatto: x.esatto }));
  }

  /* ---------- Serie: TVmaze ---------- */

  const GENERI_TV = {
    'Action': 'Azione', 'Adult': 'Adulti', 'Adventure': 'Avventura', 'Anime': 'Anime',
    'Children': 'Bambini', 'Comedy': 'Commedia', 'Crime': 'Crimine', 'DIY': 'Fai da te',
    'Drama': 'Dramma', 'Espionage': 'Spionaggio', 'Family': 'Famiglia', 'Fantasy': 'Fantasy',
    'Food': 'Cucina', 'History': 'Storico', 'Horror': 'Horror', 'Legal': 'Legale',
    'Medical': 'Medico', 'Music': 'Musicale', 'Mystery': 'Mistero', 'Nature': 'Natura',
    'Romance': 'Romantico', 'Science-Fiction': 'Fantascienza', 'Sports': 'Sport',
    'Supernatural': 'Soprannaturale', 'Thriller': 'Thriller', 'Travel': 'Viaggi',
    'War': 'Guerra', 'Western': 'Western'
  };

  function daTvmaze(s) {
    // Piattaforma solo se è un servizio in streaming valido in tutto il mondo (es. Netflix).
    const web = s.webChannel && !s.webChannel.country ? s.webChannel : null;
    return {
      fonte: 'tvmaze', fonteNome: 'TVmaze', id: s.id, tipo: 'serie',
      nome: s.name,
      anno: s.premiered ? parseInt(s.premiered.slice(0, 4), 10) : null,
      copertina: s.image ? https(s.image.medium || s.image.original) : null,
      descrizione: accorcia(senzaTag(s.summary)),
      generi: (s.genres || []).map(g => GENERI_TV[g] || g),
      link: https(s.url),
      piattaforme: web ? [{ nome: web.name, costoExtra: null, link: https(s.officialSite) }] : [],
      peso: s.weight || 0
    };
  }

  function contaStagioni(episodi) {
    const conti = [];
    for (const e of episodi || []) {
      if (!e || !(e.season > 0) || e.number == null) continue; // niente speciali
      conti[e.season - 1] = (conti[e.season - 1] || 0) + 1;
    }
    return Array.from(conti, n => n || 0);
  }

  async function cercaSerie(testo) {
    const r = await leggi('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(testo));
    return ordina((r || []).map(x => daTvmaze(x.show)), testo, c => c.peso);
  }

  async function serieCompleta(id) {
    const s = await leggi(`https://api.tvmaze.com/shows/${encodeURIComponent(id)}?embed=episodes`);
    const c = daTvmaze(s);
    c.stagioni = contaStagioni(s._embedded && s._embedded.episodes);
    return c;
  }

  /* ---------- Film: Wikipedia in italiano ---------- */

  const WIKI = 'https://it.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*' +
    '&prop=pageimages|extracts|info|pageviews&inprop=url&exintro=1&explaintext=1&exsentences=3&exlimit=max' +
    '&piprop=thumbnail&pithumbsize=400&pilicense=any&pvipdays=30';

  const GENERI_FILM = [
    [/drammatic/, 'Dramma'], [/commedia|comic/, 'Commedia'], [/horror|orrore/, 'Horror'],
    [/thriller/, 'Thriller'], [/fantascienza/, 'Fantascienza'], [/animazione|animato/, 'Animazione'],
    [/fantastic|fantasy/, 'Fantasy'], [/d'azione|azione/, 'Azione'], [/avventur/, 'Avventura'],
    [/biografic/, 'Biografico'], [/documentari/, 'Documentario'], [/giallo/, 'Giallo'],
    [/western/, 'Western'], [/musical/, 'Musicale'], [/romantic|sentimental/, 'Romantico'],
    [/guerra|bellic/, 'Guerra'], [/poliziesc/, 'Poliziesco'], [/storic/, 'Storico'],
    [/supereroi/, 'Supereroi'], [/catastrofic/, 'Catastrofico']
  ];
  const E_UN_FILM = /(?:^|\s)è (?:un|una) (?:[^\s.]+ ){0,4}?(?:film|lungometraggio|cortometraggio)\b[^.]*/i;

  function contaVisite(pv) {
    const giorni = Object.values(pv || {}).filter(n => typeof n === 'number');
    return giorni.length ? giorni.reduce((a, n) => a + n, 0) : null;
  }

  function daWikipedia(p) {
    const testo = p.extract || '';
    const frase = (testo.match(E_UN_FILM) || [''])[0].toLowerCase();
    if (!frase) return null; // non è la pagina di un film
    const anno = frase.match(/\b(18[89]\d|19\d\d|20\d\d)\b/);
    return {
      fonte: 'wikipedia', fonteNome: 'Wikipedia', id: p.pageid, tipo: 'film',
      nome: p.title.replace(/\s*\([^)]*\)\s*$/, ''),
      anno: anno ? parseInt(anno[1], 10) : null,
      copertina: p.thumbnail ? https(p.thumbnail.source) : null,
      descrizione: accorcia(testo),
      generi: GENERI_FILM.filter(([re]) => re.test(frase)).map(([, g]) => g),
      link: https(p.fullurl),
      piattaforme: [],
      // Visite alla pagina nell'ultimo mese: serve a capire quanto è conosciuto il film.
      // (null = dato non disponibile: in quel caso non si usa per decidere).
      visite: contaVisite(p.pageviews)
    };
  }

  async function cercaFilm(testo) {
    const r = await leggi(WIKI + '&generator=search&gsrlimit=10&gsrsearch=' + encodeURIComponent(testo + ' film'));
    const pagine = ((r && r.query && r.query.pages) || []).sort((a, b) => (a.index || 0) - (b.index || 0));
    return ordina(pagine.map(daWikipedia).filter(Boolean), testo, () => 0);
  }

  async function filmCompleto(id) {
    const r = await leggi(WIKI + '&pageids=' + encodeURIComponent(id));
    const p = r && r.query && r.query.pages && r.query.pages[0];
    const c = p && daWikipedia(p);
    if (!c) throw new Error('Pagina non trovata');
    return c;
  }

  /* ---------- Saghe: Wikidata (dati CC0, nessuna chiave) ---------- */

  async function sparql(q) {
    const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q);
    let r;
    try { r = await leggi(url); } // il servizio ogni tanto risponde 502/429: un solo nuovo tentativo
    catch (e) { await new Promise(ok => setTimeout(ok, 1500)); r = await leggi(url); }
    return (r && r.results && r.results.bindings) || [];
  }

  // Cerca saghe di film per nome. Ritorna [{ id, nome, n }] (n = quanti film).
  async function cercaSaghe(testo) {
    const t = String(testo || '').replace(/["\{}\r\n]/g, ' ').trim().slice(0, 80);
    if (!t) return [];
    const righe = await sparql(`SELECT ?s ?sLabel (COUNT(DISTINCT ?f) AS ?n) WHERE {
 SERVICE wikibase:mwapi { bd:serviceParam wikibase:api "EntitySearch"; wikibase:endpoint "www.wikidata.org"; mwapi:search "${t}"; mwapi:language "it"; wikibase:limit 12 . ?s wikibase:apiOutputItem mwapi:item. }
 ?s wdt:P31/wdt:P279* wd:Q24856 .
 ?f wdt:P179 ?s . ?f wdt:P31/wdt:P279* wd:Q11424 .
 SERVICE wikibase:label { bd:serviceParam wikibase:language "it,en". }
} GROUP BY ?s ?sLabel ORDER BY DESC(?n) LIMIT 8`);
    return righe.map(r => ({ id: r.s.value.split('/').pop(), nome: r.sLabel.value, n: parseInt(r.n.value, 10) || 0 }))
      .filter(x => /^Q\d+$/.test(x.id) && x.n > 0);
  }

  // Film di una saga in ordine di uscita: [{ nome, anno }].
  async function filmDellaSaga(id) {
    if (!/^Q\d+$/.test(id)) throw new Error('Saga non valida');
    const righe = await sparql(`SELECT ?f ?fLabel (MIN(?d) AS ?data) WHERE {
 ?f wdt:P179 wd:${id} . ?f wdt:P31/wdt:P279* wd:Q11424 .
 OPTIONAL { ?f wdt:P577 ?d . }
 SERVICE wikibase:label { bd:serviceParam wikibase:language "it,en". }
} GROUP BY ?f ?fLabel ORDER BY ?data ?fLabel`);
    const visti = new Set();
    return righe.map(r => ({ nome: r.fLabel.value, anno: r.data ? parseInt(r.data.value.slice(0, 4), 10) : null }))
      .filter(f => !/^Q\d+$/.test(f.nome) && !visti.has(f.nome) && visti.add(f.nome));
  }

  /* ---------- Interfaccia per l'app ---------- */

  window.Fonti = {
    attivo: true,
    crediti: [
      { nome: 'TVmaze', link: 'https://www.tvmaze.com/', cosa: 'serie' },
      { nome: 'Wikipedia', link: 'https://it.wikipedia.org/', cosa: 'film' },
      { nome: 'Wikidata', link: 'https://www.wikidata.org/', cosa: 'saghe' }
    ],
    cercaSaghe,
    filmDellaSaga,
    async cerca(testo, tipo) {
      testo = String(testo || '').trim();
      if (!testo) return [];
      return tipo === 'serie' ? cercaSerie(testo) : cercaFilm(testo);
    },
    /*
     * Sceglie da solo il risultato più probabile. Il tipo scelto da Otto vale, tranne quando
     * il nome è identico e l'altro tipo è molto più conosciuto (es. "Friends" segnato come film:
     * esiste un film muto del 1912 con quel nome, ma la serie famosa è chiaramente quella).
     */
    async migliore(titolo, tipo) {
      const altroTipo = tipo === 'serie' ? 'film' : 'serie';
      // Se una delle due fonti non risponde si usa l'altra (errore solo se tacciono entrambe).
      const [r1, r2] = await Promise.allSettled([this.cerca(titolo, tipo), this.cerca(titolo, altroTipo)]);
      if (r1.status === 'rejected' && r2.status === 'rejected') throw r1.reason;
      const lista = r1.status === 'fulfilled' ? r1.value : [];
      const altri = r2.status === 'fulfilled' ? r2.value : [];
      const esatto = lista.find(c => c.esatto);
      const altro = altri.find(c => c.esatto);
      if (esatto && altro) {
        const [serie, film] = tipo === 'serie' ? [esatto, altro] : [altro, esatto];
        const vinceAltro = tipo === 'serie'
          ? serie.peso < 30 && film.visite != null && film.visite >= 5000
          : serie.peso >= 85 && film.visite != null && film.visite < 1000;
        return vinceAltro ? altro : esatto;
      }
      return esatto || altro || lista[0] || null;
    },
    async dettagli(c) {
      if (c.fonte === 'tvmaze') return serieCompleta(c.id);
      return c.descrizione != null ? c : filmCompleto(c.id);
    },
    async aggiorna(rif) {
      if (rif.fonte === 'tvmaze') return serieCompleta(rif.id);
      if (rif.fonte === 'wikipedia') return filmCompleto(rif.id);
      return null;
    }
  };
})();
