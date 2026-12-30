import { dist, project, buildRoute, remaining, nextStep, threshold, fmtDist, sayDist, fmtTime, parseCommand, POI } from './core.js';
import { createMap } from './map.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// ---------- Date păstrate doar pe acest telefon ----------
const KEY = 'drumlin';
const DB = Object.assign({ home: null, work: null, places: [], history: [], custom: [], hidden: [], voice: true, awake: true, night: false, sat: false, d3: false }, load());
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch { toast('Nu pot salva datele pe acest telefon.'); } }

// ---------- Mesaje și voce ----------
let toastT;
function toast(m, ms = 4500) {
  $('toast').textContent = m; $('toast').classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), ms);
}
function roVoice() { return window.speechSynthesis?.getVoices().find(v => /^ro/i.test(v.lang)); }
function say(text) {
  if (!DB.voice || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ro-RO'; const v = roVoice(); if (v) u.voice = v;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

// ---------- Stare ----------
const S = { pos: null, watch: null, dest: null, via: null, routes: [], pick: 0, nav: false, prog: null, said: {}, offCount: 0, rerouteAt: 0, busy: false, follow: true, mode: null, token: 0 };

// ---------- GPS ----------
const GEO_ERR = { 1: 'Accesul la locație este refuzat. Permite-l din setările browserului pentru acest site.', 2: 'Telefonul nu găsește poziția. Verifică dacă GPS-ul este pornit.', 3: 'GPS-ul răspunde greu. Încearcă din nou, sub cerul liber.' };
const GEO_OPT = { enableHighAccuracy: true, timeout: 20000, maximumAge: 2000 };

function startGps() {
  if (S.watch !== null) return;
  if (!navigator.geolocation) return toast('Acest browser nu are GPS.');
  $('gps').textContent = 'Caut GPS…';
  S.watch = navigator.geolocation.watchPosition(onPos, e => {
    $('gps').textContent = 'Fără semnal GPS';
    if (e.code === 1 || !S.pos || Date.now() - S.pos.t > 15000) toast(GEO_ERR[e.code] || 'Eroare GPS.');
    if (e.code === 1) stopGps();
  }, GEO_OPT);
}
function stopGps() {
  if (S.watch !== null) navigator.geolocation.clearWatch(S.watch);
  S.watch = null; $('gps').textContent = 'GPS oprit'; $('speed').hidden = true;
}
function getPos() {
  if (S.pos && Date.now() - S.pos.t < 30000) return Promise.resolve(S.pos.ll);
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(Error('Acest browser nu are GPS.'));
    navigator.geolocation.getCurrentPosition(p => { record(p); ok(S.pos.ll); }, e => no(Error(GEO_ERR[e.code] || 'Eroare GPS.')), GEO_OPT);
  });
}
function record({ coords: c }) {
  const ll = [c.latitude, c.longitude], now = Date.now(), old = S.pos;
  let speed = c.speed;
  if (speed === null || Number.isNaN(speed)) speed = old && now - old.t < 10000 && now > old.t ? dist(old.ll, ll) / ((now - old.t) / 1000) : 0;
  if (speed > 90) speed = old?.speed || 0; // salt de GPS, nu viteză reală
  S.pos = { ll, speed, acc: c.accuracy, head: Number.isFinite(c.heading) && c.heading !== null ? c.heading : old?.head ?? null, t: now };
}
function onPos(p) {
  record(p);
  const { ll, speed, acc, head } = S.pos;
  $('gps').textContent = `GPS pornit · ±${Math.round(acc)} m`;
  $('speed').hidden = false; $('speed').firstChild.textContent = Math.round(speed * 3.6);
  if (map) {
    map.setMe(ll, head);
    if (S.follow && (S.nav || !S.routes.length)) follow();
  }
  if (S.nav) navigate();
}

