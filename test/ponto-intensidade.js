// Duas fontes locais, um único relógio UTC. Nenhuma chamada chega a uma API.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {chromium} = require('playwright');
const html = path.join(process.env.PONTO_DOCS || path.resolve(__dirname, '../docs'), 'index.html');
const site = 'https://antrologos.github.io/tempo-no-ponto/';
const H = 3600000, now = Date.UTC(2026,11,20,18);
const {heavyRain,warning}=require('../src/rain-guide.js');

// A reprodução no laboratório usa a mesma decisão, sem deduzir a intensidade
// da porcentagem, do texto exibido ou dos cenários de outra fonte.
for (const [rain,code,snow,heavy,expected] of [
  [1,65,0,true,'Chuva forte'], [3,82,0,true,'Pancadas muito fortes'],
  [6,82,0,true,'Pancadas muito fortes'], [15,65,0,true,'Chuva muito forte'],
  [5.9,null,null,false,''], [6,null,null,true,'Chuva forte'], [15,null,null,true,'Chuva muito forte'],
  [null,82,0,true,'Pancadas muito fortes'], [null,null,null,false,''],
  [1,67,0,false,'Chuva congelante forte'], [9,66,0,false,'Precipitação congelante'],
  [1,56,0,false,'Precipitação congelante'], [1,57,0,false,'Precipitação congelante'],
  [6,73,1,false,'Precipitação intensa'], [2,73,1,false,''],
  [6,85,null,false,'Precipitação intensa'], [9,67,1,false,'Chuva congelante forte']
]) {
  const row={rain,code,snow};
  assert.equal(heavyRain(row),heavy);
  assert.equal(warning(row),expected);
}

