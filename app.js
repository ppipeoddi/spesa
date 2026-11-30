import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { REPARTI, NEGOZI, QUANTITA, CATALOGO, VOLANTINI } from './catalogo.js';
import { creaMotore } from './motore.js';
import { creaBackend } from './backend.js';
import { creaPaginaSpese } from './pagina-spese.js';

const $ = (id) => document.getElementById(id);

// h('button', {class:'x', onclick}, 'testo') — i testi non vengono mai interpretati come HTML
function h(tag, attributi = {}, ...figli) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attributi)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...figli.flat().filter((f) => f !== null && f !== undefined && f !== false));
  return el;
}

function nuovoId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const x = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const DA_DECIDERE = 'Da decidere';           // nel database è la stringa vuota
const FILTRO_APERTI = '?';
const semplice = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const mostra = (nome) => ['vista-config', 'vista-login', 'vista-nucleo', 'vista-lista'].forEach((v) => { $(v).hidden = v !== nome; });

let sb = null;
let motore = null;
let utente = null;          // { id, email }
let canale = null;
let canaleNucleo = null;
let filtro = leggi('spesa-filtro') || 'Tutti';
let pagina = 'lista';       // 'lista', 'negozi' o 'spese'; all'apertura si parte sempre dalla lista
let repartoScelto = 'Salumi e formaggi';
let foglio = null;          // pannello aperto in basso

function leggi(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
function scrivi(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { /* facoltativo */ } }

/* ---------- avvio e accesso ---------- */

function problemaConfig() {
  if (!/^https?:\/\//.test(SUPABASE_URL) || SUPABASE_KEY.startsWith('INCOLLA')) {
    return 'Apri il file config.js e incolla Project URL e publishable key del tuo progetto Supabase.';
  }
  let ruolo = '';
  try { ruolo = JSON.parse(atob(SUPABASE_KEY.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch (_) { /* non è un JWT */ }
  if (SUPABASE_KEY.startsWith('sb_secret_') || ruolo === 'service_role') {
    return 'In config.js c’è una chiave SEGRETA. Toglila, rigenerala su Supabase e usa la publishable key.';
  }
  return '';
}

const conTimeout = (url, opzioni = {}) => {
  // su iPhone una richiesta può restare appesa dopo il ritorno in primo piano
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 15000);
  if (opzioni.signal) opzioni.signal.addEventListener('abort', () => c.abort());
  return fetch(url, { ...opzioni, signal: c.signal }).finally(() => clearTimeout(t));
};

function entra(nuovo) {
  if (motore && utente && utente.id === nuovo.id) { mostraSchermata(); motore.sincronizza(); return; }
  esci();
  utente = { id: nuovo.id, email: nuovo.email };
  scrivi('spesa-utente', JSON.stringify(utente));
  motore = creaMotore({
    storage: localStorage, utente: utente.id, backend: creaBackend(sb, utente.id), nuovoId,
    suCambio: mostraSchermata,
  });
  mostraSchermata();
  motore.sincronizza();
}

function esci() {
  if (motore) motore.ferma();
  if (canale) sb.removeChannel(canale);
  motore = null; utente = null; canale = null; canaleNucleo = null;
  pagina = 'lista';
  paginaSpese.azzera();
  chiudiFoglio();
}

function mostraLogin() {
  esci();
  mostra('vista-login');
}

function collegaTempoReale(nucleo) {
  if (canale && canaleNucleo === nucleo && ['joined', 'joining'].includes(canale.state)) return;
  if (canale) sb.removeChannel(canale);
  canaleNucleo = nucleo;
  const mio = motore;
  const aggiorna = () => mio.sincronizza();
  // ogni avviso fa riscaricare la lista: è piccola, e così non esistono stati a metà
  canale = sb.channel('spesa-' + nuovoId())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'voci_lista', filter: 'nucleo_id=eq.' + nucleo }, aggiorna)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'prodotti', filter: 'nucleo_id=eq.' + nucleo }, aggiorna)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'negozi', filter: 'nucleo_id=eq.' + nucleo }, aggiorna)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'volantini', filter: 'nucleo_id=eq.' + nucleo }, aggiorna)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'spese', filter: 'nucleo_id=eq.' + nucleo }, aggiorna)
    .subscribe((s) => { if (s === 'SUBSCRIBED') aggiorna(); });
}

/* ---------- lista ---------- */

const testoStato = (v) => {
  const n = v.daInviare;
  const coda = n ? ` · ${n} da inviare` : '';
  return {
    attesa: 'Avvio…', invio: n ? 'Invio…' : 'Aggiorno…', ok: 'Sincronizzata',
    'senza-rete': 'Senza rete' + coda, errore: 'Errore' + coda, accesso: 'Accesso da verificare' + coda,
    'senza-nucleo': 'Account non collegato',
  }[v.stato.fase] + (v.scartate.length ? ' · !' : '');
};

