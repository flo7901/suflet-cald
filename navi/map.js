// Harta: hartă simplă sau satelit, plată sau 3D (relief și clădiri). Coordonatele primite sunt [lat, lon].
const gl = () => window.maplibregl;
const rev = p => [p[1], p[0]];
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const raster = (url, maxzoom, attribution) => ({ type: 'raster', tiles: [url], tileSize: 256, maxzoom, attribution });
const empty = { type: 'FeatureCollection', features: [] };

const STYLE = {
  version: 8,
  sources: {
    osm: raster('https://tile.openstreetmap.org/{z}/{x}/{y}.png', 19, '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'),
    sat: raster(ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', 18, 'Imagini © Esri, Maxar, Earthstar Geographics'),
    roads: raster(ESRI + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', 18, ''),
    places: raster(ESRI + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', 18, ''),
    routes: { type: 'geojson', data: empty }
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#dfe5e8' } },
    { id: 'osm', type: 'raster', source: 'osm' },
    ...['sat', 'roads', 'places'].map(id => ({ id, type: 'raster', source: id, layout: { visibility: 'none' } })),
    { id: 'edge', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#fff', 'line-width': ['case', ['get', 'on'], 12, 9] } },
    { id: 'route', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['case', ['get', 'on'], '#1a73e8', '#7c8aa0'], 'line-width': ['case', ['get', 'on'], 8, 6] } }
  ]
};

export function createMap(el, center, on) {
  const map = new (gl().Map)({ container: el, style: STYLE, center: rev(center || [50, 15]), zoom: center ? 15 : 3, maxPitch: 75, attributionControl: false });
  map.addControl(new (gl().AttributionControl)({ compact: false }));
  let ready = false, touching = false, view = {}, routes = empty, me, pins = [], hold, lift;
  const mark = (cls, html, opt) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; return new (gl().Marker)({ element: e, opacityWhenCovered: '1', ...opt }); };

  function apply() {
    if (!ready) return;
    const show = (id, v) => map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
    show('osm', !view.sat); ['sat', 'roads', 'places'].forEach(id => show(id, view.sat));
    const dark = view.night && !view.sat;
    map.setPaintProperty('osm', 'raster-brightness-min', dark ? .92 : 0);
    map.setPaintProperty('osm', 'raster-brightness-max', dark ? .08 : 1);
    map.setPaintProperty('osm', 'raster-hue-rotate', dark ? 180 : 0);
    map.setPaintProperty('bg', 'background-color', dark ? '#1b222c' : '#dfe5e8');
    if (view.d3 && !map.getSource('dem')) {
      map.addSource('dem', { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14, tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution: 'Relief: Mapzen' });
      map.addSource('ofm', { type: 'vector', url: 'https://tiles.openfreemap.org/planet' });
      map.addLayer({
        id: 'buildings', type: 'fill-extrusion', source: 'ofm', 'source-layer': 'building', minzoom: 14, filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-color': '#d9d2c5', 'fill-extrusion-opacity': .85
        }
      }, 'edge');
    }
    if (map.getLayer('buildings')) show('buildings', view.d3);
    map.setTerrain(view.d3 ? { source: 'dem', exaggeration: 1 } : null);
  }

  map.on('style.load', () => { ready = true; map.getSource('routes').setData(routes); apply(); });
  // Relieful se descarcă după ce camera s-a așezat; fără repoziționare, camera ar rămâne sub munte.
  const relift = () => { if (!view.d3) return; if (touching || map.isMoving()) lift = setTimeout(relift, 150); else map.jumpTo({ center: map.getCenter() }); };
  map.on('sourcedata', e => { if (e.sourceId === 'dem' && e.tile) { clearTimeout(lift); lift = setTimeout(relift, 150); } });
  map.on('dragstart', on.drag);
  map.on('click', 'route', e => { const f = e.features.find(f => !f.properties.on); if (f) on.pick(f.properties.i); });
  // Apăsare lungă: evenimentul „contextmenu” lipsește pe iPhone, așa că măsurăm și noi.
  const stop = () => clearTimeout(hold);
  map.on('contextmenu', e => { stop(); on.hold([e.lngLat.lat, e.lngLat.lng]); });
  map.on('touchstart', e => { touching = true; stop(); if (e.points.length === 1) hold = setTimeout(() => on.hold([e.lngLat.lat, e.lngLat.lng]), 700); });
  map.on('touchmove', stop);
  for (const n of ['touchend', 'touchcancel']) map.on(n, () => { touching = false; stop(); });

  return {
    resize: () => map.resize(),
    zoom: () => map.getZoom(),
    setView(v) {
      const was = view.d3; view = { ...v }; apply();
      if (!!was !== !!v.d3) map.easeTo({ pitch: v.d3 ? 60 : 0, bearing: 0, duration: 600 });
    },
    setMe(ll, head) {
      if (!me) me = mark('me', '<i></i>', { rotationAlignment: 'map' }).setLngLat(rev(ll)).addTo(map);
      me.setLngLat(rev(ll)).setRotation(head || 0);
      me.getElement().firstChild.hidden = head === null;
    },
    follow(ll, { nav, head, zoom }) {
      if (touching) return;
      const chase = nav && view.d3;
      map.easeTo({ center: rev(ll), zoom, duration: Math.abs(map.getZoom() - zoom) > 3 ? 0 : 700, // salt direct, ca să nu descarce toate nivelurile
         pitch: view.d3 ? 60 : 0, ...(chase && head !== null ? { bearing: head } : view.d3 ? {} : { bearing: 0 }), offset: [0, chase ? el.clientHeight * .18 : 0] });
    },
    draw(list, pinList) {
      routes = { type: 'FeatureCollection', features: list.map(r => ({ type: 'Feature', properties: { i: r.i, on: r.on }, geometry: { type: 'LineString', coordinates: r.line.map(rev) } })) };
      if (ready) map.getSource('routes').setData(routes);
      pins.forEach(p => p.remove());
      pins = pinList.map(([ll, icon]) => mark('pin', icon, { anchor: 'bottom' }).setLngLat(rev(ll)).addTo(map));
    },
    fit(line) {
      const b = new (gl().LngLatBounds)(); line.forEach(p => b.extend(rev(p)));
      map.fitBounds(b, { padding: { top: 70, left: 30, right: 80, bottom: el.clientHeight * .45 }, maxZoom: 17, pitch: view.d3 ? 45 : 0, bearing: 0, duration: 0 });
    }
  };
}
