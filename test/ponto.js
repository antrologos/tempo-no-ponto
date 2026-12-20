/* Fluxo de instalação e consulta em MapLibre real com serviços externos simulados. */
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  http = require('node:http'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const H = 3600000;
const output = process.env.PONTO_DOCS || path.resolve(__dirname,'../docs');
const server = http.createServer((req, res) => {
  const file = path.basename(req.url) || 'index.html',
    dir = req.url.startsWith('/tempo-no-ponto/') ? output : '';
  const name = req.url.endsWith('/') ? 'index.html' : file;
  const filename = path.join(dir, name);
  if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) return res.writeHead(404).end();
  res.setHeader(
    'Content-Type',
    {
      '.html': 'text/html;charset=utf-8',
      '.css': 'text/css',
      '.js': 'application/javascript',
      '.webmanifest': 'application/manifest+json',
      '.png': 'image/png'
    }[path.extname(filename)] || 'text/plain'
  );
  res.end(fs.readFileSync(filename));
});
function forecast(q) {
  const start = Date.parse(q.get('start_hour') + 'Z'),
    end = Date.parse(q.get('end_hour') + 'Z');
  const time = Array.from({ length: 1 + (end - start) / H }, (_, i) => (start + i * H) / 1000);
  const hourly = { time },
    hourly_units = { time: 'unixtime' };
  const put = (name, unit, f) => {
    hourly_units[name] = unit;
    hourly[name] = time.map((t, i) => f(i));
  };
  put('precipitation', 'mm', (i) => (i % 6 === 0 ? 0 : 3));
  put('precipitation_probability', '%', () => 70);
  put('temperature_2m', '°C', (i) => 23 + Math.sin(i / 4) * 5);
  put('wind_speed_10m', 'km/h', (i) => i % 6 ? 20 : 0);
  put('weather_code', 'wmo code', (i) => (i % 3 === 1 ? 95 : 45));
  for (const [i, n] of [10, 25, 50, 75, 90].entries())
    put('precipitation_p' + n, 'mm', () => [0, 0, 1, 3, 6][i]);
  return {
    latitude: +q.get('latitude'),
    longitude: +q.get('longitude'),
    utc_offset_seconds: 0,
    elevation: 12,
    hourly,
    hourly_units
  };
}
async function gesture(p, rotate) {
  const cdp = await p.context().newCDPSession(p);
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  for (let i = 0; i <= 8; i++) {
    const radius = rotate ? 54 : 42 + i * 7,
      angle = rotate ? (i * Math.PI) / 16 : 0;
    await send(
      i ? 'touchMove' : 'touchStart',
      [-1, 1].map((v, id) => ({
        x: 195 + radius * v * Math.cos(angle),
        y: 198 + radius * v * Math.sin(angle),
        id
      }))
    );
  }
  await p.waitForTimeout(190);
  await send('touchEnd', []);
  await cdp.detach();
  await p.waitForFunction(() => !window.testMap.isMoving());
}
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH ||
      (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined),
    args: ['--enable-unsafe-swiftshader']
  });
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/tempo-no-ponto/';
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      timezoneId: 'Asia/Kolkata'
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    p.setDefaultTimeout(16000);
    await p.route('**/*', (route) => {
      const u = new URL(route.request().url()),
        q = u.searchParams;
      if (u.hostname === '127.0.0.1') {
        if (u.pathname.endsWith('maplibre-gl.js'))
          return route.fulfill({
            contentType: 'application/javascript',
            body:
              fs.readFileSync(path.join(output, 'maplibre-gl.js'), 'utf8') +
              '\nmaplibregl.Map=class extends maplibregl.Map{constructor(o){super(o);window.testMap=this}};'
          });
        return route.continue();
      }
      if (u.hostname === 'tiles.openfreemap.org')
        return route.fulfill({
          json: {
            version: 8,
            sources: {},
            layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#c2e3da' } }]
          }
        });
      if (q.has('hourly') && q.has('forecast_hours')) {
        const start = Math.floor(Date.now()/H)*H - 24*H;
        const iso = t => new Date(t).toISOString().slice(0,16);
        q.set('start_hour', iso(start));
        q.set('end_hour', iso(start + 97*H));
        const lat = q.get('latitude').split(','), lon = q.get('longitude').split(',');
        return route.fulfill({ json: lat.map((v,i) => {
          q.set('latitude', v);
          q.set('longitude', lon[i]);
          return {...forecast(q), location_id:i};
        }) });
      }
      if (q.has('hourly') && q.has('start_hour')) return route.fulfill({ json: forecast(q) });
      if (q.has('daily')) {
        const d = q.get('start_date');
        return route.fulfill({
          json: {
            daily: {
              time: [d],
              precipitation_sum: [0],
              temperature_2m_min: [18],
              temperature_2m_max: [24]
            },
            daily_units: { precipitation_sum: 'mm', temperature_2m_min: '°C', temperature_2m_max: '°C' }
          }
        });
      }
      return route.abort();
    });
    const text = (s) => p.locator(s).textContent(),
      click = (s) => p.locator(s).first().click();
    await p.goto(url);
    await p.waitForFunction(() => document.querySelector('#metrics')?.textContent.includes('70%'));
    assert.match(await text('#at'), /America\/Sao Paulo/);
    assert.match(await text('#chart'), /Chance de chover.*Quantidade em 1 hora/);
    await p.waitForFunction(() => window.testMap?.loaded());
    const readyLayer = async name => {
      await p.waitForFunction(() => window.testMap?.getLayer('ponto-superficie') &&
        document.querySelector('#key').dataset.state === 'field');
      assert.match(await text('#key'), name);
      assert.ok(await p.locator('#key .ramp').isVisible());
    };
    await readyLayer(/Chuva/);
    const initial = await text('#coords'),
      zoom = await p.evaluate(() => testMap.getZoom());
    await gesture(p, false);
    assert.ok((await p.evaluate(() => testMap.getZoom())) > zoom + 0.35);
    await gesture(p, true);
    assert.ok(Math.abs(await p.evaluate(() => testMap.getBearing())) > 25);
    assert.equal(await text('#coords'), initial);
    await p.waitForTimeout(500);
    await p.locator('#base canvas').tap({ position: { x: 104, y: 105 } });
    await p.waitForFunction(() => document.querySelector('#place').textContent === 'Ponto no mapa');
    assert.notEqual(await text('#coords'), initial);
    await readyLayer(/Chuva/);
    await click('#heart');
    await p.fill('#search', 'IESP');
    await click('#results button');
    assert.equal(await text('#place'), 'IESP-UERJ');
    await click('#prev');
    assert.match(await text('#kicker'), /Histórico/);
    assert.doesNotMatch(await text('#metrics'), /%/);
    await click('#now');
    await click('#alt');
    await p.waitForFunction(() => document.querySelector('#metrics').textContent.includes('50–75%'));
    await readyLayer(/Chuva/);
    assert.match(await text('#layertext'),/WeatherNext 3/);
    await click('#tabs [data-mode="temp"]');
    await readyLayer(/Temperatura/);
    assert.match(await text('#layertext'),/WeatherNext 3/);
    await click('#key');
    assert.match(await text('#content'), /cerca de 5 km.*10 km/);
    await p.getByText('Fixar esta escala').click();
    assert.match(await text('#key'),/Fixa/);
    await click('#key');
    await p.getByText('Voltar à escala regional').click();
    assert.match(await text('#key'),/Regional/);
    await click('#alt');
    await click('#tabs [data-mode="temp"]');
    assert.match(await text('#metrics'), /°C/);
    await readyLayer(/Temperatura/);
    await click('#tabs [data-mode="wind"]');
    await readyLayer(/Vento/);
    assert.match(await text('#chart'), /0 a 21 km\/h/);
    assert.equal(await text('#key small'), 'km/h');
    assert.ok(await p.evaluate(() => {
      const [,mid,end] = [...document.querySelectorAll('#key .scale span')].map(e=>e.getBoundingClientRect());
      return end.left - mid.right >= 6;
    }), 'Separar as marcas 15 e 70+');
    await click('#tabs [data-mode="rain"]');
    await click('#how');
    assert.match(await text('#content'), /litro/);
    await click('#close');
    await click('#conditions');
    assert.match(await text('#content'), /Trovoada/);
    assert.match(await text('#content'), /Neblina/);
    await click('#close');
    await click('#week');
    await click('.heat');
    await click('#table');
    await click('#content button');
    await click('#archive');
    await click('#history');
    await p.waitForSelector('.climate-row');
    assert.match(await text('#climateResult'), /incompleto/);
    await click('#typical');
    await p.waitForFunction(() =>
      document.querySelector('#climateResult').innerText.includes('Sem meses completos')
    );
    assert.equal(await p.locator('.climate-row').count(), 10);
    await click('#close');
    await click('#now');
    for (const width of [320, 390, 768, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(180);
      assert.ok(
        await p.evaluate(() =>
          [document.body, ...document.querySelectorAll('#sheet,.controls,.toolbar')].every(
            (el) => el.scrollWidth <= el.clientWidth + 1
          )
        ),
        'largura ' + width
      );
      if (process.env.PONTO_SHOTS)
        await p.screenshot({ path: process.env.PONTO_SHOTS + '/point' + width + '.png' });
    }
    assert.deepEqual(errors, []);
    const sw = await p.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      return [r.scope, await caches.keys()];
    });
    assert.equal(sw[0], url);
    assert.ok(sw[1].some((k) => k.startsWith('tnp-v')));
    await p.unrouteAll();
    await p.context().setOffline(true);
    await p.reload();
    await p.waitForSelector('#cache-status');
    assert.match(await text('#cache-status'), /salva/);
    assert.match(await text('#metrics'), /70%/);
    await p.evaluate(() => location.hash = '-9.68,-35.74');
    await p.waitForSelector('#retry');
    assert.match(await text('#metrics'), /—/);
    assert.ok(await p.isHidden('#cache-status'));
    assert.deepEqual(errors, []);
    console.log(
      'OK · Ponto, rotação, pinça, troca de local, chance, quantidade, histórico, WeatherNext, calendário, semana, instalação e indisponibilidade offline.'
    );
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