let ultimaFase = '';
let ultimaImpronta = '';
function mostraSchermata() {
  if (!motore) return;
  const v = motore.vista();
  if (v.stato.fase === 'senza-nucleo') { mostra('vista-nucleo'); return; }
  // un filtro su un negozio che non esiste più (rimosso e senza prodotti) torna a "Tutti"
  if (v.nucleo && v.stato.fase === 'ok' && ![ 'Tutti', FILTRO_APERTI, ...elencoNegozi(v)].includes(filtro)) filtro = 'Tutti';
  mostra('vista-lista');
  const bottone = $('stato');
  const fase = v.stato.fase === 'invio' && !v.daInviare && ultimaFase ? ultimaFase : v.stato.fase;
  if (v.stato.fase !== 'invio') ultimaFase = v.stato.fase;
  bottone.textContent = testoStato({ ...v, stato: { ...v.stato, fase } });
  bottone.dataset.fase = v.scartate.length ? 'errore' : fase;
  disegnaTestata();
  const pronto = Boolean(v.nucleo);
  $('cerca').disabled = !pronto;
  $('apri-reparti').disabled = !pronto;
  // ridisegno solo se i dati cambiano: ricreare i pulsanti sotto il dito farebbe perdere il tocco
  // la data di oggi è nell'impronta: a mezzanotte "questa settimana" può cambiare
  const impronta = JSON.stringify([utente.id, filtro, v.voci, v.prodotti, v.negozi, v.volantini, v.spese, v.nucleo, new Date().toDateString()]);
  if (impronta !== ultimaImpronta) {
    ultimaImpronta = impronta;
    disegnaFiltri(v);
    disegnaSuggerimenti(v);
    disegnaGruppi(v);
    disegnaNegozi(v);
    paginaSpese.disegnaPagina($('pagina-spese'), v);
  }
  disegnaConflitti(v);
  if (foglio && foglio.tipo === 'account') disegnaFoglio();
  if (v.nucleo && v.stato.fase === 'ok') collegaTempoReale(v.nucleo.id);
}

function disegnaFiltri(v) {
  const scorrimento = $('filtri').scrollLeft;
  // i soliti negozi restano sempre; quelli aggiunti compaiono solo quando hanno prodotti
  const visibili = elencoNegozi(v).filter((n) => NEGOZI.includes(n) || filtro === n || v.voci.some((x) => x.negozio === n));
  const aperti = v.voci.some((x) => !x.negozio) || filtro === FILTRO_APERTI ? [FILTRO_APERTI] : [];
  $('filtri').replaceChildren(...['Tutti', ...aperti, ...visibili].map((n) => {
    const quanti = v.voci.filter((x) => !x.preso && (n === 'Tutti' || x.negozio === (n === FILTRO_APERTI ? '' : n))).length;
    return h('button', {
      class: 'chip', 'aria-pressed': String(filtro === n),
      onclick: () => { filtro = n; scrivi('spesa-filtro', n); mostraSchermata(); },
    }, `${n === FILTRO_APERTI ? DA_DECIDERE : n} ${quanti}`);
  }));
  $('filtri').scrollLeft = scorrimento;
}

const nelCarrelloVisibile = (x) => x.preso && (filtro === 'Tutti' || x.negozio === (filtro === FILTRO_APERTI ? '' : filtro));

// soliti + aggiunti + eventuali negozi rimossi che hanno ancora prodotti + Altro in fondo
function elencoNegozi(v) {
  const visti = new Set(NEGOZI.map(semplice));
  const extra = [];
  for (const nome of [...v.negozi.map((n) => n.nome), ...v.voci.map((x) => x.negozio)]) {
    if (nome && !visti.has(semplice(nome))) { visti.add(semplice(nome)); extra.push(nome); }
  }
  return [...NEGOZI.filter((n) => n !== 'Altro'), ...extra, 'Altro'];
}

function catalogoCompleto(v) {
  const visti = new Set(CATALOGO.map((p) => semplice(p.nome)));
  const miei = v.prodotti.filter((p) => { const k = semplice(p.nome); if (visti.has(k)) return false; visti.add(k); return true; });
  return [...CATALOGO, ...miei];
}

function disegnaSuggerimenti(v) {
  const q = semplice($('cerca').value);
  if (!q) { $('suggerimenti').replaceChildren(); return; }
  const tutti = catalogoCompleto(v);
  const trovati = tutti.filter((p) => semplice(p.nome).includes(q))
    .sort((a, b) => Number(!semplice(a.nome).startsWith(q)) - Number(!semplice(b.nome).startsWith(q)))
    .slice(0, 4);
  const righe = trovati.map((p) => h('button', { class: 'suggerimento', onclick: () => apriProdotto(p) }, `+ ${p.nome} · ${p.reparto}`));
  if (!tutti.some((p) => semplice(p.nome) === q)) {
    const nome = $('cerca').value.trim().slice(0, 80);
    righe.push(h('button', { class: 'suggerimento', onclick: () => apriProdotto({ nome, reparto: 'Generici', tipo: 'pezzi', nuovo: true }) }, `Crea «${nome}»`));
  }
  $('suggerimenti').replaceChildren(...righe);
}

