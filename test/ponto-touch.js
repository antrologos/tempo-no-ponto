// Gestos reais no Chromium móvel, com previsão local e sem rede.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const root = process.env.PONTO_DOCS || path.join(__dirname, '../docs');
const url = 'https://antrologos.github.io/tempo-no-ponto/';
const H = 3600000;

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)});
  try {
    const page = await browser.newPage({viewport:{width:360,height:800}, hasTouch:true,
      isMobile:true, timezoneId:'America/Sao_Paulo', serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(new Date(Date.UTC(2026,11,27,20,40)));
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.href === url)
        return route.fulfill({path:path.join(root,'index.html'), contentType:'text/html;charset=utf-8'});
      const q = u.searchParams;
      if (q.get('models') !== 'best_match' || !q.has('start_hour')) return route.abort();
      const a = Date.parse(q.get('start_hour')+'Z'), b = Date.parse(q.get('end_hour')+'Z');
      const time = Array.from({length:(b-a)/H+1}, (_,i) => (a+i*H)/1000);
      return route.fulfill({json:{
        latitude:+q.get('latitude'), longitude:+q.get('longitude'), utc_offset_seconds:0,
        hourly_units:{time:'unixtime',precipitation:'mm',precipitation_probability:'%'},
        hourly:{time,precipitation:time.map(()=>0),precipitation_probability:time.map(()=>30)}
      }});
    });
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector('#metrics').textContent.includes('30%'));
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    const point = i => page.evaluate(i => {
      const el = document.querySelector('#plot');
      el.scrollIntoView({block:'center'});
      const r = el.getBoundingClientRect();
      return {x:Math.round(r.left+(i+.5)*r.width/24),y:Math.round(r.top+r.height/2)};
    },i);
    const selected = () => page.locator('#plot').getAttribute('aria-valuenow');
    assert.equal(await selected(),'4');
    const {x,y} = await point(16);
    const initialScroll = await page.evaluate(()=>scrollY);
    await touch('touchStart',{x,y});
    for (let i=1; i<=8; i++) await touch('touchMove',{x,y:y-19*i});
    await touch('touchEnd');
    await page.waitForFunction(start=>scrollY>start+20,initialScroll);
    assert.equal(await selected(),'4','Rolar sobre o gráfico não muda a hora selecionada');
    assert.equal(await page.innerText('#time'),'17h');
    assert.match(await page.innerText('#day'), /Hoje/);
    // Parar a inércia da rolagem antes de conferir o próximo gesto.
    await page.evaluate(() => window.scrollTo(0,0));
    const a = await point(10), b = await point(18);
    await touch('touchStart',a);
    await touch('touchCancel');
    assert.equal(await selected(),'4','Um gesto cancelado não altera a hora');
    await page.touchscreen.tap(a.x,a.y);
    assert.equal(await selected(),'10','Toque simples');
    await touch('touchStart',a);
    await touch('touchMove',b);
    await page.waitForFunction(()=>document.getElementById('plot').getAttribute('aria-valuenow')==='18');
    await touch('touchEnd');
    assert.equal(await selected(),'18','Arraste horizontal');
    await page.mouse.click(a.x,a.y);
    assert.equal(await selected(),'10','Clique do mouse');
    await page.locator('#plot').press('ArrowRight');
    assert.equal(await selected(),'11','Setas do teclado');
    assert.deepEqual(errors,[]);
    console.log('OK · rolagem vertical, gesto cancelado, toque, arraste, mouse e teclado no gráfico.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
