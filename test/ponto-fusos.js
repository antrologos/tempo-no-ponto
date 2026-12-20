// O fuso da consulta independe do celular. Nenhuma chamada chega a uma API real.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {chromium} = require('playwright');
const html = path.join(process.env.PONTO_DOCS || path.resolve(__dirname, '../docs'), 'index.html');
const site = 'https://antrologos.github.io/tempo-no-ponto/';
const H = 3600000;

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)});
  try {
    const p = await browser.newPage({viewport:{width:360,height:800}, isMobile:true,
      hasTouch:true, timezoneId:'Asia/Tokyo', serviceWorkers:'block'});
    const errors = [];
    p.on('pageerror',e => errors.push(e.message));
    let delayed, weeks = 0;
    await p.route('**/*',async route => {
      const url = new URL(route.request().url()), q = url.searchParams;
      if (url.href === site) return route.fulfill({path:html, contentType:'text/html;charset=utf-8'});
      if (!q.has('start_hour') || !q.has('hourly')) return route.abort();
      const first = Date.parse(q.get('start_hour')+'Z'), last = Date.parse(q.get('end_hour')+'Z');
      if (delayed && last-first >= 6*24*H) {
        if (q.get('models') === 'best_match') weeks++;
        await delayed;
      }
      const time = Array.from({length:(last-first)/H+1}, (_,i)=>(first+i*H)/1000);
      const hourly = {time}, hourly_units = {time:'unixtime'};
      for (const field of q.get('hourly').split(',')) {
        if (field === 'precipitation_probability') {
          hourly_units[field] = '%';
          hourly[field] = time.map(()=>40);
        } else if (field === 'precipitation') {
          // O provedor carimba o fim de cada intervalo. Distinguir as duas 01h.
          hourly_units[field] = 'mm';
          hourly[field] = time.map(s=>s*1000 === Date.UTC(2026,10,1,7) ? 2 : 1);
        } else if (field === 'temperature_2m') {
          hourly_units[field] = '°C';
          hourly[field] = time.map(s=>new Date(s*1000).getUTCHours());
        }
      }
      return route.fulfill({json:{latitude:+q.get('latitude'),longitude:+q.get('longitude'),
        utc_offset_seconds:0,hourly,hourly_units}});
    });
    const text = selector => p.locator(selector).textContent();
    const click = selector => p.locator(selector).click();
    async function visit(coords, iso) {
      await p.goto('about:blank');
      await p.clock.setFixedTime(new Date(iso));
      await p.goto(site+'#'+coords);
      await p.waitForFunction(()=>document.querySelector('#at')?.textContent.includes('consulta às'));
    }

    // A repetição da 01h no fim do horário de verão não deve trocar a previsão.
    await visit('40.7128,-74.0060','2026-11-01T05:25:00Z');
    assert.doesNotMatch(await text('#caption'), /entre 01h e 01h/);
    assert.match(await text('#kicker'),/01h UTC−4 a 01h UTC−5/);
    assert.match(await text('#metrics'),/1,0 mm/);
    await click('#next');
    assert.match(await text('#kicker'),/01h UTC−5 a 02h/);
    await click('#day');
    await click('#days .active');
    assert.match(await text('#kicker'),/01h UTC−5 a 02h/);
    assert.match(await text('#metrics'),/2,0 mm/);
    await click('#table');
    assert.equal(await p.locator('#content .option').count(),25);
    assert.match(await text('#content .option.active'), /01h UTC−5 a 02h.*2,0 mm/);
    await click('#close');
    await click('#tabs [data-mode="temp"]');
    assert.match(await text('#metrics'),/6,0 °C/);

    // São 00h10 de 10/12 no Nepal. A hora de chuva que está em curso começou ontem.
    await visit('27.7172,85.3240','2026-12-09T18:25:00Z');
    assert.match(await text('#day'),/Ontem · 09/);
    assert.match(await text('#kicker'),/23h45 a 00h45/);
    await click('#day');
    assert.ok((await p.locator('#days button').allTextContents()).includes('Hoje10/12'));
    await click('#close');
    await click('#week');
    await p.waitForSelector('.rain-day');
    assert.match(await p.locator('.rain-day').first().textContent(),/10 dez.*24,0 mm/);
    assert.match(await text('.rain-week'),/das 00h45 às 00h45 do dia seguinte/);
    await click('#close');

    // Durante a busca semanal a data do Rio muda. A janela deve acompanhar Agora.
    await visit('-22.90,-43.20','2026-12-28T02:59:00Z');
    let release;
    delayed = new Promise(resolve=>{release=resolve;});
    const started = p.waitForRequest(req=>{
      const q = new URL(req.url()).searchParams;
      return q.get('models') === 'best_match' &&
        Date.parse(q.get('end_hour')+'Z')-Date.parse(q.get('start_hour')+'Z') >= 6*24*H;
    });
    await click('#week');
    await started;
    await p.clock.setFixedTime(new Date('2026-12-28T03:02:00Z'));
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    release();
    await p.waitForSelector('.rain-day');
    assert.match(await text('#day'),/Hoje · 28/);
    assert.match(await p.locator('.rain-day').first().textContent(),/28 dez/);
    assert.match(await p.locator('.rain-day').last().textContent(),/03 jan/);
    assert.equal(weeks,2,'Uma consulta por semana, antes e depois da meia-noite.');
    assert.deepEqual(errors,[]);
    console.log('OK · Hora repetida, Nepal após meia-noite e virada de data durante a consulta da semana.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
