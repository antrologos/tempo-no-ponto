const assert = require('node:assert/strict'),
  fs = require('node:fs');
const read = (name) => fs.readFileSync(__dirname + '/../src/' + name + '.js', 'utf8');
const { PointTime, PointClimate, RainGuide } = new Function(
  read('ponto/time') +
    read('ponto/climate') +
    read('rain-guide') +
    ';return {PointTime,PointClimate,RainGuide}'
)();
const ny = PointTime.at('America/New_York');
assert.equal(ny.hours('2025-03-09').length, 23);
const repeat = ny.hours('2025-11-02');
assert.equal(repeat.length, 25);
assert.notEqual(ny.hour(repeat[1], true), ny.hour(repeat[2], true));
const nepal = PointTime.at('Asia/Kathmandu');
assert.equal(nepal.hour(nepal.hours('2026-01-01')[0]), '00h45');
const s = PointClimate.summarize([
  { rain: 0, low: 11, high: 24 },
  { rain: 3, low: 12, high: 30 },
  { rain: null, low: null, high: null }
]);
assert.deepEqual(s, { covered: 2, wet: 1, total: null, low: 11.5, high: 27 });
assert.deepEqual([null, 0, 0.1, 0.2, 2, 6, 15].map(RainGuide.label), [
  'Sem dados',
  'Sem chuva',
  'Traços de chuva',
  'Chuva fraca',
  'Chuva moderada',
  'Chuva forte',
  'Chuva muito forte'
]);
console.log('OK · Fuso do ponto, calendário, volumes e lacunas.');
