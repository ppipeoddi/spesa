// Calcoli su spese e storico. Nessuna grafica: si possono provare con Node.
export const PRIMA_CHIUSURA = '00000000-0000-0000-0000-000000000000';
export const MASSIMO = 10000000;   // 100.000,00 €

export const chiaveNegozio = (nome) => nome.trim().toLowerCase();

// "23,40" -> 2340. Restituisce null se non è un importo valido.
export function leggiImporto(testo) {
  const m = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(String(testo || '').replace(/[€\s]/g, ''));
  if (!m) return null;
  const centesimi = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
  return centesimi > 0 && centesimi <= MASSIMO ? centesimi : null;
}

export function migliaia(intero) { return String(intero).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
export const decimale = (c) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`;
export const euro = (c) => `${migliaia(Math.floor(c / 100))},${String(c % 100).padStart(2, '0')} €`;

/* ---------- date: sempre stringhe AAAA-MM-GG, calcoli in UTC per non avere sorprese con l'ora legale ---------- */
const due = (n) => String(n).padStart(2, '0');
export const oggiLocale = (d = new Date()) => `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
const inUtc = (iso) => new Date(iso + 'T00:00:00Z');
const daUtc = (d) => d.toISOString().slice(0, 10);
export const dataValida = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') && !Number.isNaN(inUtc(iso).getTime()) && daUtc(inUtc(iso)) === iso && iso >= '2020-01-01';
export const dataItaliana = (iso) => iso.split('-').reverse().join('/');
const piuGiorni = (iso, n) => { const d = inUtc(iso); d.setUTCDate(d.getUTCDate() + n); return daUtc(d); };
const giorniTra = (a, b) => Math.round((inUtc(b) - inUtc(a)) / 86400000);

// inizio del periodo che contiene la data: lunedì della settimana o primo del mese
export function inizioPeriodo(iso, tipo) {
  if (tipo === 'mese') return iso.slice(0, 8) + '01';
  return piuGiorni(iso, -((inUtc(iso).getUTCDay() + 6) % 7));
}
export function spostaPeriodo(inizio, tipo, passi) {
  if (tipo !== 'mese') return piuGiorni(inizio, 7 * passi);
  const d = inUtc(inizio); d.setUTCMonth(d.getUTCMonth() + passi); return daUtc(d);
}
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
export function nomePeriodo(inizio, tipo) {
  if (tipo === 'mese') return `${MESI[Number(inizio.slice(5, 7)) - 1]} ${inizio.slice(0, 4)}`;
  const fine = piuGiorni(inizio, 6);
  return `${inizio.slice(8)}/${inizio.slice(5, 7)} – ${fine.slice(8)}/${fine.slice(5, 7)}/${fine.slice(0, 4)}`;
}
export const nelPeriodo = (s, inizio, tipo) => inizioPeriodo(s.data, tipo) === inizio;

export const valide = (spese) => spese.filter((s) => !s.annullata);
export const perData = (spese) => [...spese].sort((a, b) => b.data.localeCompare(a.data) || String(b.creato_il).localeCompare(String(a.creato_il)));
export const somma = (spese) => spese.reduce((t, s) => t + s.centesimi, 0);

// punta della catena delle chiusure di un negozio: è il "precedente" della prossima
export function ultimaChiusura(spese, negozio) {
  const chiave = chiaveNegozio(negozio);
  const catena = spese.filter((s) => s.origine === 'lista' && chiaveNegozio(s.negozio) === chiave);
  const usate = new Set(catena.map((s) => s.precedente));
  const punte = catena.filter((s) => !usate.has(s.id))
    .sort((a, b) => Date.parse(b.creato_il) - Date.parse(a.creato_il) || b.id.localeCompare(a.id));
  return punte.length ? punte[0].id : PRIMA_CHIUSURA;
}

// stesse spese per negozio, data e importo: forse registrate due volte
export const stessaSpesa = (spese, negozio, data, centesimi) => valide(spese)
  .filter((s) => chiaveNegozio(s.negozio) === chiaveNegozio(negozio) && s.data === data && s.centesimi === centesimi);

// totale del periodo, media dei periodi CONCLUSI (dal primo con una spesa, compresi quelli a zero)
export function riepilogo(spese, tipo, oggi, scelto) {
  const tutte = valide(spese);
  const corrente = inizioPeriodo(oggi, tipo);
  const inizio = scelto || corrente;
  const delPeriodo = tutte.filter((s) => nelPeriodo(s, inizio, tipo));
  let media = null;
  let conclusi = 0;
  if (tutte.length) {
    const primo = inizioPeriodo(tutte.reduce((m, s) => (s.data < m ? s.data : m), tutte[0].data), tipo);
    let totale = 0;
    for (let p = primo; p < corrente; p = spostaPeriodo(p, tipo, 1)) {
      conclusi += 1;
      totale += somma(tutte.filter((s) => nelPeriodo(s, p, tipo)));
    }
    if (conclusi) media = Math.round(totale / conclusi);
  }
  // andamento: gli ultimi 6 periodi, senza andare prima della prima spesa
  const andamento = [];
  const primaData = tutte.reduce((m, s) => (!m || s.data < m ? s.data : m), '');
  for (let i = 0; i < 6; i++) {
    const p = spostaPeriodo(corrente, tipo, -i);
    if (i && (!primaData || p < inizioPeriodo(primaData, tipo))) break;
    andamento.push({ inizio: p, totale: somma(tutte.filter((s) => nelPeriodo(s, p, tipo))), inCorso: i === 0 });
  }
  const negozi = new Map();
  for (const s of delPeriodo) {
    const k = chiaveNegozio(s.negozio);
    const g = negozi.get(k) || { negozio: s.negozio, totale: 0, quante: 0 };
    g.totale += s.centesimi; g.quante += 1; negozi.set(k, g);
  }
  return {
    inizio, corrente, totale: somma(delPeriodo), quante: delPeriodo.length, media, conclusi, andamento,
    negozi: [...negozi.values()].map((g) => ({ ...g, media: Math.round(g.totale / g.quante) })).sort((a, b) => b.totale - a.totale),
  };
}

const semplice = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

// per ogni prodotto: in quanti giorni diversi è stato comprato e ogni quanto
export function prodottiAcquistati(spese) {
  const m = new Map();
  for (const s of perData(valide(spese))) {
    for (const p of s.prodotti || []) {
      const k = semplice(p.nome);
      const g = m.get(k) || { nome: p.nome, reparto: p.reparto, tipo: p.tipo, date: new Set() };
      g.date.add(s.data); m.set(k, g);
    }
  }
  return [...m.values()].map((g) => {
    const date = [...g.date].sort();
    const n = date.length;
    return {
      nome: g.nome, reparto: g.reparto, tipo: g.tipo, acquisti: n, ultimo: date[n - 1],
      ogni: n > 1 ? Math.round(giorniTra(date[0], date[n - 1]) / (n - 1)) : null,
    };
  }).sort((a, b) => b.acquisti - a.acquisti || b.ultimo.localeCompare(a.ultimo) || a.nome.localeCompare(b.nome, 'it'));
}

/* ---------- esportazione ---------- */
// Excel italiano: separatore ";" e virgola decimale. Il testo che sembra una formula viene disinnescato.
function cella(v) {
  let t = String(v === null || v === undefined ? '' : v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
const csv = (righe) => '﻿' + righe.map((r) => r.map(cella).join(';')).join('\r\n') + '\r\n';

export const csvSpese = (spese) => csv([
  ['Data', 'Negozio', 'Importo EUR', 'Origine', 'Numero prodotti', 'Prodotti'],
  ...perData(valide(spese)).reverse().map((s) => [dataItaliana(s.data), s.negozio, decimale(s.centesimi),
    s.origine === 'lista' ? 'dalla lista' : 'al volo', (s.prodotti || []).length, (s.prodotti || []).map((p) => p.nome).join(', ')]),
]);

export const csvProdotti = (spese) => csv([
  ['Data', 'Negozio', 'Prodotto', 'Reparto', 'Formato', 'Pezzi', 'Marca', 'Nota'],
  ...perData(valide(spese)).reverse().flatMap((s) => (s.prodotti || []).map((p) => [dataItaliana(s.data), s.negozio, p.nome,
    p.reparto, p.quantita, p.conteggio, p.marca, p.nota])),
]);