const conPezzi = (tipo, quantita) => ['pezzi', 'pacco', 'liquido'].includes(tipo) || quantita === 'a pezzi';

function dettaglio(x, v) {
  let quanto = x.quantita;
  if (x.tipo === 'pezzi' || x.quantita === 'a pezzi') quanto = x.conteggio + ' pz';
  else if (x.tipo === 'pacco' || x.tipo === 'liquido') quanto = x.quantita ? `${x.conteggio} × ${x.quantita}` : x.conteggio + ' pz';
  const chi = !x.preso ? '' : x.preso_da === utente.id ? 'preso da te' : 'preso da ' + ((v.nucleo && v.nucleo.membri[x.preso_da]) || 'altri');
  return [x.marca, x.nota, quanto, chi].filter(Boolean).join(' · ');
}

function riga(x, v) {
  return h('div', { class: 'riga' + (x.preso ? ' presa' : '') },
    h('button', {
      class: 'spunta', 'aria-pressed': String(x.preso),
      'aria-label': (x.preso ? 'Rimetti in lista ' : 'Segna come preso ') + x.nome,
      onclick: () => tocca(x),
    }, h('span', {}, x.preso ? '✓' : '')),
    h('button', { class: 'testo', onclick: () => apriModifica(x) },
      h('span', { class: 'nome' }, x.nome),
      h('span', { class: 'dettaglio' }, dettaglio(x, v))));
}

function segna(x, preso, negozio) {
  const patch = { preso, preso_il: preso ? new Date().toISOString() : null };
  if (preso && negozio) Object.assign(patch, { negozio, assegnato_con_spunta: true });
  // tolta la spunta, un negozio assegnato spuntando torna "da decidere"
  if (!preso && x.assegnato_con_spunta) Object.assign(patch, { negozio: '', assegnato_con_spunta: false });
  return salvaOps([{ tipo: 'voce~', voceId: x.id, patch }]);
}

function tocca(x) {
  if (x.preso || x.negozio) { segna(x, !x.preso); return; }
  if (filtro !== 'Tutti' && filtro !== FILTRO_APERTI) { segna(x, true, filtro); return; }
  apriFoglio({ tipo: 'dove', voce: { ...x } });
}

function disegnaGruppi(v) {
  const tutti = filtro === 'Tutti';
  const soloAperti = filtro === FILTRO_APERTI;
  const negozi = tutti ? elencoNegozi(v) : soloAperti ? [] : [filtro];
  const repartoDi = (x) => (REPARTI.includes(x.reparto) ? x.reparto : 'Generici');
  const gruppi = [];
  const gruppo = (titolo, voci) => {
    if (voci.length) gruppi.push(h('section', {}, h('h2', {}, titolo), h('div', { class: 'carta' }, voci.map((x) => riga(x, v)))));
  };
  const daPrendere = (n, r) => v.voci.filter((x) => !x.preso && x.negozio === n && repartoDi(x) === r);
  if (tutti || soloAperti) REPARTI.forEach((r) => gruppo(tutti ? `${DA_DECIDERE} · ${r}` : r, daPrendere('', r)));
  negozi.forEach((n) => REPARTI.forEach((r) => gruppo(tutti ? `${n} · ${r}` : r, daPrendere(n, r))));
  // dentro un supermercato mostro anche ciò che non ha ancora un negozio: potresti prenderlo lì
  if (!tutti && !soloAperti) gruppo(`${DA_DECIDERE} · puoi prenderli anche qui`, REPARTI.flatMap((r) => daPrendere('', r)));
  negozi.forEach((n) => gruppo(tutti ? 'Nel carrello · ' + n : 'Nel carrello', v.voci.filter((x) => x.preso && x.negozio === n)));
  if (tutti || soloAperti) gruppo('Nel carrello · negozio non indicato', v.voci.filter((x) => x.preso && !x.negozio));
  if (!gruppi.length) {
    const vuoto = !v.nucleo ? 'Collego la lista… la prima volta serve la rete.'
      : tutti ? 'La lista è vuota. Aggiungi un prodotto.' : soloAperti ? 'Nessun prodotto da decidere.' : `Nessun prodotto per ${filtro}.`;
    gruppi.push(h('p', { class: 'vuoto' }, vuoto));
  }
  $('gruppi').replaceChildren(...gruppi);
  const presi = v.voci.filter(nelCarrelloVisibile);
  $('barra-carrello').hidden = pagina !== 'lista' || !presi.length;
  $('concludi').textContent = `Concludi ${tutti || soloAperti ? 'spesa' : filtro} · ${presi.length === 1 ? '1 preso' : presi.length + ' presi'}`;
}

/* ---------- pagine e supermercati ---------- */

