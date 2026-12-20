const assert = require('node:assert/strict'),
  fs = require('node:fs');
const read = (name) => fs.readFileSync(__dirname + '/../src/' + name + '.js', 'utf8');
const { PointTime, PointClimate, PointWeek, RainGuide } = new Function(
  read('ponto/time') +
    read('ponto/climate') +
    read('ponto/week') +
    read('rain-guide') +
    ';return {PointTime,PointClimate,PointWeek,RainGuide}'
)();
const ny = PointTime.at('America/New_York');
assert.equal(ny.hours('2025-03-09').length, 23);
const repeat = ny.hours('2025-11-02');
assert.equal(repeat.length, 25);
assert.notEqual(ny.hour(repeat[1], true), ny.hour(repeat[2], true));
const nepal = PointTime.at('Asia/Kathmandu');
assert.equal(nepal.hour(nepal.hours('2026-01-01')[0]), '00h45');
function rainView(clock, dates, missing = false) {
  const days = dates.map(d => clock.hours(d)), hours = days.flat();
  const rows = new Map(hours.map(ts => [ts,{origin:'Open-Meteo',rain:1,chance:40}]));
  // A última hora atravessa a meia-noite no Nepal. Seus 4 mm entram uma única vez.
  rows.get(days[0].at(-1)).rain = 4;
  if (missing) rows.delete(days[0].at(-1));
  return PointWeek.rain(days,rows,clock,hours[0],false,hours[0],'volume');
}
const dates = ['2026-01-01','2026-01-02'];
const kathmandu = rainView(nepal,dates);
assert.match(kathmandu,/Total em 24 h/);
assert.doesNotMatch(kathmandu,/Total do dia/);
assert.match(kathmandu,/Cada linha soma a chuva das 00h45 às 00h45 do dia seguinte/);
assert.deepEqual([...kathmandu.matchAll(/class="total">([^<]+)/g)].map(m => m[1]),['27,0 mm','24,0 mm']);
assert.match(rainView(nepal,dates,true),/class="total">Incompleto/);
assert.match(rainView(PointTime.at('Asia/Kolkata'),dates),/das 00h30 às 00h30 do dia seguinte/);
const lordHowe = rainView(PointTime.at('Australia/Lord_Howe'),['2026-04-05','2026-04-06']);
assert.match(lordHowe,/<small>das 00h às 00h30 do dia seguinte<\/small>/);
assert.match(lordHowe,/<small>das 00h30 às 00h30 do dia seguinte<\/small>/);
assert.doesNotMatch(lordHowe,/Total em 24 h|Total do dia/);
assert.match(rainView(ny,['2025-11-02']),/Total do dia/);
assert.match(rainView(PointTime.at('America/Sao_Paulo'),dates),/Total do dia/);
assert.equal(PointClimate.summarize([]).total, null);
for (const date of ['2025-03-09','2025-11-02']) {
  const hours = ny.hours(date);
  const rows = new Map(hours.map((ts,i) => [ts, {origin:'Open-Meteo', rain:1, chance:2*i}]));
  const summary = PointWeek.summary(hours,rows,hours[0],false);
  assert.equal(summary.total,hours.length,'Somar todas as horas civis');
  assert.equal(summary.peak[0],2*(hours.length-1));
  rows.delete(hours[3]);
  const gap = PointWeek.summary(hours,rows,hours[0],false);
  assert.equal(gap.total,null);
  assert.equal(gap.peak,null);
}
const rows = new Map([[0,{origin:'WeatherNext 3',rain:0,prob:[0,10]}],[1,{origin:'WeatherNext 3',rain:0,prob:[25,50]}]]);
assert.deepEqual(PointWeek.summary([0,1],rows,0,true).peak,[25,50]);
assert.equal(PointWeek.summary([0,1],rows,0,true).total,0);
assert.equal(PointWeek.summary([0,1],rows,2,true).peak,null);
assert.equal(PointWeek.color(null,'volume'),'');
assert.notEqual(PointWeek.color(.1,'volume'),PointWeek.color(0,'volume'));
assert.notEqual(PointWeek.color(.1,'volume'),PointWeek.color(6,'volume'));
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
