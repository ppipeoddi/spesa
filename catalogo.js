// Catalogo base. Puoi modificarlo liberamente (poi cambia VERSIONE in sw.js).
// tipo: banco (grammi) · peso (kg o pezzi) · pacco · liquido · pezzi
export const REPARTI = ['Ortofrutta','Macelleria','Pescheria','Salumi e formaggi','Latticini e uova',
  'Pane e forno','Dispensa','Colazione e dolci','Surgelati','Bevande','Cura persona','Casa e pulizia','Generici'];

// i negozi sempre in vista; gli altri si aggiungono dall'app
export const NEGOZI = ['Conad','Despar','Lidl','Eurospin','Altro'];

// pagine ufficiali dei volantini, controllate il 30/11/2026. Dall'app si può salvare quella del proprio punto vendita.
export const VOLANTINI = {
  Conad: 'https://www.conad.it/ricerca-negozi',
  Despar: 'https://www.despar.com/volantini',   // Despar Centro Sud
  Lidl: 'https://www.lidl.it/c/volantino-lidl/s10018048',
  Eurospin: 'https://www.eurospin.com/it-it/volantino/',
};

export const QUANTITA = {
  banco: ['100 g','200 g','300 g','500 g'],
  peso: ['0,5 kg','1 kg','2 kg','a pezzi'],
  pacco: ['250 g','500 g','700 g','1 kg'],
  liquido: ['0,5 l','1 l','1,5 l','2 l'],
  pezzi: [],
};

const gruppo = (reparto, righe) => righe.split(';').map((r) => {
  const [nome, tipo] = r.split(':');
  return { nome: nome.trim(), reparto, tipo: tipo.trim() };
});

export const CATALOGO = [
  ...gruppo('Ortofrutta', 'Mele:peso;Banane:peso;Arance:peso;Mandarini:peso;Limoni:peso;Pere:peso;Pomodori:peso;Zucchine:peso;Melanzane:peso;Peperoni:peso;Patate:peso;Cipolle:peso;Carote:peso;Aglio:pezzi;Insalata:pezzi;Spinaci:peso;Broccoli:peso;Finocchi:peso;Funghi:peso'),
  ...gruppo('Macelleria', 'Petto di pollo:banco;Cosce di pollo:banco;Fesa di tacchino:banco;Macinato:banco;Fettine di vitello:banco;Bistecche:banco;Lonza di maiale:banco;Salsiccia:banco;Hamburger:pezzi'),
  ...gruppo('Pescheria', 'Orata:peso;Spigola:peso;Alici:peso;Salmone:banco;Merluzzo:banco;Pesce spada:banco;Calamari:peso;Gamberi:peso;Cozze:peso'),
  ...gruppo('Salumi e formaggi', 'Prosciutto cotto:banco;Prosciutto crudo:banco;Mortadella:banco;Salame:banco;Bresaola:banco;Fesa di tacchino affettata:banco;Provola:banco;Caciocavallo:banco;Pecorino:banco;Parmigiano:banco;Mozzarella:pezzi;Ricotta:pezzi;Formaggio spalmabile:pezzi'),
  ...gruppo('Latticini e uova', 'Latte:liquido;Uova:pezzi;Yogurt:pezzi;Burro:pezzi;Panna da cucina:pezzi'),
  ...gruppo('Pane e forno', 'Pane:peso;Pan bauletto:pezzi;Panini:pezzi;Piadine:pezzi;Grissini:pezzi;Fette biscottate:pezzi;Lievito:pezzi'),
  ...gruppo('Dispensa', 'Pasta:pacco;Riso:pacco;Farina:pacco;Passata di pomodoro:pacco;Pelati:pezzi;Tonno:pezzi;Legumi in scatola:pezzi;Lenticchie:pacco;Olio extravergine:liquido;Olio di semi:liquido;Aceto:liquido;Sale:pacco;Zucchero:pacco;Spezie:pezzi;Dado:pezzi'),
  ...gruppo('Colazione e dolci', 'Caffè:pacco;Biscotti:pacco;Cereali:pacco;Marmellata:pezzi;Crema spalmabile:pezzi;Miele:pezzi;Merendine:pezzi;Cioccolato:pezzi;Tè:pezzi'),
  ...gruppo('Surgelati', 'Piselli surgelati:pacco;Spinaci surgelati:pacco;Minestrone:pacco;Bastoncini di pesce:pezzi;Pizza surgelata:pezzi;Gelato:pezzi'),
  ...gruppo('Bevande', 'Acqua:liquido;Succo di frutta:liquido;Bibite:liquido;Birra:pezzi;Vino:pezzi'),
  ...gruppo('Cura persona', 'Dentifricio:pezzi;Spazzolino:pezzi;Shampoo:pezzi;Bagnoschiuma:pezzi;Sapone mani:pezzi;Deodorante:pezzi;Assorbenti:pezzi;Rasoi:pezzi'),
  ...gruppo('Casa e pulizia', 'Detersivo piatti:pezzi;Detersivo lavatrice:pezzi;Ammorbidente:pezzi;Candeggina:pezzi;Sgrassatore:pezzi;Spugne:pezzi;Carta igienica:pezzi;Carta da cucina:pezzi;Sacchi spazzatura:pezzi;Pellicola e alluminio:pezzi'),
];