function disegnaTestata() {
  const sotto = filtro === 'Tutti' ? 'Tutti i supermercati' : filtro === FILTRO_APERTI ? 'Negozio ancora da decidere' : 'Spesa da ' + filtro;
  const testi = { lista: ['La lista', sotto], negozi: ['Negozi', 'Dove andiamo?'], spese: ['Spese', 'Quanto spendiamo'] };
  [$('titolo-pagina').textContent, $('sottotitolo').textContent] = testi[pagina];
  for (const nome of Object.keys(testi)) {
    $('pagina-' + nome).hidden = pagina !== nome;
    if (pagina === nome) $('nav-' + nome).setAttribute('aria-current', 'page'); else $('nav-' + nome).removeAttribute('aria-current');
  }
}

function disegnaConflitti(v) {
  const c = v.conflitti[0];
  $('conflitti').hidden = !c;
  if (c) {
    $('conflitti').textContent = v.conflitti.length > 1 ? `${v.conflitti.length} spese da controllare: non sono nei totali`
      : `Da controllare: ${c.op.riga.negozio} ${paginaSpese.euro(c.op.riga.centesimi)} non è nei totali`;
  }
}

function vaiA(nuova, nuovoFiltro) {
  pagina = nuova;
  if (nuovoFiltro) { filtro = nuovoFiltro; scrivi('spesa-filtro', filtro); $('cerca').value = ''; }
  if (!motore) return;
  ultimaImpronta = '';       // la barra del carrello dipende dalla pagina
  mostraSchermata();
  if (nuovoFiltro) {
    $('pagina-lista').scrollTop = 0;
    const scelto = $('filtri').querySelector('[aria-pressed="true"]');
    if (scelto) scelto.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

// solo indirizzi https: tutto il resto viene ignorato
function indirizzoValido(testo) {
  const pulito = String(testo || '').trim();
  if (!pulito || /\s/.test(pulito) || pulito.length > 500) return '';
  try {
    const u = new URL(pulito);
    return u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password && u.href.length <= 500 ? u.href : '';
  } catch (_) { return ''; }
}

const linkVolantino = (v, nome) => indirizzoValido(v.volantini[semplice(nome)]) || VOLANTINI[nome] || '';

const collegamento = (testo, url, etichetta) => h('a', { class: 'bottone contorno', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': etichetta }, testo);

function schedaNegozio(v, nome) {
  const quanti = v.voci.filter((x) => !x.preso && x.negozio === nome).length;
  const url = linkVolantino(v, nome);
  const conVolantino = nome !== 'Altro';
  const mio = Boolean(indirizzoValido(v.volantini[semplice(nome)]));
  return h('article', { class: 'scheda-negozio', 'data-negozio': nome },
    h('div', { class: 'intestazione' },
      h('h2', {}, nome),
      h('span', { class: 'quanti' }, `${quanti} da prendere`)),
    h('div', { class: 'azioni' },
      conVolantino && url && collegamento('Volantino ↗', url, 'Apri il volantino di ' + nome),
      h('button', { class: 'bottone pieno', 'aria-label': 'Vedi la lista di ' + nome, onclick: () => vaiA('lista', nome) }, 'Vedi lista')),
    conVolantino && h('button', { class: 'cambia', 'aria-label': (url ? 'Cambia il link di ' : 'Aggiungi il link di ') + nome, onclick: () => apriVolantino(nome) },
      mio ? 'Link scelto da voi · cambia' : url ? 'Pagina generale · imposta il tuo punto vendita' : '+ Aggiungi il link del volantino'));
}

function disegnaNegozi(v) {
  if (!v.nucleo) {
    $('pagina-negozi').replaceChildren(h('p', { class: 'vuoto' }, 'Collego la lista… la prima volta serve la rete.'));
    return;
  }
  const aperti = v.voci.filter((x) => !x.preso && !x.negozio).length;
  $('pagina-negozi').replaceChildren(...[
    aperti && h('button', { class: 'suggerimento da-decidere', onclick: () => vaiA('lista', FILTRO_APERTI) },
      `${aperti === 1 ? '1 prodotto senza supermercato' : aperti + ' prodotti senza supermercato'} · guarda`),
    ...elencoNegozi(v).map((n) => schedaNegozio(v, n)),
  ].filter(Boolean));
}

function apriVolantino(nome) {
  const v = motore.vista();
  apriFoglio({ tipo: 'volantino', negozio: nome, testo: v.volantini[semplice(nome)] || '', errore: '' });
}

function salvaVolantino(url) {
  const v = motore.vista();
  if (salvaOps([{ tipo: 'volantino=', riga: { nucleo_id: v.nucleo.id, negozio: semplice(foglio.negozio), url } }])) chiudiFoglio();
}

function corpoVolantino() {
  const nome = foglio.negozio;
  const v = motore.vista();
  const mio = v.volantini[semplice(nome)] || '';
  const salvaLink = () => {
    const url = indirizzoValido(foglio.testo);
    if (!url) { foglio.errore = 'Serve un indirizzo completo che inizia con https://'; disegnaFoglio(); return; }
    // se incollo la pagina predefinita, non serve salvare una copia
    salvaVolantino(url === VOLANTINI[nome] ? '' : url);
  };
  return [
    h('p', { class: 'nota' }, 'Apri il sito in Safari, scegli il tuo punto vendita, copia l’indirizzo della pagina e incollalo qui. Vale per entrambi.'),
    linkVolantino(v, nome) && collegamento('Apri la pagina attuale ↗', linkVolantino(v, nome), 'Apri la pagina attuale'),
    h('label', {}, 'Indirizzo del volantino',
      h('input', {
        id: 'url-volantino', type: 'url', inputmode: 'url', value: foglio.testo, placeholder: 'https://…', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
        oninput: (e) => {
          foglio.testo = e.target.value;
          foglio.errore = '';        // l'avviso vecchio sparisce senza ridisegnare il campo
          const avvisoCampo = $('corpo-foglio').querySelector('.errore');
          if (avvisoCampo) avvisoCampo.textContent = '';
        },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); salvaLink(); } },
      })),
    foglio.errore && h('p', { class: 'errore', role: 'alert' }, foglio.errore),
    principale('Salva link', salvaLink),
    mio && secondario(VOLANTINI[nome] ? 'Torna alla pagina predefinita' : 'Rimuovi il link', () => salvaVolantino(''), 'pericolo'),
  ];
}

function salvaOps(ops) {
  try { motore.esegui(ops); return true; } catch (e) {
    avviso('Non riesco a salvare sul telefono: ' + e.message);
    return false;
  }
}

function avviso(testo) {
  $('avviso').textContent = testo + ' ✕';
  $('avviso').hidden = false;
}

/* ---------- pannelli ---------- */

function apriFoglio(nuovo) { foglio = nuovo; $('velo').hidden = false; disegnaFoglio(); $('foglio').scrollTop = 0; $('chiudi').focus({ preventScroll: true }); }
function chiudiFoglio() { foglio = null; $('velo').hidden = true; $('corpo-foglio').replaceChildren(); }

function apriProdotto(p) {
  const v = motore.vista();
  const ricordato = v.ultimoNegozio[p.nome] || '';
  const negozio = filtro === FILTRO_APERTI ? '' : filtro !== 'Tutti' ? filtro : elencoNegozi(v).includes(ricordato) ? ricordato : '';
  $('cerca').value = '';
  disegnaSuggerimenti(v);
  const esistente = v.voci.find((x) => !x.preso && x.negozio === negozio && semplice(x.nome) === semplice(p.nome));
  if (esistente) { apriModifica(esistente); return; }
  apriFoglio({
    tipo: 'prodotto', prodotto: p, originale: null, errore: '',
    bozza: { negozio, nome: p.nome, reparto: p.reparto, tipo: p.tipo, quantita: QUANTITA[p.tipo][1] || '', conteggio: 1, marca: '', nota: '' },
  });
}

function apriModifica(x) {
  apriFoglio({ tipo: 'prodotto', prodotto: null, originale: { ...x }, errore: '', bozza: { ...x } });
}

function salvaProdotto() {
  const { bozza: b, originale: o, prodotto: p } = foglio;
  const v = motore.vista();
  const id = o ? o.id : nuovoId();
  const ops = [];
  // un solo "da prendere" per prodotto e supermercato
  if (!o || (!o.preso && o.negozio !== b.negozio)) {
    v.voci.filter((x) => x.id !== id && !x.preso && x.negozio === b.negozio && semplice(x.nome) === semplice(b.nome))
      .forEach((x) => ops.push({ tipo: 'voce~', voceId: x.id, patch: { rimosso: true } }));
  }
  // se il negozio è scelto a mano, togliendo la spunta non deve sparire
  const assegnato = o && o.negozio === b.negozio ? Boolean(o.assegnato_con_spunta) : false;
  const campi = { negozio: b.negozio, assegnato_con_spunta: assegnato, quantita: b.quantita, conteggio: b.conteggio, marca: b.marca.trim(), nota: b.nota.trim() };
  if (o) {
    // invio solo i campi cambiati, così non sovrascrivo il resto
    const patch = Object.fromEntries(Object.entries(campi).filter(([k, val]) => (k === 'assegnato_con_spunta' ? Boolean(o[k]) : o[k]) !== val));
    if (Object.keys(patch).length) ops.push({ tipo: 'voce~', voceId: id, patch });
  } else {
    ops.push({ tipo: 'voce+', riga: {
      id, nucleo_id: v.nucleo.id, nome: b.nome, reparto: b.reparto, tipo: b.tipo, ...campi,
      preso: false, preso_il: null, rimosso: false, creato_il: new Date().toISOString(),
    } });
    if (p.nuovo && !catalogoCompleto(v).some((x) => semplice(x.nome) === semplice(p.nome))) {
      ops.push({ tipo: 'prodotto+', riga: { id: nuovoId(), nucleo_id: v.nucleo.id, nome: p.nome, reparto: p.reparto, tipo: p.tipo } });
    }
  }
  if (ops.length && !salvaOps(ops)) return;
  motore.ricordaNegozio(b.nome, b.negozio);
  chiudiFoglio();
}

const chip = (etichetta, premuto, azione) => h('button', { class: 'chip', 'aria-pressed': String(premuto), onclick: azione }, etichetta);
const principale = (etichetta, azione) => h('button', { class: 'principale', onclick: azione }, etichetta);
const secondario = (etichetta, azione, classe = '') => h('button', { class: 'secondario ' + classe, onclick: azione }, etichetta);

// pulsanti dei negozi + aggiunta di un negozio nuovo
function sceltaNegozio(scelto, scegli, conDaDecidere) {
  const v = motore.vista();
  const aggiunti = v.negozi.filter((n, i) => v.negozi.findIndex((m) => semplice(m.nome) === semplice(n.nome)) === i);
  const aggiungi = () => {
    const nome = (foglio.testoNegozio || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    if (!nome) return;
    const esiste = elencoNegozi(v).find((n) => semplice(n) === semplice(nome));
    const giaAggiunto = v.negozi.some((n) => semplice(n.nome) === semplice(nome));
    const riservato = [semplice('Tutti'), semplice(DA_DECIDERE), FILTRO_APERTI].includes(semplice(nome));
    if (riservato) { foglio.errore = 'Questo nome è riservato.'; disegnaFoglio(); return; }
    if (!giaAggiunto && !NEGOZI.some((n) => semplice(n) === semplice(nome))
      && !salvaOps([{ tipo: 'negozio+', riga: { id: nuovoId(), nucleo_id: v.nucleo.id, nome: esiste || nome } }])) return;
    Object.assign(foglio, { nuovoNegozio: false, testoNegozio: '', errore: '' });
    scegli(esiste || nome);
  };
  return [
    h('div', { class: 'chips negozi' },
      conDaDecidere && chip(DA_DECIDERE, !scelto, () => scegli('')),
      elencoNegozi(v).map((n) => chip(n, scelto === n, () => scegli(n))),
      chip('+ Nuovo', Boolean(foglio.nuovoNegozio), () => { foglio.nuovoNegozio = !foglio.nuovoNegozio; disegnaFoglio(); })),
    foglio.nuovoNegozio && h('div', { class: 'nuovo-negozio' },
      h('div', { class: 'ricerca' },
        h('input', {
          id: 'nome-negozio', 'aria-label': 'Nome del nuovo negozio', placeholder: 'Nome del negozio', maxlength: 30, autocomplete: 'off',
          value: foglio.testoNegozio || '', oninput: (e) => { foglio.testoNegozio = e.target.value; },
          onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); aggiungi(); } },
        }),
        h('button', { class: 'secondario', onclick: aggiungi }, 'Aggiungi')),
      aggiunti.length && h('p', { class: 'nota' }, 'Negozi aggiunti da voi:'),
      aggiunti.map((n) => h('div', { class: 'aggiunto' }, h('span', {}, n.nome),
        h('button', {
          class: 'secondario pericolo', 'aria-label': 'Rimuovi ' + n.nome,
          onclick: () => {
            const ops = motore.vista().negozi.filter((m) => semplice(m.nome) === semplice(n.nome))
              .map((m) => ({ tipo: 'negozio~', negozioId: m.id, patch: { rimosso: true } }));
            if (salvaOps(ops)) disegnaFoglio();
          },
        }, 'Rimuovi'))),
      aggiunti.length && h('p', { class: 'nota' }, 'Rimuovendo un negozio, i suoi prodotti restano in lista.')),
  ].flat().filter(Boolean);
}

