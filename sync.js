'use strict';
/*
 * Sincronizzazione con l'archivio PRIVATO andreaguiotto02-8/centrale-data, cartella watchlist/.
 * (La chiave che sta sul telefono apre solo quell'archivio: un archivio a parte non si apriva mai.)
 *
 * - Usa la chiave della Centrale già salvata su questo telefono (localStorage "centrale_chiave",
 *   stesso sito github.io): nessuna chiave in questo file né in git.
 * - dati.json = la lista di Otto. Prima di OGNI scrittura la versione nell'archivio viene copiata
 *   in copie/AAAA-MM-GG.json, una al giorno (e comunque GitHub tiene tutta la storia).
 * - Le due versioni (telefono e archivio) vengono UNITE, mai sostituite: un visto o un episodio
 *   spuntato resta finché Otto non lo toglie lui (con conferma); i titoli si uniscono.
 * - lenovo/*.json = file scritti dal Lenovo (piattaforme, avvisi, consigli): qui solo letti.
 *
 * Interfaccia per app.js:
 *   Sync.unisci(a, b)           -> dati uniti (funzione pura, provata a parte)
 *   Sync.sincronizza(dati)      -> { dati: uniti | null, stato }   (null = niente da cambiare)
 *   Sync.leggiLenovo()          -> { piattaforme, consigli, avvisi } o null
 */
