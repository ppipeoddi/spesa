// Collegamento a Supabase: invio di una operazione e scaricamento della lista.
const senzaRete = (errore, status) => !status || /fetch|network|load failed|abort|timeout/i.test(errore.message || '');

export function classifica(errore, status) {
  const codice = String(errore.code || '');
  // 22xxx e 23xxx = il dato è sbagliato: ritentare non serve, e bloccherebbe la coda
  if (/^2[23]/.test(codice)) return { esito: 'scarta', motivo: errore.message };
  return { esito: 'riprova', motivo: errore.message || 'Errore ' + status, rete: senzaRete(errore, status) };
}

export function creaBackend(sb, utente) {
  return {
    // 'si' = si può sincronizzare · 'rete' = non riesco a rinnovare l'accesso · 'no' = serve rifare l'accesso
    async sessione() {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'rete';
      const { data, error } = await sb.auth.getSession();
      if (data.session) return data.session.user.id === utente ? 'si' : 'no';
      return error && senzaRete(error, error.status) ? 'rete' : 'no';
    },

    async invia(op) {
      const nuove = { 'voce+': 'voci_lista', 'prodotto+': 'prodotti', 'negozio+': 'negozi' };
      if (nuove[op.tipo]) {
        const tabella = nuove[op.tipo];
        // se la riga esiste già (reinvio) non viene toccata
        const { error, status } = await sb.from(tabella).upsert(op.riga, { onConflict: 'id', ignoreDuplicates: true });
        return error ? classifica(error, status) : { esito: 'ok' };
      }
      if (op.tipo === 'volantino=') {
        // una sola riga per supermercato: l'ultima modifica arrivata vince
        const { error, status } = await sb.from('volantini').upsert(op.riga, { onConflict: 'nucleo_id,negozio' });
        return error ? classifica(error, status) : { esito: 'ok' };
      }
      const diNegozio = op.tipo === 'negozio~';
      let q = sb.from(diNegozio ? 'negozi' : 'voci_lista').update(op.patch).eq('id', diNegozio ? op.negozioId : op.voceId);
      if (op.soloSePreso) q = q.eq('preso', true);
      const { data, error, status } = await q.select();
      if (error) return classifica(error, status);
      if (data.length) return { esito: 'ok', riga: diNegozio ? null : data[0] };
      if (op.soloSePreso) return { esito: 'ok', riga: null, nessuna: true };
      return { esito: 'scarta', motivo: 'Voce non trovata sul server' };
    },

    async scarica() {
      const risposte = await Promise.all([
        sb.from('membri').select('user_id,nucleo_id,nome'),
        sb.from('voci_lista').select('*').eq('rimosso', false).is('archiviato_il', null).order('creato_il'),
        sb.from('prodotti').select('id,nucleo_id,nome,reparto,tipo'),
        sb.from('negozi').select('id,nucleo_id,nome,rimosso').eq('rimosso', false).order('creato_il'),
        sb.from('volantini').select('nucleo_id,negozio,url'),
      ]);
      for (const r of risposte) {
        if (r.error) {
          const e = new Error(r.error.message || 'Errore ' + r.status);
          e.rete = senzaRete(r.error, r.status);
          throw e;
        }
      }
      const [membri, voci, prodotti, negozi, volantini] = risposte.map((r) => r.data);
      const mio = membri.find((m) => m.user_id === utente);
      return {
        nucleo: mio ? { id: mio.nucleo_id, membri: Object.fromEntries(membri.map((m) => [m.user_id, m.nome])) } : null,
        voci,
        prodotti,
        negozi,
        volantini,
      };
    },
  };
}
