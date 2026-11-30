// Motore dei dati: copia locale + coda di invio. Non sa nulla di grafica né di Supabase.
// Regola base: quello che vedi = ultima copia del server + modifiche ancora in coda.

export function applica(mappa, op, io) {
  if (op.tipo === 'voce+') {
    if (!mappa.has(op.riga.id)) {
      mappa.set(op.riga.id, { ...op.riga, creato_da: io, preso_da: op.riga.preso ? io : null });
    }
  } else if (op.tipo === 'voce~') {
    const v = mappa.get(op.voceId);
    if (!v || (op.soloSePreso && !v.preso)) return;
    const nuova = { ...v, ...op.patch };
    if ('preso' in op.patch) nuova.preso_da = op.patch.preso ? (v.preso ? v.preso_da : io) : null;
    mappa.set(op.voceId, nuova);
  }
}

const attiva = (v) => !v.rimosso && !v.archiviato_il;

const unisci = (elenco, righe) => {
  const m = new Map(elenco.map((x) => [x.id, x]));
  for (const r of righe) m.set(r.id, r);
  return [...m.values()];
};

// Effetto (solo sullo schermo) di una chiusura ancora in coda: la spesa compare, le voci escono dalla lista.
function applicaSpesa(spese, voci, op, io) {
  const spostate = [];
  for (const id of op.voci || []) {
    const v = voci.get(id);
    if (v && v.preso && !v.archiviato_il) {
      voci.set(id, { ...v, archiviato_il: op.creato_il });
      spostate.push(id);
    }
  }
  const nuovi = (op.istantanea || []).filter((p) => spostate.includes(p.id));
  if (op.tipo === 'spesa+') {
    if (!spese.has(op.riga.id)) {
      spese.set(op.riga.id, { ...op.riga, prodotti: nuovi, annullata: false, creato_da: io, creato_il: op.creato_il, inAttesa: true });
    }
  } else {
    const s = spese.get(op.spesaId);
    if (s) spese.set(s.id, { ...s, prodotti: [...(s.prodotti || []), ...nuovi.filter((p) => !(s.prodotti || []).some((q) => q.id === p.id))] });
  }
}

