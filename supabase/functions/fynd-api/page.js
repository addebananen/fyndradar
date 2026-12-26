// Läser pris, lager och bild ur en butiks produktsida. Bara uppgifter som butiken själv märkt upp för maskiner används.
// Är något tvetydigt (flera varianter med olika pris, två källor som säger olika) blir priset null: hellre inget än fel.
const ENT = {quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ', aring: 'å', auml: 'ä', ouml: 'ö', Aring: 'Å', Auml: 'Ä', Ouml: 'Ö'};
export const plain = s => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m).replace(/\s+/g, ' ').trim();
const arr = v => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const is = (o, t) => arr(o?.['@type']).some(x => String(x).replace(/^.*\//, '') === t);
const money = v => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[\s\u00a0]/g, '').replace(/kr|sek|:-/gi, '').replace(/,(\d{1,2})$/, '.$1').replace(/[,](?=\d{3})/g, '')); return n > 0 && n < 1e7 ? Math.round(n) : null; };
const attr = (tag, n) => { const m = tag.match(new RegExp(`\\s${n}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')); return m ? plain(m[2] ?? m[3]) : null; };

const IN = /^(InStock|LimitedAvailability|OnlineOnly)$/, OUT = /^(OutOfStock|SoldOut|Discontinued|BackOrder|PreOrder|PreSale|InStoreOnly|MadeToOrder|Reserved)$/;
const stockOf = v => { const s = String(v ?? '').replace(/^.*\//, '').replace(/[\s_-]/g, ''), n = {instock: 'InStock', outofstock: 'OutOfStock', soldout: 'SoldOut', discontinued: 'Discontinued', preorder: 'PreOrder', backorder: 'BackOrder'}[s.toLowerCase()] || s; return IN.test(n) ? 'in' : OUT.test(n) ? 'out' : null; };

function ldNodes(html) {
  const out = [], walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { out.push(o); walk(o['@graph']); walk(o.mainEntity); walk(o.hasVariant); } };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const t = m[1].trim().replace(/^<!--|-->$/g, '').replace(/^\/\*.*?\*\/|\/\*.*?\*\/$/g, '');
    try { walk(JSON.parse(t)); } catch { try { walk(JSON.parse(t.replace(/[\u0000-\u001f]+/g, ' '))); } catch { /* trasig märkning */ } }
  }
  return out;
}
function offersOf(p) {
  const flat = arr(p.offers).flatMap(o => (is(o, 'AggregateOffer') && o.offers ? arr(o.offers) : [o])).filter(o => o && (!o.priceCurrency || o.priceCurrency === 'SEK'));
  return flat.flatMap(o => {
    const sp = arr(o.priceSpecification), old = sp.find(s => /Strikethrough|ListPrice|SRP|MSRP/i.test(String(s.priceType || ''))), now = sp.find(s => s !== old && (!s.priceCurrency || s.priceCurrency === 'SEK'));
    if (is(o, 'AggregateOffer')) { const lo = money(o.lowPrice ?? o.price), hi = money(o.highPrice); return [{price: hi && hi !== lo ? null : lo, many: !!hi && hi !== lo, stock: stockOf(o.availability)}]; }
    return [{price: money(o.price) ?? money(now?.price), before: money(old?.price), stock: stockOf(o.availability), used: /Used|Refurbished|Damaged/i.test(String(o.itemCondition || '')), url: o.url}];
  });
}
const same = a => new Set(a).size === 1;

export function readPage(html, url) {
  const abs = u => { try { const x = new URL(String(u), url); return x.protocol === 'https:' ? x.href : x.protocol === 'http:' ? x.href.replace('http:', 'https:') : null; } catch { return null; } };
  const metas = {}; for (const t of html.match(/<meta\s[^>]*>/gi) || []) { const k = attr(t, 'property') || attr(t, 'name') || attr(t, 'itemprop'), v = attr(t, 'content'); if (k && v && !(k.toLowerCase() in metas)) metas[k.toLowerCase()] = v; }
  const r = {name: null, price: null, before: null, low30: null, stock: null, image: null, descr: null, rating: null, rating_n: null, used: false, note: null};
  const nodes = ldNodes(html), prods = nodes.filter(n => is(n, 'Product') && n.offers), group = nodes.find(n => is(n, 'ProductGroup')), here = new URL(url), hit = u => { const x = abs(u); return x && x.replace(/[#?].*$/, '').replace(/\/$/, '') === here.href.replace(/[#?].*$/, '').replace(/\/$/, ''); };
  const exact = prods.filter(p => { const x = abs(p.url || offersOf(p)[0]?.url || ''); return x && here.search && x.replace(/#.*$/, '') === here.href; });
  const own = exact.length ? exact : group ? prods : prods.length > 1 ? (prods.filter(p => hit(p.url) || hit(p['@id']) || offersOf(p).some(o => hit(o.url))).slice(0, 1)[0] ? prods.filter(p => hit(p.url) || hit(p['@id']) || offersOf(p).some(o => hit(o.url))) : prods.slice(0, 1)) : prods;
  const p = own[0] || nodes.find(n => is(n, 'Product')) || group;
  if (own.length) {
    const os = own.flatMap(offersOf), prices = os.map(o => o.price).filter(Boolean);
    if (os.some(o => o.many) || (prices.length && !same(prices))) r.note = 'Flera varianter med olika pris på samma sida';
    else if (prices.length) { r.price = prices[0]; r.before = os.find(o => o.before)?.before ?? null; }
    const st = os.map(o => o.stock); r.stock = st.includes('in') && (st.every(s => s === 'in') || os.length === 1) ? 'in' : st.includes('in') ? 'some' : st.includes('out') ? 'out' : null;
    r.used = os.some(o => o.used);
  }
  if (p) {
    r.name = plain(p.name) || null; r.descr = plain(p.description).slice(0, 700) || null;
    const im = arr(p.image)[0]; r.image = abs(typeof im === 'string' ? im : im?.url || im?.contentUrl || '') || null;
    const a = arr(p.aggregateRating)[0], v = Number(a?.ratingValue), n = Number(a?.reviewCount ?? a?.ratingCount), best = Number(a?.bestRating || 5);
    if (v > 0 && n > 0) { r.rating = Math.round(10 * v * 5 / best) / 10; r.rating_n = Math.round(n); }
  }
  if (r.price === null && !r.note) { // mikrodata, till exempel Thomann
    const i = html.search(/itemprop="offers"/i);
    if (i > 0) {
      const part = html.slice(i, i + 12000), pr = [...part.matchAll(/<[^>]*itemprop="price"[^>]*>/gi)].map(m => money(attr(m[0], 'content'))).filter(Boolean), cur = part.match(/<[^>]*itemprop="priceCurrency"[^>]*>/i);
      if (pr.length && same(pr) && (!cur || attr(cur[0], 'content') === 'SEK')) r.price = pr[0];
      const av = part.match(/<[^>]*itemprop="availability"[^>]*>/i); if (av) r.stock = stockOf(attr(av[0], 'href') || attr(av[0], 'content'));
    }
  }
  const mp = money(metas['product:price:amount'] ?? metas['og:price:amount']), mc = metas['product:price:currency'] ?? metas['og:price:currency'];
  if (mp && (!mc || mc === 'SEK') && !r.note) {
    if (r.price === null) r.price = mp;
    else if (Math.abs(mp - r.price) > 1 && money(metas['product:sale_price:amount']) !== r.price && mp !== r.before) { r.note = `Sidan anger två olika priser, ${r.price} och ${mp}`; r.price = null; }
  }
  r.stock ??= stockOf(metas['product:availability'] ?? metas['og:availability']);
  r.name ||= metas['og:title'] || plain((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]) || null;
  r.image ||= abs(metas['og:image'] || '');
  // Ellos och Homeroom visar första färgens bild i koden. Adressens två sista siffror är färgen, och bilderna är annars 4000 pixlar höga.
  const col = (url.match(/\/(\d{6,}-\d\d)(?:$|\?)/) || [])[1];
  if (/assets\.ellosgroup\.com/.test(r.image || '')) r.image = (col ? r.image.replace(new RegExp(col.slice(0, -2) + '\\d\\d'), col) : r.image).replace(/\?.*$/, '') + '?w=600';
  r.descr ||= (metas['og:description'] || metas.description || '').slice(0, 700) || null;
  if (r.price === null && !own.length) { // en listsida: ge länkarna, så att rätt vara kan läsas i nästa steg
    const by = new Map();
    for (const m of html.replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, ' ').matchAll(/<a\s([^>]*)>([\s\S]{0,4000}?)<\/a>/gi)) {
      const u = abs(attr(' ' + m[1], 'href')); if (!u) continue;
      const x = new URL(u); if (x.host !== here.host || x.pathname.length < 8 || x.href.replace(/#.*/, '') === here.href) continue;
      const t = (plain(m[2]) || attr(' ' + m[1], 'title') || attr(' ' + m[1], 'aria-label') || attr((m[2].match(/<img[^>]*>/i) || [''])[0], 'alt') || '').slice(0, 170), k = x.origin + x.pathname + x.search;
      if (t.length >= 6 && t.length > (by.get(k) || '').length) by.set(k, t);
    }
    r.items = [...by].map(([url, name]) => ({name, url})).sort((a, b) => /\d\s*(kr|:-)/.test(b.name) - /\d\s*(kr|:-)/.test(a.name) || /\d{4}/.test(b.url) - /\d{4}/.test(a.url)).slice(0, 150);
  }
  const body = html.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ');
  // Överstruket pris som står intill varans eget pris, nära rubriken. Andra varor längre ner på sidan räknas inte.
  if (r.price && !r.before) {
    const h1 = Math.max(0, body.search(/<h1[\s>]/i)), now = new RegExp('(^|[^\\d])' + String(r.price).replace(/\B(?=(\d{3})+$)/g, '(?:[\\s.\u00a0]|&nbsp;|&#160;|&#xA0;)?') + '(?!\\d)'), at = body.slice(h1).search(now);
    if (at >= 0) {
      const p0 = h1 + at, from = Math.max(h1, p0 - 900), part = body.slice(from, p0 + 1600); let best = null;
      for (const m of part.matchAll(/<(?:s|del|strike)[\s>]|<[a-z]+\s[^>]*class="[^"]*(?:old-?_?price|oldprice|crossed|comparison-price|compare-?price|strike-price__price|line-through|was-price|before-price|regular-price|prisord|pris-ord)[^"]*"[^>]*>/gi)) {
        const n = plain(part.slice(m.index, m.index + 420)).match(/^\D{0,30}?(\d{1,3}(?:[\s\u00a0.]\d{3})+|\d{2,7})(?:[,.]\d\d)?(?!\d)/), v = n && money(n[1].replace(/[\s\u00a0.]/g, '')), d = Math.abs(from + m.index - p0);
        if (v > r.price && v < r.price * 12 && (!best || d < best.d)) best = {v, d};
      }
      r.before = best?.v ?? null;
    }
  }
  // Koden säger ibland "i lager" fast texten bredvid priset säger beställningsvara eller slut. Då gäller texten.
  if (r.price !== null) {
    const h = Math.max(0, body.search(/<h1[\s>]/i)), at = body.slice(h).search(new RegExp('(^|[^\\d])' + String(r.price).replace(/\B(?=(\d{3})+$)/g, '(?:[\\s.\u00a0]|&nbsp;|&#160;|&#xA0;)?') + '(?!\\d)')), near = plain(body.slice(h, h + Math.max(at, 0) + 9000));
    const NEG = /beställningsvara|förbeställ\w*|tillfälligt slut|slutsåld\w*|slut i (?:web+)?lager|(?:ej|inte|saknas) (?:längre )?i (?:web+)?lager|åter i lager|väntas in|har utgått|i lager om \d[^.]{0,20}|(?:skickas|levereras|leveranstid)[^.]{0,24}\d+ ?(?:[-–] ?\d+ ?)?veckor/gi;
    if (r.stock === 'in' && NEG.test(near) && !/i (?:web+)?lager|på lager|lagervara|få kvar|\d+ (?:st|par) kvar/i.test(near.replace(NEG, ' '))) { r.stock = 'out'; r.note = 'Beställningsvara eller slut enligt texten på sidan'; }
    if (/medlemspris/i.test(near)) r.member = true;
  }
  // Säger beskrivningen inget om varan tas texten efter rubriken i stället.
  if (r.price !== null && (!r.descr || r.descr.length < 90 || /^köp /i.test(r.descr))) { const h = body.search(/<h1[\s>]/i); if (h >= 0) r.descr = plain(body.slice(h, h + 40000)).slice(0, 1400); }
  // "Lägsta pris 30 dagar: 1 999 kr" är butikens lagstadgade uppgift. Är den samma som dagens pris räknar butiken med rean själv, och då säger den inget.
  const text = plain(body), NUM = '(\\d[\\d\\s\\u00a0.]{0,9}\\d)\\s*(?:kr|:-|sek)';
  const m = text.match(new RegExp('lägsta (?:tidigare )?pris(?:et)?[^.\\d]{0,40}(?:1-)?30[- ]dag\\w*[^\\d]{0,60}' + NUM, 'i')) || text.match(new RegExp('30[- ]dag\\w*[^.\\d]{0,12}(?:bästa|lägsta) pris[^\\d]{0,20}' + NUM, 'i')) || text.match(new RegExp('(?:tidigare|tid\\.) lägsta pris[^\\d]{0,20}' + NUM, 'i'));
  const lp = body.match(/class="price-history-lowest-price"[^>]*>\s*([\d\s]+)/i);
  if (lp) r.low30 = money(lp[1]); else if (m) r.low30 = money(m[1].replace(/[.\s\u00a0]/g, ''));
  // Vad betyder det överstrukna priset? Kjell och Cervera skriver själva att det är det lägsta priset 30 dagar före rean.
  if (r.before && !r.low30 && /överstruket pris[^"<]{0,40}lägsta pris(?:et)?[^"<]{0,90}30 dagarna/i.test(html)) r.low30 = r.before;
  // Royal Design lägger lägsta pris 30 dagar i sin data, ett per färg. Bilden pekar ut rätt färg.
  if (r.before && /royaldesign\.se/.test(url)) {
    const tail = (r.image || '').split('/').pop(), v = [...html.matchAll(/"salesPriceInclVat":([\d.]+)[^{}]*?"comparePriceInclVat":([\d.]+)\}[\s\S]{0,1500}?"imageUrl":"[^"]*\/([^"/]+)"/g)].find(m => m[3] === tail && Number(m[1]) === r.price);
    if (v) r.low30 = money(v[2]);
  }
  // "Rek. pris" är leverantörens förslag och säger inget om vad varan har kostat i butiken.
  if (r.before && !r.low30) {
    const f = String(r.before).replace(/\B(?=(\d{3})+$)/g, '[\\s.\u00a0]?'), h = Math.max(0, body.search(/<h1[\s>]/i)), t = plain(body.slice(h, h + 60000));
    if (new RegExp('(?:rek\\.? ?(?:ca\\.? ?)?pris|rekommenderat pris|cirkapris)\\*?[^\\d]{0,20}' + f + '(?!\\d)|(?<!\\d)' + f + '(?:[,.]\\d\\d)?\\s*(?:kr|:-)?\\s*rek\\.? ?pris', 'i').test(t)) r.basis = 'rrp';
  }
  if (r.low30 === r.price) r.low30 = null;
  if (r.member) r.descr = 'Medlemspris. ' + (r.descr || '');
  return r;
}

// PriceRunner: en varas sida ger jämförpriset, säljarna och om priset är det lägsta någonsin. En listsida ger varor med prisfall.
export function readCompare(html, url) {
  const r = readPage(html, url), j = (html.match(/<script id="initial_payload"[^>]*>([\s\S]*?)<\/script>/i) || [])[1] || '';
  let data = null; try { data = JSON.parse(j); } catch { /* ändrat format */ }
  const items = [], seen = new Set(); let change = null, level = null;
  const walk = o => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    if (typeof o.priceLevel === 'string' && o.priceChange) { change = Number(o.priceChange.absolute); level = o.priceLevel; }
    if (o.lowestPrice?.amount && o.name && /^\/pl\//.test(o.url || '') && !seen.has(o.url)) {
      seen.add(o.url); const now = money(o.lowestPrice.amount), was = money(o.priceDrop?.oldPrice?.amount);
      items.push({name: o.name, url: 'https://www.pricerunner.se' + o.url, price: now, was, pct: was > now ? Math.round(1000 * (1 - now / was)) / 10 : null, shops: o.previewMerchants?.count ?? null, seen_at: (o.previewMerchants?.merchants || []).slice(0, 6).map(m => m.name)});
    }
    Object.values(o).forEach(walk);
  };
  walk(data);
  if (!/\/pl\//.test(new URL(url).pathname)) return {name: r.name, items: items.sort((a, b) => (b.pct || 0) - (a.pct || 0)).slice(0, 80)};
  const p = ldNodes(html).find(n => is(n, 'Product')), agg = arr(p?.offers)[0], sellers = arr(agg?.offers).map(o => ({shop: o.seller?.name, price: money(o.price), stock: stockOf(o.availability)})).filter(o => o.shop && o.price);
  const low = money(agg?.lowPrice);
  return {name: r.name, price: low, stock: null, image: r.image, before: low && change < 0 ? Math.round(low - change) : null, level, sellers: sellers.slice(0, 30), offers: Number(agg?.offerCount) || sellers.length};
}