function corpoDove() {
  const x = foglio.voce;
  return [
    h('p', { class: 'nota' }, `${x.nome}: tocca il negozio e viene segnato come preso.`),
    ...sceltaNegozio(null, (n) => { if (segna(x, true, n)) chiudiFoglio(); }, false),
    foglio.errore && h('p', { class: 'errore', role: 'alert' }, foglio.errore),
    secondario('Spunta senza indicare il negozio', () => { if (segna(x, true)) chiudiFoglio(); }),
  ];
}

function corpoProdotto() {
  const b = foglio.bozza;
  const cambia = (o) => { Object.assign(b, o); foglio.errore = ''; disegnaFoglio(); };
  const etichetta = { banco: 'Quanti grammi?', liquido: 'Formato della bottiglia', pacco: 'Formato della confezione', peso: 'Quanto?', pezzi: 'Quantità' }[b.tipo];
  const campo = (nome, chiave, segnaposto, massimo) => h('label', {}, nome,
    h('input', { value: b[chiave], placeholder: segnaposto, maxlength: massimo, autocomplete: 'off', oninput: (e) => { b[chiave] = e.target.value; } }));
  return [
    h('div', { class: 'etichetta' }, 'Dove lo compriamo?'),
    ...sceltaNegozio(b.negozio, (n) => cambia({ negozio: n }), true),
    h('div', { class: 'etichetta' }, etichetta),
    h('div', { class: 'chips' }, QUANTITA[b.tipo].map((q) => chip(q, b.quantita === q, () => cambia({ quantita: q })))),
    conPezzi(b.tipo, b.quantita) && h('div', { class: 'contatore' },
      h('span', {}, b.tipo === 'liquido' ? 'Bottiglie' : b.tipo === 'pacco' ? 'Confezioni' : 'Pezzi'),
      h('span', {},
        h('button', { 'aria-label': 'Meno', onclick: () => cambia({ conteggio: Math.max(1, b.conteggio - 1) }) }, '−'),
        h('b', {}, String(b.conteggio)),
        h('button', { 'aria-label': 'Più', onclick: () => cambia({ conteggio: Math.min(99, b.conteggio + 1) }) }, '+'))),
    campo('Marca', 'marca', 'Facoltativa', 60),
    campo('Variante o nota', 'nota', 'Es. alta qualità', 120),
    foglio.errore && h('p', { class: 'errore', role: 'alert' }, foglio.errore),
    principale(foglio.originale ? 'Salva modifiche' : 'Aggiungi alla lista', salvaProdotto),
    foglio.originale && secondario('Togli dalla lista', () => {
      if (salvaOps([{ tipo: 'voce~', voceId: foglio.originale.id, patch: { rimosso: true } }])) chiudiFoglio();
    }, 'pericolo'),
  ];
}

