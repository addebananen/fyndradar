// Ren logik utan DOM, så att den går att testa.
export const CATS = [
  ['tv', 'TV', 'tv', ['tv', 'teve', 'oled', 'qled', 'miniled', 'projektor']],
  ['hogtalare', 'Högtalare', 'speaker', ['högtalare', 'soundbar', 'subwoofer', 'förstärkare', 'skivspelare', 'hifi', 'sonos', 'klipsch']],
  ['horlurar', 'Hörlurar', 'headphones', ['hörlurar', 'headset', 'airpods', 'earbuds', 'lurar']],
  ['dator', 'Datorer', 'cpu', ['dator', 'laptop', 'macbook', 'grafikkort', 'processor', 'ssd', 'rtx', 'ryzen']],
  ['skarm', 'Skärmar', 'monitor', ['skärm', 'monitor', 'ultrawide', 'datorskärm']],
  ['mobil', 'Mobil och klocka', 'smartphone', ['mobil', 'telefon', 'iphone', 'galaxy', 'pixel', 'klocka', 'smartwatch', 'surfplatta', 'ipad']],
  ['spel', 'Gaming', 'gamepad-2', ['spel', 'ps5', 'playstation', 'xbox', 'switch', 'nintendo', 'kontroll']],
  ['gitarr', 'Gitarr och bas', 'guitar', ['gitarr', 'elgitarr', 'bas', 'elbas', 'stratocaster', 'telecaster', 'gibson', 'fender', 'pedal', 'gitarrförstärkare']],
  ['keys', 'Synt och piano', 'keyboard-music', ['synt', 'synth', 'piano', 'digitalpiano', 'keyboard', 'midi', 'klaviatur']],
  ['trum', 'Trummor', 'drum', ['trummor', 'trumset', 'cajon', 'cymbal', 'virvel']],
  ['studio', 'Studio', 'mic-vocal', ['mikrofon', 'ljudkort', 'studiomonitor', 'studio', 'mixer', 'mixerbord']],
  ['sang', 'Sängar', 'bed-double', ['säng', 'kontinentalsäng', 'ramsäng', 'madrass', 'bäddmadrass']],
  ['mobler', 'Möbler', 'sofa', ['möbel', 'möbler', 'soffa', 'fåtölj', 'stol', 'bord', 'skrivbord', 'hylla', 'tv-bänk', 'matbord']],
  ['hem', 'Hem och kök', 'house', ['dammsugare', 'robotdammsugare', 'kaffe', 'espresso', 'kaffemaskin', 'airfryer', 'lampa', 'hue', 'tvättmaskin', 'kylskåp']],
  ['foto', 'Kamera', 'camera', ['kamera', 'objektiv', 'drönare', 'gopro']],
  ['ovrigt', 'Övrigt', 'package', []],
];
export const cat = id => CATS.find(c => c[0] === id) || CATS[CATS.length - 1];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const num = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
export const kr = n => num(n) + '\u00a0kr';
export const off = d => (d.ref_price > d.price ? Math.round(100 * (1 - d.price / d.ref_price)) : 0);
// Exakt procent med en decimal, alltid räknad från priserna och aldrig hämtad från annonsen.
export const pct = d => (d.ref_price > d.price ? (100 * (1 - d.price / d.ref_price)).toFixed(1).replace('.', ',') : '0') + '\u00a0%';
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const LEVEL = {super: 'Toppfynd', good: 'Bra pris', ok: 'Okej pris'};
export const REF = {avg30: 'snittet senaste månaden', prev_low: 'butikens lägsta senaste 30 dagarna', store_before: 'butikens förepris'};
export const REF_SHORT = {avg30: 'Snittpris', prev_low: 'Lägsta 30 dagar', store_before: 'Butikens förepris'};

