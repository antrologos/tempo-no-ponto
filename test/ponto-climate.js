/* Exercita os pedidos mensais e o resumo de dez anos sem rede nem espera real. */
const assert = require('node:assert/strict'), fs = require('node:fs');
const code = ['time','climate'].map(name => fs.readFileSync(__dirname + '/../src/ponto/' + name + '.js','utf8')).join('\n');
const create = new Function('fetch','Date','setTimeout',code + '\nreturn PointClimate;');
const day = 86400000;
function screen(fetch, instant = '2026-12-20T10:00Z', zone = 'America/Sao_Paulo') {
  class Clock extends Date { static now() { return Date.parse(instant); } }
  const climate = create((url,opts) => fetch(new URL(url).searchParams,opts),Clock,
    (fn,ms) => ms === 230 ? queueMicrotask(fn) : setTimeout(fn,ms));
  const result = {querySelectorAll:()=>[]};
  const input = {value:'2026-12',checkValidity:()=>true};
  const buttons = [{},{}];
  const el = {querySelector:s => s==='input' ? input : result,querySelectorAll:()=>buttons};
  const controller = new AbortController();
  climate.open(el,{lat:-22,lon:-43,zone,signal:controller.signal});
  return {input,result,buttons,controller};
}
function ok(q,missing = '') {
  const start = Date.parse(q.get('start_date')), end = Date.parse(q.get('end_date'));
  const time = Array.from({length:(end-start)/day+1},(_,i)=>new Date(start+i*day).toISOString().slice(0,10));
  const daily = {time}, daily_units = {};
  for (const [name,v] of [['precipitation_sum',1],['temperature_2m_min',19],['temperature_2m_max',29]]) {
    daily_units[name] = name === 'precipitation_sum' ? 'mm' : '°C';
    daily[name] = time.map((_,i) => !i && name===missing ? null : v);
  }
  return Response.json({daily,daily_units});
}
(async () => {
  for (const [instant, zone, last] of [
    ['2026-12-20T10:00Z','America/Sao_Paulo','2026-12-20'],
    ['2026-12-20T01:00Z','America/Sao_Paulo','2026-12-19'],
    ['2026-12-20T20:00Z','Asia/Tokyo','2026-12-20']
  ]) {
    const calls = [];
    const {buttons,result} = screen(q=>{calls.push(q.get('end_date'));return ok(q);},instant,zone);
    await buttons[0].onclick();
    assert.deepEqual(calls,[last]);
    assert.match(result.innerHTML,/Mês incompleto/);
    assert.doesNotMatch(result.innerHTML,/Total de/);
  }
  const years = [];
  const comparison = screen(q=>{
    const year = q.get('start_date').slice(0,4);
    years.push(year);
    if (year==='2024') return new Response(null,{status:404});
    if (year==='2023') return ok(q,'precipitation_sum');
    if (year==='2022') return ok(q,'temperature_2m_min');
    return ok(q);
  });
  comparison.input.value='2010-02';
  await comparison.buttons[1].onclick();
  assert.equal(years.length,10);
  assert.match(comparison.result.innerHTML,/Base de 8 meses completos em dez/);
  assert.match(comparison.result.innerHTML,/2022<\/b>[^]*?28,0 mm<\/span><span>—° \/ 29,0°/);
  assert.match(comparison.result.innerHTML,/2020<\/b>[^]*?29,0 mm/);
  for (const status of [429,503,0]) {
    let n=0;
    const {buttons,result} = screen(q=>{
      if (++n===3) {
        if (!status) throw Error('Offline');
        return new Response(null,{status});
      }
      return ok(q);
    });
    await buttons[1].onclick();
    assert.equal(n,3);
    assert.match(result.innerHTML,/Base de 2 meses completos em dez/);
    assert.match(result.innerHTML,/31,0 mm no mês/);
    assert.match(result.innerHTML,status===429 ? /Limite de consultas/ : /não respondeu/);
    assert.equal(buttons[1].disabled,false);
  }
  const stopped = screen(q=>{stopped.controller.abort();return ok(q);});
  await stopped.buttons[1].onclick();
  assert.equal(stopped.result.innerHTML,undefined);
  console.log('OK · mês atual no fuso do ponto, ano bissexto, meses incompletos, interrupção, cota e falha de rede.');
})().catch(e=>{console.error(e);process.exitCode=1;});