// ---------- Hartă ----------
let map;
function initMap() {
  if (map) return map.resize();
  try {
    map = createMap($('map'), S.pos?.ll, {
      drag: () => S.follow = false,
      pick: i => { if (!S.nav) { S.pick = i; draw(); panel(); } },
      hold: ll => { if (!S.nav) choose({ name: 'Punct pe hartă', sub: ll.map(n => n.toFixed(5)).join(', '), ll }); }
    });
    map.setView(DB); if (S.pos) map.setMe(S.pos.ll, S.pos.head);
  } catch { map = null; toast('Acest browser nu poate afișa harta (lipsește WebGL). Actualizează browserul.', 8000); }
}
function follow() { const z = map.zoom(); map.follow(S.pos.ll, { nav: S.nav, head: S.pos.head, zoom: S.nav ? Math.max(z, 16) : z < 10 ? 16 : z }); }
function draw(fit) {
  if (!map) return;
  const list = S.routes.map((r, i) => ({ i, line: r.line, on: i === S.pick })).filter(r => r.on || !S.nav).sort((a, b) => a.on - b.on);
  map.draw(list, [[S.via, '📍'], [S.dest, '🏁']].filter(([p]) => p).map(([p, icon]) => [p.ll, icon]));
  if (fit && S.routes.length) map.fit(S.routes[S.pick].line);
}
function setLook(o) {
  Object.assign(DB, o); save(); map?.setView(DB);
  document.querySelectorAll('#looks [data-look]').forEach(b => b.setAttribute('aria-pressed', b.dataset.look === (DB.sat ? 'sat' : 'map') + (DB.d3 ? '3' : '')));
}
function street(ll) {
  if (!ll) return toast('Aștept poziția GPS. Încearcă din nou imediat.');
  openWeb(`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll.map(n => n.toFixed(6)).join(',')}`);
}

// ---------- Servicii online ----------
async function json(url, opt = {}) {
  const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json();
}
async function firstOf(urls, opt) {
  let err;
  for (const u of urls) try { return await json(u, opt); } catch (e) { err = e; }
  throw err;
}
const NET = what => navigator.onLine ? `${what} nu răspunde acum. Încearcă din nou în câteva momente.` : 'Nu ai internet.';

