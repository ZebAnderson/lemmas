// Reproducible astronomical plate. All lesson markers are rendered separately by the UI.
import { writeFileSync } from 'node:fs';
let seed = 38532;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const { PI, cos, sin, hypot } = Math;
const round = (x) => +x.toFixed(2),
  pair = (x, y) => round(x) + ' ' + round(y);
const rad = (angle) => (angle * PI) / 180;
const polar = (angle, r) => pair(cos(rad(angle)) * r, sin(rad(angle)) * r);
const many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
const ring = (r, width, opacity, extras = '') =>
  '<circle r="' + r + '" stroke-width="' + width + '" opacity="' + opacity + '" ' + extras + '/>';
const path = (d, stroke, opacity, width = 0.7, other = '') =>
  '<path d="' +
  d +
  '" stroke="' +
  stroke +
  '" opacity="' +
  opacity +
  '" stroke-width="' +
  width +
  '" ' +
  other +
  '/>';
const rays = (n, angle, r, fn, color, opacity, width) =>
  path(
    many(n, (i) => 'M' + polar(angle(i), r) + 'L' + polar(angle(i), fn(i))),
    color,
    opacity,
    width,
  );
const gold = '#f1cd8d',
  blue = '#8caec4',
  cream = '#fff5d4';
let art =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480" fill="none">' +
  `<defs>
<radialGradient id="a"><stop stop-color="#3a5a6e" stop-opacity=".63"/><stop offset=".55" stop-color="#1d3648" stop-opacity=".5"/><stop offset="1" stop-color="#0b1927" stop-opacity="0"/></radialGradient>
<radialGradient id="b"><stop offset=".42" stop-color="#ffe1a5" stop-opacity=".9"/><stop offset=".5" stop-color="#d9aa65" stop-opacity=".33"/><stop offset=".65" stop-color="#c99655" stop-opacity=".09"/><stop offset="1" stop-color="#c09b68" stop-opacity="0"/></radialGradient>
<radialGradient id="c" cx="74%" cy="78%" r="86%"><stop stop-color="#07121e"/><stop offset=".7" stop-color="#0c1e2c"/><stop offset="1" stop-color="#254258"/></radialGradient>
<radialGradient id="g"><stop stop-color="#fff"/><stop offset=".12" stop-color="#ffe4a1" stop-opacity=".9"/><stop offset=".3" stop-color="#ffbf5d" stop-opacity=".3"/><stop offset="1" stop-color="#ffaf38" stop-opacity="0"/></radialGradient>
<linearGradient id="limb" x2=".85" y2=".55"><stop stop-color="#fffee8"/><stop offset=".5" stop-color="#f3cd8a"/><stop offset="1" stop-color="#b47844" stop-opacity=".32"/></linearGradient>
<clipPath id="disk"><circle r="90"/></clipPath>
<path id="nova" d="M0 -13 Q.65 -.8 9 0 Q.65 .8 0 13 Q-.65 .8 -9 0 Q-.65 -.8 0 -13" fill="#fff2ca"/>
</defs>
<g transform="translate(412 240)">
<ellipse rx="430" ry="305" fill="url(#a)"/>`;
for (let j = 0; j < 4; j++) {
  const N = [1240, 395, 195, 38][j];
  art += path(
    many(N, () => {
      const x = random() * 800 - 412,
        y = random() * 480 - 240;
      return 'M' + pair(x, y) + 'h.01';
    }),
    j % 2 ? cream : blue,
    0.45 + j * 0.13,
    0.65 + j * 0.44,
    'stroke-linecap="round"',
  );
}
art +=
  '<g stroke="' +
  blue +
  '">' +
  ring(280, 0.7, 0.26) +
  ring(236, 0.75, 0.43, 'stroke-dasharray="2 5"') +
  ring(229, 0.6, 0.5) +
  ring(226, 0.5, 0.4) +
  ring(180, 0.7, 0.52) +
  ring(148, 0.6, 0.72, 'stroke-dasharray="2 4"') +
  '</g>';
art += rays(
  360,
  (i) => i,
  225,
  (i) => (i % 30 === 0 ? 212 : i % 10 === 0 ? 216 : i % 5 === 0 ? 218 : 222),
  blue,
  0.78,
  0.7,
);
art += rays(
  72,
  (i) => i * 5,
  185,
  (i) => (i % 3 === 0 ? 175 : 182),
  gold,
  0.65,
  0.78,
);
art += path(
  'M-405 0H393M0 -257V270M-340 188L340 -188M-87 -260L87 260',
  blue,
  0.48,
  0.62,
  'stroke-dasharray="72 4 2 4"',
);
art += path('M-320 -110L290 100M-212 240L220 -252', gold, 0.42, 0.6);
art += path(
  'M-330 -49C-159 65 20 -281 356 -167M-377 94Q-127 9 42 240',
  blue,
  0.55,
  0.82,
  'stroke-dasharray="3 5"',
);
art += '<circle r="205" fill="url(#b)"/>';
for (let layer = 0; layer < 4; layer++) {
  const n = [690, 410, 172, 98][layer];
  art += rays(
    n,
    (i) => (i * 360) / n,
    89,
    (i) => 96 + random() ** 2 * (14 + layer * 18) * (1 + 0.2 * cos((i * PI * 8) / n)),
    layer % 2 ? cream : gold,
    [0.71, 0.49, 0.29, 0.29][layer],
    [0.6, 0.8, 0.64, 0.55][layer],
  );
}
art +=
  '<g stroke="' +
  gold +
  '">' +
  ring(115, 0.76, 0.8) +
  ring(118, 0.5, 0.5) +
  ring(97, 0.6, 0.78) +
  '</g>';