export function creaMotore({ storage, utente, backend, suCambio, nuovoId }) {
  const chiave = 'spesa-dati-' + utente;
  const vuoto = () => ({ nucleo: null, voci: [], prodotti: [], negozi: [], volantini: [], spese: [], speseFino: '', conflitti: [], coda: [], scartate: [], ultimoNegozio: {} });
  let dati = vuoto();
  try {
    const salvato = storage.getItem(chiave);
    if (salvato) dati = { ...vuoto(), ...JSON.parse(salvato) };
  } catch (e) {
    // copia locale illeggibile: la metto da parte invece di sovrascriverla
    try { storage.setItem(chiave + '-corrotta', storage.getItem(chiave)); } catch (_) { /* spazio finito */ }
  }

  let stato = { fase: 'attesa', messaggio: '' };
  let inCorso = null;
  let ancora = false;
  let fermo = false;

  const salva = () => storage.setItem(chiave, JSON.stringify(dati));
  const avvisa = () => { if (!fermo) suCambio(); };
  const imposta = (fase, messaggio = '') => { stato = { fase, messaggio }; avvisa(); };

  function vista() {
    const voci = new Map(dati.voci.map((v) => [v.id, v]));
    const prodotti = new Map(dati.prodotti.map((p) => [p.id, p]));
    const negozi = new Map(dati.negozi.map((n) => [n.id, n]));
    const volantini = new Map(dati.volantini.map((x) => [x.negozio, x]));
    const spese = new Map(dati.spese.map((s) => [s.id, s]));
    for (const op of dati.coda) {
      if (op.tipo === 'spesa+' || op.tipo === 'allega') applicaSpesa(spese, voci, op, utente);
      else if (op.tipo === 'spesa~') { const s = spese.get(op.spesaId); if (s) spese.set(s.id, { ...s, ...op.patch, inAttesa: true }); }
      else if (op.tipo === 'volantino=') volantini.set(op.riga.negozio, op.riga);
      else if (op.tipo === 'prodotto+') prodotti.set(op.riga.id, op.riga);
      else if (op.tipo === 'negozio+') { if (!negozi.has(op.riga.id)) negozi.set(op.riga.id, op.riga); }
      else if (op.tipo === 'negozio~') { const n = negozi.get(op.negozioId); if (n) negozi.set(n.id, { ...n, ...op.patch }); }
      else applica(voci, op, utente);
    }
    return {
      nucleo: dati.nucleo,
      voci: [...voci.values()].filter(attiva)
        .sort((a, b) => Date.parse(a.creato_il) - Date.parse(b.creato_il) || a.id.localeCompare(b.id)),
      prodotti: [...prodotti.values()],
      negozi: [...negozi.values()].filter((n) => !n.rimosso),
      volantini: Object.fromEntries([...volantini.values()].filter((x) => x.url).map((x) => [x.negozio, x.url])),
      spese: [...spese.values()],          // comprese quelle eliminate (servono alla catena delle chiusure)
      conflitti: dati.conflitti,
      daInviare: dati.coda.length,
      scartate: dati.scartate,
      ultimoNegozio: dati.ultimoNegozio,
      stato,
    };
  }

  // Aggiunge operazioni alla coda: prima si scrive sul telefono, poi si invia.
  function esegui(ops) {
    const prima = dati.coda;
    dati.coda = dati.coda.concat(ops.map((op) => ({ ...op, opId: nuovoId() })));
    try { salva(); } catch (e) { dati.coda = prima; throw e; }
    avvisa();
    return sincronizza();
  }

  // Chiude un conflitto "spesa già registrata": le nuove operazioni (anche nessuna) entrano in coda nello stesso salvataggio.
  function risolvi(opId, ops = []) {
    const prima = { coda: dati.coda, conflitti: dati.conflitti };
    if (!dati.conflitti.some((c) => c.op.opId === opId)) return Promise.resolve();   // già risolto
    dati.conflitti = dati.conflitti.filter((c) => c.op.opId !== opId);
    dati.coda = dati.coda.concat(ops.map((op) => ({ ...op, opId: nuovoId() })));
    try { salva(); } catch (e) { Object.assign(dati, prima); throw e; }
    avvisa();
    return sincronizza();
  }

  function ricordaNegozio(nome, negozio) {
    dati.ultimoNegozio = { ...dati.ultimoNegozio, [nome]: negozio };
    try { salva(); } catch (_) { /* è solo una comodità */ }
  }

  function confermata(op, riga, spesa) {
    if (op.tipo === 'spesa+' || op.tipo === 'allega') {
      if (!spesa) return;
      dati.spese = unisci(dati.spese, [spesa]);
      const finite = new Set((spesa.prodotti || []).map((p) => p.id));
      dati.voci = dati.voci.filter((v) => !finite.has(v.id));
      return;
    }
    if (op.tipo === 'spesa~') {
      if (riga) dati.spese = unisci(dati.spese, [riga]);
      return;
    }
    if (op.tipo === 'volantino=') {
      dati.volantini = dati.volantini.filter((x) => x.negozio !== op.riga.negozio).concat(op.riga);
      return;
    }
    if (op.tipo === 'prodotto+') {
      if (!dati.prodotti.some((p) => p.id === op.riga.id)) dati.prodotti = dati.prodotti.concat(op.riga);
      return;
    }
    if (op.tipo === 'negozio+') {
      if (!dati.negozi.some((n) => n.id === op.riga.id)) dati.negozi = dati.negozi.concat(op.riga);
      return;
    }
    if (op.tipo === 'negozio~') {
      dati.negozi = dati.negozi.map((n) => (n.id === op.negozioId ? { ...n, ...op.patch } : n)).filter((n) => !n.rimosso);
      return;
    }
    const voci = new Map(dati.voci.map((v) => [v.id, v]));
    if (riga) voci.set(riga.id, riga); else applica(voci, op, utente);
    dati.voci = [...voci.values()].filter(attiva);
  }

  async function unGiro() {
    const sessione = await backend.sessione();
    if (fermo) return;
    if (sessione === 'rete') return imposta('senza-rete');
    if (sessione !== 'si') return imposta('accesso', 'Accesso da verificare');
    imposta('invio');
    let blocco = null;
    while (dati.coda.length && !fermo) {
      const op = dati.coda[0];
      let r;
      try { r = await backend.invia(op); } catch (e) { r = { esito: 'riprova', motivo: String(e.message || e), rete: true }; }
      if (fermo) return;
      if (r.esito === 'riprova') { blocco = r; break; }   // resta in coda, in ordine
      if (r.esito === 'scarta') dati.scartate = dati.scartate.concat({ op, motivo: r.motivo }).slice(-20);
      else if (r.esito === 'doppia') {
        // qualcuno ha già chiuso questa spesa: non butto via nulla, decide la persona
        dati.spese = unisci(dati.spese, [r.spesa]);
        dati.conflitti = dati.conflitti.concat({ op, spesa: r.spesa });
        // le mie chiusure successive si agganciano a quella vera, così vengono controllate anche loro
        dati.coda = dati.coda.map((x) => (x.tipo === 'spesa+' && x.riga.precedente === op.riga.id
          ? { ...x, riga: { ...x.riga, precedente: r.spesa.id } } : x));
      } else confermata(op, r.riga, r.spesa);
      dati.coda = dati.coda.filter((x) => x.opId !== op.opId);
      salva();
      avvisa();
    }
    if (blocco && blocco.rete) return imposta('senza-rete', blocco.motivo);
    let scaricato;
    try { scaricato = await backend.scarica(dati.speseFino); } catch (e) {
      return imposta(e.rete ? 'senza-rete' : 'errore', String(e.message || e));
    }
    if (fermo) return;
    if (!scaricato.nucleo) return imposta('senza-nucleo');   // non cancello la copia locale
    dati.nucleo = scaricato.nucleo;
    dati.voci = scaricato.voci;
    dati.prodotti = scaricato.prodotti;
    dati.negozi = scaricato.negozi || [];
    dati.volantini = scaricato.volantini || [];
    // lo storico cresce: arrivano solo le spese cambiate dall'ultima volta
    const cambiate = scaricato.spese || [];
    dati.spese = unisci(dati.spese, cambiate);
    // il segnalibro avanza solo con ciò che ho scaricato (non con le conferme dei miei invii)
    for (const s of cambiate) if (!dati.speseFino || Date.parse(s.aggiornato_il) > Date.parse(dati.speseFino)) dati.speseFino = s.aggiornato_il;
    salva();
    if (blocco) return imposta('errore', blocco.motivo);
    imposta('ok');
  }

  // Un solo giro alla volta: se arriva una richiesta durante un giro, se ne fa un altro dopo.
  function sincronizza() {
    if (fermo) return Promise.resolve();
    if (inCorso) { ancora = true; return inCorso; }
    inCorso = (async () => {
      try {
        do { ancora = false; await unGiro(); } while (ancora && !fermo);
      } catch (e) {
        imposta('errore', String(e.message || e));
      } finally {
        inCorso = null;
      }
    })();
    return inCorso;
  }

  return {
    vista, esegui, sincronizza, ricordaNegozio, risolvi,
    svuotaScartate() { dati.scartate = []; salva(); avvisa(); },
    ferma() { fermo = true; },
  };
}
