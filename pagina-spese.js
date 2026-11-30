// Concludi spesa, spesa al volo, storico, riepiloghi ed esportazione.
import {
  PRIMA_CHIUSURA, leggiImporto, euro, decimale, oggiLocale, dataValida, dataItaliana, nomePeriodo, valide, perData, somma,
  ultimaChiusura, stessaSpesa, chiaveNegozio, riepilogo, prodottiAcquistati, csvSpese, csvProdotti,
} from './spese.js';

export function creaPaginaSpese(ui) {
  const { h, chip, principale, secondario, sceltaNegozio } = ui;
  const iniziale = () => ({ scheda: 'riepilogo', tipo: 'settimana', scelto: '', negozio: '', mese: '' });
  let st = iniziale();

  const nomeDi = (v, id) => (id === ui.utente().id ? 'te' : (v.nucleo && v.nucleo.membri[id]) || 'altri');
  const quanti = (n, uno, tanti) => `${n} ${n === 1 ? uno : tanti}`;
  const copia = (x) => ({ id: x.id, nome: x.nome, reparto: x.reparto, tipo: x.tipo, quantita: x.quantita, conteggio: x.conteggio, marca: x.marca, nota: x.nota });
  const conflittoPer = (v, negozio) => v.conflitti.find((c) => chiaveNegozio(c.op.riga.negozio) === chiaveNegozio(negozio));
  const ridisegna = () => ui.ridisegna();
  const segmenti = (voci, attuale, scegli, etichetta) => h('div', { class: 'segmenti', role: 'group', 'aria-label': etichetta },
    voci.map(([valore, testo]) => h('button', { 'aria-pressed': String(attuale === valore), onclick: () => scegli(valore) }, testo)));
  const barra = (parte, totale) => {
    const riempita = h('span', {});
    riempita.style.width = (totale ? Math.round((parte / totale) * 100) : 0) + '%';   // via CSSOM: la CSP vieta gli stili in linea
    return h('span', { class: 'barra', 'aria-hidden': 'true' }, riempita);
  };

  /* ---------- pagina Spese ---------- */

  function disegnaRiepilogo(v) {
    const r = riepilogo(v.spese, st.tipo, oggiLocale(), st.scelto);
    const unita = st.tipo === 'mese' ? ['mese concluso', 'mesi conclusi'] : ['settimana conclusa', 'settimane concluse'];
    const massimo = Math.max(...r.andamento.map((a) => a.totale), 0);
    const inCorso = r.inizio === r.corrente;
    return [
      segmenti([['settimana', 'Settimana'], ['mese', 'Mese']], st.tipo, (t) => { st.tipo = t; st.scelto = ''; ridisegna(); }, 'Periodo'),
      h('div', { class: 'totalone' },
        h('div', { class: 'periodo' }, `${inCorso ? (st.tipo === 'mese' ? 'Questo mese' : 'Questa settimana') + ' · ' : ''}${nomePeriodo(r.inizio, st.tipo)}`),
        h('div', { class: 'cifra' }, euro(r.totale)),
        h('div', {}, quanti(r.quante, 'spesa', 'spese')),
        h('div', { class: 'media' }, r.media === null
          ? `La media compare dopo ${st.tipo === 'mese' ? 'il primo mese concluso' : 'la prima settimana conclusa'}.`
          : `Media ${euro(r.media)} su ${quanti(r.conclusi, ...unita)}`)),
      r.media !== null && h('p', { class: 'nota' }, 'La media conta dalla prima spesa registrata, compresi i periodi senza spese.'),
      h('h2', { class: 'titoletto' }, 'Andamento · tocca per il dettaglio'),
      h('div', { class: 'carta' }, r.andamento.map((a) => h('button', {
        class: 'voce-barra', 'aria-pressed': String(a.inizio === r.inizio),
        onclick: () => { st.scelto = a.inizio === r.corrente ? '' : a.inizio; ridisegna(); },
      }, h('span', { class: 'riga-barra' }, h('span', {}, nomePeriodo(a.inizio, st.tipo) + (a.inCorso ? ' · in corso' : '')), h('b', {}, euro(a.totale))),
      barra(a.totale, massimo)))),
      h('h2', { class: 'titoletto' }, 'Per supermercato · ' + nomePeriodo(r.inizio, st.tipo)),
      r.negozi.length
        ? h('div', { class: 'carta' }, r.negozi.map((n) => h('div', { class: 'voce-barra ferma', 'data-negozio': n.negozio },
          h('span', { class: 'riga-barra' }, h('span', {}, n.negozio), h('b', {}, euro(n.totale))),
          barra(n.totale, r.totale),
          h('span', { class: 'dettaglio' }, `${quanti(n.quante, 'spesa', 'spese')} · media ${euro(n.media)}`))))
        : h('p', { class: 'vuoto' }, 'Nessuna spesa in questo periodo.'),
      r.negozi.length > 1 && h('p', { class: 'nota' }, 'La media per supermercato non dice quale costa meno: il carrello cambia ogni volta.'),
    ];
  }

  function disegnaStorico(v) {
    const tutte = perData(valide(v.spese));
    const negozi = [...new Map(tutte.map((s) => [chiaveNegozio(s.negozio), s.negozio])).values()];
    const mesi = [...new Set(tutte.map((s) => s.data.slice(0, 7) + '-01'))];
    if (st.negozio && !negozi.some((n) => chiaveNegozio(n) === chiaveNegozio(st.negozio))) st.negozio = '';
    if (st.mese && !mesi.includes(st.mese)) st.mese = '';
    const viste = tutte.filter((s) => (!st.negozio || chiaveNegozio(s.negozio) === chiaveNegozio(st.negozio)) && (!st.mese || s.data.slice(0, 7) === st.mese.slice(0, 7)));
    const scelta = (id, etichetta, opzioni, attuale, scegli) => {
      const el = h('select', { id, 'aria-label': etichetta, onchange: (e) => { scegli(e.target.value); ridisegna(); } },
        opzioni.map(([valore, testo]) => h('option', { value: valore }, testo)));
      el.value = attuale;
      return el;
    };
    return [
      h('div', { class: 'filtri-storico' },
        scelta('storico-negozio', 'Supermercato', [['', 'Tutti i negozi'], ...negozi.map((n) => [n, n])], st.negozio, (x) => { st.negozio = x; }),
        scelta('storico-mese', 'Periodo', [['', 'Tutto il periodo'], ...mesi.map((m) => [m, nomePeriodo(m, 'mese')])], st.mese, (x) => { st.mese = x; })),
      viste.length > 0 && h('p', { class: 'nota', id: 'totale-storico' }, `${quanti(viste.length, 'spesa', 'spese')} · totale ${euro(somma(viste))}`),
      viste.length ? h('div', { class: 'carta' }, viste.map((s) => {
        const doppione = stessaSpesa(tutte, s.negozio, s.data, s.centesimi).length > 1;
        const nomi = (s.prodotti || []).map((p) => p.nome).join(', ');
        return h('button', { class: 'voce-spesa', onclick: () => apriSpesa(s.id) },
          h('span', { class: 'riga-barra' }, h('span', { class: 'nome' }, s.negozio), h('b', {}, euro(s.centesimi))),
          h('span', { class: 'dettaglio elenco' }, `${dataItaliana(s.data)} · ${nomi || 'spesa senza prodotti'}`),
          s.inAttesa && h('span', { class: 'segnale' }, 'Da inviare'),
          doppione && h('span', { class: 'segnale' }, 'Possibile doppione: stesso negozio, data e importo'));
      })) : h('p', { class: 'vuoto' }, 'Nessuna spesa da mostrare.'),
    ];
  }

  function disegnaProdotti(v) {
    const elenco = prodottiAcquistati(v.spese);
    return [
      h('p', { class: 'nota' }, 'Dai prodotti chiusi con «Concludi spesa». Più acquisti nello stesso giorno contano una volta.'),
      elenco.length ? h('div', { class: 'carta' }, elenco.map((p) => h('div', { class: 'voce-prodotto' },
        h('span', { class: 'nome' }, p.nome),
        h('span', { class: 'dettaglio' }, `${quanti(p.acquisti, 'acquisto', 'acquisti')} · ultimo ${dataItaliana(p.ultimo)}${p.ogni ? ` · in media ogni ${quanti(p.ogni, 'giorno', 'giorni')}` : ''}`))))
        : h('p', { class: 'vuoto' }, 'Ancora nessun prodotto nello storico.'),
    ];
  }

  function disegnaPagina(contenitore, v) {
    if (!v.nucleo) { contenitore.replaceChildren(h('p', { class: 'vuoto' }, 'Collego la lista… la prima volta serve la rete.')); return; }
    const corpo = { riepilogo: disegnaRiepilogo, storico: disegnaStorico, prodotti: disegnaProdotti }[st.scheda](v);
    contenitore.replaceChildren(...[
      h('button', { class: 'principale', id: 'spesa-volo', onclick: apriVolo }, '+ Aggiungi spesa senza lista'),
      segmenti([['riepilogo', 'Riepilogo'], ['storico', 'Storico'], ['prodotti', 'Prodotti']], st.scheda, (s) => { st.scheda = s; ridisegna(); }, 'Vista'),
      ...corpo,
      h('button', { class: 'secondario', id: 'esporta', onclick: () => ui.apriFoglio({ tipo: 'esporta', errore: '' }) }, 'Esporta i dati'),
    ].filter(Boolean));
  }

  /* ---------- registrare una spesa ---------- */

  const campoImporto = (foglio) => h('label', {}, 'Quanto avete speso (€)',
    h('input', { id: 'importo', class: 'importo', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', maxlength: 12, value: foglio.importo,
      oninput: (e) => { foglio.importo = e.target.value; } }));
  const campoData = (foglio) => h('label', {}, 'Data',
    h('input', { id: 'data-spesa', type: 'date', min: '2020-01-01', max: oggiLocale(), value: foglio.data, oninput: (e) => { foglio.data = e.target.value; } }));
  const errore = (foglio) => foglio.errore && h('p', { class: 'errore', role: 'alert' }, foglio.errore);
  const sbaglio = (testo) => { ui.foglio().errore = testo; ui.disegnaFoglio(); return null; };

  function controlla(foglio) {
    const centesimi = leggiImporto(foglio.importo);
    if (!foglio.negozio) return sbaglio('Scegli il supermercato.');
    if (centesimi === null) return sbaglio('Scrivi un importo valido, per esempio 23,40.');
    if (!dataValida(foglio.data) || foglio.data > oggiLocale()) return sbaglio('Controlla la data: non può essere nel futuro.');
    return centesimi;
  }

  // vero se si può salvare: la prima volta, se esiste già una spesa identica, chiede conferma
  function confermaDoppione(foglio, centesimi) {
    const chiave = [foglio.negozio, foglio.data, centesimi].join('|');
    if (!stessaSpesa(ui.motore().vista().spese, foglio.negozio, foglio.data, centesimi).length || foglio.confermata === chiave) return true;
    foglio.confermata = chiave;
    sbaglio(`C’è già una spesa ${foglio.negozio} di ${euro(centesimi)} in data ${dataItaliana(foglio.data)}. Tocca di nuovo Salva solo se è un altro scontrino.`);
    return false;
  }

  const nuovaRiga = (v, foglio, centesimi, origine, precedente) => ({
    id: ui.nuovoId(), nucleo_id: v.nucleo.id, negozio: foglio.negozio, data: foglio.data, centesimi, origine, precedente,
  });

  function apriConcludi(filtroNegozio) {
    const v = ui.motore().vista();
    const presi = v.voci.filter((x) => x.preso);
    const suoi = [...new Set(presi.map((x) => x.negozio).filter(Boolean))];
    const negozio = filtroNegozio || (suoi.length === 1 ? suoi[0] : '');
    if (negozio && conflittoPer(v, negozio)) { apriConflitto(conflittoPer(v, negozio).op.opId); return; }
    // fotografia delle spese all'apertura: se l'altro chiude mentre sto scrivendo, il server se ne accorge
    ui.apriFoglio({ tipo: 'concludi', negozio, viste: v.spese, conSenza: true, mostrati: [], importo: '', data: oggiLocale(), errore: '', confermata: '' });
  }

  function corpoConcludi() {
    const foglio = ui.foglio();
    const v = ui.motore().vista();
    const n = foglio.negozio;
    const presi = v.voci.filter((x) => x.preso);
    const suoi = presi.filter((x) => n && x.negozio === n);
    const senza = presi.filter((x) => !x.negozio);
    const altri = presi.filter((x) => x.negozio && x.negozio !== n);
    const dentro = n ? [...suoi, ...(foglio.conSenza ? senza : [])] : [];
    foglio.mostrati = dentro.map((x) => x.id);
    const diOggi = n ? valide(v.spese).filter((s) => chiaveNegozio(s.negozio) === chiaveNegozio(n) && s.data === foglio.data) : [];
    return [
      h('p', { class: 'nota' }, 'Un supermercato alla volta. Ciò che non è spuntato resta in lista.'),
      h('div', { class: 'etichetta' }, 'Supermercato'),
      ...sceltaNegozio(n, (nuovo) => { foglio.negozio = nuovo; foglio.errore = ''; foglio.confermata = ''; ui.disegnaFoglio(); }, false),
      n && senza.length > 0 && h('div', { class: 'chips' }, chip(`${foglio.conSenza ? '✓ ' : ''}Includi ${quanti(senza.length, 'preso', 'presi')} senza negozio`, foglio.conSenza,
        () => { foglio.conSenza = !foglio.conSenza; foglio.errore = ''; ui.disegnaFoglio(); })),
      n && h('p', { class: 'nota', id: 'dentro' }, dentro.length ? `Nella spesa (${dentro.length}): ${dentro.map((x) => x.nome).join(', ')}` : `Nessun prodotto spuntato per ${n}.`),
      n && altri.length > 0 && h('p', { class: 'nota' }, `Restano nel carrello: ${altri.map((x) => `${x.nome} (${x.negozio})`).join(', ')}`),
      diOggi.length > 0 && h('p', { class: 'attenzione', id: 'gia-oggi' },
        `In questa data ${n} ha già ${diOggi.map((s) => `${euro(s.centesimi)} (registrata da ${nomeDi(v, s.creato_da)})`).join(' e ')}. Salva solo se è un altro scontrino.`),
      campoImporto(foglio),
      campoData(foglio),
      errore(foglio),
      principale('Salva spesa', salvaConclusione),
      secondario('Togli i presi senza registrare la spesa', () => ui.apriSvuota()),
    ];
  }

  function salvaConclusione() {
    const foglio = ui.foglio();
    const v = ui.motore().vista();
    if (foglio.negozio && conflittoPer(v, foglio.negozio)) { apriConflitto(conflittoPer(v, foglio.negozio).op.opId); return; }
    if (foglio.negozio && !foglio.mostrati.length) return sbaglio(`Nessun prodotto spuntato per ${foglio.negozio}. Per una spesa senza lista usa Spese › Aggiungi.`);
    const centesimi = controlla(foglio);
    if (centesimi === null) return;
    // solo ciò che ho visto nel riepilogo ed è ancora spuntato
    const voci = v.voci.filter((x) => x.preso && foglio.mostrati.includes(x.id) && (!x.negozio || x.negozio === foglio.negozio));
    if (!voci.length) return sbaglio('Questi prodotti sono appena stati chiusi o tolti. Controlla lo Storico prima di registrare.');
    if (!confermaDoppione(foglio, centesimi)) return;
    const op = {
      tipo: 'spesa+', riga: nuovaRiga(v, foglio, centesimi, 'lista', ultimaChiusura(foglio.viste, foglio.negozio) || PRIMA_CHIUSURA),
      voci: voci.map((x) => x.id), istantanea: voci.map(copia), creato_il: new Date().toISOString(),
    };
    if (ui.salvaOps([op])) ui.chiudiFoglio();
  }

  function apriVolo() {
    ui.apriFoglio({ tipo: 'volo', negozio: '', importo: '', data: oggiLocale(), errore: '', confermata: '' });
  }

  function corpoVolo() {
    const foglio = ui.foglio();
    return [
      h('p', { class: 'nota' }, 'Senza lista: si registrano solo negozio, data e importo. La lista non cambia.'),
      h('div', { class: 'etichetta' }, 'Supermercato'),
      ...sceltaNegozio(foglio.negozio, (n) => { foglio.negozio = n; foglio.errore = ''; foglio.confermata = ''; ui.disegnaFoglio(); }, false),
      campoImporto(foglio),
      campoData(foglio),
      errore(foglio),
      principale('Salva spesa', () => {
        const centesimi = controlla(foglio);
        if (centesimi === null || !confermaDoppione(foglio, centesimi)) return;
        const v = ui.motore().vista();
        if (ui.salvaOps([{ tipo: 'spesa+', riga: nuovaRiga(v, foglio, centesimi, 'volo', null), voci: [], istantanea: [], creato_il: new Date().toISOString() }])) ui.chiudiFoglio();
      }),
    ];
  }

  /* ---------- correggere o eliminare ---------- */

  function apriSpesa(id) {
    const s = ui.motore().vista().spese.find((x) => x.id === id);
    if (!s) return;
    ui.apriFoglio({ tipo: 'spesa', id, originale: { ...s }, importo: decimale(s.centesimi), data: s.data, negozio: s.negozio, errore: '', conferma: false });
  }

  function corpoSpesa() {
    const foglio = ui.foglio();
    const v = ui.motore().vista();
    const s = foglio.originale;
    const daCreare = v.spese.some((x) => x.id === s.id && x.inAttesa && !x.aggiornato_il);
    const elenco = (s.prodotti || []).map((p) => p.nome).join(', ');
    const info = [
      h('p', { class: 'nota' }, `${s.negozio} · ${s.origine === 'lista' ? 'dalla lista' : 'senza lista'} · registrata da ${nomeDi(v, s.creato_da)}`),
      h('p', { class: 'nota' }, elenco ? `Prodotti: ${elenco}` : 'Spesa senza prodotti.'),
    ];
    if (daCreare) return [...info, h('p', { class: 'nota' }, 'Non è ancora arrivata al server: potrai correggerla dopo l’invio.')];
    return [
      ...info,
      campoImporto(foglio),
      campoData(foglio),
      errore(foglio),
      principale('Salva correzione', () => {
        const centesimi = controlla(foglio);
        if (centesimi === null) return;
        const patch = {};
        if (centesimi !== s.centesimi) patch.centesimi = centesimi;
        if (foglio.data !== s.data) patch.data = foglio.data;
        if (!Object.keys(patch).length || ui.salvaOps([{ tipo: 'spesa~', spesaId: s.id, patch }])) ui.chiudiFoglio();
      }),
      secondario(foglio.conferma ? 'Confermi? Tocca di nuovo per eliminare' : 'Elimina spesa', () => {
        if (!foglio.conferma) { foglio.conferma = true; ui.disegnaFoglio(); return; }
        if (ui.salvaOps([{ tipo: 'spesa~', spesaId: s.id, patch: { annullata: true } }])) ui.chiudiFoglio();
      }, 'pericolo'),
      h('p', { class: 'nota' }, 'Eliminandola esce da storico e totali per entrambi. I prodotti non tornano in lista. Per cambiare supermercato: eliminala e aggiungila senza lista.'),
    ];
  }

  /* ---------- spesa già registrata dall'altro telefono ---------- */

  function apriConflitto(opId) { ui.apriFoglio({ tipo: 'conflitto', opId, errore: '' }); }

  function corpoConflitto() {
    const foglio = ui.foglio();
    const v = ui.motore().vista();
    const c = v.conflitti.find((x) => x.op.opId === foglio.opId);
    if (!c) return [h('p', { class: 'nota' }, 'Già risolto.')];
    const prima = v.spese.find((s) => s.id === c.spesa.id) || c.spesa;
    const mia = c.op.riga;
    const scheda = (titolo, s, prodotti) => h('div', { class: 'confronto' },
      h('b', {}, titolo), h('span', { class: 'cifra-media' }, euro(s.centesimi)),
      h('span', { class: 'dettaglio' }, `${s.negozio} · ${dataItaliana(s.data)}`),
      h('span', { class: 'dettaglio' }, prodotti.length ? prodotti.map((p) => p.nome).join(', ') : 'senza prodotti'));
    const risolvi = (ops) => {
      try { ui.motore().risolvi(c.op.opId, ops); ui.chiudiFoglio(); } catch (e) { sbaglio('Non riesco a salvare sul telefono: ' + e.message); }
    };
    return [
      h('p', { class: 'nota' }, `Una chiusura di ${mia.negozio} era già arrivata al server. La tua NON è stata conteggiata: decidi tu.`),
      scheda(`Già registrata da ${nomeDi(v, prima.creato_da)}${prima.annullata ? ' (poi eliminata)' : ''}`, prima, prima.prodotti || []),
      scheda('La tua, in attesa', mia, c.op.istantanea || []),
      errore(foglio),
      !prima.annullata && principale('È lo stesso scontrino: tieni solo la prima', () => risolvi(c.op.voci.length
        ? [{ tipo: 'allega', spesaId: prima.id, voci: c.op.voci, istantanea: c.op.istantanea, creato_il: new Date().toISOString() }] : [])),
      secondario('Sono due scontrini: registra anche la mia', () => risolvi([{ ...c.op, riga: { ...mia, id: ui.nuovoId(), precedente: prima.id }, creato_il: new Date().toISOString() }])),
      prima.annullata && secondario('Non registrare la mia', () => risolvi([]), 'pericolo'),
      !prima.annullata && h('p', { class: 'nota' }, 'Con «lo stesso scontrino» i tuoi prodotti spuntati si aggiungono alla prima spesa. L’importo resta il suo: se è sbagliato, correggilo dallo Storico.'),
    ];
  }

  /* ---------- esportazione ---------- */

  // su iPhone si passa dal foglio di condivisione (Salva su File, Mail…); altrove scarica il file
  async function consegna(nome, tipo, contenuto) {
    const file = new File([contenuto], nome, { type: tipo });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(file);
    const a = h('a', { href: url, download: nome });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function corpoEsporta() {
    const foglio = ui.foglio();
    const v = ui.motore().vista();
    const giorno = oggiLocale();
    const aggiornata = v.stato.fase === 'ok' && !v.daInviare && !v.conflitti.length;
    const scarica = (nome, tipo, contenuto) => consegna(nome, tipo, contenuto())
      .catch((e) => { if (ui.foglio() === foglio) sbaglio('Esportazione non riuscita: ' + e.message); });
    return [
      !aggiornata && h('p', { class: 'attenzione' }, 'La copia su questo telefono potrebbe non essere aggiornata (invio in sospeso, spesa da controllare o niente rete).'),
      h('p', { class: 'nota' }, 'I file CSV si aprono con Excel o Numbers. Contengono le vostre spese: conservali in un posto privato.'),
      principale('Spese (CSV)', () => scarica(`spese-${giorno}.csv`, 'text/csv', () => csvSpese(v.spese))),
      secondario('Prodotti comprati (CSV)', () => scarica(`prodotti-${giorno}.csv`, 'text/csv', () => csvProdotti(v.spese))),
      secondario('Copia completa (JSON)', () => scarica(`spesa-copia-${giorno}.json`, 'application/json', () => JSON.stringify({
        esportato_il: new Date().toISOString(), lista: v.voci, spese: v.spese.map(({ inAttesa, ...s }) => s),
        prodotti: v.prodotti, negozi: v.negozi, volantini: v.volantini,
      }, null, 2))),
      h('p', { class: 'nota' }, 'La copia JSON conserva i dati, ma l’app non ha ancora una funzione per ricaricarli.'),
      errore(foglio),
    ];
  }

  return {
    disegnaPagina, apriConcludi, apriConflitto,
    frequenti: (v) => prodottiAcquistati(v.spese).filter((p) => p.acquisti > 1).slice(0, 8),
    azzera() { st = iniziale(); },
    titoli: (foglio) => ({ concludi: 'Concludi spesa', volo: 'Spesa senza lista', spesa: 'Spesa del ' + dataItaliana((foglio.originale || {}).data || oggiLocale()), conflitto: 'Spesa già registrata?', esporta: 'Esporta i dati' }[foglio.tipo]),
    corpi: { concludi: corpoConcludi, volo: corpoVolo, spesa: corpoSpesa, conflitto: corpoConflitto, esporta: corpoEsporta },
    euro,
  };
}