function frequenti(v) {
  const spesso = paginaSpese.frequenti(v).filter((p) => QUANTITA[p.tipo]);
  return spesso.length ? [h('div', { class: 'etichetta' }, 'Comprati spesso'),
    h('div', { class: 'chips' }, spesso.map((p) => h('button', { class: 'chip', onclick: () => apriProdotto(p) }, '+ ' + p.nome))),
    h('div', { class: 'etichetta' }, 'Per reparto')] : [];
}

function corpoReparti() {
  const v = motore.vista();
  return [
    ...frequenti(v),
    h('div', { class: 'griglia' }, REPARTI.map((r) => chip(r, repartoScelto === r, () => { repartoScelto = r; disegnaFoglio(); }))),
    ...catalogoCompleto(v).filter((p) => p.reparto === repartoScelto)
      .map((p) => h('button', { class: 'suggerimento', onclick: () => apriProdotto(p) }, '+ ' + p.nome)),
    repartoScelto === 'Generici' && h('p', { class: 'nota' }, 'Per un prodotto che non c’è, scrivilo nella barra di ricerca e tocca «Crea».'),
  ];
}

function corpoSvuota() {
  const n = foglio.ids.length;
  return [
    h('p', { class: 'nota' }, `${n === 1 ? 'Il prodotto spuntato sparirà' : `I ${n} prodotti spuntati spariranno`} dalla lista di entrambi. Non viene registrata nessuna spesa e non compariranno nello storico.`),
    principale('Togli dalla lista', () => {
      const adesso = new Date().toISOString();
      if (salvaOps(foglio.ids.map((id) => ({ tipo: 'voce~', voceId: id, patch: { archiviato_il: adesso }, soloSePreso: true })))) chiudiFoglio();
    }),
    secondario('Annulla', chiudiFoglio),
  ];
}

