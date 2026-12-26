// Ren logik utan DOM, så att den går att testa.
export const CATS = [
  ['tv', 'TV', 'tv', ['tv', 'teve', 'oled', 'qled', 'miniled', 'projektor']],
  ['surround', 'Hemmabio', 'clapperboard', ['surround', 'hemmabio', 'hemmabiopaket', 'högtalarpaket', 'biopaket', 'surroundpaket', 'surroundsystem', 'atmos', 'hemmabioförstärkare', 'receiver']],
  ['hogtalare', 'Högtalare', 'speaker', ['högtalare', 'soundbar', 'subwoofer', 'förstärkare', 'skivspelare', 'hifi', 'sonos', 'klipsch', 'bluetooth-högtalare']],
  ['horlurar', 'Hörlurar', 'headphones', ['hörlurar', 'headset', 'airpods', 'earbuds', 'lurar']],
  ['dator', 'Datorer', 'cpu', ['dator', 'laptop', 'macbook', 'grafikkort', 'processor', 'ssd', 'rtx', 'ryzen', 'tangentbord', 'datormus']],
  ['skarm', 'Skärmar', 'monitor', ['skärm', 'monitor', 'ultrawide', 'datorskärm']],
  ['mobil', 'Mobil och klocka', 'smartphone', ['mobil', 'telefon', 'iphone', 'galaxy', 'pixel', 'klocka', 'smartwatch', 'surfplatta', 'ipad']],
  ['spel', 'Gaming', 'gamepad-2', ['spel', 'ps5', 'playstation', 'xbox', 'switch', 'nintendo', 'kontroll']],
  ['gitarr', 'Gitarr och bas', 'guitar', ['gitarr', 'elgitarr', 'akustisk gitarr', 'bas', 'elbas', 'stratocaster', 'telecaster', 'gibson', 'fender', 'pedal', 'gitarrförstärkare', 'basförstärkare']],
  ['keys', 'Synt och piano', 'keyboard-music', ['synt', 'synth', 'piano', 'digitalpiano', 'keyboard', 'midi', 'klaviatur']],
  ['trum', 'Trummor', 'drum', ['trummor', 'trumset', 'cajon', 'cymbal', 'virvel']],
  ['studio', 'Studio', 'mic-vocal', ['mikrofon', 'ljudkort', 'studiomonitor', 'studio', 'mixer', 'mixerbord']],
  ['sang', 'Sängar', 'bed-double', ['säng', 'kontinentalsäng', 'ramsäng', 'madrass', 'bäddmadrass']],
  ['mobler', 'Möbler', 'sofa', ['möbel', 'möbler', 'soffa', 'spelstol', 'gamingstol', 'kontorsstol', 'fåtölj', 'stol', 'bord', 'skrivbord', 'bokhylla', 'hylla', 'tv-bänk', 'matbord']],
  ['lampor', 'Lampor', 'lamp', ['lampa', 'lampor', 'bordslampa', 'golvlampa', 'taklampa', 'vägglampa', 'hänglampa', 'pendel', 'plafond', 'belysning', 'hue']],
  ['inredning', 'Inredning', 'armchair', ['inredning', 'matta', 'mattor', 'spegel', 'vas', 'kudde', 'pläd', 'gardin', 'gardiner', 'tavla', 'ljusstake', 'kruka', 'väggklocka']],
  ['kok', 'Kök och knivar', 'chef-hat', ['kök', 'kniv', 'knivar', 'knivset', 'köksknivar', 'kockkniv', 'santoku', 'stekpanna', 'kastrull', 'gryta', 'skärbräda', 'bestick', 'porslin']],
  ['hem', 'Hushåll', 'house', ['dammsugare', 'robotdammsugare', 'kaffe', 'espresso', 'kaffemaskin', 'airfryer', 'tvättmaskin', 'kylskåp']],
  ['foto', 'Kamera', 'camera', ['kamera', 'objektiv', 'drönare', 'gopro']],
  ['ovrigt', 'Övrigt', 'package', []],
];
// Startsidans avdelningar, i den ordning de visas.
export const GROUPS = [
  ['hemmet', 'Till nya hemmet', ['mobler', 'sang', 'lampor', 'inredning', 'kok', 'hem']],
  ['teknik', 'Dator, skärm och tv', ['dator', 'skarm', 'tv', 'spel', 'mobil', 'foto']],
  ['ljud', 'Ljud och hemmabio', ['surround', 'hogtalare', 'horlurar']],
  ['musik', 'Instrument och studio', ['gitarr', 'keys', 'trum', 'studio']],
  ['mer', 'Mer', ['ovrigt']],
];
export const inFilter = (f, c) => (f.startsWith('g:') ? !!GROUPS.find(g => g[0] === f.slice(2))?.[2].includes(c) : f === c);
export const cat = id => CATS.find(c => c[0] === id) || CATS[CATS.length - 1];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const num = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
export const kr = n => num(n) + '\u00a0kr';
export const off = d => (d.ref_price > d.price ? Math.round(100 * (1 - d.price / d.ref_price)) : 0);
// Exakt procent med en decimal, alltid räknad från priserna och aldrig hämtad från annonsen.
export const pct = d => (d.ref_price > d.price ? (100 * (1 - d.price / d.ref_price)).toFixed(1).replace('.', ',') : '0') + '\u00a0%';
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const LEVEL = {super: 'Toppfynd', good: 'Bra pris', ok: 'Okej pris'};
export const refName = d => ({avg30: 'PriceRunners jämförpris', prev_low: 'butikens lägsta senaste 30 dagarna', own: 'det lägsta appen har sett senaste 30 dagarna', store_before: 'butikens förepris', rrp: 'leverantörens rekommenderade pris'}[d.ref_kind]);
export const REF_SHORT = {avg30: 'Jämförpris', prev_low: 'Lägst 30 dagar', own: 'Lägst 30 dagar', store_before: 'Förepris', rrp: 'Rek. pris'};
// Går det att bevisa att priset har sänkts? Butikens förepris och rekommenderade priser är inga bevis.
export const proven = d => ['avg30', 'prev_low', 'own'].includes(d.ref_kind);
export const shops = d => d.stores + (d.stores_plus ? '+' : '') + (d.stores === 1 ? '\u00a0butik' : '\u00a0butiker');
export const shop = d => (d.store === 'PriceRunner' ? null : d.store); // PriceRunner är ingen butik
export const CAP = 64;

