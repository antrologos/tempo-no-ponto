/* Fluxo de instalação e consulta em MapLibre real com serviços externos simulados. */
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  http = require('node:http'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const H = 3600000;
const docs = process.env.PONTO_DOCS || path.resolve(__dirname, '../docs');
const labels = {
  rain: 'Chuva', temp: 'Temperatura', wind: 'Vento', gust: 'Rajadas', feel: 'Sensação',
  humid: 'Umidade', cloud: 'Nuvens', uv: 'Índice UV', vis: 'Visibilidade', dew: 'Ponto de orvalho',
  dir: 'Direção do vento', pressure: 'Pressão ao nível do mar', snow: 'Neve'
};
const quick = ['rain', 'temp', 'wind'];
const unsupported = ['gust', 'uv', 'vis'];
const highResolution = ['temp', 'dew', 'humid', 'feel'];
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const filename = path.join(docs, pathname.endsWith('/') ? 'index.html' : path.basename(pathname));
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
  const requested = q.get('hourly').split(',');
  const put = (name, unit, f) => {
    if (!requested.includes(name)) return;
    hourly_units[name] = unit;
    hourly[name] = time.map((t, i) => f(i));
  };
  put('precipitation', 'mm', (i) => (i % 6 === 0 ? 0 : 3));
  put('precipitation_probability', '%', () => 70);
  put('temperature_2m', '°C', (i) => 23 + Math.sin(i / 4) * 5);
  put('wind_speed_10m', 'km/h', (i) => i % 6 ? 20 : 0);
  put('wind_gusts_10m', 'km/h', () => 37);
  put('apparent_temperature', '°C', () => 27);
  put('relative_humidity_2m', '%', () => 72);
  put('cloud_cover', '%', () => 25);
  put('uv_index', '', () => 8);
  put('visibility', 'm', () => 13500);
  put('dew_point_2m', '°C', () => 17);
  put('wind_direction_10m', '°', () => 285);
  put('pressure_msl', 'hPa', () => 1006);
  put('snowfall', 'cm', () => 0.3);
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
    const errors = [], grids = [];
    let gridFailure = false;
    const radarTile = Buffer.from(await p.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'blue';
      ctx.fillRect(0, 0, 512, 512);
      return c.toDataURL().split(',')[1];
    }), 'base64');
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
              fs.readFileSync(path.join(docs, 'maplibre-gl.js'), 'utf8') +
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
      if (u.hostname === 'api.rainviewer.com') {
        const generated = Math.floor(Date.now()/1000) - 1;
        const past = [0, 1, 2].map(i => ({ time: generated - i*600, path: '/v2/radar/abcdec0' + i }));
        return route.fulfill({ json: { generated, host: 'https://tilecache.rainviewer.com', radar: { past } } });
      }
      if (u.hostname === 'tilecache.rainviewer.com')
        return route.fulfill({ body:radarTile, contentType:'image/png' });
      if (q.has('hourly') && q.get('latitude')?.includes(',')) {
        grids.push(new URLSearchParams(q));
        if (gridFailure === 'http') return route.fulfill({ status: 503 });
        const past = Number(q.get('past_hours'));
        const start = Math.floor(Date.now()/H)*H - past*H;
        const iso = t => new Date(t).toISOString().slice(0,16);
        if(q.has('forecast_hours')) {
          q.set('start_hour', iso(start));
          q.set('end_hour', iso(start + (past + Number(q.get('forecast_hours')) - 1)*H));
        }
        const lat = q.get('latitude').split(','), lon = q.get('longitude').split(',');
        return route.fulfill({ json: lat.map((v,i) => {
          q.set('latitude', v);
          q.set('longitude', lon[i]);
          const row = forecast(q);
          if (gridFailure === 'unit') row.hourly_units.visibility = 'km';
          return {...row, location_id:i};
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
    const readyLayer = async (name) => {
      await p.waitForFunction(() => ['field', 'unavailable'].includes(document.querySelector('#key').dataset.state));
      assert.equal(await p.locator('#key').getAttribute('data-state'), 'field', name + ': ' + await text('#layertext'));
      assert.match(await p.locator('#key').getAttribute('aria-label'), name);
      assert.ok(await p.locator('#key .ramp').isVisible(), 'Régua de ' + name);
      const pixel = await p.evaluate(() => {
        if (testMap.getSource('ponto-radar') || !testMap.getLayer('ponto-superficie')) return null;
        const canvas = testMap.getSource('ponto-superficie').getCanvas();
        return [...canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data];
      });
      assert.ok(pixel?.[3] > 0, 'A superfície de ' + name + ' precisa estar pintada');
      return pixel.join(',');
    };
    const more = '#tabs [data-mode="more"]';
    const option = (name) => p.locator('#content button.option').filter({ hasText: new RegExp('^' + name) });
    async function select(menu, name) {
      await click(menu);
      await option(name).click();
    }
    async function checkModes(wn) {
      const modes = Object.keys(labels).filter(k => !wn || !unsupported.includes(k));
      const list = sel => p.locator(sel + ' [data-mode]').evaluateAll(items => items.map(el => el.dataset.mode));
      assert.deepEqual(await list('#tabs'), [...quick, 'more']);
      assert.deepEqual((await list('#extras')).sort(), modes.filter(k => k !== 'rain').sort());
      for (const menu of [more, '#key']) {
        await click(menu);
        for (const [k, label] of Object.entries(labels))
          assert.equal(await option(label).count(), Number(modes.includes(k)), menu + ' · ' + label);
        await click('#close');
      }
      // As três entradas devem sincronizar a aba, o gráfico, o marcador e
      // os pixels no mapa. Percorrer a lista em ordem evita retocar a aba ativa.
      const colors = new Map();
      const order = [...modes.slice(1), 'rain'];
      for (const menu of [more, '#extras', '#key']) {
        for (const k of order) {
          const label = labels[k];
          if (menu === '#extras') await click('#extras [data-mode="' + k + '"]');
          else await select(menu, label);
          const color = await readyLayer(new RegExp(label));
          if (colors.has(k)) assert.equal(color, colors.get(k), menu + ' · ' + label);
          colors.set(k, color);
          assert.match(await text('#layertext'), wn ? /WeatherNext 3/ : /Open-Meteo/);
          assert.equal(await p.locator('#tabs [aria-pressed="true"]').getAttribute('data-mode'),
            quick.includes(k) ? k : 'more', menu + ' · ' + label);
          assert.match(await text('#chart'), k === 'rain' ? /Chance de chover/ : new RegExp(label));
          assert.doesNotMatch(await text('#bubble'), /Sem dados|…/);
          if (k === 'vis') assert.match(await text('#metrics'), /13,5 km/);
          if (wn) {
            const spacing = await p.evaluate(() => {
              const [west, east] = testMap.getSource('ponto-superficie').coordinates;
              return east[0] - west[0];
            });
            const resolution = highResolution.includes(k) ? 0.05 : 0.10;
            // No zoom 13, a malha é de três nós por eixo.
            assert.ok(Math.abs(spacing - 2 * resolution) < 1e-6, label + ' · ' + spacing + '°');
          }
        }
      }
      assert.ok(new Set(colors.values()).size >= modes.length - 2, 'As cores devem refletir o indicador');
    }
    await readyLayer(/Chuva/);
    assert.equal(grids.length, 1);
    assert.equal(grids[0].get('hourly').split(',').length, 10);
    await checkModes(false);
    assert.equal(grids.length, 2, 'Uma consulta inicial e uma sob demanda para UV, visibilidade e neve');
    assert.ok(grids.every(q => q.get('models') === 'best_match' && q.get('hourly').split(',').length <= 10));
    for (const field of ['uv_index', 'visibility', 'snowfall']) {
      assert.ok(!grids[0].get('hourly').includes(field));
      assert.ok(grids[1].get('hourly').includes(field));
    }
    await select('#key', 'Radar recente');
    await p.waitForFunction(() => testMap.getLayer('ponto-radar') && document.querySelector('#frame').max === '2');
    assert.equal(await p.evaluate(() => !!testMap.getLayer('ponto-superficie')), false);
    await click('#movie');
    assert.equal(await p.locator('#movie').getAttribute('aria-label'), 'Pausar radar');
    await click('#tabs [data-mode="wind"]');
    await readyLayer(/Vento/);
    assert.ok(await p.isHidden('#radar'));
    assert.equal(await p.locator('#movie').getAttribute('aria-label'), 'Animar radar');
    await select('#key', 'Só o mapa');
    await select(more, labels.cloud);
    assert.match(await text('#chart'), /Nuvens/);
    assert.equal(await p.evaluate(() => !!testMap.getSource('ponto-superficie')), false);
    assert.ok(await p.isHidden('#key .ramp'));
    await select('#key', labels.rain);
    await readyLayer(/Chuva/);
    assert.equal(grids.length, 2, 'O radar e o mapa sem cores preservam as consultas em cache');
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
    await p.evaluate(() => { testMap.jumpTo({ zoom: 13, bearing: 0 }); });
    await readyLayer(/Chuva/);
    const firstWN = grids.length;
    await click('#alt');
    await p.waitForFunction(() => document.querySelector('#metrics').textContent.includes('50–75%'));
    await readyLayer(/Chuva/);
    assert.match(await text('#layertext'),/WeatherNext 3/);
    await checkModes(true);
    const wnQueries = grids.slice(firstWN);
    assert.equal(wnQueries.length, 2, 'Duas resoluções de WeatherNext, uma consulta para cada malha');
    assert.ok(wnQueries.every(q => q.get('models') === 'google_weathernext3_ensemble_mean' &&
      q.get('cell_selection') === 'nearest' && q.get('hourly').split(',').length <= 10));
    await click('#prev');
    await readyLayer(/Chuva/);
    assert.match(await text('#layertext'), /Open-Meteo.*Estimativa/);
    await click('#now');
    await readyLayer(/Chuva/);
    assert.match(await text('#layertext'), /WeatherNext 3/);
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
    // A falha de uma grade não apaga a previsão pontual nem mantém o
    // colorido da região anterior. A nova consulta usa a interface normal.
    gridFailure = 'http';
    await p.evaluate(() => { testMap.jumpTo({ center: [-44.9, -21.5] }); });
    const failed = async () => {
      await p.waitForSelector('#key[data-state="unavailable"]');
      assert.ok(await p.isVisible('#layerbox'));
      assert.equal(await p.evaluate(() => !!testMap.getSource('ponto-superficie')), false);
    };
    await failed();
    assert.match(await text('#metrics'), /70%/);
    gridFailure = false;
    await select('#key', labels.rain);
    await readyLayer(/Chuva/);
    gridFailure = 'unit';
    await select(more, labels.vis);
    await failed();
    assert.match(await text('#metrics'), /13,5 km/);
    gridFailure = false;
    await click('#tabs [data-mode="rain"]');
    await readyLayer(/Chuva/);
    await click('#center');
    await readyLayer(/Chuva/);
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
      'OK · Ponto, 13 mapas, 10 camadas WeatherNext, radar, cache das grades, falhas, gestos, histórico e instalação offline.'
    );
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