// Samma regler som fynd.score i databasen, uppdelat så att appen kan visa varför: [rubrik, förklaring, poäng, max].
export function scoreParts(d) {
  const w = {store_before: .6, prev_low: .8}[d.ref_kind] ?? 1, share = d.ref_price ? Math.max(0, 1 - d.price / d.ref_price) : 0;
  const low = d.low_price, atLow = low && d.price <= low, near = low && d.price <= low * 1.03;
  return [
    ['Rabatt', d.ref_price ? `${pct(d)} under ${REF[d.ref_kind]}${w < 1 ? `. Räknas till ${w * 100} %, eftersom butiken själv anger jämförelsen` : ''}` : 'Inget jämförelsepris hittades', Math.round(70 * Math.min(1, share / .5) ** .6 * w), 70],
    ['Lägsta pris', atLow ? 'Så här billig har den inte varit tidigare, av det vi har sett' : near ? `${kr(d.price - low)} från det lägsta vi har sett` : low ? `Har kostat ${kr(low)}` : 'Inget tidigare lägstapris är känt', atLow ? 20 : near ? 12 : 0, 20],
    ['Jämförbarhet', d.stores >= 3 ? `${d.stores} butiker att jämföra mellan` : 'Färre än tre butiker att jämföra mellan', d.stores >= 3 ? 10 : 0, 10],
  ];
}
// Hur mycket man kan lita på procentsatsen.
export function trust(d) {
  if (d.warn) return ['low', 'Osäkert pris', d.warn];
  if (!d.ref_price) return ['low', 'Går inte att bedöma', 'Det finns inget jämförelsepris, så vi vet inte hur bra priset är.'];
  if (d.ref_kind === 'avg30' && d.stores >= 3) return ['high', 'Säker jämförelse', `Räknas mot snittpriset i ${d.stores} butiker den senaste månaden${d.confirmed ? ', och priset är kontrollerat på produktsidan' : ''}.`];
  if (d.ref_kind === 'store_before') return ['low', 'Butikens egen siffra', 'Förepriset kommer från butiken och har inte gått att kontrollera mot andra.'];
  return ['mid', 'Rimlig jämförelse', d.ref_kind === 'prev_low' ? 'Butiken måste enligt lag visa sitt lägsta pris från de senaste 30 dagarna, men andra butiker är inte jämförda.' : 'Snittet bygger på färre än tre butiker.'];
}

export function hasWords(hay, phrases) {
  hay = hay.toLowerCase();
  const word = w => (w.length >= 4 ? hay.includes(w) : new RegExp('(^|[^\\p{L}\\p{N}_])' + w.replace(/[^\p{L}\p{N}]/gu, '\\$&'), 'u').test(hay));
  return !phrases.length || phrases.some(p => p.trim() && p.toLowerCase().trim().split(/\s+/).every(word));
}
export const fits = (w, d) => (!w.max_price || d.price <= w.max_price) && (!w.category || w.category === d.category)
  && hasWords(d.title + ' ' + (d.tags || []).join(' '), w.keywords || []);

const FILL = /^(jag|vill|ha|en|ett|den|det|just|nu|ny|nytt|nya|bra|billig|billigt|billiga|köpa|letar|efter|söker|typ|mig|till|för|på|av|med|och|som|kr|kronor|spänn|sek)$/;
// "LG OLED 55 under 12 000" blir kategori, sökord och maxpris.
export function parseQuick(input) {
  let s = ' ' + input.trim() + ' ', max = null;
  s = s.replace(/\s(?:under|max|högst|<|upp till|för|billigare än)\s*(\d[\d\s.]*)\s*(k|tusen|tkr)?(?:\s*(?:kr|kronor|spänn|:-|sek))?(?=\s)/i, (_, n, k) => {
    max = Number(n.replace(/[\s.]/g, '')) * (k ? 1000 : 1) || null; return ' ';
  });
  const words = s.trim().split(/\s+/).filter(Boolean), low = words.map(w => w.toLowerCase());
  const hit = (c, w) => c[3].some(k => w === k || (k.length >= 4 && w.includes(k)) || (w.length >= 4 && k.startsWith(w)));
  let category = null;
  for (const c of CATS) if (low.some(w => hit(c, w))) { category = c[0]; break; }
  const generic = w => FILL.test(w) || (category && (cat(category)[3].slice(0, 2).includes(w) || cat(category)[1].toLowerCase() === w));
  const rest = words.filter((_, i) => !generic(low[i]));
  const title = (rest.length ? rest : words.filter((_, i) => !FILL.test(low[i]))).join(' ') || input.trim();
  return {title: title.charAt(0).toUpperCase() + title.slice(1), category, keywords: rest.length ? [rest.join(' ').toLowerCase()] : [], max_price: max};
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
