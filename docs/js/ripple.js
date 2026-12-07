// One dot per catalogue product on a fixed sunflower spiral, the change at the centre.
// Touched dots light up (.on), delayed by their distance from the centre.
const NS = 'http://www.w3.org/2000/svg';
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export function drawRipple(host, n, touchedIdx) {
  const step = 6, R = step * Math.sqrt(n) + 6;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let svg = host.querySelector('svg');
  if (!svg || svg.childElementCount !== n + 1) {
    svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `${-R} ${-R} ${2 * R} ${2 * R}`);
    svg.setAttribute('role', 'img');
    for (let i = 0; i < n; i++) {
      const a = i * GOLDEN, r = step * Math.sqrt(i + 1), c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', (r * Math.cos(a)).toFixed(1)); c.setAttribute('cy', (r * Math.sin(a)).toFixed(1));
      c.setAttribute('r', 2); c.setAttribute('class', 'dm-dot');
      c.dataset.d = Math.round(900 * r / R);
      svg.append(c);
    }
    const mid = document.createElementNS(NS, 'circle');
    mid.setAttribute('r', 5); mid.setAttribute('class', 'cat-centre');
    svg.append(mid);
    host.replaceChildren(svg);
  }
  svg.setAttribute('aria-label', `${touchedIdx.length} of ${n} products touched`);
  const dots = svg.querySelectorAll('.dm-dot');
  for (const d of dots) { d.classList.remove('on'); d.style.transitionDelay = '0ms'; }
  void svg.getBoundingClientRect(); // restart the ripple on a second press
  for (const i of touchedIdx) {
    const d = dots[i];
    d.style.transitionDelay = reduced ? '0ms' : `${d.dataset.d}ms`;
    d.classList.add('on');
  }
}