async function fetchRoutes(points) {
  const c = points.map(p => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join(';');
  const q = `${c}?overview=full&geometries=geojson&steps=true&alternatives=${points.length === 2 ? 3 : 'false'}`;
  const d = await firstOf(['https://router.project-osrm.org/route/v1/driving/' + q, 'https://routing.openstreetmap.de/routed-car/route/v1/driving/' + q]);
  if (d.code !== 'Ok' || !d.routes?.length) throw Error('no route');
  return d.routes.map(buildRoute);
}
async function geocode(q) {
  let u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&accept-language=ro&q=' + encodeURIComponent(q);
  if (S.pos) { const [a, o] = S.pos.ll; u += `&viewbox=${o - 1},${a + 1},${o + 1},${a - 1}`; }
  return (await json(u)).map(x => {
    const parts = x.display_name.split(', ');
    return { name: x.name || parts.slice(0, 2).join(' '), sub: x.display_name, ll: [+x.lat, +x.lon] };
  });
}
async function findPoi(cat) {
  let around;
  const active = S.nav && S.routes[S.pick];
  const at = await getPos();
  if (active) {
    const from = S.prog?.along || 0, pts = [at]; let last = from;
    active.line.forEach((p, i) => { if (active.cum[i] > from && active.cum[i] < from + 50000 && active.cum[i] - last > 900) { pts.push(p); last = active.cum[i]; } });
    around = '1000,' + pts.map(p => p.map(n => n.toFixed(5)).join(',')).join(',');
  } else around = '6000,' + at.map(n => n.toFixed(5)).join(',');
  const body = new URLSearchParams({ data: `[out:json][timeout:18];(${cat.q.map(q => `nwr[${q}](around:${around});`).join('')});out center 150;` });
  const d = await firstOf(['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'], { method: 'POST', body });
  return d.elements.map(e => {
    const ll = [e.lat ?? e.center?.lat, e.lon ?? e.center?.lon], t = e.tags || {};
    if (ll[0] == null) return null;
    let d = dist(at, ll);
    if (active) { const p = project(ll, active.line, active.cum); d = p.along - (S.prog?.along || 0); if (d < 0) return null; }
    const addr = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ');
    return { name: t.name || t.brand || cat.name, info: [addr, t.opening_hours].filter(Boolean).join(' · '), ll, d };
  }).filter(Boolean).sort((a, b) => a.d - b.d).slice(0, 40)
    .map(p => ({ ...p, sub: (active ? 'peste ' : 'la ') + fmtDist(p.d) + (p.info ? ' · ' + p.info : '') }));
}

// ---------- Traseu ----------
async function choose(place, stopover = false) {
  if (S.mode) {
    const m = S.mode; S.mode = null;
    DB[m] = place; save(); toast(m === 'home' ? 'Am salvat adresa de acasă.' : 'Am salvat adresa de la serviciu.');
    return go('acasa');
  }
  if (stopover && S.nav && S.dest) S.via = place;
  else { S.dest = place; S.via = null; remember(place); }
  await plan();
}
function remember(p) {
  DB.history = [{ name: p.name, sub: p.sub, ll: p.ll, t: Date.now() }, ...DB.history.filter(h => dist(h.ll, p.ll) > 30)].slice(0, 50); save();
}
async function plan() {
  if (!S.dest) return toast('Alege întâi o destinație.');
  const token = ++S.token;
  S.nav = false; S.routes = []; S.prog = null; $('turn').hidden = true; releaseWake();
  go('harta'); draw(); panel('Calculez traseul…');
  try {
    const at = await getPos();
    const r = await fetchRoutes([at, ...(S.via ? [S.via.ll] : []), S.dest.ll]);
    if (token !== S.token) return;
    S.routes = r; S.pick = 0; draw(true); panel();
  } catch (e) {
    if (token !== S.token) return;
    panel(/locați|poziți|GPS/.test(e.message) ? e.message : e.message === 'no route' || /HTTP 400/.test(e.message) ? 'Nu există traseu rutier până acolo.' : NET('Serviciul de trasee'), true);
  }
}
function begin() {
  Object.assign(S, { nav: true, prog: null, said: {}, offCount: 0, follow: true });
  startGps(); keepAwake(); draw(); panel();
  if (DB.voice && window.speechSynthesis?.getVoices().length && !roVoice()) toast('Telefonul nu are voce în română. Vezi „Ajutor și despre”.', 7000);
  say('Pornim la drum. Drum lin!');
  if (S.pos) { follow(); navigate(); }
}
function stopRoute(silent) {
  const had = S.nav || S.dest;
  S.token++;
  Object.assign(S, { nav: false, dest: null, via: null, routes: [], prog: null });
  window.speechSynthesis?.cancel(); releaseWake(); $('turn').hidden = true; panel(); draw(); tiles();
  if (location.hash !== '#harta') stopGps();
  if (!silent) toast(had ? 'Traseul a fost oprit.' : 'Nu ai niciun traseu activ.');
}
function navigate() {
  const r = S.routes[S.pick]; if (!r || S.busy) return;
  const { ll, acc, speed } = S.pos;
  const p = project(ll, r.line, r.cum, S.prog);
  if (p.off > 45 + Math.min(acc, 60)) {
    if (++S.offCount >= 3 && Date.now() - S.rerouteAt > 12000) reroute();
    return;
  }
  S.offCount = 0; S.prog = p;
  if (r.viaAt !== null && S.via && p.along > r.viaAt + 60) { S.via = null; draw(); }
  if (r.total - p.along < 30) {
    say('Ai ajuns la destinație.'); const n = S.dest.name; stopRoute(true);
    return toast('Ai ajuns: ' + n, 8000);
  }
  const i = nextStep(r, p.along), s = r.steps[i];
  if (s) {
    const d = s.at - p.along, th = threshold(d, speed, S.said[i]);
    $('turn').hidden = false; $('arrow').textContent = s.arrow; $('turnDist').textContent = fmtDist(d); $('turnText').textContent = s.text;
    if (th !== null) {
      S.said[i] = th;
      say(d < 75 || th <= 120 && speed > 20 ? s.text : `Peste ${sayDist(d)}, ${s.text}`);
    }
  }
  panel();
}
async function reroute() {
  S.busy = true; S.rerouteAt = Date.now(); const token = S.token;
  toast('Recalculez traseul…'); say('Recalculez traseul.');
  try {
    const routes = await fetchRoutes([S.pos.ll, ...(S.via ? [S.via.ll] : []), S.dest.ll]);
    if (token === S.token) { Object.assign(S, { routes, pick: 0, prog: null, said: {}, offCount: 0 }); draw(); }
  } catch { if (token === S.token) toast('Nu pot recalcula acum. Încerc din nou în curând.'); }
  S.busy = false;
  if (S.nav && !S.offCount) navigate();
}

function panel(msg, retry) {
  const el = $('panel'), r = S.routes[S.pick];
  el.hidden = !(msg || r); if (el.hidden) return;
  if (S.nav) {
    const left = remaining(r, S.prog?.along || 0), eta = new Date(Date.now() + left.seconds * 1000);
    if (!$('eta')) {
      el.innerHTML = '<div class="row"><div class="stat"><b id="eta"></b><span id="left"></span></div><button class="bad" data-a="stop" style="flex:0 1 130px">Oprește</button></div>';
    }
    $('eta').textContent = fmtTime(left.seconds);
    $('left').textContent = `${fmtDist(left.meters)} · ajungi la ${hm(eta)}`;
    return;
  }
  const close = '<button class="sub" data-a="stop">Renunță</button>';
  if (msg) { el.innerHTML = `<h3>${esc(S.dest?.name)}</h3><p>${esc(msg)}</p><div class="row">${retry ? '<button class="main" data-a="retry">Încearcă din nou</button>' : ''}${close}</div>`; return; }
  el.innerHTML = `<h3>${esc(S.dest.name)}</h3><p>${S.via ? 'Cu oprire la ' + esc(S.via.name) : esc(S.dest.sub)}</p>` +
    S.routes.map((x, i) => `<div class="item ${i === S.pick ? 'on' : ''}"><button data-r="${i}"><b>${fmtTime(x.duration)} · ${fmtDist(x.distance)}</b><small>${esc(x.summary || 'Traseul ' + (i + 1))}</small></button></div>`).join('') +
    `<div class="row"><button class="main" data-a="go">Pornește</button><button class="sub" data-a="save">Salvează</button><button class="sub" data-a="street">Vezi locul</button>${close}</div>`;
}
$('panel').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.r) { S.pick = +b.dataset.r; draw(true); return panel(); }
  ({ go: begin, stop: () => stopRoute(), retry: plan, street: () => street(S.dest.ll), save: () => {
    if (DB.places.some(p => dist(p.ll, S.dest.ll) < 30)) return toast('Locul este deja salvat.');
    DB.places.unshift({ name: S.dest.name, sub: S.dest.sub, ll: S.dest.ll }); save(); toast('Salvat în Locurile mele.');
  } })[b.dataset.a]?.();
};