// Samma regler som fynd.score i databasen, uppdelat så att appen kan visa varför: [rubrik, förklaring, poäng, max].
export function scoreParts(d) {
  const w = {rrp: .35, store_before: .5, prev_low: .9}[d.ref_kind] ?? 1, why = {rrp: 'det inte säger vad varan har kostat i butiken', store_before: 'det inte går att kontrollera', prev_low: 'uppgiften kommer från butiken själv'}[d.ref_kind], share = d.ref_price ? Math.max(0, 1 - d.price / d.ref_price) : 0;
  const low = d.low_price, atLow = low && d.price <= low, near = low && d.price <= low * 1.03;
  return [
    ['Rabatt', d.ref_price ? `${pct(d)} under ${refName(d)}${w < 1 ? `. Räknas till ${Math.round(w * 100)} %, eftersom ${why}` : ''}` : 'Inget jämförelsepris hittades', Math.round(70 * Math.min(1, share / .5) ** .6 * w), 70],
    ['Lägsta pris', !low ? 'Inget tidigare lägstapris är känt' : d.price < low ? `Lägre än det tidigare lägsta, ${kr(low)}` : atLow ? 'Samma som det lägsta vi känner till' : near ? `${kr(d.price - low)} från det lägsta vi känner till, ${kr(low)}` : `Har kostat ${kr(low)}`, atLow ? 20 : near ? 12 : 0, 20],
    ['Jämförbarhet', d.stores >= 3 ? `${shops(d)} säljer varan` : 'Färre än tre butiker säljer varan, eller okänt antal', d.stores >= 3 ? 10 : 0, 10],
  ];
}
// Hur mycket man kan lita på procentsatsen. Priset och lagret är alltid lästa från butikens egen sida.
export function trust(d) {
  if (d.warn) return ['low', 'Läs det här först', d.warn];
  if (d.ref_kind === 'rrp') return ['mid', 'Ingen bevisad rea', 'Butiken jämför med leverantörens rekommenderade pris, inte med vad varan har kostat hos dem. Den kan ha haft samma pris länge.'];
  if (d.ref_kind === 'store_before') return ['mid', 'Rabatten går inte att bekräfta', 'Butiken visar ett förepris men ingen prishistorik. Appen sparar priset varje dag och vet efter en månad vad varan brukar kosta.'];
  if (d.ref_kind === 'own') return ['high', 'Sänkningen är bekräftad', 'Appen har följt priset i minst en månad. Det har inte varit så här lågt de senaste 30 dagarna.'];
  if (d.ref_kind === 'prev_low') return ['high', 'Sänkningen är bekräftad', 'Priset är lägre än butikens lägsta under 30 dagar före rean. Den uppgiften måste butiken visa enligt lag.'];
  if (d.stores >= 3) return ['high', 'Sänkningen är bekräftad', `Priset är lägre än vad varan har kostat de senaste 30 dagarna enligt PriceRunner. ${shops(d)} säljer den.`];
  return ['mid', 'Rimlig jämförelse', 'Priset är lägre än de senaste 30 dagarna enligt PriceRunner, men få butiker säljer varan.'];
}
// Hur priset står sig över tid. Vet appen inte vad varan kostade för ett år sedan säger den det, i stället för att låta 30 dagar se ut som mer.
export function standing(d, now = new Date()) {
  const age = p => (now - new Date(p[0] + 'T12:00')) / 864e5, h = d.history || [], year = h.filter(p => age(p) >= 330).at(-1)?.[1] ?? null;
  const ever = d.low_price && /PriceRunner/.test(d.low_note || '') ? Math.min(d.low_price, d.price) : null, d30 = ['prev_low', 'own', 'avg30'].includes(d.ref_kind) ? d.ref_price : null;
  const rows = [['Nu', d.price], [d.ref_kind === 'avg30' ? 'Senaste 30 dagarna, enligt PriceRunner' : 'Lägst senaste 30 dagarna', d30], ['För ett år sedan', year], ['Lägst någonsin', ever]];
  if (ever && d.price <= ever) return {level: 'high', short: 'Lägsta någonsin', title: 'Lägsta priset någonsin', text: 'PriceRunner har aldrig sett ett lägre pris på varan. Är modellen ny finns det inget pris från i fjol.', rows};
  if (year && d.price < year) return {level: 'high', short: 'Billigare än i fjol', title: `${kr(year - d.price)} billigare än i fjol`, text: 'Appen har själv följt priset i nästan ett år.', rows};
  if (year) return {level: 'low', short: 'Inte billigare än i fjol', title: 'Inte billigare än i fjol', text: `Varan kostade ${kr(year)} för ungefär ett år sedan. Rean är alltså inget ovanligt pris.`, rows};
  if (ever && d.price <= ever * 1.05) return {level: 'high', short: 'Nära lägsta någonsin', title: 'Nära lägsta priset någonsin', text: `Det lägsta kända priset är ${kr(ever)}, alltså ${kr(d.price - ever)} lägre än nu. Är modellen ny finns det inget pris från i fjol.`, rows};
  if (d30) return {level: 'mid', short: 'Okänt mot i fjol', title: 'Sänkt nu, men okänt mot i fjol', text: 'Priset är lägre än de senaste 30 dagarna. Ingen källa säger vad varan kostade för ett år sedan, så den kan ha varit lika billig förut.', rows};
  return {level: 'mid', short: 'Går inte att bedöma', title: 'Går inte att säga om det är billigt', text: 'Det finns bara butikens eget jämförpris och ingen prishistorik.', rows};
}
// Varför ett sparat fynd inte går att köpa till det priset just nu.
export const why = d => (d.stock === 'out' ? 'Slut i lager' : d.flat ? 'Samma pris i en månad, ingen rea' : d.ref_price && d.price >= d.ref_price ? 'Rean är slut' : 'Inte bekräftat just nu');