function sample(q) {
  const model = q.get('models'), start = Date.parse(q.get('start_hour')+'Z');
  const end = Date.parse(q.get('end_hour')+'Z');
  const time = Array.from({length:1+(end-start)/H},(_,i)=>(start+i*H)/1000);
  const hourly = {time}, hourly_units = {time:'unixtime'};
  function set(k,unit,fn) {
    hourly_units[k]=unit;
    hourly[k]=time.map(s => fn((s*1000-now)/H));
  }
  set('temperature_2m','°C',()=>24);
  set('wind_speed_10m','km/h',h=>h===0?51:17);
  if (model==='gfs_seamless') {
    for(let i=0;i<31;i++) {
      const field = 'precipitation'+(i?'_member'+String(i).padStart(2,'0'):'');
      set(field,'mm',h=>h===1 ? 0 : h===2 ? i===15 ? null : 12 : i<3 ? 6 : 0);
    }
  } else if(model==='best_match') {
    // Um pico passado não pode aparecer como aviso para uma hora futura.
    set('precipitation','mm',h=>h===0?35:h===1?7.2:h===3?null:0);
    set('precipitation_probability','%',h=>h===1?0:h===2?.1:h===3?84:h===4?null:0);
    set('weather_code','wmo code',h=>h===1?95:0);
    set('wind_gusts_10m','km/h',h=>h===1?85:17);
  } else {
    assert.match(model,/weathernext3/);
    set('precipitation','mm',()=>1.4);
    [10,25,50,75,90].forEach((level,i) => set('precipitation_p'+level,'mm',
      h=>h===2?0:[0,0,0.3,4,8][i]));
  }
  if (+q.get('latitude')===-22.92) {
    set('wind_speed_10m','km/h',()=>17);
    if (model==='best_match') {
      // Cada item começa uma hora antes do timestamp do provedor.
      const slots = [
        [1,65,70], [3,82,70], [1,67,70], [8,73,70], [null,82,54],
        [null,65,null], [0,65,0], [7,82,70], [1,61,70]
      ];
      set('precipitation','mm',h=>slots[h-1]?.[0]);
      set('weather_code','wmo code',h=>slots[h-1]?.[1]);
      set('precipitation_probability','%',h=>slots[h-1]?.[2]);
      set('wind_gusts_10m','km/h',h=>h===2?67:17);
      set('snowfall','cm',h=>h===4?null:0);
    } else if (model.includes('weathernext3')) {
      set('precipitation','mm',h=>h===2 || h===3 ? 6 : 1.4);
      set('snowfall','cm',h=>h===3?1:0);
    }
  }
  return {latitude:+q.get('latitude'),longitude:+q.get('longitude'),utc_offset_seconds:0,hourly,hourly_units};
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)});
  try {
    const p=await browser.newPage({viewport:{width:320,height:740},isMobile:true,hasTouch:true,
      timezoneId:'Asia/Tokyo',serviceWorkers:'block'});
    const errors=[], calls=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.clock.setFixedTime(new Date(now+1000));
    await p.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.href===site)return route.fulfill({path:html,contentType:'text/html;charset=utf-8'});
      const q=u.searchParams;
      if(!q.has('start_hour') || q.get('latitude').includes(','))return route.abort();
      calls.push(q.get('models'));
      return route.fulfill({json:sample(q)});
    });
    const click=s=>p.locator(s).click();
    const text=s=>p.locator(s).textContent();
    const ready=()=>p.waitForFunction(()=>document.querySelector('#at')?.textContent.includes('consulta às'));
    await p.goto(site+'#-22.91,-43.18');
    await ready();
    const alerts=/trovoada.*chuva forte.*vento de 51,0 km\/h.*rajadas de 85 km\/h/i;
    assert.match(await text('#caption'),alerts);
    assert.match(await text('#metrics'),/0%.*7,2 mm/);
    assert.match(await text('#explain'),/Mesmo com 0%/);
    const before=calls.length;
    await click('#rain-info-label');
    assert.match(await text('#rain-info-body'),/0 de 31.*pancada forte pode ocorrer/);
    assert.equal(await p.locator('#rain-info table').count(),0);
    assert.equal(calls.length,before);
    await click('#conditions');
    assert.match(await text('#content .option.active'),alerts);
    await click('#close');
    await click('#table');
    assert.match(await text('#content .option.active'),/0%.*Chuva forte.*7,2 mm/);
    await click('#close');
    await click('#week');
    await p.waitForSelector('.rain-day');
    assert.match(await text('.rain-day .intense'),/7,2 mm de 15h a 16h/);
    assert.match(await text('.rain-week'),/Falta a chance em 1 h.*Falta o volume em 1 h/);
    await click('#close');
    await click('#next');
    assert.match(await text('#metrics'),/<1%/);
    assert.doesNotMatch(await text('#caption'),/forte/);
    assert.match(await text('#rain-info-body'),/Sem o conjunto completo/);
    await click('#next');
    assert.match(await text('#caption'),/Falta o volume/);
    assert.match(await text('#metrics'),/84%.*—/);
    await click('#next');
    assert.match(await text('#metrics'),/Chance indisponível/);
    await click('#now');
    await click('#alt');
    await ready();
    const queried=calls.length;
    assert.match(await text('#rain-info-label'),/Comparar/);
    assert.match(await text('#rain-info table'),/Principal.*0%.*7,2 mm.*WeatherNext 3.*50–75%.*1,4 mm/);
    assert.match(await text('#rain-info-body'),/10–25% de atingir 6 mm/);
    assert.ok(await p.locator('#rain-info').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.PONTO_INFO_SHOT)await p.locator('#rain-info').screenshot({path:process.env.PONTO_INFO_SHOT});
    await click('#next');
    assert.match(await text('#rain-info-body'),/0–10% de atingir 6 mm/);
    assert.doesNotMatch(await text('#rain-info-body'),/10–25%/);
    await click('#prev');
    await click('#prev');
    assert.ok(await p.isHidden('#rain-info'));
    await click('#next');
    assert.equal(calls.length,queried);
    await click('#conditions');
    assert.match(await text('#content'),/não informa trovoadas/);
    await click('#close');
    // Expirada a consulta principal, a atualização do WeatherNext não
    // recupera aquela comparação de outra rodada.
    await p.clock.setFixedTime(new Date(now+31*60000));
    await click('#refresh');
    await ready();
    assert.equal(await p.locator('#rain-info table').count(),0);
    assert.doesNotMatch(await text('#rain-info-body'),/GFS/);
    await click('#alt');
    await ready();
    assert.equal(await p.locator('#rain-info table').count(),1);
    await click('#alt');
    await ready();
    await p.evaluate(()=>{location.hash='-3.11,-60.04';});
    await p.waitForFunction(()=>document.querySelector('#coords').textContent.includes('-3.1100'));
    await ready();
    assert.equal(await p.locator('#rain-info table').count(),0);
    assert.doesNotMatch(await text('#rain-info-body'),/GFS/);
    await click('#alt');
    await ready();
    await p.evaluate(()=>{location.hash='-22.92,-43.18';});
    await p.waitForFunction(()=>document.querySelector('#coords').textContent.includes('-22.9200'));
    await ready();
    assert.match(await text('#caption'),/O modelo indica chuva forte.*1,0 mm em uma hora/);
    assert.match(await text('#metrics'),/1,0 mmAcumulado na hora/);
    assert.doesNotMatch(await text('#metrics'),/fraca|moderada/i);
    assert.match(await text('#explain'),/poucos minutos/);
    assert.match(await text('#rain-info-body'),/abaixo desse total/);
    if (process.env.PONTO_AVISO_SHOT) await p.locator('#sheet').screenshot({path:process.env.PONTO_AVISO_SHOT});
    await click('#how');
    assert.match(await text('#content'),/Chuva forte com poucos milímetros.*menos de 6 mm/);
    await click('#close');
    await click('#table');
    const options=await p.locator('#content .option').allTextContents();
    assert.match(options[4],/Chuva forte segundo o modelo.*1,0 mm/);
    assert.match(options[5],/Pancadas muito fortes segundo o modelo.*3,0 mm/);
    assert.match(options[6],/Chance de precipitação.*Chuva congelante forte/);
    assert.match(options[7],/Precipitação intensa.*Neve/);
    assert.match(options[8],/Volume indisponível.*Pancadas muito fortes.*—/);
    assert.match(options[9],/Chance e volume indisponíveis.*Chuva forte.*—/);
    assert.ok(await p.locator('#content').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await click('#close');
    await click('#next');
    assert.match(await text('#caption'),/pancadas muito fortes e rajadas de 67 km\/h.*3,0 mm/);
    assert.doesNotMatch(await text('#metrics'),/fraca|moderada/i);
    await click('#conditions');
    assert.match(await text('#content .option.active'),/Pancadas muito fortes segundo o modelo.*Rajadas.*3,0 mm/);
    await click('#close');
    await click('#next');
    assert.match(await text('#caption'),/chuva congelante forte/);
    assert.match(await text('#metrics'),/Chance de precipitação/);
    assert.doesNotMatch(await text('#metrics'),/fraca|moderada/i);
    await click('#next');
    assert.match(await text('#caption'),/precipitação intensa e neve/);
    assert.match(await text('#metrics'),/equivalente em água/);
    assert.doesNotMatch(await text('#caption'),/chuva forte/i);
    assert.doesNotMatch(await text('#rain-info'),/chover forte|pancada forte/i);
    await click('#next');
    assert.match(await text('#caption'),/pancadas muito fortes.*volume da hora está indisponível/);
    assert.match(await text('#metrics'),/54%.*—.*sem dados/);
    await click('#next');
    assert.match(await text('#caption'),/chuva forte.*indisponível/);
    assert.doesNotMatch(await text('#metrics'),/0,0 mm/);
    await click('#next');
    assert.match(await text('#caption'),/chuva forte.*0,0 mm/);
    assert.match(await text('#explain'),/Mesmo com 0%/);
    await click('#next');
    assert.match(await text('#caption'),/pancadas muito fortes.*7,0 mm/);
    await click('#next');
    assert.match(await text('#metrics'),/chuva fraca/);
    await click('#now');
    await click('#alt');
    await ready();
    assert.doesNotMatch(await text('#caption'),/modelo indica|forte/);
    assert.match(await text('#metrics'),/Volume médio na hora.*fraca/);
    await click('#next');
    assert.match(await text('#caption'),/chuva forte/);
    assert.doesNotMatch(await text('#caption'),/modelo indica|pancadas|rajadas/);
    await click('#next');
    assert.match(await text('#caption'),/precipitação intensa e neve/);
    assert.doesNotMatch(await text('#caption'),/congelante/);
    assert.deepEqual(errors,[]);
    console.log('OK · avisos do modelo, acumulados, gelo, neve, lacunas, cenários e comparação por ponto.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