// ---------- Ecran aprins ----------
let lock;
async function keepAwake() { if (!DB.awake || !S.nav || lock) return; try { lock = await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => lock = null); if (!S.nav) releaseWake(); } catch { } }
function releaseWake() { lock?.release(); lock = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });

// ---------- Comandă vocală ----------
let listening;
function voice() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return toast('Acest browser nu are comandă vocală. Pe Android, folosește Chrome.');
  if (listening) return listening.stop();
  window.speechSynthesis?.cancel();
  const r = listening = new R(); let heard = false; r.lang = 'ro-RO';
  r.onstart = () => toast('Te ascult… Spune, de exemplu: „Du-mă acasă”.', 9000);
  r.onresult = e => { heard = true; const t = e.results[0][0].transcript; toast('Am auzit: ' + t); run(parseCommand(t)); };
  r.onerror = e => { heard = true; toast({ 'not-allowed': 'Microfonul este blocat. Permite-l din setările browserului.', 'no-speech': 'Nu am auzit nimic.', network: 'Comanda vocală are nevoie de internet.' }[e.error] || 'Comanda vocală nu a mers. Încearcă din nou.'); };
  r.onend = () => { listening = null; if (!heard) toast('Nu am înțeles. Încearcă din nou.'); };
  try { r.start(); } catch { listening = null; toast('Comanda vocală nu a pornit.'); }
}
function run(c) {
  if (!c) return;
  ({ home: () => goSaved('home'), work: () => goSaved('work'), map: () => go('harta'), stop: () => stopRoute(), off: turnOff, look: () => { setLook(c.set); go('harta'); }, alt: alternatives, history: () => go('istoric'),
    poi: () => showPoi(c.id), search: () => search(c.q) })[c.cmd]();
}