// Samma regler som fynd.has_words: längre ord får stå mitt i ett ord, korta måste börja ett ord,
// och en siffra i kanten får inte sitta ihop med fler siffror ("65" finns inte i "165").
export function hasWords(hay, phrases) {
  hay = hay.toLowerCase().replace(/×/g, 'x');
  const word = w => new RegExp((/^\d/.test(w) ? '(^|[^0-9])' : w.length < 4 && !/\d/.test(w) ? '(^|[^\\p{L}\\p{N}_])' : '') + w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + (/\d$/.test(w) ? '([^0-9]|$)' : ''), 'u').test(hay);
  const words = p => p.toLowerCase().replace(/×/g, 'x').trim().split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
  return !phrases.length || phrases.some(p => { const ws = words(p); return ws.length > 0 && ws.every(word); });
}
export const fits = (w, d) => (!w.max_price || d.price <= w.max_price) && (!w.category || w.category === d.category)
  && hasWords(d.title + ' ' + (d.tags || []).join(' '), w.keywords || []);

const LEAD = /^((hej|jag|vill|ha|skulle|behöver|köpa|letar|efter|söker|hitta|bevaka|en|ett|någon|något|ny|nytt|nya|bra|billig|billigt|billiga)\s+)+/i, TAIL = /\s+(just nu|nu|tack|snart)$/i;
const BRAND = 'lg sony samsung philips tcl hisense panasonic xiaomi apple iphone ipad macbook airpods google pixel oneplus jbl bose sonos klipsch marshall denon yamaha kef jamo dynavoice triangle svs sennheiser beyerdynamic akg focal genelec krk adam rode shure focusrite audient fender squier gibson epiphone ibanez prs gretsch hagström taylor martin cort schecter esp eastman boss roland korg moog arturia novation behringer nord akai casio pearl tama ludwig zildjian sabian paiste alesis asus acer msi lenovo hp dell alienware corsair logitech razer steelseries nintendo playstation xbox switch garmin fitbit oled qled miniled stratocaster telecaster precision jazzmaster särö hilding jensen hästens tempur ikea mio roborock dreame dyson ninja'.split(' ');
// Ord som betyder hela kategorin, eller som bara beskriver smak, blir inga krav.
const LOOSE = 'tv teve tvn högtalare hörlurar lurar dator datorer datorn skärm skärmar monitor datorskärm mobil mobiltelefon telefon gitarr gitarrer trummor säng sängar möbel möbler kamera stor stort stora liten litet fin fint skön skönt mjuk hård snygg bekväm svart vit grå brun beige grön blå röd tum cm och eller samt helst gärna minst tums från hos runt cirka ungefär storlek'.split(' ');
// "LG OLED 55 under 12 000" blir kategori, sökord och maxpris. "till vardagsrummet" är sammanhang och blir inget krav.
export function parseQuick(input) {
  let s = ' ' + input.trim() + ' ', max = null;
  s = s.replace(/\s(?:för\s+)?(?:under|max|högst|<|upp till|billigare än|för)\s*(\d[\d\s.]*)\s*(k|tusen|tkr)?(?:\s*(?:kr|kronor|spänn|:-|sek))?(?=\s)/i, (_, n, k) => {
    max = Number(n.replace(/[\s.]/g, '')) * (k ? 1000 : 1) || null; return ' ';
  });
  if (!max) s = s.replace(/\s(\d[\d\s.]*)\s*(?:kr|kronor|spänn|:-|sek)(?=\s)/i, (_, n) => { max = Number(n.replace(/[\s.]/g, '')) || null; return ' '; });
  const title = s.trim().replace(/\s+/g, ' ').replace(LEAD, '').replace(TAIL, '').trim() || input.trim();
  const core = title.replace(/tv[ -]bänk/i, 'tv-bänk').replace(/\s(till|i|åt|för|vid|på|under|med)\s.*$/i, '');
  const low = core.split(' ').map(w => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''));
  let category = null, best = 0; // längsta träffen vinner, så "datorskärm" är en skärm och inte en dator
  for (const w of low) for (const c of CATS) for (const k of c[3]) {
    const n = w === k ? k.length + 20 : k.length >= 4 && w.includes(k) ? k.length : 0;
    if (n > best) { best = n; category = c[0]; }
  }
  const stem = w => (w.length >= 6 && !/\d/.test(w) && !BRAND.includes(w) && !CATS.some(c => c[3].includes(w)) ? w.replace(/(er|ar|or)$/, '') : w);
  const clean = t => t.split(' ').map(w => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''));
  const extra = clean(title).slice(low.length).filter(w => /\d/.test(w) || BRAND.includes(w)); // "TV på 65 tum": storlek och märke gäller även efter på, i och med
  const must = [...low.filter(w => w && !LOOSE.includes(w)).map(stem), ...extra];
  return {title: cap(title), category, keywords: must.length ? [must.join(' ')] : [], max_price: max};
}

