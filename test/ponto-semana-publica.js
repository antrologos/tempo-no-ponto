// Verificação opcional contra o site público e as APIs reais. Sem chaves,
// GPS, persistência ou downloads de mapas. Executar com npm run test:publico.
'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const site = 'https://antrologos.github.io/tempo-no-ponto/';
const hour = 3600000;
const points = [
  ['Recife', -8.0543, -34.8813, 'America/Recife'],
  ['Porto Alegre', -30.0346, -51.2177, 'America/Sao_Paulo'],
  ['Brasília', -15.7939, -47.8828, 'America/Sao_Paulo'],
  ['Manaus', -3.119, -60.0217, 'America/Manaus']
];
const providers = ['api.open-meteo.com','ensemble-api.open-meteo.com'];
const mm = v => v > 0 && v < .1 ? 'Traço' : v.toFixed(1).replace('.',',') + ' mm';
const percent = a => (a[0] === a[1] ? a[0] : a.join('–')) + '%';

// Recalcular os limites a partir dos percentis publicados, sem importar o
// código do aplicativo. Valores iguais ao limiar arredondado são ambíguos.
function probability(h,i,wn){
  if(!wn){
    const p = h.precipitation_probability[i];
    return Number.isFinite(p) ? [p,p] : null;
  }
  const qs = [10,25,50,75,90].map(q => [q,h['precipitation_p'+q][i]])
    .filter(pair => Number.isFinite(pair[1]));
  if(qs.some((a,j) => j && a[1]<qs[j-1][1])) return null;
  const higher = qs.find(x => x[1]>.2), lower = qs.filter(x => x[1]<.2).at(-1);
  return higher || lower ? [higher ? 100-higher[0] : 0, lower ? 100-lower[0] : 100] : null;
}
async function verify(browser,[city,lat,lon,zone]){
  const page = await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:360,height:780},
    serviceWorkers:'block',timezoneId:'Asia/Tokyo'});
  const errors = [], responses = new Map();
  page.on('pageerror',e => errors.push(e.message));
  page.setDefaultTimeout(30000);
  const stamp = new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',
    day:'2-digit',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
  const tomorrow = stamp.format(Date.now()+24*hour).slice(0,10);
  // Interceptar só para observar as respostas do próprio navegador.
  await page.route('**/*',route => {
    const url = new URL(route.request().url()), q = url.searchParams;
    const forecast = providers.includes(url.hostname) && q.has('start_hour') &&
      +q.get('latitude')===lat && +q.get('longitude')===lon;
    return url.href===site || forecast ? route.continue() : route.abort();
  });
  page.on('response',res => {
    const u = new URL(res.url()), q = u.searchParams;
    if(!providers.includes(u.hostname)) return;
    if(!res.ok()) errors.push(u.hostname+' HTTP '+res.status());
    const span = Date.parse(q.get('end_hour')+'Z')-Date.parse(q.get('start_hour')+'Z');
    if(span>=168*hour) responses.set(q.get('models'),res);
  });
  await page.goto(site+'#'+lat+','+lon,{waitUntil:'domcontentloaded'});
  await page.evaluate(date => {
    document.querySelector('#day').click();
    document.querySelector('#date').value = date;
    document.querySelector('#go').click();
    document.querySelector('#week').click();
  },tomorrow);
  const cells = () => page.locator('.rain-day').evaluateAll(days=>days.map(d=>({
    peak:d.querySelector('.peak').textContent, total:d.querySelector('.total').textContent,
    slots:[...d.querySelectorAll('i')].map(i=>[+i.dataset.time,i.title])
  })));
  for(const wn of [false,true]){
    if(wn) await page.evaluate(()=>{
      document.querySelector('#close').click();
      document.querySelector('#alt').click();
      document.querySelector('#week').click();
    });
    await page.waitForSelector('#week-volume, #retry-week');
    assert.deepEqual(errors,[],city+' · '+errors.join(', '));
    const name = wn ? 'google_weathernext3_ensemble_mean' : 'best_match';
    const res = responses.get(name);
    assert.ok(res,city+' · sem resposta semanal de '+name);
    const {hourly:h,hourly_units:units} = await res.json();
    assert.equal(units.time,'unixtime');
    assert.equal(units.precipitation,'mm');
    await page.click('#week-chance');
    const chances = await cells();
    await page.click('#week-volume');
    const volumes = await cells();
    assert.equal(chances.length,7);
    let checked=0, dryWithChance=0, missing=0;
    for(const [day,d] of chances.entries()){
      const date = new Date(Date.parse(tomorrow+'T00:00Z')+day*24*hour).toISOString().slice(0,10);
      assert.equal(d.slots.length,24);
      const amounts=[], pp=[];
      for(const [hr,[ts,title]] of d.slots.entries()){
        const local = String(hr).padStart(2,'0');
        assert.equal(stamp.format(ts),date+' '+local+':00');
        // A API usa o fim do intervalo e a tela mostra o começo.
        const i = h.time.indexOf((ts+hour)/1000);
        assert.ok(i>=0,city+' · falta o fim do intervalo '+stamp.format(ts));
        const a=probability(h,i,wn), v=h.precipitation[i];
        const label=local+'h · ';
        assert.equal(title,label+(a ? percent(a) : 'Sem dados'));
        assert.deepEqual(volumes[day].slots[hr],[ts,label+(Number.isFinite(v) ? mm(v) : 'Sem dados')]);
        if(a && a[0]>=50 && v===0) dryWithChance++;
        if(!Number.isFinite(v) || !a) missing++;
        if(a) pp.push(a);
        if(Number.isFinite(v)) amounts.push(v);
        checked++;
      }
      const peak = [0,1].map(j => Math.max(...pp.map(a => a[j])));
      assert.equal(d.total,amounts.length===24 ? mm(amounts.reduce((s,v)=>s+v,0)) : amounts.length ? 'Incompleto' : '—');
      assert.equal(d.peak,pp.length===24 ? percent(peak) : pp.length ? 'Incompleto' : '—');
    }
    console.log(city,name,tomorrow,checked+' h, '+missing+' com lacunas, '+dryWithChance+' com ≥50% e 0 mm');
  }
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)});
  try{
    for(const point of points) await verify(browser,point);
    console.log('OK · 1.344 horários, acumulados e máximos por hora na semana publicada.');
  }finally{ await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