// ---------- Acțiuni ----------
function goSaved(k) {
  if (DB[k]) return choose(DB[k]);
  S.mode = k; go('cauta');
}
function alternatives() {
  if (!S.dest) return toast('Alege întâi o destinație, apoi vezi traseele alternative.');
  S.via = null; plan();
}
function turnOff() { stopRoute(true); stopGps(); listening?.abort(); $('off').hidden = false; }
$('wake').onclick = () => { $('off').hidden = true; go('acasa'); };
let query = '', poiId = null;
function search(q) { query = q; if (location.hash === '#cauta') render(); else go('cauta'); }
function showPoi(id) { poiId = id; if (location.hash === '#drum') render(); else go('drum'); }

const TILES = [
  ['harta', '🗺️', 'Harta', () => go('harta')], ['cauta', '🔍', 'Caută', () => { S.mode = null; query = ''; go('cauta'); }],
  ['home', '🏠', 'Du-mă acasă', () => goSaved('home')], ['work', '💼', 'Du-mă la serviciu', () => goSaved('work')],
  ['istoric', '🕘', 'Istoric', () => go('istoric')], ['drum', '📍', 'Locuri pe drum', () => { poiId = null; go('drum'); }],
  ['locuri', '⭐', 'Locurile mele', () => go('locuri')], ['alt', '🔀', 'Alternative', alternatives],
  ['tv', '📺', 'TV', () => go('tv')], ['stop', '⏹️', 'Oprește traseul', () => stopRoute()],
  ['ajutor', 'ℹ️', 'Ajutor și despre', () => go('ajutor')], ['off', '📴', 'Oprește aplicația', turnOff]
];
function tiles() {
  const el = $('tiles'); el.replaceChildren();
  const add = (icon, name, fn, cls = '') => {
    const b = document.createElement('button'); b.className = cls + (/\S{11}/.test(name) ? ' long' : '');
    b.innerHTML = `<span class="ic" aria-hidden="true">${esc(icon)}</span><span>${esc(name)}</span>`; b.onclick = fn; el.append(b);
  };
  TILES.filter(t => !DB.hidden.includes(t[0])).forEach(t => add(t[1], t[2], t[3]));
  DB.custom.forEach(c => add(c.icon, c.name, () => {
    if (c.type === 'poi') showPoi(c.value);
    else if (c.type === 'web') openWeb(c.value);
    else { S.mode = null; search(c.value); }
  }));
  add('✏️', 'Adaugă butoane', () => go('butoane'), 'dash');
  add('⚙️', 'Opțiuni', () => go('optiuni'));
  add('🎤', 'Comandă vocală', voice, 'wide');
  $('active').hidden = !S.nav;
}
function openWeb(u) {
  if (S.nav && S.pos?.speed > 2) return toast('Pentru siguranță, se deschide doar când mașina stă pe loc.');
  window.open(u, '_blank', 'noopener');
}

// ---------- Ecrane ----------
const TITLES = { cauta: 'Caută', istoric: 'Istoric', drum: 'Locuri pe drum', locuri: 'Locurile mele', tv: 'TV', ajutor: 'Ajutor și despre', butoane: 'Adaugă butoane', optiuni: 'Opțiuni' };
function go(v) { const h = v === 'acasa' ? '' : '#' + v; if (location.hash === h) return render(); if (h) location.hash = h; else { history.pushState(null, '', location.pathname + location.search); render(); } }
addEventListener('hashchange', render); addEventListener('popstate', render);

function list(items, onPick, onDel, empty) {
  const box = document.createElement('div');
  if (!items.length) { const p = document.createElement('p'); p.textContent = empty; box.append(p); }
  items.forEach((it, i) => {
    const d = document.createElement('div'); d.className = 'item';
    d.innerHTML = `<button><b>${esc(it.name)}</b><small>${esc(it.sub)}</small></button>` + (onDel ? '<button class="x" aria-label="Șterge">🗑️</button>' : '');
    d.children[0].onclick = () => onPick(it); if (onDel) d.children[1].onclick = () => { onDel(i); save(); render(); };
    box.append(d);
  });
  return box;
}

