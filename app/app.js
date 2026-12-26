import {API, SCAN_DOC} from './config.js';
import {icon} from './icons.js';
import {scene, ring} from './scene.js';
import {CATS, GROUPS, inFilter, why, cat, esc, kr, num, off, pct, LEVEL, cap, CAP, refName, shops, shop, REF_SHORT, scoreParts, trust, standing, proven, fits, hasWords, parseQuick, when, nextScan, remindTimes, clock} from './logic.js';

const $ = (s, r = document) => r.querySelector(s), app = $('#app'), sheet = $('#sheet'), toastBox = $('#toast');
const store = {get: k => { try { return JSON.parse(localStorage.getItem('fynd-' + k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('fynd-' + k, JSON.stringify(v)); } catch { /* fullt eller blockerat */ } }};
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let S = store.get('state'), view = 'fynd', filter = 'alla', q = '', sort = 'betyg', busy = false, offline = false, open = null, pushOn = false;

/* ---- Server ---- */
let token = store.get('device');
if (!token) { token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''); store.set('device', token); }
const deviceName = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || iOS ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows-dator' : /Mac/.test(u) ? 'Mac' : 'Dator'; };
async function api(action, body = {}) {
  let r;
  try { r = await fetch(API, {method: 'POST', headers: {'Content-Type': 'application/json', 'x-device': token}, body: JSON.stringify({action, name: deviceName(), ...body})}); }
  catch { offline = true; throw new Error('Ingen anslutning. Försök igen när du är uppkopplad.'); }
  offline = false;
  const j = await r.json().catch(() => ({error: 'Servern svarade inte som den skulle. Försök igen om en stund.'}));
  if (!r.ok) throw new Error(j.error);
  if (j.unknown || j.pending) { if (S) { S = null; store.set('state', null); } pending(j.code); return null; }
  if (j.deals) { S = j; store.set('state', j); }
  return j;
}
async function act(action, body, done) {
  try { const r = await api(action, body); render(); if (done) toast(done); return r; } catch (e) { toast(e.message); render(); return null; }
}
let loading = null; // en hämtning i taget; den som väntar får samma svar
function load() {
  return loading ||= (async () => {
    busy = true; document.querySelectorAll('.re .i').forEach(i => i.classList.add('spin'));
    let got = null;
    try { got = await api('state'); } catch (e) { if (S) toast(e.message); else fail(e.message); }
    busy = false; loading = null; if (got || (S && !$('.solo'))) { render(); subState(); }
  })();
}

/* ---- Delar ---- */
const deal = id => S.deals.find(d => d.id === id);
const mine = () => new Set(S.watches.filter(w => w.active).flatMap(w => w.deals));
const pts = d => (d.ref_price || d.low_price ? d.score : null); // utan jämförelse finns ingen poäng att visa
const soft = d => !proven(d);
const place = d => [shop(d), d.condition === 'bstock' && 'fyndvara', d.condition === 'used' && 'begagnad'].filter(Boolean).join(', '); // allt i listan finns i lager, annars visas det inte
const sure = d => (proven(d) && !gone(d) ? mark('ok', 'check', 'Prissänkningen är bekräftad') : '');
const checked = () => S.deals.map(d => d.checked_at).filter(Boolean).sort().at(-1);
// Butikens produktbild. Saknas den, eller går den inte att hämta, visas kategorins ikon.
const pic = (d, c = '', lazy = true) => `<span class="pic ${c}">${d.image ? `<img src="${esc(d.image)}" alt="" ${lazy ? 'loading="lazy"' : ''} decoding="async" referrerpolicy="no-referrer">` : ''}${icon(cat(d.category)[2])}</span>`;
const pill = d => (off(d) ? `<span class="pc ${soft(d) ? 'q' : ''}">−${pct(d)}</span>` : '');
const rule = d => {
  if (!d.ref_price && !d.low_price) return '';
  const max = Math.max(d.ref_price || 0, d.price, d.low_price || 0), p = n => (100 * n / max).toFixed(1) + '%';
  return `<div class="rule" aria-hidden="true"><b style="width:${p(d.price)}"></b>${d.low_price ? `<i style="left:${p(d.low_price)}"></i>` : ''}</div>
    <div class="rl">${d.low_price ? `<span class="lo">${d.price < d.low_price ? 'Tidigare lägst' : 'Lägst'} ${kr(d.low_price)}${d.low_note ? ', ' + esc(d.low_note) : ''}</span>` : `<span>Nu ${kr(d.price)}</span>`}${d.ref_price ? `<span>${REF_SHORT[d.ref_kind]} ${kr(d.ref_price)}</span>` : ''}</div>`;
};
const mark = (c, i, t) => `<span class="${c}">${icon(i)}<span class="vh">${t}. </span></span>`;
const titled = (t, my) => { if (!my) return esc(t); const i = t.lastIndexOf(' ') + 1; return `${esc(t.slice(0, i))}<span class="nb">${esc(t.slice(i))}${mark('mk', 'list-checks', 'På din lista')}</span>`; }; // ikonen hålls ihop med sista ordet
const gone = d => S.expired.includes(d.id), short = d => d.title.replace(/ \(20\d\d\)$/, '');
const row = (d, my) => `<button class="row ${gone(d) ? 'old' : ''}" data-act="open" data-id="${d.id}"><span class="shot">${pic(d)}${ring(pts(d), d.warn ? 'warn' : d.level)}</span>
  <span class="tx"><span class="t">${titled(short(d), my)}</span><span class="s">${sure(d)}${esc(gone(d) ? why(d) : [place(d), standing(d).short].filter(Boolean).join(' · '))}</span></span>
  <span class="p"><b>${kr(d.price)}</b>${off(d) ? `<em class="${soft(d) ? 'q' : ''}">−${pct(d)}</em>` : ''}</span></button>`;
// Stort kort med bild, för raden med toppfynd.
const tile = (d, my) => `<button class="tile" data-act="open" data-id="${d.id}"><span class="shot">${pic(d, 'big')}${ring(pts(d), d.warn ? 'warn' : d.level)}${off(d) ? `<em>−${pct(d)}</em>` : ''}</span><b>${kr(d.price)}</b><span class="t">${titled(short(d), my?.has(d.id))}</span><span class="s">${esc(place(d))}</span></button>`;
const group = (ds, my) => {
  const list = a => `<div class="group">${a.map(d => row(d, my?.has(d.id))).join('')}</div>`;
  if (ds.length < 4 || innerWidth < 820) return list(ds);
  const h = Math.ceil(ds.length / 2); return `<div class="cols">${list(ds.slice(0, h))}${list(ds.slice(h))}</div>`;
};
const status = () => {
  const at = checked();
  return offline ? 'Ingen anslutning, visar senast hämtade' : at ? `Pris och lager kontrollerat ${when(at)}` : 'Kontrollerar butikerna varje timme';
};
const top = () => `<div class="top lim"><div><p class="k">Fyndradar</p><p>${status()}</p></div><button class="rnd re" data-act="reload" aria-label="Uppdatera">${icon('refresh-cw', busy ? 'spin' : '')}</button></div>`;
const askClaude = extra => 'https://claude.ai/new?q=' + encodeURIComponent(`Kör en Fyndradar-sökning åt mig nu. Följ instruktionerna i ${SCAN_DOC} och spara resultatet via Supabase-kopplingen.${extra ? ' Fokusera på det här: ' + extra : ''}`);

/* ---- Vyer ---- */
function sorted(ds) {
  const f = {betyg: (a, b) => b.score - a.score || off(b) - off(a), rabatt: (a, b) => off(b) - off(a), pris: (a, b) => a.price - b.price, nytt: (a, b) => b.first_seen.localeCompare(a.first_seen) || b.score - a.score}[sort];
  return [...ds].sort(f);
}
const live = () => S.deals.filter(d => !S.expired.includes(d.id));
function viewDeals() {
  const all = live(), my = mine(), rank = (a, b) => b.score - a.score || off(b) - off(a), cand = all.filter(d => !d.warn && d.ref_price > d.price).sort(rank), ok = cand.some(proven) ? cand.filter(proven) : cand;
  const top1 = ok[0], mineBest = ok.find(d => my.has(d.id) && d.level !== 'ok'), own = mineBest && mineBest.score >= top1.score - 15 ? mineBest : null, best = own || top1;
  if (!best) return `<section class="hero"><div class="scene-wrap">${scene(undefined, 'Neonstad i solnedgång')}</div>${top()}</section><div class="empty"><h2>Inga fynd just nu</h2><p>Claude letar igen ${nextScan(S.settings?.scan_times) ? 'klockan ' + clock(nextScan(S.settings.scan_times)) : 'snart'}. Lägg till det du är ute efter så länge, så letar den efter just det.</p><button class="btn" data-act="tab" data-v="lista">Lägg till på min lista</button></div>`;
  const cats = CATS.filter(c => all.some(d => d.category === c[0]));
  return `<section class="hero">${scene(best.score, `Dagens bästa fynd har ${best.score} poäng av 100`)}${top()}
    <div class="body"><div class="lim2"><button class="card" data-act="open" data-id="${best.id}"><span class="lab">${LEVEL[best.level]}, ${own ? 'bäst på din lista' : 'bäst just nu'}</span><span class="hh">${pic(best, 'mid', false)}<span><h2>${esc(best.title)}</h2><span class="prow"><span class="big">${num(best.price)}<small> kr</small></span>${pill(best)}</span></span></span>
    <p class="why">${kr(best.ref_price - best.price)} under ${refName(best)}. I lager hos ${esc(best.store)}.</p></button>
    <div class="acts"><button class="btn" data-act="open" data-id="${best.id}">Se hela bedömningen</button><button class="btn alt" data-act="save" data-id="${best.id}" aria-pressed="${best.saved}" aria-label="${best.saved ? 'Ta bort från sparade' : 'Spara'}">${icon('bookmark')}</button></div></div></div></section>
  <div class="lim"><div class="tools"><div class="find"><label class="box">${icon('search')}<span class="vh">Sök bland fynden</span><input id="q" type="search" placeholder="Sök fynd" value="${esc(q)}" autocomplete="off" enterkeyhint="search"></label>
    <select class="sort" id="sort" aria-label="Sortera">${[['betyg', 'Högst poäng'], ['rabatt', 'Störst rabatt'], ['pris', 'Lägst pris'], ['nytt', 'Nyast']].map(([v, t]) => `<option value="${v}" ${sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="chips" role="group" aria-label="Kategorier">${[['alla', 'Alla'], ...(my.size ? [['min', 'På min lista', 'list-checks']] : []), ...(all.some(d => inFilter('g:hemmet', d.category)) ? [['g:hemmet', 'Till nya hemmet', 'house']] : []), ...cats].map(([v, t, i]) => `<button data-act="filter" data-v="${v}" aria-pressed="${filter === v}">${i ? icon(i) : ''}${t}</button>`).join('')}</div></div>
  <div id="results">${results()}</div></div>`;
}
function results() {
  const my = mine(); let ds = live();
  if (filter === 'min') ds = ds.filter(d => my.has(d.id)); else if (filter === 'obevisad') ds = ds.filter(d => !proven(d)); else if (filter !== 'alla') ds = ds.filter(d => inFilter(filter, d.category));
  if (q.trim()) ds = ds.filter(d => hasWords([d.title, d.store, cat(d.category)[1], ...(d.tags || [])].join(' '), [q]));
  ds = sorted(ds);
  if (!ds.length) return `<div class="empty"><h2>${q.trim() ? `Inget fynd på ”${esc(q.trim())}”` : 'Inga fynd här just nu'}</h2><p>Lägg det på din lista, så letar Claude efter det i varje sökrunda och säger till när priset är bra.</p><button class="btn" data-act="new" data-v="${esc(q.trim() || (filter === 'alla' || filter === 'min' || filter[1] === ':' ? '' : cat(filter)[1]))}">Lägg till på min lista</button>${q.trim() ? `<a class="btn alt" href="https://www.prisjakt.nu/s/${encodeURIComponent(q.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-'))}/" target="_blank" rel="noopener">Sök på Prisjakt</a>` : ''}</div>`;
  if (sort !== 'betyg' || q.trim() || filter !== 'alla') return `<div class="sec"><h2>${filter[1] === ':' ? GROUPS.find(g => 'g:' + g[0] === filter)[1] : filter === 'min' ? 'På min lista' : filter === 'obevisad' ? 'Rabatten är inte bekräftad' : filter !== 'alla' ? cat(filter)[1] : 'Alla'}</h2><p>${ds.length} fynd i lager just nu</p></div>${group(ds, my)}`;
  // Toppfynden först, men högst fyra per kategori så att raden blir blandad.
  const seen = {}, top = ds.filter(d => d.level === 'super' && !d.warn && (seen[d.category] = (seen[d.category] || 0) + 1) <= 4).slice(0, 14), tiles = top.length > 2, firm = ds.filter(proven), loose = ds.filter(d => !proven(d)), rest = tiles ? firm.filter(d => !top.includes(d)) : firm;
  return (tiles ? `<div class="sec"><h2>Toppfynd</h2><p>65 poäng eller mer av 100</p></div><div class="tiles">${top.map(d => tile(d, my)).join('')}</div>` : '')
    + GROUPS.map(([id, t, cs]) => {
      const every = ds.filter(d => cs.includes(d.category)), a = rest.filter(d => cs.includes(d.category)); if (!a.length) return '';
      // Ett par ur varje kategori, inte sex av samma sort.
      const n = {}, mix = [...a].map((d, i) => [Math.floor((n[d.category] = (n[d.category] || 0) + 1, n[d.category] - 1) / 2), i, d]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, 8).map(x => x[2]);
      return `<div class="sec"><h2>${t}</h2><p>${cs.filter(c => every.some(d => d.category === c)).map(c => cat(c)[1]).join(', ')}</p></div>${group(mix, my)}${every.length > mix.length ? `<button class="link all" data-act="filter" data-v="g:${id}">Visa alla ${every.length}${icon('chevron-right')}</button>` : ''}`;
    }).join('')
    + (loose.length ? `<div class="sec"><h2>Rabatten är inte bekräftad</h2><p>Butikens egen jämförelse, utan prishistorik. Kan ändå vara ett bra köp.</p></div>${group(loose.slice(0, 8), my)}${loose.length > 8 ? `<button class="link all" data-act="filter" data-v="obevisad">Visa alla ${loose.length}${icon('chevron-right')}</button>` : ''}` : '');
}
const NOTIFY = {good: 'notis vid bra pris', all: 'notis för allt', super: 'notis vid toppfynd', off: 'inga notiser'};
function watchCard(w) {
  const all = sorted(w.deals.map(deal).filter(Boolean)), ds = [...all.filter(d => !d.warn), ...all.filter(d => d.warn)], c = w.category && cat(w.category);
  const crit = [w.max_price && 'högst ' + kr(w.max_price), w.active ? NOTIFY[w.notify] : 'pausad', w.until && 'till ' + new Date(w.until + 'T12:00').toLocaleDateString('sv-SE', {day: 'numeric', month: 'long'})].filter(Boolean).join(', ');
  return `<article class="w ${w.active ? '' : 'off'}"><button data-act="edit" data-id="${w.id}" aria-label="Ändra ${esc(w.title)}"><span class="ic">${icon(c ? c[2] : 'tag')}</span><span><h3>${esc(w.title)}</h3><span class="s">${crit.charAt(0).toUpperCase() + crit.slice(1)}</span></span>${icon('chevron-right', 'muted')}</button>
    ${w.answer ? `<div class="ans"><b>Claude</b>${esc(w.answer)}</div>` : w.active && !ds.length ? `<div class="ans"><b>Claude</b>Letar i nästa sökrunda${nextScan(S.settings?.scan_times) ? ', ' + when(nextScan(S.settings.scan_times)) : ''}. Du får svar här.</div>` : ''}
    ${ds.length ? `<div class="group">${ds.slice(0, 4).map(d => row(d)).join('')}</div>` : ''}${ds.length > 4 ? `<button class="link more" data-act="show" data-id="${w.id}">Visa alla ${ds.length}</button>` : ''}</article>`;
}
function viewList() {
  const saved = sorted(S.deals.filter(d => d.saved)), ws = S.watches;
  return `<div class="lim"><div class="head"><h1>Min lista</h1><p>Skriv vad du är ute efter. Claude letar efter det i varje sökrunda och säger till när priset är bra.</p></div>
    <form class="add" data-form="quick"><label class="box">${icon('plus')}<span class="vh">Vad är du ute efter?</span><input name="t" placeholder="TV under 12 000" autocomplete="off" enterkeyhint="done" maxlength="80"></label><button class="btn">Lägg till</button></form>
    ${ws.length ? `<div class="wcols">${ws.map(watchCard).join('')}</div>` : `<div class="empty"><h2>Vad vill du ha?</h2><p>Till exempel en tv, en elgitarr eller en ny säng. Du kan sätta ett maxpris och berätta mer om vad som är viktigt.</p>${['Gamingskärm', 'Soffa', 'Bordslampa', 'Elgitarr'].map(t => `<button class="btn alt" data-act="new" data-v="${t}">${t}</button>`).join('')}</div>`}
    <div class="sec"><h2>Sparade fynd</h2>${saved.length ? '<p>Du får en notis om något av dem blir billigare.</p>' : ''}</div>${saved.length ? group(saved) : `<div class="empty"><p style="margin:0">Tryck på bokmärket på ett fynd för att spara det här. Då får du en notis om det blir billigare.</p></div>`}</div>`;
}
function viewNotices() {
  const I = {watch: 'bell-ring', drop: 'tag', digest: 'sparkles', reminder: 'clock', test: 'bell'};
  const rem = S.reminders.map(r => ({...r, d: deal(r.deal_id)})).filter(r => r.d);
  return `<div class="lim narrow"><div class="head"><h1>Notiser</h1></div>
    ${canPush && !pushOn ? `<div class="empty" style="margin-top:0"><h2>Få notiser på ${deviceName() === 'iPhone' ? 'telefonen' : 'den här enheten'}</h2><p>Då hör appen av sig när något på din lista får bra pris.</p><button class="btn" data-act="push">${icon('bell')}Slå på notiser</button></div>` : ''}
    ${rem.length ? `<div class="sec"><h2>Påminnelser</h2></div><div class="group">${rem.map(r => `<button class="note" data-act="open" data-id="${r.deal_id}"><span class="ic">${icon('clock')}</span><span><strong>${esc(r.d.title)}</strong><span class="d">Påminner ${when(r.at)}</span></span></button>`).join('')}</div>` : ''}
    ${S.notices.length ? `<div class="sec"><h2>Senaste</h2></div><div class="group">${S.notices.map(n => `<button class="note ${n.read_at ? '' : 'new'}" data-act="${n.deal_id ? 'open' : 'tab'}" data-id="${n.deal_id || ''}" data-v="fynd"><span class="ic">${icon(I[n.kind])}</span><span><strong>${esc(n.title)}</strong><span class="d">${esc(n.body)}</span><time>${when(n.created_at)}</time></span></button>`).join('')}</div>` : `<div class="empty"><h2>Inget här än</h2><p style="margin-bottom:0">När Claude hittar något på din lista hamnar det här, även om du missar notisen.</p></div>`}</div>`;
}
const sw = (a, on, t, s) => `<button class="sw" role="switch" aria-checked="${on}" data-act="${a}"><span>${t}<small>${s}</small></span><i></i></button>`;
function viewSettings() {
  return `<div class="lim narrow"><div class="head"><h1>Inställningar</h1></div>
  <section class="set"><h2>Notiser</h2>${canPush ? sw('push', pushOn, 'På den här enheten', 'När något på din lista får bra pris, och dina påminnelser') : `<p>${iOS && !installed ? 'Lägg till appen på hemskärmen först. iPhone tillåter bara notiser från appar som ligger där.' : 'Den här webbläsaren stöder inte notiser.'}</p>`}
    ${sw('digest', S.settings.digest === true, 'Nya toppfynd utanför min lista', 'En samlad notis per sökrunda, bara om något får 65 poäng eller mer')}${pushOn ? '<button class="btn alt" data-act="pushtest">Skicka en testnotis</button>' : ''}</section>
  <section class="set"><h2>Claude letar åt dig</h2><p>Letade senast ${S.scan?.at ? when(S.scan.at) : 'aldrig'}. Claude kör ${(S.settings.scan_times || []).length} sökrundor om dagen, klockan ${(S.settings.scan_times || []).join(' och ')}.</p>${S.scan?.summary ? `<p>Senaste rundan: ${esc(S.scan.summary)}</p>` : ''}${S.scan?.sources?.length ? `<p>Källor: ${S.scan.sources.map(esc).join(', ')}.</p>` : ''}<p>Däremellan läser appen själv butikernas sidor varje timme. Slutsålda varor och reor som har tagit slut försvinner direkt.</p><a class="btn" href="${esc(askClaude())}" target="_blank" rel="noopener">${icon('sparkles')}Be Claude leta nu</a></section>
  <section class="set"><h2>Så räknas poängen</h2><p>Rabatten ger upp till 70 poäng: 10 % ger 27, 25 % ger 46 och 50 % ger full pott. Är det dessutom det lägsta priset vi har sett får fyndet 20 till, och minst tre butiker som säljer varan ger 10.</p><p>Jämför butiken med sitt eget lägsta pris de senaste 30 dagarna räknas rabatten till 80 %. Är det bara butikens förepris räknas den till 60 %, eftersom det ofta är tilltaget.</p><p>Pris, lager och bild läses från butikens egen sida, och jämförpriset från butiken eller PriceRunner. Procenten räknar appen själv.</p><p>Har varan en skavank eller något annat du bör veta stannar poängen på 64.</p></section>
  <section class="set"><h2>Enheter</h2>${S.devices.map(d => `<div class="dev"><span>${esc(d.name)}${d.me ? ' (den här)' : ''}<small>${d.push ? 'Får notiser' : 'Inga notiser'}, använd ${when(d.last_seen)}</small></span>${d.me ? '' : `<button class="link red" data-act="devrm" data-id="${d.id}">Ta bort</button>`}</div>`).join('')}
    <p style="margin-top:12px">Öppna samma adress på en ny enhet och skriv in koden som visas där.</p><form class="code" data-form="approve"><input name="c" aria-label="Kod från den nya enheten" placeholder="Kod" maxlength="8" autocomplete="off" autocapitalize="characters"><button class="btn">Koppla</button></form></section></div>`;
}
const VIEWS = {fynd: viewDeals, lista: viewList, notiser: viewNotices, mer: viewSettings};
function render() {
  if (!S) return;
  const unread = S.notices.filter(n => !n.read_at).length, y = scrollY, f = document.activeElement?.id, sel = f === 'q' ? $('#q').selectionStart : 0, cx = $('.chips')?.scrollLeft;
  const T = [['fynd', 'Fynd', 'tag'], ['lista', 'Min lista', 'list-checks'], ['notiser', 'Notiser', 'bell'], ['mer', 'Mer', 'settings']];
  const kept = [...app.querySelectorAll('main form input')].map(i => [i.name, i.value, i === document.activeElement]), a = document.activeElement, fk = a && app.contains(a) && a.dataset.act ? `[data-act="${a.dataset.act}"]${a.dataset.id ? `[data-id="${a.dataset.id}"]` : ''}${a.dataset.v ? `[data-v="${CSS.escape(a.dataset.v)}"]` : ''}` : null;
  app.innerHTML = `<nav class="tabs" aria-label="Huvudmeny">${T.map(([v, t, i]) => `<button data-act="tab" data-v="${v}" ${view === v ? 'aria-current="page"' : ''}>${icon(i)}<span>${t}</span>${v === 'notiser' && unread ? `<span class="n" aria-label="${unread} olästa">${unread}</span>` : ''}</button>`).join('')}</nav><main>${VIEWS[view]()}</main>`;
  for (const [n, v, had] of kept) { const i = $(`main form input[name="${n}"]`); if (i) { i.value = v; if (had) i.focus(); } }
  if (fk) $(fk, app)?.focus({preventScroll: true});
  if (cx) $('.chips') && ($('.chips').scrollLeft = cx);
  if (seen === view) document.querySelectorAll('main .sunbox').forEach(e => (e.style.animation = 'none'));
  seen = view; scrollTo(0, y);
  if (f === 'q' && $('#q')) { $('#q').focus(); $('#q').setSelectionRange(sel, sel); }
}
let seen = null;
function go(v) {
  if (v !== view) { view = v; render(); scrollTo(0, 0); }
  if (v === 'notiser' && S.notices.some(n => !n.read_at)) { navigator.clearAppBadge?.().catch(() => {}); setTimeout(() => { if (view === 'notiser') api('notices.read').then(() => { const b = $('.tabs .n'); b?.remove(); }).catch(() => {}); }, 900); }
}

/* ---- Ark ---- */
let last = null;
function openSheet(html, label) { if (!sheet.open) last = document.activeElement; sheet.setAttribute('aria-label', label); sheet.classList.remove('sc-on'); sheet.innerHTML = `<i class="grab"></i><button class="rnd x" data-act="close" aria-label="Stäng">${icon('x')}</button>${html}`; if (!sheet.open) { sheet.showModal(); document.documentElement.style.overflow = 'hidden'; } }
sheet.addEventListener('close', () => { open = null; document.documentElement.style.overflow = ''; sheet.innerHTML = ''; last?.isConnected && last.focus({preventScroll: true}); });
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
sheet.addEventListener('scroll', e => { if (e.target.classList?.contains('sh')) sheet.classList.toggle('sc-on', e.target.scrollTop > 170); }, true);
let sy = null; // dra ner för att stänga
sheet.addEventListener('touchstart', e => { const s = $('.sh', sheet); sy = s && s.scrollTop <= 0 && !e.target.closest('input,textarea,select') ? e.touches[0].clientY : null; }, {passive: true});
sheet.addEventListener('touchmove', e => { if (sy === null) return; const d = e.touches[0].clientY - sy; sheet.style.translate = d > 12 && innerWidth < 820 ? `0 ${d - 12}px` : ''; }, {passive: true});
sheet.addEventListener('touchend', e => { if (sy === null) return; const d = e.changedTouches[0].clientY - sy; sheet.style.translate = ''; sy = null; if (d > 130 && innerWidth < 820) sheet.close(); });

function history(d) {
  const h = d.history || [], since = h[0] && new Date(h[0][0] + 'T12:00').toLocaleDateString('sv-SE', {day: 'numeric', month: 'long'});
  if (h.length < 2) return `<p class="muted">Började följas ${since || 'i dag'}. Kurvan växer fram när Claude har kontrollerat priset fler dagar.</p>`;
  const t = h.map(p => +new Date(p[0] + 'T12:00')), v = h.map(p => p[1]), lo = Math.min(...v), hi = Math.max(...v), W = 480, X = i => 4 + (W - 8) * (t[i] - t[0]) / (t.at(-1) - t[0] || 1), Y = n => 24 + 66 * (hi === lo ? .5 : (hi - n) / (hi - lo));
  const path = v.map((n, i) => (i ? `H${X(i).toFixed(1)}V${Y(n).toFixed(1)}` : `M${X(0)} ${Y(n).toFixed(1)}`)).join('');
  return `<svg class="hist" viewBox="0 0 ${W} 120" role="img" aria-label="Prishistorik från ${since}, lägst ${kr(lo)}, högst ${kr(hi)}"><path d="${path}" fill="none" stroke="#ff3d9a" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${X(v.length - 1)}" cy="${Y(v.at(-1))}" r="5" fill="#ffc46b"/><text x="4" y="12">${kr(hi)}</text><text x="4" y="112">${since}</text><text x="${W - 4}" y="112" text-anchor="end">Lägst ${kr(lo)}</text></svg>`;
}
const liveNote = (d, on) => (on ? `${icon('refresh-cw', 'spin')}<div><b>Läser sidan hos ${esc(d.store)}</b><small>Kontrollerar pris och lager just nu.</small></div>`
  : gone(d) ? `${icon('clock')}<div><b>${why(d)}</b><small>${d.stock === 'out' ? `${esc(d.store)} har den inte i lager. Den kommer tillbaka i listan om den fylls på.` : `Senast läst ${when(d.checked_at || d.last_seen)}.`}</small></div>`
  : `${icon('store')}<div><b>I lager hos ${esc(d.store)}</b><small>Pris och lager läst från butikens sida ${when(d.checked_at)}.</small></div>`);
// När ett fynd öppnas läses butikens sida på nytt, så att priset är det som gäller nu.
async function freshen(id) {
  const d = deal(id); if (!d || offline || Date.now() - new Date(d.checked_at || 0) < 3 * 6e4) return;
  const was = d.price, box = $('#live', sheet); if (box) box.innerHTML = liveNote(d, true);
  try { await api('deal.check', {id}); } catch { /* visar det senast lästa */ }
  const now = deal(id); render(); if (open?.deal !== id) return;
  if (!now) { sheet.close(); toast('Den är slut eller har gått upp i pris, så fyndet är borttaget.'); return; }
  dealSheet(id, true); if (now.price !== was) toast(`Priset har ändrats från ${kr(was)} till ${kr(now.price)}.`);
}
function dealSheet(id, keep) {
  const d = deal(id); if (!d) { toast('Fyndet är inte aktuellt längre.'); return; }
  open = {deal: id}; const rem = S.reminders.find(r => r.deal_id === id), parts = scoreParts(d), raw = parts.reduce((a, p) => a + p[2], 0), [tl, tt, tx] = trust(d), st = standing(d), y = keep ? $('.sh', sheet)?.scrollTop : 0;
  const facts = [['Butik', d.store], d.condition !== 'new' && ['Skick', d.condition === 'used' ? 'Begagnad' : 'Fyndvara'], ...(d.facts || []), new Date(d.ends_at || 0) > new Date() && ['Rean gäller till', cap(when(d.ends_at))], d.rating && ['Kundbetyg', `${String(d.rating).replace('.', ',')} av 5${d.rating_n ? `, ${num(d.rating_n)} omdömen` : ''}`], d.stores && ['Butiker som säljer', d.stores + (d.stores_plus ? ' eller fler' : '')], ['Kontrollerat hos butiken', cap(when(d.checked_at || d.last_seen))]].filter(Boolean);
  const search = 'https://www.prisjakt.nu/s/' + encodeURIComponent(d.title.toLowerCase().replace(/\(.*?\)|,.*$/g, '').trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/-$/, '')) + '/';
  openSheet(`<div class="sh"><i class="fade"></i>${scene(pts(d), pts(d) === null ? 'Ingen poäng, jämförelsepris saknas' : `${d.score} poäng av 100, ${LEVEL[d.level]}`)}<div class="in">${d.image ? pic(d, 'wide', false) : ''}<span class="lab ${soft(d) ? 'q' : ''}">${pts(d) === null ? 'Ingen jämförelse' : LEVEL[d.level]}</span><h2 id="sheet-title">${esc(d.title)}</h2>
    <div class="prow"><span class="big">${num(d.price)}<small> kr</small></span>${pill(d)}</div>${d.ref_price > d.price ? `<p class="save ${soft(d) ? 'q' : ''}">${kr(d.ref_price - d.price)} under ${refName(d)}</p>` : ''}${rule(d)}
    <div class="tr ${gone(d) ? 'low' : 'high'}" id="live" role="status">${liveNote(d)}</div>
    <div class="tr ${tl}">${icon({high: 'check', mid: 'search', low: 'eye-off'}[tl])}<div><b>${tt}</b><small>${esc(tx)}</small></div></div>
    <section class="blk"><h3>Hur bra är priset?</h3><p class="st ${st.level}"><b>${st.title}</b></p><p class="muted">${esc(st.text)}</p><dl class="facts">${st.rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v ? kr(v) : 'Vet inte'}</dd></div>`).join('')}</dl></section>
    ${d.verdict ? `<section class="blk"><h3>Claudes bedömning</h3><p>${esc(d.verdict)}</p></section>` : ''}
    ${pts(d) === null ? '' : `<section class="blk"><h3>Därför ${d.score} poäng</h3>${parts.map(([t, x, p, m]) => `<div class="sc"><b>${t}</b><span>${p} av ${m}</span><div class="m"><i style="width:${100 * p / m}%"></i></div><small>${esc(x)}</small></div>`).join('')}${!proven(d) && raw > d.score ? `<div class="sc"><b>Ingen bevisad prishistorik</b><span>−${raw - d.score}</span><small>Poängen stannar på 39 när det inte går att bevisa att priset har sänkts</small></div>` : raw > CAP && d.score === CAP ? `<div class="sc"><b>Något att tänka på</b><span>−${raw - CAP}</span><small>Poängen stannar på ${CAP} när varan har en skavank eller annat du bör veta</small></div>` : ''}<div class="sum"><span>Totalt</span><span>${d.score} av 100</span></div></section>`}
    <section class="blk"><h3>Fakta</h3><dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>
    <section class="blk"><h3>Prishistorik</h3>${history(d)}</section>
    <section class="blk" id="rem"><h3>Påminn mig</h3>${rem ? `<p>Du får en notis ${when(rem.at)}.</p><button class="link red" data-act="unremind" data-id="${id}">Ta bort påminnelsen</button>` : `<div class="times">${remindTimes(d).map(([t, at]) => `<button data-act="remind" data-id="${id}" data-v="${at.toISOString()}"><span>${t}</span>${icon('plus', 'muted')}</button>`).join('')}<label class="vh" for="rt">Egen tid</label><div class="code" style="margin:0"><input id="rt" type="datetime-local"><button class="btn alt" data-act="remindat" data-id="${id}">Spara</button></div></div>`}</section>
    <section class="blk links"><h3>Kolla själv</h3><a class="link" href="${esc(search)}" target="_blank" rel="noopener">${icon('external-link')}Sök varan på Prisjakt</a>${!d.source_url || d.source_url === d.url ? '' : `<a class="link" href="${esc(d.source_url)}" target="_blank" rel="noopener">${icon('external-link')}Jämför butiker på ${esc(d.source)}</a>`}<button class="link" data-act="new" data-v="${esc(d.title.replace(/\s*\(.*?\)/, ''))}" data-c="${d.category}">${icon('bell')}Bevaka den här varan</button><button class="link red" data-act="hide" data-id="${id}">${icon('eye-off')}Dölj det här fyndet</button></section></div></div>
    <div class="foot"><a class="btn" href="${esc(d.url)}" target="_blank" rel="noopener">Till ${esc(d.store)}</a><button class="btn alt sq" data-act="torem" aria-label="Påminn mig">${icon('clock')}</button><button class="btn alt sq" data-act="save" data-id="${id}" aria-pressed="${d.saved}" aria-label="${d.saved ? 'Ta bort från sparade' : 'Spara'}">${icon('bookmark')}</button></div>`, d.title);
  if (keep) { $('.sh', sheet).scrollTop = y; $('.sunbox', sheet).style.animation = 'none'; } else freshen(id);
}
function watchSheet(w, isNew) {
  open = {watch: w}; const o = (v, t) => `<label><input type="radio" name="notify" value="${v}" ${(w.notify || 'good') === v ? 'checked' : ''}>${t}</label>`;
  openSheet(`<form class="sh" data-form="watch"><div class="in form"><h2 id="sheet-title">${isNew ? 'Lägg till på min lista' : 'Ändra'}</h2>
    <label class="f"><b>Vad är du ute efter?</b><input name="title" maxlength="80" required value="${esc(w.title)}" placeholder="Ny TV" autocomplete="off"></label>
    <label class="f"><b>Kategori</b><select name="category"><option value="">Alla kategorier</option>${CATS.map(c => `<option value="${c[0]}" ${w.category === c[0] ? 'selected' : ''}>${c[1]}</option>`).join('')}</select></label>
    <label class="f"><b>Högsta pris</b><input name="max_price" inputmode="numeric" value="${w.max_price ? num(w.max_price) : ''}" placeholder="Inget tak" autocomplete="off"></label>
    <label class="f"><b>Ord som ska finnas med</b><input name="keywords" value="${esc((w.keywords || []).join(', '))}" placeholder="Till exempel lg c6, sony" autocomplete="off" autocapitalize="off"><small>Lämna tomt för att få allt i kategorin. Skilj alternativ åt med komma.</small></label>
    <label class="f"><b>Berätta mer för Claude</b><textarea name="note" maxlength="600" placeholder="Minst 55 tum, helst OLED. Ska funka bra för spel.">${esc(w.note)}</textarea><small>Skriver du något här väljer Claude ut det som passar i varje sökrunda, i stället för att appen matchar på orden.</small></label>
    <fieldset class="f"><legend>Notiser</legend><div class="opt">${o('good', 'Vid bra pris och toppfynd')}${o('super', 'Bara vid toppfynd')}${o('all', 'För allt som passar')}${o('off', 'Inga')}</div></fieldset>
    <label class="f"><b>Sluta leta efter</b><input name="until" type="date" value="${esc(w.until)}"><small>Valfritt.</small></label><div class="hit" id="hit" role="status"></div><p class="err" id="err" role="alert"></p>
    ${isNew ? '' : `<div class="links" style="margin-top:18px"><button type="button" class="link" data-act="pause">${icon(w.active ? 'pause' : 'play')}${w.active ? 'Pausa' : 'Börja leta igen'}</button><a class="link" href="${esc(askClaude(w.title + (w.max_price ? `, högst ${w.max_price} kr` : '') + (w.note ? `. ${w.note}` : '')))}" target="_blank" rel="noopener">${icon('sparkles')}Be Claude leta efter det nu</a><button type="button" class="link red" data-act="wrm">${icon('trash-2')}Ta bort från listan</button></div>`}</div></form>
    <div class="foot"><button class="btn" data-act="wsave">${isNew ? 'Lägg till' : 'Spara'}</button></div>`, isNew ? 'Lägg till på min lista' : 'Ändra');
  preview();
}
const readWatch = () => { const f = new FormData($('form', sheet)), g = k => String(f.get(k) || '').trim(); return {...open.watch, title: g('title'), category: g('category') || null, max_price: Number(g('max_price').replace(/[^\d]/g, '')) || null, keywords: g('keywords').split(',').map(s => s.trim()).filter(Boolean), note: g('note') || null, notify: g('notify'), until: g('until') || null}; };
function preview() {
  const w = readWatch(), box = $('#hit', sheet); if (!box) return;
  if (!w.category && !w.keywords.length && !w.note) { box.textContent = 'Välj en kategori eller skriv ett ord, så att Claude vet vad den ska leta efter.'; return; }
  const n = live().filter(d => fits(w, d)).length;
  box.textContent = w.note ? 'Claude läser din beskrivning i nästa sökrunda och svarar här på listan.' : n ? `${n} av fynden just nu passar.` : 'Inget av fynden just nu passar. Claude letar efter det i nästa sökrunda.';
}

/* ---- Notiser ---- */
async function subState() { if (!canPush) return; const r = await navigator.serviceWorker.getRegistration(); const s = r && await r.pushManager.getSubscription(); const was = pushOn; pushOn = !!s && Notification.permission === 'granted' && !!S?.devices?.find(d => d.me)?.push; if (was !== pushOn && S && !$('.solo')) render(); }
async function togglePush() {
  try {
    const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription();
    if (pushOn) { await old?.unsubscribe(); pushOn = false; await act('push.off', {}, 'Notiser är av på den här enheten.'); return; }
    if (await Notification.requestPermission() !== 'granted') { toast('Notiser är blockerade. Tillåt dem för Fyndradar i enhetens inställningar.'); return; }
    const key = Uint8Array.from(atob(S.vapid.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    if (old) await old.unsubscribe();
    const sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
    await api('push.on', {sub: sub.toJSON()}); pushOn = true; render(); toast('Notiser är på.');
  } catch (e) { toast(e.message || 'Det gick inte att slå på notiser.'); }
}

/* ---- Händelser ---- */
let tt;
function toast(msg, label, fn) { clearTimeout(tt); toastBox.innerHTML = `<div><span>${esc(msg)}</span>${label ? `<button>${esc(label)}</button>` : ''}</div>`; if (sheet.open) sheet.append(toastBox); else document.body.append(toastBox); if (label) $('button', toastBox).onclick = () => { toastBox.innerHTML = ''; fn(); }; tt = setTimeout(() => { toastBox.innerHTML = ''; }, label ? 6000 : 3600); }
const quick = (text, c) => { const w = {active: true, notify: 'good', ...parseQuick(text)}; if (c) { w.category = c; w.keywords = [text.toLowerCase()]; } if (!text) Object.assign(w, {title: '', keywords: []}); watchSheet(w, true); };
const ACT = {
  tab: e => { sheet.open && sheet.close(); go(e.dataset.v); }, reload: () => load(), close: () => sheet.close(),
  filter: e => { filter = e.dataset.v; document.querySelectorAll('.chips button').forEach(b => { const on = b.dataset.v === filter; b.setAttribute('aria-pressed', on); if (on) b.scrollIntoView({block: 'nearest', inline: 'center'}); }); $('#results').innerHTML = results(); const t = $('.tools').offsetTop; if (scrollY > t) scrollTo(0, t); },
  open: e => dealSheet(e.dataset.id), new: e => quick(e.dataset.v || '', e.dataset.c), edit: e => watchSheet(S.watches.find(w => w.id === e.dataset.id)),
  show: e => { const w = S.watches.find(x => x.id === e.dataset.id); open = {}; openSheet(`<div class="sh"><div class="in form"><h2>${esc(w.title)}</h2></div><div style="padding-bottom:24px">${group(sorted(w.deals.map(deal).filter(Boolean)))}</div></div>`, w.title); },
  save: async e => { const d = deal(e.dataset.id); d.saved = !d.saved; const inS = sheet.contains(e); if (inS) dealSheet(d.id, true); render(); const on = d.saved; try { await api('deal.save', {id: d.id, on}); render(); toast(on ? 'Sparat. Du får en notis om det blir billigare.' : 'Borttaget från sparade.'); } catch (x) { d.saved = !on; render(); if (open?.deal === d.id) dealSheet(d.id, true); toast(x.message); } },
  hide: async e => { const id = e.dataset.id; sheet.close(); try { await api('deal.hide', {id, on: true}); render(); toast('Fyndet är dolt.', 'Ångra', () => act('deal.hide', {id, on: false})); } catch (x) { toast(x.message); } },
  torem: () => $('#rem', sheet).scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'}),
  remind: async e => { const r = await act('remind.add', {id: e.dataset.id, at: e.dataset.v}); if (r) { dealSheet(e.dataset.id, true); toast(pushOn ? 'Du får en notis ' + when(e.dataset.v) + '.' : 'Påminnelsen är sparad. Slå på notiser under Mer för att få den på telefonen.'); } },
  remindat: e => { const v = $('#rt', sheet).value; if (v) ACT.remind({dataset: {id: e.dataset.id, v: new Date(v).toISOString()}}); else $('#rt', sheet).focus(); },
  unremind: async e => { if (await act('remind.remove', {id: e.dataset.id})) dealSheet(e.dataset.id, true); },
  wsave: () => $('form', sheet).requestSubmit(),
  pause: async () => { const w = {...readWatch(), active: !open.watch.active}; if (await act('watch.save', w, w.active ? 'Claude letar igen.' : 'Pausad.')) sheet.close(); },
  wrm: async () => { const w = open.watch; sheet.close(); try { await api('watch.delete', {id: w.id}); render(); toast(`”${w.title}” är borttagen.`, 'Ångra', () => act('watch.save', {...w, id: undefined})); } catch (x) { toast(x.message); } },
  push: () => togglePush(), digest: () => act('settings.set', {digest: S.settings.digest !== true}), pushtest: async () => { try { await api('push.test'); toast('Testnotisen är skickad.'); } catch (e) { toast(e.message); } },
  devrm: e => { if (confirm('Ta bort enheten? Den behöver kopplas igen för att öppna appen.')) act('device.remove', {id: e.dataset.id}, 'Enheten är borttagen.'); },
  anyway: () => { installing = false; store.set('browser', true); start(); }, retry: () => { app.innerHTML = '<p class="boot">Hämtar dina fynd …</p>'; load(); }, check: async () => { await load(); if ($('.key')) toast('Enheten är inte kopplad än.'); },
  pair: async e => { e.disabled = true; try { await api('pair'); } catch (x) { e.disabled = false; toast(x.message); } },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACT[b.dataset.act]?.(b); });
document.addEventListener('error', e => { if (e.target.matches?.('.pic img')) e.target.remove(); }, true);
document.addEventListener('input', e => { if (e.target.id === 'q') { q = e.target.value; $('#results').innerHTML = results(); } else if (e.target.closest('[data-form=watch]')) preview(); });
document.addEventListener('change', e => { if (e.target.id === 'sort') { sort = e.target.value; $('#results').innerHTML = results(); } });
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.dataset.form;
  if (f === 'quick') { const t = e.target.t.value.trim(); if (t) { quick(t); } else e.target.t.focus(); }
  if (f === 'approve') { const c = e.target.c.value.trim(); if (c) { try { await api('device.approve', {code: c}); e.target.c.value = ''; render(); toast('Enheten är kopplad. Uppdatera appen på den.'); } catch (x) { toast(x.message); } } }
  if (f === 'watch') {
    const w = readWatch(), err = $('#err', sheet); err.textContent = '';
    try { await api('watch.save', w); view = 'lista'; sheet.close(); $('.add input') && ($('.add input').value = ''); render(); toast(w.id ? 'Sparat.' : 'Tillagt. Claude letar efter det i varje sökrunda.'); } catch (x) { err.textContent = x.message; err.scrollIntoView({block: 'nearest'}); }
  }
});

/* ---- Start ---- */
const solo = body => { app.innerHTML = `<div class="solo">${scene(undefined, 'Neonstad i solnedgång')}<div class="in">${body}</div></div>`; };
let installing = false;
function install() { installing = true; solo(`<h1>Lägg till Fyndradar på hemskärmen</h1><p>Då öppnas den som en vanlig app och kan skicka notiser.</p><ol><li>${icon('share')}Tryck på Dela i Safari</li><li>${icon('square-plus')}Välj Lägg till på hemskärmen</li><li>${icon('tag')}Öppna Fyndradar därifrån</li></ol><button class="link" style="margin-top:14px" data-act="anyway">Fortsätt i webbläsaren</button>`); }
function pending(code) {
  solo(code ? `<h1>Koppla den här enheten</h1><p class="key">${esc(code)}</p><p>Är det din första enhet? Skicka koden till Claude i chatten där appen byggdes.</p><p>Har du redan Fyndradar på en annan enhet? Skriv koden där, under Mer och Enheter.</p><button class="btn" style="margin-top:20px" data-act="check">Jag har kopplat den</button>`
    : `<h1>Fyndradar</h1><p>En personlig deal-radar. Den här enheten är inte kopplad än.</p><button class="btn" style="margin-top:20px" data-act="pair">Koppla den här enheten</button>`);
}
function fail(m) { solo(`<h1>Det gick inte att hämta fynden</h1><p>${esc(m)}</p><button class="btn" style="margin-top:20px" data-act="retry">Försök igen</button>`); }
async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (iOS && !installed && !store.get('browser')) { install(); return; }
  const p = new URLSearchParams(location.search); if (VIEWS[p.get('vy')]) view = p.get('vy');
  if (S) render(); await load(); await subState();
  if (p.get('fynd') && S) dealSheet(p.get('fynd')); if (location.search) window.history.replaceState(null, '', './'); if (view === 'notiser' && S) go('notiser');
}
navigator.serviceWorker?.addEventListener('message', async e => { if (e.data.type === 'refresh') load(); if (e.data.type === 'open') { await load(); if (e.data.deal) dealSheet(e.data.deal); else go('notiser'); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !installing) load(); });
let wide = innerWidth >= 820; addEventListener('resize', () => { if ((innerWidth >= 820) !== wide) { wide = !wide; if (S && !$('.solo')) render(); } });
start();
