// Cenários de busca por nome e de histórico real no navegador, sem serviços externos.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = process.env.PONTO_DOCS || path.join(__dirname, '../docs');
const url = 'https://antrologos.github.io/tempo-no-ponto/';
const read = name => fs.readFileSync(path.join(root,name),'utf8');
const H = 3600000;
const feature = (name,city,state,lat,lon) => ({
  properties:{name,city,state,countrycode:'BR',type:'district'},
  geometry:{coordinates:[lon,lat]}
});
const rio=feature('Ipanema','Rio de Janeiro','Rio de Janeiro',-22.98,-43.2);
const mg=feature('Ipanema','Divinópolis','Minas Gerais',-20.1,-44.8);
const mock = q => {
  const first = Date.parse(q.get('start_hour')+'Z'), last = Date.parse(q.get('end_hour')+'Z');
  const time = Array.from({length:(last-first)/H+1},(_,i) => (first+i*H)/1000);
  return {latitude:+q.get('latitude'),longitude:+q.get('longitude'),utc_offset_seconds:0,elevation:20,
    hourly_units:{time:'unixtime',temperature_2m:'°C',precipitation:'mm',precipitation_probability:'%'},
    hourly:{time,temperature_2m:time.map(()=>20),precipitation:time.map(()=>0),precipitation_probability:time.map(()=>10)}};
};
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)});
  try {
    const context=await browser.newContext({viewport:{width:320,height:720},hasTouch:true,isMobile:true,
      permissions:['geolocation'],geolocation:{latitude:-22.9319,longitude:-43.2122},serviceWorkers:'block'});
    context.setDefaultTimeout(12000);
    const p=await context.newPage();
    const errors=[], params=[];
    p.on('pageerror',e=>errors.push(e.message));
    let fail=false;
    await context.route('**/*',route=>{
      const u=new URL(route.request().url()),q=u.searchParams;
      if(u.href===url) return route.fulfill({contentType:'text/html;charset=utf-8',body:read('index.html')});
      if(u.hostname==='photon.komoot.io' && q.has('q')){
        params.push(q);
        return route.fulfill({json:{features:[mg,rio]}});
      }
      if(u.hostname==='api.open-meteo.com' && q.has('start_hour') && !fail)
        return route.fulfill({json:mock(q)});
      return route.abort();
    });
    const recent=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tnp-recentes-v1')||'[]'));
    const waitCount=n=>p.waitForFunction(n=>JSON.parse(localStorage.getItem('tnp-recentes-v1')||'[]').length===n,n);
    const query=async q=>{
      await p.fill('#search',q);
      await p.waitForFunction(()=>!document.querySelector('#results').textContent.includes('Buscando'));
      return p.locator('#results button').allTextContents();
    };
    const menu=async()=>{
      await p.click('#intro');
      await p.locator('button.option').filter({hasText:'Lugares recentes'}).click();
    };
    await p.goto(url);
    for (const pair of ['−22,953095; −43,1921552','−22,953095 −43,1921552','-22.953095,-43.1921552']) {
      await p.fill('#search',pair);
      assert.match(await p.innerText('#results'), /-22\.9531, -43\.1922/);
    }
    await p.fill('#search','−92,953095; −43,1921552');
    assert.match(await p.innerText('#results'), /Confira a latitude/);
    assert.equal(await p.locator('#results button').count(),0);
    assert.equal(params.length,0,'coordenadas não devem ser encaminhadas ao geocodificador');
    await p.click('#gps');
    await p.waitForFunction(()=>document.querySelector('#place').textContent.includes('Minha localização'));
    const items=await query('Ipanema');
    assert.match(items[0],/Ipanema.*RJ/);
    assert.equal(params.at(-1).get('lat'),'-22.93');
    assert.equal(params.at(-1).get('lon'),'-43.21');
    const specific=await query('Ipanema, MG');
    assert.ok(specific.length && specific.every(t=>t.includes('MG')));
    assert.ok(!params.at(-1).has('lat'));
    assert.deepEqual(await recent(),[],'digitar, GPS e exemplo não contam');
    await p.locator('#results button').first().click();
    await waitCount(1);
    await p.click('#next'); await p.click('#now');
    assert.equal((await recent())[0].uses,1);
    await p.click('#search');
    assert.match(await p.locator('#results button').first().textContent(),/Ipanema.*Recente.*MG/);
    await p.locator('#results button').first().click();
    await p.waitForFunction(()=>JSON.parse(localStorage.getItem('tnp-recentes-v1'))[0].uses===2);
    assert.equal((await recent()).length,1);
    const filtered=await query('Ipanema, RJ');
    assert.ok(filtered.every(t=>!t.includes('MG')));
    fail=true;
    await p.locator('#results button').first().click();
    await p.waitForSelector('#warning:not([hidden])');
    assert.equal((await recent()).length,1,'consulta que falhou');
    fail=false;
    await p.fill('#search','IESP');
    await p.locator('#results button').first().click();
    await waitCount(2);
    await p.click('#heart');
    assert.equal((await recent())[0].p.label,'IESP-UERJ');
    await p.evaluate(()=>localStorage.setItem('tnp-gps-auto','off'));
    await p.reload();
    await p.waitForFunction(()=>document.querySelector('#place').textContent==='IESP-UERJ');
    assert.equal((await recent())[0].uses,1,'restaurar não conta de novo');
    for (const q of ['22260100', '22260-100', 'Rua da Matriz, 82']) {
      await p.fill('#search',q);
      assert.match(await p.locator('#results button').first().textContent(), /IESP-UERJ.*Favorito/);
    }
    await p.press('#search','Escape');
    const peer = await context.newPage();
    peer.on('pageerror',e=>errors.push(e.message));
    const loaded = () => peer.waitForFunction(()=>document.querySelector('#at').textContent.includes('consulta às'));
    const peerCache = () => peer.evaluate(()=>JSON.parse(localStorage.getItem('tnp-weather-v1') || '[]').map(r=>r.id));
    await peer.goto(url);
    await loaded();
    const {lat,lon} = (await recent())[0].p;
    const savedId = [lat,lon].join(',');
    assert.ok((await peerCache()).includes(savedId));
    await menu();
    assert.ok(await p.evaluate(()=>document.querySelector('#dialog').scrollWidth <= document.querySelector('#dialog').clientWidth+1));
    await p.click('[data-remove="0"]');
    await waitCount(1);
    assert.equal((await recent())[0].p.label,'Ipanema');
    await peer.click('#refresh');
    await loaded();
    assert.ok(!(await peerCache()).includes(savedId),'recarregar a outra aba não recria a cópia removida');
    await peer.evaluate(()=>location.hash='-22.95,-43.1');
    await waitCount(2);
    await loaded();
    assert.ok((await peerCache()).includes('-22.95,-43.1'));
    await p.click('#recent-clear');
    await waitCount(0);
    await peer.click('#refresh');
    await loaded();
    assert.equal(await p.evaluate(()=>localStorage.getItem('tnp-weather-v1')),null);
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('tnp-pins')).length),1);
    await p.click('#close');
    await p.click('#heart');
    await peer.click('#heart');
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('tnp-pins')).length),1,
      'favorito removido na primeira aba não reaparece na segunda');
    await p.click('#heart');
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('tnp-pins')).length),2,
      'a primeira aba preserva o favorito inserido na segunda');
    await peer.close();
    await menu();
    await p.click('#recent-toggle');
    await p.click('#close');
    await p.fill('#search','USP');
    await p.locator('#results button').first().click();
    await p.waitForFunction(()=>document.querySelector('#at').textContent.includes('consulta às'));
    assert.deepEqual(await recent(),[]);
    assert.equal(await p.evaluate(()=>localStorage.getItem('tnp-weather-v1')),null);
    await menu();
    await p.click('#recent-toggle');
    await p.click('#close');
    await p.evaluate(()=>{
      const p={label:'Antigo',lat:0,lon:0};
      localStorage.setItem('tnp-recentes-v1',JSON.stringify([
        {p,at:Date.now()-731*86400000},{p:{...p,label:'Válido'},at:Date.now()-729*86400000}
      ]));
    });
    await menu();
    assert.deepEqual((await recent()).map(r=>r.p.label),['Válido']);
    assert.deepEqual(errors,[]);
    console.log('OK · histórico de consultas, GPS, UF, restauração, expiração e exclusão preservando favoritos.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