function nomeModifica(op) {
  if (op.tipo === 'spesa+') return `spesa ${op.riga.negozio} di ${paginaSpese.euro(op.riga.centesimi)}`;
  if (op.tipo === 'spesa~') return 'correzione di una spesa';
  if (op.tipo === 'allega') return 'prodotti da aggiungere a una spesa';
  return (op.riga && op.riga.nome) || 'modifica';
}

function corpoAccount() {
  const v = motore.vista();
  return [
    h('p', { class: 'nota' }, `Accesso: ${utente.email}`),
    h('p', { class: 'nota' }, `Stato: ${testoStato(v)}`),
    v.stato.messaggio && h('p', { class: 'nota' }, 'Dettaglio: ' + v.stato.messaggio),
    v.scartate.length && h('div', { class: 'errore' },
      h('p', {}, `${v.scartate.length} modifiche rifiutate dal server e non salvate:`),
      v.scartate.map((s) => h('p', {}, `• ${nomeModifica(s.op)}: ${s.motivo}`))),
    v.scartate.length && secondario('Ho letto, cancella gli avvisi', () => motore.svuotaScartate()),
    principale('Sincronizza ora', () => motore.sincronizza()),
    foglio.errore && h('p', { class: 'errore', role: 'alert' }, foglio.errore),
    v.stato.fase === 'accesso' && secondario('Rifai l’accesso', mostraLogin),
    secondario(foglio.conferma ? 'Confermi? Tocca di nuovo per uscire' : 'Esci dall’account', async () => {
      const attuale = foglio;
      if (!attuale.conferma) {
        attuale.conferma = true;
        const n = motore.vista().daInviare;
        attuale.errore = n ? `${n} modifiche non ancora inviate: partiranno al prossimo accesso con questo account.` : '';
        disegnaFoglio();
        return;
      }
      const { error } = await sb.auth.signOut({ scope: 'local' });   // solo questo telefono
      if (error) { attuale.errore = 'Per uscire serve la rete.'; if (foglio === attuale) disegnaFoglio(); return; }
      scrivi('spesa-utente', null);
      mostraLogin();
    }, 'pericolo'),
  ];
}

