/* Leitura geográfica do navegador, permissão, falhas e respostas tardias.
   Coordenadas de teste em área pública. Nenhuma chamada sai do Chromium. */
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const fs = require('node:fs'), path = require('node:path');
const html = path.join(process.env.PONTO_DOCS || path.join(__dirname, '../docs'), 'index.html');
const site = 'https://antrologos.github.io/tempo-no-ponto/';
const coord = {latitude:-22.9845123, longitude:-43.2044123, accuracy:18};

(async () => {
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH ||
      (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined) });
  const errors = [], reverse = [];
  const open = async (kind, hash = '') => {
    const page = await browser.newPage({ viewport:{width:320,height:750}, hasTouch:true, isMobile:true,
      geolocation:coord, permissions:kind === 'granted' ? ['geolocation'] : [], serviceWorkers:'block' });
    page.setDefaultTimeout(8000);
    page.setDefaultNavigationTimeout(30000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(kind => {
      const {geolocation} = navigator;
      const locate = geolocation.getCurrentPosition.bind(geolocation);
      window.requests = [];
      if (kind !== 'granted') {
        window.statusGPS = {state:kind === 'delayed' ? 'granted' : 'prompt'};
        navigator.permissions.query = async () => window.statusGPS;
      }
      geolocation.getCurrentPosition = (ok,fail,opts) => {
        window.requests.push({ok,fail,opts});
        if (kind === 'granted') locate(ok,fail,opts);
      };
    },kind);
    await page.route('**/*', route => {
      const url = new URL(route.request().url()), q = url.searchParams;
      if (route.request().isNavigationRequest())
        return route.fulfill({path:html,contentType:'text/html;charset=utf-8'});
      if (url.hostname === 'photon.komoot.io' && url.pathname === '/reverse') {
        reverse.push(url);
        return route.fulfill({json:{features:[{
          geometry:{coordinates:[-43.20,-22.98]},
          properties:{name:'Não exibir estabelecimento',district:'Ipanema',city:'Rio de Janeiro'}
        }]}});
      }
      if (url.hostname === 'api.open-meteo.com' && q.has('start_hour')) {
        const start = Date.parse(q.get('start_hour')+'Z'), end = Date.parse(q.get('end_hour')+'Z');
        const time = Array.from({length:(end-start)/3600000+1}, (_,i)=>(start+i*3600000)/1000);
        return route.fulfill({json:{
          latitude:+q.get('latitude'),longitude:+q.get('longitude'),utc_offset_seconds:0,
          hourly_units:{time:'unixtime',temperature_2m:'°C'},
          hourly:{time,temperature_2m:time.map(()=>25)}
        }});
      }
      return route.abort();
    });
    await page.goto(site + hash);
    return page;
  };
  try {
    const gps = await open('granted');
    await gps.waitForFunction(() => document.querySelector('#gps-label').textContent.includes('Ipanema'));
    assert.match(await gps.innerText('#gps-label'), /Ipanema, Rio de Janeiro.*GPS.*18 m/);
    assert.match(await gps.innerText('#coords'), /-22.9845, -43.2044/);
    assert.equal(await gps.innerText('#place'), 'Minha localização');
    assert.equal(reverse[0].searchParams.get('lat'),'-22.98');
    assert.equal(reverse[0].searchParams.get('lon'),'-43.20');
    await gps.waitForFunction(() => document.querySelector('#at').textContent.includes('consulta às'));
    assert.equal(await gps.evaluate(()=>requests.length),1);
    assert.equal(await gps.evaluate(()=>localStorage.getItem('tnp-recentes-v1')),null);
    assert.equal(await gps.evaluate(()=>localStorage.getItem('tnp-weather-v1')),null);
    assert.ok(await gps.evaluate(()=>['#gps','#searchbar'].every(s=>{
      const el = document.querySelector(s);
      return el.scrollWidth <= el.clientWidth+1;
    })));
    if (process.env.PONTO_SHOTS) await gps.screenshot({path:process.env.PONTO_SHOTS + '/gps.png'});
    await gps.click('#intro');
    await gps.getByText('Minha localização',{exact:false}).filter({hasText:'autorizado'}).last().click();
    await gps.getByText('Só ao tocar em GPS',{exact:false}).click();
    await gps.reload();
    await gps.waitForFunction(()=>document.querySelector('#at').textContent.includes('consulta às'));
    assert.equal(await gps.evaluate(()=>requests.length),0);
    await gps.click('#gps');
    await gps.waitForFunction(()=>document.querySelector('#place').textContent==='Minha localização');
    assert.equal(await gps.evaluate(()=>requests.length),1);
    await gps.close();

    const link = await open('granted','#-23.55,-46.63');
    await link.waitForFunction(()=>document.querySelector('#at').textContent.includes('consulta às'));
    assert.match(await link.innerText('#coords'),/-23.5500, -46.6300/);
    assert.equal(await link.evaluate(()=>requests.length),0);
    await link.close();

    const manual = await open('prompt');
    assert.equal(await manual.evaluate(()=>requests.length),0);
    assert.match(await manual.innerText('#gps-label'),/exemplo/);
    await manual.click('#gps');
    await manual.evaluate(()=>requests.at(-1).fail({code:1}));
    assert.match(await manual.innerText('#gps-status'),/bloqueada/);
    await manual.click('#gps');
    await manual.evaluate(c=>requests.at(-1).ok({coords:c,timestamp:Date.now()-160000}),coord);
    assert.match(await manual.innerText('#gps-status'),/tentar de novo/);
    await manual.click('#gps');
    await manual.evaluate(c=>requests.at(-1).ok({coords:{...c,accuracy:6000},timestamp:Date.now()}),coord);
    assert.match(await manual.innerText('#gps-label'),/6,0 km/);
    assert.equal(await manual.locator('#gps').getAttribute('aria-busy'),'false');
    await manual.close();

    const delayed = await open('delayed');
    await delayed.waitForFunction(()=>requests.length===1);
    await delayed.evaluate(()=>location.hash='-23.55,-46.63');
    await delayed.waitForFunction(()=>document.querySelector('#coords').textContent.includes('-23.5500'));
    await delayed.evaluate(c=>requests[0].ok({coords:c,timestamp:Date.now()}),coord);
    assert.match(await delayed.innerText('#coords'),/-23.5500, -46.6300/);
    assert.equal(await delayed.isHidden('#gps-label'),true);
    await delayed.close();

    const calendar = await open('delayed');
    await calendar.waitForFunction(()=>requests.length===1);
    await calendar.click('#day');
    await calendar.fill('#date','2024-12-24');
    await calendar.evaluate(c=>requests[0].ok({coords:c,timestamp:Date.now()}),coord);
    assert.equal(await calendar.isVisible('#dialog'),true,'GPS atrasado mantém o calendário');
    assert.equal(await calendar.inputValue('#date'),'2024-12-24');
    assert.equal(await calendar.getAttribute('#gps','aria-busy'),'false');
    await calendar.click('#close');
    await calendar.click('#intro');
    await calendar.locator('.option').filter({hasText:'Minha localização'}).click();
    await calendar.locator('.option').filter({hasText:'Usar GPS agora'}).click();
    await calendar.evaluate(c=>requests[1].ok({coords:c,timestamp:Date.now()}),coord);
    assert.equal(await calendar.innerText('#place'),'Minha localização');
    assert.deepEqual(errors,[]);
    console.log('OK · GPS concedido, manual, bloqueado, impreciso, atrasado, link, privacidade e preferência local.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