const orbit = (a, b, t, opacity, color, stroke, more = '') =>
  '<ellipse rx="' +
  a +
  '" ry="' +
  b +
  '" transform="rotate(' +
  t +
  ')" stroke="' +
  color +
  '" opacity="' +
  opacity +
  '" stroke-width="' +
  stroke +
  '" ' +
  more +
  '/>';
const orbits = [
  [355, 103, -19],
  [255, 150, 17],
  [198, 131, -48],
  [300, 74, -31],
];
art += orbits
  .map(([a, b, t], i) => orbit(a, b, t, 0.75, i % 2 ? blue : gold, i % 2 ? 0.84 : 1.08))
  .join('');
art +=
  orbit(361, 108, -19, 0.52, gold, 0.64, 'stroke-dasharray="2 3"') +
  orbit(304, 78, -31, 0.48, gold, 0.54);
art += '<circle r="91.8" fill="url(#limb)"/><circle r="90.5" cx=".8" cy="1" fill="url(#c)"/>';
// Engraved parallels clipped at the terminator.
art += '<g clip-path="url(#disk)" transform="rotate(-24)">';
for (let i = -28; i <= 28; i++) {
  let a = ((i / 28) * PI) / 2,
    w = 90 * cos(a),
    y = 90 * sin(a) * 0.94;
  art += path(
    'M' + pair(-w, y) + 'a' + pair(w, 0.34 * w) + ' 0 0 0 ' + pair(2 * w, 0),
    blue,
    0.15 + 0.13 * (1 - i / 28),
    0.59,
  );
}
art += '</g><circle r="89" stroke="#f4c877" stroke-opacity=".36" stroke-width=".7"/>';
art += path('M-130 0H130M0 -128V128', gold, 0.47, 0.6, 'stroke-dasharray="1 4"');
art +=
  '<g stroke="' +
  gold +
  '">' +
  ring(17, 0.7, 0.7) +
  ring(5, 0.8, 1) +
  '</g><use href="#nova" transform="scale(1.8)"/>';
for (const [a, b, t] of [orbits[0], orbits[3]]) {
  art += path(
    'M' + pair(-a, 0) + 'A' + pair(a, b) + ' 0 0 0 ' + pair(a, 0),
    gold,
    0.65,
    0.95,
    'transform="rotate(' + t + ')"',
  );
}
for (const [x, y, s] of [
  [-281, -124, 0.74],
  [255, -167, 0.56],
  [299, 83, 0.77],
  [-207, 167, 0.66],
  [-123, -197, 0.5],
  [67, -173, 0.5],
  [-345, 65, 0.62],
  [157, 185, 0.56],
  [364, -45, 0.44],
  [241, 44, 0.35],
  [-251, -36, 0.46],
  [-141, 64, 0.44],
]) {
  art += '<use href="#nova" transform="translate(' + pair(x, y) + ') scale(' + s + ')"/>';
}
art +=
  '<g transform="translate(-67 -62)"><circle r="64" fill="url(#g)"/><circle r="28" fill="url(#g)"/><use href="#nova" transform="scale(2.7)"/><path d="M-32 -32L32 32M-34 34L34 -34" stroke="#fff7d7" stroke-width=".54"/></g>';
art +=
  '<g fill="' +
  gold +
  '" font-family="Georgia,serif" font-size="15" font-style="italic"><text x="-14" y="-187">N</text><text x="-205" y="-7">W</text><text x="192" y="-7">E</text><text x="8" y="201">S</text></g>';
art += '</g></svg>';
writeFileSync(new URL('../public/orbit.svg', import.meta.url), art);

// The repository cover uses the same plate as the app. Keep it self-contained
// so Markdown hosts never need to fetch fonts, scripts or remote assets.
const plate = art.replace('<svg ', '<svg x="531" y="-9" width="664" height="398" ');
const cover = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 380" role="img" aria-labelledby="title">
  <title id="title">Lemmas. How do we know? An atlas of mathematical proofs.</title>
  <rect width="1200" height="380" fill="#0b1927"/>
  <path d="M50 42H1150M50 338H1150" stroke="#c1ad84" opacity=".28"/>
  <path d="M50 42h38m-19-6v12M50 338h38m-19-6v12" stroke="#e4c788"/>
  ${plate}
  <g fill="#f5d597" font-size="13" letter-spacing="3.2" font-family="monospace">
    <text x="65" y="104">THE PROOF ATLAS</text>
  </g>
  <text x="59" y="216" font-family="Georgia,serif" font-size="114" letter-spacing="-5" fill="#fff9ef">Lemmas</text>
  <text x="65" y="277" font-family="Georgia,serif" font-size="33" fill="#e0e8ed">How do we <tspan font-style="italic" fill="#f1ce8d">know?</tspan></text>
</svg>\n`;
writeFileSync(new URL('../docs/atlas.svg', import.meta.url), cover);
