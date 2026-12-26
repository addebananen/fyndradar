// Neon Tokyo-världen: solen är poängmätaren. 100 poäng = hela solen ovanför horisonten.
const rnd = seed => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
function city(seed, min, max, w0, w1, windows) {
  const r = rnd(seed); let x = -10, path = '', lit = '';
  while (x < 1610) {
    const w = w0 + r() * (w1 - w0), h = min + r() * (max - min), y = 200 - h;
    path += `M${x | 0} 200V${y | 0}h${w | 0}V200z`;
    if (r() > .7) path += `M${(x + w * .6) | 0} ${y | 0}v-14h2v14z`;
    if (windows) for (let i = 0; i < 5; i++) if (r() > .35) lit += `M${(x + 6 + r() * (w - 14)) | 0} ${(y + 8 + r() * Math.max(4, h - 22)) | 0}h3v4h-3z`;
    x += w + (r() > .8 ? 5 : 0);
  }
  return [path, lit];
}
const [far] = city(11, 34, 104, 34, 78), [near, lit] = city(29, 16, 62, 36, 84, true);
const svg = (cls, body) => `<svg class="${cls}" viewBox="0 0 1600 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${body}</svg>`;
const FAR = svg('far', `<path d="${far}" fill="#35145f"/>`);
const NEAR = svg('near', `<path d="${near}" fill="#140829"/><path d="${lit}" fill="#ff8ac2" opacity=".75"/>`);
const r = rnd(7), STARS = Array.from({length: 34}, () => `<circle cx="${(r() * 1600) | 0}" cy="${(r() * 300) | 0}" r="${(.7 + r()).toFixed(1)}" opacity="${(.35 + r() * .6).toFixed(2)}"/>`).join('');
// score: 0–100, null = går inte att bedöma, undefined = bara utsikten.
export function scene(score, label) {
  const up = score === undefined ? 70 : Math.max(0, Math.min(100, score ?? 0));
  const num = score === undefined ? '' : `<p class="pts" aria-hidden="true"><b>${score ?? '?'}</b><span>${score === null ? 'går inte att bedöma' : 'av 100'}</span></p>`;
  return `<div class="scene" role="img" aria-label="${label}">
    <svg class="stars" viewBox="0 0 1600 400" preserveAspectRatio="xMidYMin slice" fill="#fff" aria-hidden="true">${STARS}</svg>${FAR}
    <div class="sunbox${up >= 62 ? '' : ' lowsun'}" style="--up:${up}"><div class="sun"></div>${num}</div>
    ${NEAR}<i class="hor"></i></div>`;
}
// Liten ring för listor. Bågens längd är poängen.
export function ring(score, level) {
  const c = 2 * Math.PI * 21;
  return `<span class="ring ${level}" role="img" aria-label="${score === null ? 'Ingen poäng' : score + ' poäng av 100'}"><svg viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="21"/><circle class="arc" cx="25" cy="25" r="21" stroke-dasharray="${(c * (score ?? 0) / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 25 25)"/></svg><b aria-hidden="true">${score ?? '?'}</b></span>`;
}
