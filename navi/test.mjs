// Rulează cu: node navi/test.mjs
import assert from 'node:assert/strict';
import * as c from './core.js';

const near = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
near(c.dist([55, 12], [56, 12]), 111195, 50);

const line = [[55, 12], [55.01, 12], [55.01, 12.02]], cum = c.cumulative(line);
const p = c.project([55.005, 12.0001], line, cum);
near(p.along, 556, 3); near(p.off, 6.4, 1);

// traseu dus-întors: nu sare pe sensul de întoarcere
const back = [[55, 12], [55.01, 12], [55, 12]], bc = c.cumulative(back);
near(c.project([55.004, 12], back, bc, { idx: 0, along: 400 }).along, 445, 3);

const st = (type, modifier, distance, name = '', exit) => ({ distance, duration: distance / 10, name, maneuver: { type, modifier, exit } });
const r = c.buildRoute({
  distance: cum[2], duration: cum[2] / 10, geometry: { coordinates: line.map(x => [x[1], x[0]]) },
  legs: [{ distance: cum[2], summary: 'A', steps: [st('depart', '', cum[1]), st('turn', 'right', cum[2] - cum[1], 'Strada Mare'), st('arrive', '', 0)] }]
});
assert.equal(c.nextStep(r, 100), 1);
assert.equal(r.steps[1].text, 'virează la dreapta pe Strada Mare');
assert.equal(c.nextStep(r, cum[1] + 10), 2);
near(c.remaining(r, cum[1]).seconds, (cum[2] - cum[1]) / 10, 1);
assert.equal(c.instruction(st('roundabout', 'right', 1, '', 2)).text, 'în sensul giratoriu, ia a doua ieșire');

assert.equal(c.threshold(290, 5), 300);
assert.equal(c.threshold(200, 5, 300), null);
assert.equal(c.threshold(30, 5, 300), 40);
assert.equal(c.threshold(2000, 5), null);
assert.equal(c.sayDist(300), '300 de metri');
assert.equal(c.sayDist(1000), 'un kilometru');
assert.equal(c.fmtDist(1540), '1,5 km');
assert.equal(c.fmtTime(3900), '1 h 5 min');

const cmd = s => c.parseCommand(s);
assert.deepEqual(cmd('Du-mă acasă'), { cmd: 'home' });
assert.deepEqual(cmd('du mă la serviciu'), { cmd: 'work' });
assert.deepEqual(cmd('Caută o benzinărie'), { cmd: 'poi', id: 'fuel' });
assert.deepEqual(cmd('caută restaurante din apropiere'), { cmd: 'poi', id: 'food' });
assert.deepEqual(cmd('Du-mă la Strada Farmaciei 3'), { cmd: 'search', q: 'Strada Farmaciei 3' });
assert.deepEqual(cmd('Caută Brașov'), { cmd: 'search', q: 'Brașov' });
assert.deepEqual(cmd('Oprește traseul'), { cmd: 'stop' });
assert.deepEqual(cmd('oprește aplicația.'), { cmd: 'off' });
assert.deepEqual(cmd('harta'), { cmd: 'map' });
assert.deepEqual(cmd('Arată satelitul'), { cmd: 'look', set: { sat: true, d3: false } });
assert.deepEqual(cmd('harta 3D'), { cmd: 'look', set: { sat: false, d3: true } });
assert.deepEqual(cmd('satelit 3 D'), { cmd: 'look', set: { sat: true, d3: true } });
assert.equal(cmd('Caută Satelit Residence').cmd, 'search');
console.log('Toate testele au trecut');