const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const clock = d => new Date(d).toLocaleTimeString('sv-SE', {hour: '2-digit', minute: '2-digit'});
export function when(t, now = new Date()) {
  const d = new Date(t), n = Math.round((day(d) - day(now)) / 864e5);
  if (n === 0) return 'i dag ' + clock(d);
  if (n === -1) return 'i går ' + clock(d);
  if (n === 1) return 'i morgon ' + clock(d);
  return d.toLocaleDateString('sv-SE', {day: 'numeric', month: 'short'}).replace('.', '') + ' ' + clock(d);
}
export function nextScan(times, now = new Date()) {
  const all = (times || []).flatMap(t => [0, 1].map(k => { const [h, m] = t.split(':'); const d = day(now); d.setDate(d.getDate() + k); d.setHours(+h, +m); return d; }));
  return all.filter(d => d > now).sort((a, b) => a - b)[0] || null;
}
export function remindTimes(d, now = new Date()) {
  const at = (k, h) => { const x = day(now); x.setDate(x.getDate() + k); x.setHours(h); return x; };
  const out = [['Om tre timmar', new Date(+now + 3 * 36e5)]];
  if (now.getHours() < 18) out.push(['I kväll 19:00', at(0, 19)]);
  out.push(['I morgon 09:00', at(1, 9)]);
  if (d.ends_at && new Date(d.ends_at) - now > 30 * 36e5) out.push(['Dygnet innan det går ut', new Date(new Date(d.ends_at) - 864e5)]);
  return out;
}