function disegnaFoglio() {
  if (!foglio) return;
  const scorrimento = $('foglio').scrollTop;
  $('titolo-foglio').textContent = paginaSpese.titoli(foglio) || { prodotto: foglio.bozza && foglio.bozza.nome, reparti: 'Reparti', svuota: 'Togliere i presi?', account: 'Account e sincronizzazione', dove: 'Dove l’hai preso?', volantino: 'Volantino · ' + foglio.negozio }[foglio.tipo];
  const corpo = { prodotto: corpoProdotto, reparti: corpoReparti, svuota: corpoSvuota, account: corpoAccount, dove: corpoDove, volantino: corpoVolantino, ...paginaSpese.corpi }[foglio.tipo]();
  $('corpo-foglio').replaceChildren(...corpo.flat().filter(Boolean));
  $('foglio').scrollTop = scorrimento;
}

const paginaSpese = creaPaginaSpese({
  h, chip, principale, secondario, sceltaNegozio, nuovoId, salvaOps, apriFoglio, chiudiFoglio, disegnaFoglio,
  motore: () => motore, utente: () => utente, foglio: () => foglio,
  ridisegna: () => { ultimaImpronta = ''; mostraSchermata(); },
  // dal riepilogo "Concludi": togliere senza registrare resta possibile
  apriSvuota: () => {
    const ids = motore.vista().voci.filter(nelCarrelloVisibile).map((x) => x.id);
    if (ids.length) apriFoglio({ tipo: 'svuota', ids });
  },
});

/* ---------- eventi ---------- */

$('cerca').addEventListener('input', () => motore && disegnaSuggerimenti(motore.vista()));
$('apri-reparti').addEventListener('click', () => apriFoglio({ tipo: 'reparti' }));
$('stato').addEventListener('click', () => apriFoglio({ tipo: 'account', errore: '', conferma: false }));
$('concludi').addEventListener('click', () => paginaSpese.apriConcludi(filtro === 'Tutti' || filtro === FILTRO_APERTI ? '' : filtro));
$('conflitti').addEventListener('click', () => { const c = motore.vista().conflitti[0]; if (c) paginaSpese.apriConflitto(c.op.opId); });
$('nav-lista').addEventListener('click', () => vaiA('lista'));
$('nav-negozi').addEventListener('click', () => vaiA('negozi'));
$('nav-spese').addEventListener('click', () => vaiA('spese'));
$('chiudi').addEventListener('click', chiudiFoglio);
$('velo').addEventListener('click', (e) => { if (e.target === $('velo')) chiudiFoglio(); });
$('avviso').addEventListener('click', () => { $('avviso').hidden = true; });
$('nucleo-riprova').addEventListener('click', () => motore && motore.sincronizza());
$('nucleo-esci').addEventListener('click', async () => {
  await sb.auth.signOut({ scope: 'local' });
  scrivi('spesa-utente', null);
  mostraLogin();
});

$('modulo-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const bottone = $('entra');
  bottone.disabled = true;
  $('errore-login').textContent = '';
  const { data, error } = await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
  bottone.disabled = false;
  if (error) {
    $('errore-login').textContent = /invalid login/i.test(error.message) ? 'Email o password non corrette.'
      : /fetch|network|load failed|abort/i.test(error.message) ? 'Per il primo accesso serve la rete (controlla anche l’URL in config.js).'
      : error.message;
    return;
  }
  $('password').value = '';
  entra(data.user);
});

// iOS non sincronizza in background: si recupera ogni volta che l'app torna visibile
const riprendi = () => { if (motore && document.visibilityState === 'visible') motore.sincronizza(); };
document.addEventListener('visibilitychange', riprendi);
window.addEventListener('pageshow', riprendi);
window.addEventListener('online', riprendi);
window.addEventListener('offline', riprendi);
// rete di sicurezza se il canale in tempo reale cade o c'è qualcosa in coda
let battiti = 0;
setInterval(() => {
  if (!motore || document.visibilityState !== 'visible') return;
  battiti += 1;
  const v = motore.vista();
  if (v.daInviare || v.stato.fase !== 'ok' || battiti % 3 === 0) motore.sincronizza();
}, 10000);

async function avvia() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  const problema = problemaConfig();
  if (problema) { $('testo-config').textContent = problema; mostra('vista-config'); return; }
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'spesa-accesso' },
    global: { fetch: conTimeout },
  });
  sb.auth.onAuthStateChange((evento) => {
    if (evento === 'SIGNED_OUT') setTimeout(mostraLogin, 0);
  });
  // prima mostro la copia sul telefono (anche senza rete), poi verifico l'accesso
  let ultimo = null;
  try { ultimo = JSON.parse(leggi('spesa-utente')); } catch (_) { /* nessuno */ }
  if (ultimo) entra(ultimo); else mostra('vista-login');
  const { data, error } = await sb.auth.getSession();
  if (data.session) entra(data.session.user);
  else if (!error) mostraLogin();
}

avvia();
