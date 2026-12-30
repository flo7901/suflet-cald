// Funcții pure (fără DOM), testate în test.mjs. Coordonatele sunt [lat, lon], distanțele în metri.
const R = 6371000, rad = Math.PI / 180;

export function dist(a, b) {
  const h = Math.sin((b[0] - a[0]) * rad / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function cumulative(line) {
  const c = [0];
  for (let i = 1; i < line.length; i++) c.push(c[i - 1] + dist(line[i - 1], line[i]));
  return c;
}

function nearest(pos, line, cum, from, to) {
  const kx = R * rad * Math.cos(pos[0] * rad), ky = R * rad;
  let best = { off: Infinity, along: 0, idx: 0 };
  for (let i = Math.max(0, from); i < Math.min(line.length - 1, to); i++) {
    const ax = (line[i][1] - pos[1]) * kx, ay = (line[i][0] - pos[0]) * ky;
    const dx = (line[i + 1][1] - line[i][1]) * kx, dy = (line[i + 1][0] - line[i][0]) * ky;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    if (off < best.off) best = { off, along: cum[i] + t * (cum[i + 1] - cum[i]), idx: i };
  }
  return best;
}

// Caută întâi în apropierea ultimei poziții, ca traseul care trece de două ori prin același loc să nu sară înainte.
export function project(pos, line, cum, last = null) {
  if (last) {
    let to = last.idx + 1;
    while (to < line.length - 1 && cum[to] < last.along + 1500) to++;
    const near = nearest(pos, line, cum, last.idx - 3, to + 1);
    if (near.off < 50) return near;
  }
  return nearest(pos, line, cum, 0, line.length);
}

const DIR = {
  'left': 'virează la stânga', 'right': 'virează la dreapta',
  'slight left': 'ține ușor stânga', 'slight right': 'ține ușor dreapta',
  'sharp left': 'virează strâns la stânga', 'sharp right': 'virează strâns la dreapta',
  'straight': 'mergi înainte', 'uturn': 'întoarce'
};
const EXIT = ['', 'prima', 'a doua', 'a treia', 'a patra', 'a cincea', 'a șasea', 'a șaptea', 'a opta'];
const ARROW = {
  'left': '←', 'right': '→', 'slight left': '↖', 'slight right': '↗',
  'sharp left': '↙', 'sharp right': '↘', 'straight': '↑', 'uturn': '↩'
};

export function instruction(step, lastLeg = true) {
  const m = step.maneuver, mod = m.modifier || 'straight';
  const side = mod.includes('left') ? 'stânga' : mod.includes('right') ? 'dreapta' : '';
  const road = step.name || step.ref || '';
  const on = road ? ' pe ' + road : '';
  let text = (DIR[mod] || DIR.straight) + on, arrow = ARROW[mod] || '↑', quiet = false;
  switch (m.type) {
    case 'arrive':
      text = lastLeg ? 'ajungi la destinație' : 'ajungi la oprire'; arrow = lastLeg ? '🏁' : '📍'; break;
    case 'depart': text = 'pornește' + on; arrow = '↑'; quiet = true; break;
    case 'roundabout': case 'rotary':
      text = 'în sensul giratoriu, ' + (EXIT[m.exit] ? `ia ${EXIT[m.exit]} ieșire` : m.exit ? `ia ieșirea ${m.exit}` : 'urmează traseul') + on;
      arrow = '⟳'; break;
    case 'exit roundabout': case 'exit rotary': text = 'ieși din sensul giratoriu' + on; quiet = true; break;
    case 'on ramp': text = 'intră pe rampă' + (side ? ' spre ' + side : '') + on; break;
    case 'off ramp': text = 'ia ieșirea' + (side ? ' din ' + side : '') + on; break;
    case 'fork': text = side ? `la bifurcație, ține ${side}${on}` : 'mergi înainte' + on; break;
    case 'merge': text = 'încadrează-te' + (side ? ' spre ' + side : '') + on; break;
    case 'new name': case 'notification': case 'continue': quiet = mod === 'straight' || m.type === 'new name'; break;
    default: if (mod === 'straight') quiet = m.type !== 'end of road';
  }
  return { text, arrow, quiet };
}

// Transformă un traseu OSRM în forma folosită de aplicație.
export function buildRoute(r) {
  const line = r.geometry.coordinates.map(c => [c[1], c[0]]);
  const cum = cumulative(line), total = cum[cum.length - 1];
  const scale = r.distance ? total / r.distance : 1;
  const steps = []; let at = 0;
  r.legs.forEach((leg, li) => leg.steps.forEach(s => {
    steps.push({ at: at * scale, len: s.distance * scale, dur: s.duration, ...instruction(s, li === r.legs.length - 1) });
    at += s.distance;
  }));
  return {
    line, cum, total, steps, distance: r.distance, duration: r.duration,
    viaAt: r.legs.length > 1 ? r.legs[0].distance * scale : null,
    summary: r.legs.map(l => l.summary).filter(Boolean).join(', ')
  };
}

export function remaining(route, along) {
  let sec = 0;
  for (const s of route.steps) {
    const end = s.at + s.len;
    if (end <= along) continue;
    sec += s.at >= along || !s.len ? s.dur : s.dur * (end - along) / s.len;
  }
  return { meters: Math.max(0, route.total - along), seconds: sec };
}

export const nextStep = (route, along) => route.steps.findIndex((s, i) => i > 0 && !s.quiet && s.at > along + 5);

// Pragul de anunț atins acum, sau null. `said` este cel mai mic prag deja anunțat pentru manevră.
export function threshold(d, speed, said = Infinity) {
  const list = speed > 20 ? [1500, 500, 120] : speed > 11 ? [800, 250, 70] : [300, 40];
  const hit = list.filter(t => d <= t).pop();
  return hit !== undefined && hit < said ? hit : null;
}

export const fmtDist = m => m < 1000 ? Math.max(0, Math.round(m / 10) * 10) + ' m'
  : (m < 10000 ? (m / 1000).toFixed(1).replace('.', ',') : Math.round(m / 1000)) + ' km';

export function sayDist(m) {
  if (m < 950) return Math.max(20, m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50) + ' de metri';
  const k = Math.round(m / 100) / 10;
  return k === 1 ? 'un kilometru' : String(k).replace('.', ' virgulă ') + (Number.isInteger(k) && k >= 20 ? ' de' : '') + ' kilometri';
}

export function fmtTime(s) {
  const m = Math.max(1, Math.round(s / 60));
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
}

export const plain = s => s.normalize('NFC').replace(/./gu, c => c.normalize('NFD')[0]).toLowerCase();

export const POI = [
  { id: 'fuel', icon: '⛽', name: 'Benzinării', q: ['amenity=fuel'], words: 'benzinari|benzina|motorina' },
  { id: 'charge', icon: '🔌', name: 'Încărcare electrică', q: ['amenity=charging_station'], words: 'incarcare|statie de incarcare' },
  { id: 'parking', icon: '🅿️', name: 'Parcări', q: ['amenity=parking'], words: 'parcar' },
  { id: 'food', icon: '🍽️', name: 'Restaurante', q: ['amenity=restaurant', 'amenity=fast_food'], words: 'restaurant|mancare' },
  { id: 'cafe', icon: '☕', name: 'Cafenele', q: ['amenity=cafe'], words: 'cafe' },
  { id: 'shop', icon: '🛒', name: 'Supermarketuri', q: ['shop=supermarket'], words: 'supermarket|magazin' },
  { id: 'pharmacy', icon: '💊', name: 'Farmacii', q: ['amenity=pharmacy'], words: 'farmaci' },
  { id: 'hospital', icon: '🏥', name: 'Spitale', q: ['amenity=hospital'], words: 'spital' },
  { id: 'wc', icon: '🚻', name: 'Toalete', q: ['amenity=toilets'], words: 'toalet' },
  { id: 'hotel', icon: '🛏️', name: 'Hoteluri', q: ['tourism=hotel', 'tourism=motel'], words: 'hotel|motel' },
  { id: 'church', icon: '⛪', name: 'Biserici', q: ['amenity=place_of_worship][religion=christian'], words: 'biseric' },
  { id: 'atm', icon: '🏧', name: 'Bancomate', q: ['amenity=atm'], words: 'bancomat' }
];

export function parseCommand(said) {
  const raw = said.normalize('NFC').trim().replace(/[.!?]+$/, ''), t = plain(raw);
  if (/^(opreste|inchide) aplicatia$/.test(t)) return { cmd: 'off' };
  if (/^(opreste|anuleaza|stop)( (traseul|navigatia|navigarea|ruta))?$/.test(t)) return { cmd: 'stop' };
  if (/^((deschide|arata) )?harta$/.test(t)) return { cmd: 'map' };
  const look = t.match(/^(?:(?:arata(?:-mi)?|deschide|vreau) )?(?:(?:harta|imagini|vedere|vederea)(?: din| de| in)? ?)?(satelit(?:ul)?)?(?: ?(?:in )?(3 ?d|trei d))?$/);
  if (look && (look[1] || look[2])) return { cmd: 'look', set: { sat: !!look[1], d3: !!look[2] } };
  if (/^(trasee )?alternative$/.test(t)) return { cmd: 'alt' };
  if (/^((deschide|arata) )?istoric(ul)?$/.test(t)) return { cmd: 'history' };
  const m = t.match(/^(?:(?:cauta(?:-mi)?|gaseste(?:-mi)?|du-?\s?ma|mergi|mergem|navigheaza|vreau)(?:\s+(?:la|spre|catre|pana la|pe|in|o|un))?\s+)?(.+)$/);
  if (!m) return null;
  const rest = m[1], q = raw.slice(raw.length - rest.length);
  if (/^acasa$/.test(rest)) return { cmd: 'home' };
  if (/^(serviciu|munca|lucru|birou)$/.test(rest)) return { cmd: 'work' };
  const p = POI.find(p => new RegExp(`^(?:${p.words})\\p{L}*( (apropiata|din apropiere|pe drum))?$`, 'u').test(rest));
  return p ? { cmd: 'poi', id: p.id } : { cmd: 'search', q };
}