(function () {
  const REPO = 'andreaguiotto02-8/centrale-data';
  const API = 'https://api.github.com/repos/' + REPO;
  const CARTELLA = '/contents/watchlist/';
  const CHIAVE_CENTRALE = 'centrale_chiave';
  const ATTESA_MS = 15000;

  /* ---------- Unione di due versioni (pura) ---------- */

  const piuRecente = (x, y) => (x || '') >= (y || '') ? (x || '') : (y || '');
  const copia = o => JSON.parse(JSON.stringify(o));

  function unisciDate(m1, m2) {
    const out = Object.assign({}, m1 || {});
    for (const [k, v] of Object.entries(m2 || {})) out[k] = piuRecente(out[k], v);
    return out;
  }

  // Una data di "visto" (o di episodio) resta, tranne se è stata tolta DOPO essere stata messa.
  function scegliData(x, y, tolto) {
    const vivi = [x, y].filter(v => v && (!tolto || v > tolto)).sort();
    return vivi[0] || null;
  }

  function unisciTitolo(ta, tb) {
    const [nuovo, vecchio] = (ta.mod || '') >= (tb.mod || '') ? [ta, tb] : [tb, ta];
    const t = copia(nuovo);
    const tolti = unisciDate(ta.tolti, tb.tolti);
    t.visto = scegliData(ta.visto, tb.visto, tolti.visto);

    // Episodi: si parte dalle stagioni della versione più recente, poi si aggiungono le spunte
    // dell'altra (anche allungando le stagioni se serve). Nessuna spunta si perde.
    const stagioni = (t.stagioni || []).map(s => ({ numero: s.numero, episodi: s.episodi.slice() }));
    const tutte = [nuovo.stagioni || [], vecchio.stagioni || []];
    const quante = Math.max(...tutte.map(x => x.length));
    for (let i = 0; i < quante; i++) {
      for (const lista of tutte) {
        const s = lista[i];
        if (!s) continue;
        s.episodi.forEach((v, j) => {
          if (!v) return;
          if (!stagioni[i]) stagioni[i] = { numero: i + 1, episodi: [] };
          while (stagioni[i].episodi.length <= j) stagioni[i].episodi.push(null);
          const chiave = `${i + 1}-${j + 1}`;
          stagioni[i].episodi[j] = scegliData(stagioni[i].episodi[j], v, tolti[chiave]);
        });
      }
    }
    // Spunte tolte su un altro telefono dopo essere state messe qui.
    stagioni.forEach((s, i) => { if (s) s.episodi = s.episodi.map((v, j) => v && tolti[`${i + 1}-${j + 1}`] >= v ? null : v); });
    for (let i = 0; i < stagioni.length; i++) if (!stagioni[i]) stagioni[i] = { numero: i + 1, episodi: [] };
    if (stagioni.length || t.stagioni) t.stagioni = stagioni;

    if (t.visto) t.guardando = false;
    if (Object.keys(tolti).length) t.tolti = tolti; else delete t.tolti;
    return t;
  }

  function unisci(a, b) {
    a = a || { titoli: [] }; b = b || { titoli: [] };
    const eliminati = unisciDate(a.eliminati, b.eliminati);
    const perId = new Map();
    const ordine = [];
    for (const t of [...(a.titoli || []), ...(b.titoli || [])]) {
      if (!t || !t.id) continue;
      if (!perId.has(t.id)) { perId.set(t.id, t); ordine.push(t.id); }
      else perId.set(t.id, unisciTitolo(perId.get(t.id), t));
    }
    const titoli = [];
    for (const id of ordine) {
      const t = perId.get(id);
      // Eliminato da Otto (con conferma) dopo l'ultima modifica: resta eliminato.
      if (eliminati[id] && eliminati[id] > (t.mod || t.aggiunto || '')) continue;
      titoli.push(copia(t));
    }
    const nascosti = [...new Set([...(a.nascosti || []), ...(b.nascosti || [])])].slice(-300);
    const out = Object.assign({}, b, a, { versione: 1, titoli });
    if (Object.keys(eliminati).length) out.eliminati = eliminati; else delete out.eliminati;
    if (nascosti.length) out.nascosti = nascosti; else delete out.nascosti;
    return out;
  }

  /* ---------- Archivio ---------- */

  const chiave = () => { try { return localStorage.getItem(CHIAVE_CENTRALE); } catch (e) { return null; } };

  async function chiama(percorso, opz = {}) {
    const k = chiave();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ATTESA_MS);
    try {
      const metodo = opz.method || 'GET';
      const url = API + percorso + (metodo === 'GET' ? (percorso.includes('?') ? '&' : '?') + 't=' + Date.now() : '');
      return await fetch(url, {
        method: metodo, cache: 'no-store', signal: ctrl.signal,
        headers: Object.assign({ Authorization: 'Bearer ' + k, Accept: 'application/vnd.github+json' },
          opz.body ? { 'Content-Type': 'application/json' } : {}),
        body: opz.body
      });
    } finally { clearTimeout(timer); }
  }

  const aBase64 = testo => { let s = ''; for (const b of new TextEncoder().encode(testo)) s += String.fromCharCode(b); return btoa(s); };
  const daBase64 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

  async function leggiFile(percorso) {
    const r = await chiama(CARTELLA + percorso);
    if (r.status === 404) return { manca: true };
    if (!r.ok) throw Object.assign(new Error('lettura ' + r.status), { codice: r.status });
    const j = await r.json();
    return { sha: j.sha, testo: daBase64(j.content || '') };
  }

  async function scriviFile(percorso, testo, sha, messaggio) {
    const corpo = { message: messaggio, content: aBase64(testo) };
    if (sha) corpo.sha = sha;
    const r = await chiama(CARTELLA + percorso, { method: 'PUT', body: JSON.stringify(corpo) });
    if (!r.ok) throw Object.assign(new Error('scrittura ' + r.status), { codice: r.status });
    return (await r.json()).content.sha;
  }

  const oggi = () => new Date().toISOString().slice(0, 10);
  // Visti ed episodi dell'archivio che sparirebbero SENZA che Otto li abbia tolti: deve essere 0.
  function perditeNonVolute(prima, dopo) {
    const nuovi = new Map((dopo.titoli || []).map(t => [t.id, t]));
    const elim = dopo.eliminati || {};
    let n = 0;
    for (const p of prima.titoli || []) {
      const d = nuovi.get(p.id);
      if (!d) { if (!elim[p.id]) n++; continue; }
      const tolti = d.tolti || {};
      if (p.visto && !d.visto && !(tolti.visto >= p.visto)) n++;
      (p.stagioni || []).forEach((s, i) => s.episodi.forEach((v, j) => {
        const ora = d.stagioni && d.stagioni[i] && d.stagioni[i].episodi[j];
        if (v && !ora && !(tolti[`${i + 1}-${j + 1}`] >= v)) n++;
      }));
    }
    return n;
  }

  let accessoVerificato = false;

  // Un rifiuto della chiave (anche solo in scrittura) non va scambiato per "manca la rete".
  async function sincronizza(locale) {
    try { return await copiaLista(locale); }
    catch (e) {
      if (e.codice === 401) return { dati: null, stato: 'chiavescaduta' };
      if (e.codice === 403 || e.codice === 404) { accessoVerificato = false; return { dati: null, stato: 'noaccesso' }; }
      throw e;
    }
  }

  async function copiaLista(locale) {
    if (!chiave()) return { dati: null, stato: 'nochiave' };
    if (!accessoVerificato) {
      const r = await chiama('');
      if (r.status === 401) return { dati: null, stato: 'chiavescaduta' };
      if (r.status === 404 || r.status === 403) return { dati: null, stato: 'noaccesso' };
      if (!r.ok) throw new Error('archivio ' + r.status);
      accessoVerificato = true;
    }
    for (let tentativo = 0; tentativo < 3; tentativo++) {
      const f = await leggiFile('dati.json');
      let remoto = null;
      if (!f.manca) {
        try { remoto = JSON.parse(f.testo); } catch (e) { remoto = null; }
        // Copia nell'archivio illeggibile: non si tocca niente (meglio fermarsi che perdere dati).
        if (!remoto || !Array.isArray(remoto.titoli)) return { dati: null, stato: 'illeggibile' };
      }
      const uniti = remoto ? unisci(locale, remoto) : copia(locale);
      const testo = JSON.stringify(uniti, null, 1);
      const cambiaLocale = JSON.stringify(uniti) !== JSON.stringify(locale);
      if (remoto && JSON.stringify(uniti) === JSON.stringify(remoto)) {
        return { dati: cambiaLocale ? uniti : null, stato: 'ok' };
      }
      // Controllo di sicurezza: l'unione non deve mai avere meno visti/episodi di prima,
      // tranne quelli tolti da Otto (registrati in "tolti").
      if (remoto && perditeNonVolute(remoto, uniti) > 0) return { dati: null, stato: 'bloccato' };
      if (perditeNonVolute(locale, uniti) > 0) return { dati: null, stato: 'bloccato' };
      try {
        if (remoto) {
          // 422 = la copia di oggi c'è già: resta quella (stato prima della prima modifica del giorno).
          try { await scriviFile(`copie/${oggi()}.json`, f.testo, null, 'Watchlist: copia di sicurezza prima di aggiornare'); }
          catch (e) { if (e.codice !== 422) throw e; }
        }
        await scriviFile('dati.json', testo, f.sha, 'Watchlist: lista aggiornata dal telefono');
        return { dati: cambiaLocale ? uniti : null, stato: 'ok' };
      } catch (e) {
        // Cambiata nel frattempo (o archivio occupato): aspetto un attimo, rileggo e riunisco.
        if (e.codice === 409 || e.codice === 422) { await new Promise(ok => setTimeout(ok, 1000 * (tentativo + 1))); continue; }
        throw e;
      }
    }
    throw new Error('archivio occupato');
  }

  async function leggiLenovo() {
    if (!chiave() || !accessoVerificato) return null;
    const out = {};
    for (const nome of ['piattaforme', 'consigli', 'avvisi']) {
      try {
        const f = await leggiFile(`lenovo/${nome}.json`);
        out[nome] = f.manca ? null : JSON.parse(f.testo);
      } catch (e) { out[nome] = undefined; }
    }
    return out;
  }

  // Misura d'uso (d03): contatori anonimi di un giorno in centrale-data/uso/watchlist-AAAA-MM-GG.json.
  // Solo quel nome di file è ammesso. 422 = il file c'è già: quel giorno è già stato mandato.
  async function scriviUso(percorso, oggetto) {
    if (!chiave()) throw new Error('nochiave');
    if (!/^uso\/watchlist-\d{4}-\d{2}-\d{2}\.json$/.test(percorso)) throw new Error('percorso');
    const corpo = { message: 'Watchlist: contatori d\'uso', content: aBase64(JSON.stringify(oggetto)) };
    const r = await chiama('/contents/' + percorso, { method: 'PUT', body: JSON.stringify(corpo) });
    if (!r.ok && r.status !== 422) throw new Error('uso ' + r.status);
  }

  window.Sync = { unisci, perditeNonVolute, sincronizza, leggiLenovo, scriviUso, haChiave: () => !!chiave() };
})();
