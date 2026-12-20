// Relógio do Rio cruza o ano enquanto o celular está em outro fuso.
// Estas respostas distinguem o modelo, a rodada e a hora observada.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {chromium} = require('playwright');
const html = path.join(process.env.PONTO_DOCS || path.resolve(__dirname, '../docs'), 'index.html');
const site = 'https://antrologos.github.io/tempo-no-ponto/';
const H = 3600000, midnight = Date.UTC(2027,0,1,3);

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)});
  try {
    const p = await browser.newPage({viewport:{width:360,height:735},isMobile:true,hasTouch:true,
      timezoneId:'Asia/Tokyo', serviceWorkers:'block'});
    const errors = [], calls = [];
    p.on('pageerror', e => errors.push(e.message));
    let failed = false, round = 1, delayed;
    const wake = async minutes => {
      await p.clock.setFixedTime(new Date(midnight + minutes*60000));
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    };
    await wake(-2);
    await p.route('**/*', async route => {
      const u = new URL(route.request().url()), q = u.searchParams;
      if (u.href === site) return route.fulfill({path:html,contentType:'text/html;charset=utf-8'});
      if (!q.has('start_hour')) return route.abort();
      const lat = +q.get('latitude'), lon = +q.get('longitude'), model = q.get('models');
      const wn = model.includes('weathernext');
      const start = Date.parse(q.get('start_hour')+'Z'), end = Date.parse(q.get('end_hour')+'Z');
      const call = {model, start, end, lat, lon, round};
      calls.push(call);
      if (delayed && lat === -12.97) await delayed;
      if (failed) return route.fulfill({status:503});
      const time = Array.from({length:1+(end-start)/H}, (_,i)=>(start+i*H)/1000);
      const hourly = {time}, hourly_units = {time:'unixtime'};
      const field = (k,unit,v) => {
        if (!q.get('hourly').split(',').includes(k)) return;
        hourly_units[k] = unit;
        hourly[k] = time.map(() => v);
      };
      field('temperature_2m','°C',lat);
      field('precipitation','mm',call.round + (wn ? 10 : 0));
      field('precipitation_probability','%',call.round * 10);
      field('weather_code','wmo code',call.round === 3 ? 97 : 0);
      for (const v of [10,25,50,75,90]) field('precipitation_p'+v,'mm',1);
      return route.fulfill({json:{latitude:lat,longitude:lon,hourly,hourly_units,utc_offset_seconds:0}});
    });
    const click = s => p.locator(s).click();
    const text = s => p.locator(s).textContent();
    const ready = () => p.waitForFunction(() => document.querySelector('#at').textContent.includes('consulta às'));
    const active = '#content .option.active';
    await p.goto(site);
    await ready();
    await click('#table');
    assert.match(await text(active), /23h a 00h.*10%/);
    round = 2;
    await wake(1);
    await ready();
    await p.waitForSelector(active);
    assert.match(await text('#time'), /00h/);
    assert.match(await text(active), /00h a 01h.*20%.*2,0 mm/);
    assert.match(await text('#title'), /01 jan/);
    const old = await p.locator('#content .option').allTextContents();
    assert.ok(old.some(label => /23h a 00h.*Estimativa passada.*2,0 mm/.test(label)));
    await click('#close');
    await click('#conditions');
    assert.match(await text(active), /Sem indicação/);
    round = 3;
    await wake(33);
    await ready();
    await p.waitForSelector(active);
    assert.match(await text(active), /Trovoada forte/);
    await click('#close');
    await click('#alt');
    await ready();
    await click('#week');
    await p.waitForSelector('#week-volume');
    await click('#week-volume');
    const total = () => p.locator('#content .rain-day .total').first().textContent();
    assert.equal(await total(), '312,0 mm');
    round = 4;
    await wake(62);
    await ready();
    await p.waitForSelector('#week-volume');
    assert.equal(await p.getAttribute('#week-volume','aria-pressed'),'true');
    // A hora que terminou passa a ser estimada pela fonte principal. As 23
    // horas seguintes usam a rodada do WeatherNext que acaba de chegar.
    assert.equal(await total(), '326,0 mm');
    await click('#week-chance');
    assert.match(await text('.week-source'), /167\/167 h/);
    failed = true;
    await wake(93);
    await p.waitForSelector('#retry-week');
    assert.match(await text('.week-warning'), /indisponível/);
    round = 5;
    failed = false;
    const before = calls.length;
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', {configurable:true, value:true});
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
    });
    assert.doesNotMatch(await text('#at'), /atualizando/);
    await p.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await ready();
    await p.waitForSelector('#week-chance');
    assert.equal(await p.locator('#retry-week').count(),0);
    assert.equal(await total(), '350,0 mm');
    assert.equal(calls.length, before+2, 'Uma consulta de histórico e uma de previsão ao reconectar');
    await click('#close');
    // Uma resposta lenta do lugar anterior jamais pode pintar o novo ponto.
    let release;
    delayed = new Promise(resolve => {release=resolve;});
    const started = p.waitForRequest(req => new URL(req.url()).searchParams.get('latitude') === '-12.9700');
    await p.evaluate(()=>{location.hash='-12.97,-38.5';});
    await started;
    await p.evaluate(()=>{location.hash='-3.1,-60.02';});
    await p.waitForFunction(()=>document.querySelector('#coords').textContent.includes('-3.1000'));
    await click('#alt');
    await ready();
    release();
    await click('#tabs [data-mode="temp"]');
    assert.match(await text('#source'), /Principal/);
    assert.match(await text('#metrics'), /-3,1 °C/);
    assert.match(await text('#at'), /Manaus/);
    assert.deepEqual(errors,[]);
    console.log('OK · virada do ano, tabela, alertas, semana, reconexão e troca rápida de local e fonte.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