let viewToken = 0;
function render() {
  const v = location.hash.slice(1), t = ++viewToken, isMap = v === 'harta';
  if (v !== 'cauta') { S.mode = null; query = ''; }
  $('looks').hidden = true; $('v-harta').hidden = !isMap; $('v-lista').hidden = !TITLES[v]; $('v-acasa').hidden = isMap || !!TITLES[v];
  if (isMap) { initMap(); startGps(); draw(); if (S.nav && S.pos && S.follow) follow(); return; }
  if (!S.nav) stopGps();
  if (!TITLES[v]) return tiles();
  $('title').textContent = TITLES[v]; scrollTo(0, 0);
  const b = $('body'); b.replaceChildren(); VIEWS[v](b, () => t === viewToken);
}

const VIEWS = {
  cauta(b, alive) {
    if (S.mode) $('title').textContent = S.mode === 'home' ? 'Unde este acasă?' : 'Unde este serviciul?';
    b.innerHTML = '<form><input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Adresă, oraș sau loc" aria-label="Adresă, oraș sau loc"><button class="main">Caută</button></form><div id="res"></div>';
    const q = $('q'), res = $('res');
    const find = async () => {
      const text = q.value.trim(); if (!text) return;
      query = text; q.blur(); res.textContent = 'Caut…';
      const my = res.dataset.n = String(Math.random());
      try {
        const r = await geocode(text);
        if (alive() && res.dataset.n === my) res.replaceChildren(list(r, p => choose(p), null, 'Nu am găsit nimic. Încearcă să adaugi și orașul.'));
      } catch { if (alive() && res.dataset.n === my) res.textContent = NET('Căutarea'); }
    };
    b.firstChild.onsubmit = e => { e.preventDefault(); find(); };
    if (query) { q.value = query; find(); } else {
      q.focus();
      if (!S.mode && DB.history.length) res.append(list(DB.history.slice(0, 5), p => choose(p)));
    }
  },
  istoric(b) {
    b.append(list(DB.history.map(h => ({ ...h, sub: new Date(h.t).toLocaleDateString('ro-RO') + ' · ' + h.sub })), p => choose(DB.history.find(h => h.t === p.t)), i => DB.history.splice(i, 1), 'Aici apar destinațiile alese de tine.'));
  },
  locuri(b) {
    b.append(list(DB.places, p => choose(p), i => DB.places.splice(i, 1), 'Niciun loc salvat. Caută o destinație și apasă „Salvează”.'));
  },
  async drum(b, alive) {
    const cat = POI.find(p => p.id === poiId);
    if (!cat) {
      b.innerHTML = `<p>${S.nav ? 'Caut de-a lungul traseului, pe următorii 50 km.' : 'Caut în jurul tău, până la 6 km.'}</p><div class="grid">${POI.map(p => `<button data-p="${p.id}">${p.icon} ${p.name}</button>`).join('')}</div>`;
      b.onclick = e => { const p = e.target.closest('[data-p]'); if (p) showPoi(p.dataset.p); };
      return;
    }
    b.onclick = null;
    $('title').textContent = cat.name; b.innerHTML = '<p>Caut…</p>';
    try { const r = await findPoi(cat); if (alive()) b.replaceChildren(list(r, p => choose({ name: p.name, sub: p.info || cat.name, ll: p.ll }, true), null, 'Nu am găsit nimic în zonă.')); }
    catch (e) { if (alive()) b.innerHTML = `<p>${esc(Object.values(GEO_ERR).includes(e.message) ? e.message : NET('Căutarea de locuri'))}</p>`; }
  },
  tv(b) {
    b.innerHTML = '<p>Se deschid pe site-urile lor oficiale. Unele cer cont sau merg doar în anumite țări. În timpul mersului, TV-ul este blocat.</p>';
    b.append(list([
      { name: 'TVR+', sub: 'tvrplus.ro', u: 'https://www.tvrplus.ro' }, { name: 'Digi24', sub: 'digi24.ro', u: 'https://www.digi24.ro/live/digi24' },
      { name: 'Trinitas TV', sub: 'trinitas.tv', u: 'https://www.trinitas.tv' }, { name: 'YouTube', sub: 'youtube.com', u: 'https://www.youtube.com' }
    ], x => openWeb(x.u)));
  },
  butoane(b) {
    b.innerHTML = `<form><input id="bn" maxlength="24" required placeholder="Numele butonului" aria-label="Numele butonului">
      <select id="bi" aria-label="Pictogramă">${['❤️', '⛪', '🏫', '👪', '🏥', '🛒', '⛽', '☕', '🏋️', '✈️', '🎵', '🌐'].map(x => `<option>${x}</option>`).join('')}</select>
      <select id="bt" aria-label="Ce face butonul"><option value="search">Caută o adresă</option><option value="poi">Arată locuri din apropiere</option><option value="web">Deschide un site</option></select>
      <input id="bv" aria-label="Adresă"><select id="bp" hidden aria-label="Categorie">${POI.map(p => `<option value="${p.id}">${p.icon} ${p.name}</option>`).join('')}</select>
      <button class="main">Adaugă butonul</button></form>`;
    const type = $('bt'), sync = () => { const p = type.value === 'poi'; $('bp').hidden = !p; $('bv').hidden = p; $('bv').placeholder = type.value === 'web' ? 'https://…' : 'Adresa'; };
    type.onchange = sync; sync();
    b.firstChild.onsubmit = e => {
      e.preventDefault(); let value = type.value === 'poi' ? $('bp').value : $('bv').value.trim();
      if (!value) return toast('Completează adresa.');
      if (type.value === 'web') {
        if (!/^[a-z]+:/i.test(value)) value = 'https://' + value;
        try { if (!/^https?:$/.test(new URL(value).protocol)) throw 0; } catch { return toast('Adresa site-ului nu este corectă.'); }
      }
      DB.custom.push({ name: $('bn').value.trim() || 'Buton', icon: $('bi').value, type: type.value, value }); save(); toast('Butonul este pe ecranul principal.'); render();
    };
    if (DB.custom.length) { b.insertAdjacentHTML('beforeend', '<h3>Butoanele tale</h3>'); b.append(list(DB.custom.map(c => ({ name: c.icon + ' ' + c.name, sub: c.type === 'poi' ? POI.find(p => p.id === c.value)?.name : c.value })), () => toast('Apasă 🗑️ ca să ștergi butonul.'), i => DB.custom.splice(i, 1))); }
    b.insertAdjacentHTML('beforeend', '<h3>Butoane afișate</h3>' + TILES.map(t => `<label class="t">${t[1]} ${t[2]}<input type="checkbox" data-h="${t[0]}" ${DB.hidden.includes(t[0]) ? '' : 'checked'}></label>`).join(''));
    b.onchange = e => { const h = e.target.dataset.h; if (!h) return; DB.hidden = DB.hidden.filter(x => x !== h); if (!e.target.checked) DB.hidden.push(h); save(); };
  },
  optiuni(b) {
    const adr = k => DB[k] ? esc(DB[k].sub || DB[k].name) : 'Nu este setată';
    b.innerHTML = [['voice', 'Indicații vocale'], ['awake', 'Ține ecranul aprins pe traseu'], ['night', 'Hartă de noapte']].map(([k, n]) => `<label class="t">${n}<input type="checkbox" data-o="${k}" ${DB[k] ? 'checked' : ''}></label>`).join('') +
      `<h3>Adrese</h3><div class="item"><button data-k="home"><b>🏠 Acasă</b><small>${adr('home')}</small></button></div><div class="item"><button data-k="work"><b>💼 Serviciu</b><small>${adr('work')}</small></button></div>
      <h3>Date</h3><button class="bad" id="wipe">Șterge toate datele mele</button>`;
    b.onchange = e => { const k = e.target.dataset.o; if (k) { DB[k] = e.target.checked; save(); theme(); if (k === 'awake') DB.awake ? keepAwake() : releaseWake(); } };
    b.querySelectorAll('[data-k]').forEach(x => x.onclick = () => { S.mode = x.dataset.k; go('cauta'); });
    let sure = false;
    $('wipe').onclick = e => {
      if (!sure) { sure = true; e.target.textContent = 'Sigur? Apasă încă o dată'; return; }
      try { localStorage.removeItem(KEY); } catch { } location.reload();
    };
  },
  ajutor(b) {
    b.innerHTML = `<h3>Cum pornești</h3><ol><li>Apasă <b>Caută</b> și scrie adresa.</li><li>Alege traseul și apasă <b>Pornește</b>.</li><li>Urmează vocea și săgețile.</li></ol>
      <p>Pe hartă poți ține apăsat pe orice loc ca să mergi acolo.</p>
      <h3>Imagini reale și 3D</h3><p>Pe hartă, apasă 🛰️ și alege: hartă, hartă 3D, satelit sau satelit 3D. În 3D, trage cu două degete în sus sau în jos ca să înclini harta și rotește-le ca să te uiți în jur. „Poze de pe stradă” deschide Google Street View. Imaginile nu sunt în direct: pot fi vechi de câțiva ani, iar satelitul și 3D-ul consumă mai mult internet.</p>
      <h3>Ce poți spune</h3><ul><li>„Du-mă acasă”, „Du-mă la serviciu”</li><li>„Caută Strada Lungă Brașov”</li><li>„Caută o benzinărie”</li><li>„Arată satelitul”, „Harta 3D”</li><li>„Oprește traseul”</li></ul>
      <h3>Pune-o pe telefon</h3><p>Android: meniul Chrome ⋮, apoi „Adaugă la ecranul principal”. iPhone: în Safari, butonul Distribuie, apoi „Adaugă la ecranul principal”.</p>
      <h3>Bine de știut</h3><ul><li>Lasă aplicația deschisă, cu ecranul aprins. Dacă o ascunzi sau blochezi telefonul, indicațiile se opresc.</li><li>Nu arată traficul, radarele sau limitele de viteză.</li><li>Are nevoie de internet pentru hartă, căutare și trasee.</li><li>Timpii sunt estimări. Respectă mereu semnele de pe drum.</li><li>Dacă nu auzi vocea în română pe Android: Setări, caută „Text în vorbire” și instalează limba română.</li></ul>
      <h3>Datele tale</h3><p>Adresele, istoricul și butoanele rămân doar pe acest telefon. Când cauți sau ceri un traseu, textul căutat și poziția necesară merg la serviciile publice OpenStreetMap: Nominatim, OSRM și Overpass. Serverele care dau imaginile hărții văd zona la care te uiți, iar Google primește locul doar dacă deschizi pozele de pe stradă. Comanda vocală este prelucrată de serviciul de voce al browserului.</p>
      <h3>Despre</h3><p>Drum Lin folosește date de hartă © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">contribuitorii OpenStreetMap</a> și biblioteca MapLibre. Imaginile din satelit sunt de la Esri, clădirile 3D de la OpenFreeMap, iar relieful de la Mapzen.</p>`;
  }
};

// ---------- Pornire ----------
const hm = d => d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
let battery;
function clock() {
  const d = new Date();
  $('clock').textContent = `${d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' }).replace('.', '')} · ${hm(d)}` + (battery ? ` · 🔋${Math.round(battery.level * 100)}%` : '');
}
new ResizeObserver(() => document.body.style.setProperty('--ph', $('panel').offsetHeight + 'px')).observe($('panel'));
function theme() { setLook({}); }
$('back').onclick = () => { if (location.hash === '#drum' && poiId) { poiId = null; return render(); } go('acasa'); };
$('active').onclick = () => go('harta');
$('mHome').onclick = () => go('acasa');
$('mFind').onclick = () => { query = ''; go('cauta'); };
$('mVoice').onclick = voice;
$('mLook').onclick = () => $('looks').hidden = !$('looks').hidden;
$('looks').onclick = e => {
  const l = e.target.closest('button')?.dataset.look; if (!l) return;
  $('looks').hidden = true;
  if (l === 'street') return street(S.nav ? S.pos?.ll : S.dest?.ll || S.pos?.ll);
  setLook({ sat: l.startsWith('sat'), d3: l.endsWith('3') });
};
$('mCenter').onclick = () => { S.follow = true; startGps(); if (S.pos) { follow(); } };
theme(); render(); clock(); setInterval(clock, 10000);
window.speechSynthesis?.getVoices();
navigator.getBattery?.().then(b => { battery = b; clock(); b.addEventListener('levelchange', clock); }).catch(() => { });
navigator.serviceWorker?.register('sw.js').catch(() => { });
