/* Série sintética do Rio em um celular com outro fuso. Sem rede, mapa ou GPS. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const html = path.join(process.env.PONTO_DOCS || path.resolve(__dirname, '../docs'), 'index.html');
const site = 'https://antrologos.github.io/tempo-no-ponto/';
const H = 3600000, D = 24 * H, today = Date.UTC(2026, 11, 27);
const date = d => new Date(today + d * D).toISOString().slice(0, 10);
const local = (d, h = 0) => today + d * D + (3 + h) * H;
const wnModel = 'google_weathernext3_ensemble_mean';
const band = '0–10%';

function forecast(q, gaps) {
  const first = Date.parse(q.get('start_hour') + 'Z'), last = Date.parse(q.get('end_hour') + 'Z');
  const time = [];
  for (let t = first; t <= last; t += H) {
    // O carimbo no provedor marca o FIM da hora. Suprimir uma linha por inteiro.
    if (!gaps || t !== local(4, 15)) time.push(t / 1000);
  }
  const hourly = {time}, hourly_units = {time:'unixtime'};
  for (const name of q.get('hourly').split(',')) {
    const chance = name === 'precipitation_probability';
    const percentile = /^precipitation_p\d+$/.test(name);
    if (!chance && !percentile && !['precipitation', 'temperature_2m'].includes(name)) continue;
    hourly_units[name] = name === 'temperature_2m' ? '°C' : chance ? '%' : 'mm';
    hourly[name] = time.map(sec => {
      if (name === 'temperature_2m') return 25;
      const start = sec * 1000 - H, day = Math.floor((start - local(0)) / D);
      if (chance || percentile) {
        if (gaps && day === 5) return null;
        return chance ? 40 : 0;
      }
      if (gaps && day === 3) return null;
      if (gaps && start === local(6)) return 0.4;
      if (gaps && start === local(6, 23)) return 0.8;
      return 0;
    });
  }
  return {latitude:+q.get('latitude'), longitude:+q.get('longitude'), utc_offset_seconds:0, hourly, hourly_units};
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) ? '/usr/bin/chromium' : undefined)});
  try {
    const p = await browser.newPage({viewport:{width:360,height:800}, isMobile:true, hasTouch:true,
      timezoneId:'Asia/Kolkata', serviceWorkers:'block'});
    const errors = [], requests = [];
    let pauseDay;
    p.on('pageerror', e => errors.push(e.message));
    // 17h40 no Rio, já no dia seguinte no celular. A semana cruza a virada do ano.
    await p.clock.setFixedTime(new Date(local(0, 17) + 40 * 60000));
    let gaps = false, hold, limited = false, unavailable = false, storms = false;
    await p.route('**/*', async route => {
      const url = new URL(route.request().url()), q = url.searchParams;
      if (url.href === site) return route.fulfill({path:html, contentType:'text/html;charset=utf-8'});
      if (!q.has('start_hour') || !q.has('hourly')) return route.abort();
      const model = q.get('models');
      const start = Date.parse(q.get('start_hour') + 'Z'), end = Date.parse(q.get('end_hour') + 'Z');
      requests.push({model, start, end});
      if (pauseDay && model === 'best_match') await pauseDay;
      if (hold && model === 'best_match' && end - start >= 6 * D) await hold;
      if (limited && model === wnModel) return route.fulfill({status:429});
      if (unavailable) return route.fulfill({status:503});
      const data = forecast(q, gaps);
      if (storms && model === 'best_match') {
        const {hourly, hourly_units} = data;
        Object.assign(hourly_units, {weather_code:'wmo code', wind_gusts_10m:'km/h', visibility:'m'});
        hourly.weather_code = hourly.time.map(s => s*1000 === local(2,17) ? 45 : 97);
        hourly.wind_gusts_10m = hourly.time.map(() => 89);
        hourly.visibility = hourly.time.map(() => 100);
        hourly.precipitation_probability = hourly.time.map(() => 10);
      }
      return route.fulfill({json:data});
    });
    const text = s => p.locator(s).textContent();
    const click = s => p.locator(s).click();
    const ready = () => p.waitForFunction(() => document.querySelector('#at')?.textContent.includes('consulta às'));
    async function openDay(d) {
      await click('#day');
      await p.fill('#date', date(d));
      await click('#go');
      await ready();
      assert.equal(await p.isVisible('#dialog'), false, date(d));
      assert.match(await text('#day'), new RegExp(date(d).slice(8)));
    }
    async function week() {
      await click('#week');
      await p.waitForSelector('#content .heat .peak');
      const days = await p.locator('#content .heat').evaluateAll(rows => rows.map(el => ({
        day:el.dataset.day, peak:el.querySelector('.peak').textContent.trim(),
        total:el.querySelector('.total').textContent.trim(),
        hours:Array.from(el.querySelectorAll('i[data-time]'), i => Number(i.dataset.time))
      })));
      assert.equal(days.length, 7);
      assert.ok(await p.locator('#dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1),
        'As colunas da semana cabem na largura do celular');
      return days;
    }
    const hour = (d,h) => '#content .heat i[data-time="' + local(d,h) + '"]';
    const metrics = () => p.locator('#metrics b').allTextContents();
    async function checkSource(wn) {
      const chance = wn ? band : '40%';
      assert.match(await text('#source'), wn ? /WeatherNext 3/ : /Open-Meteo/);
      await openDay(2);
      const days = await week();
      assert.match(await text('.week-source'), wn ? /WeatherNext 3/ : /Open-Meteo/);
      assert.match(await text('.rain-week'), /Ainda pode chover/);
      assert.equal(await p.getAttribute('#week-chance','aria-pressed'),'true');
      for (const [i, row] of days.entries()) {
        const d = i + 2;
        assert.ok(+row.day === local(d) || row.day === date(d), 'Dia da semana ' + date(d));
        assert.deepEqual(row.hours, Array.from({length:24}, (_,h) => local(d,h)));
        assert.equal(row.peak, chance, date(d));
        assert.match(row.total, /^0(?:,0)?\s*mm$/);
      }
      await click('#week-chance');
      const color = () => p.locator(hour(2,17)).evaluate(e => getComputedStyle(e).background);
      const chanceColor = await color();
      await click('#week-volume');
      assert.equal(await p.getAttribute('#week-volume','aria-pressed'),'true');
      assert.notEqual(await color(), chanceColor, 'A chance de chover e o volume zero têm cores distintas');
      await click('#week-chance');
      assert.equal(await color(), chanceColor);
      await click(hour(8,17));
      assert.equal(await text('#time'), '17h');
      assert.deepEqual(await metrics(), [chance,'0,0 mm']);
      assert.match(await text('#kicker'), /prazo longo/);
      // As 168 horas já estão em memória. Percorrer a mesma UI em lote evita
      // uma ida ao Chromium por botão e detecta recargas indevidas da semana.
      const review = await p.evaluate(dates => dates.map(date => {
        const find = s => document.querySelector(s);
        const texts = s => [...document.querySelectorAll(s)].map(el => el.textContent);
        find('#day').click();
        find('#date').value = date;
        find('#go').click();
        find('#table').click();
        const row = {date, day:find('#day').textContent, metrics:texts('#metrics b'),
          chart:find('#chart').textContent, labels:texts('#content .option')};
        find('#content .option.active').click();
        return row;
      }), Array.from({length:7}, (_, i) => date(2 + i)));
      for (const row of review) {
        const {date, day, metrics, chart, labels} = row;
        assert.ok(day.includes(date.slice(8)), date);
        assert.deepEqual(metrics, [chance,'0,0 mm'], date);
        assert.match(chart, /Chance de chover.*Quantidade em 1 hora/);
        assert.equal(labels.length, 24);
        assert.ok(labels.every(s => s.includes(chance) && s.includes('0,0 mm')), date);
      }
      const finalDay = wn ? 14 : 15;
      await click('#table');
      await p.locator('#content .option').nth(23).click();
      assert.equal(await text('#time'), '23h');
      await openDay(finalDay);
      assert.equal(await text('#time'), '19h', 'Escolher a hora com acumulado mais próxima do corte UTC');
      const end = (await week()).at(-1);
      assert.ok(end.hours.includes(local(finalDay,19)), 'Última hora com acumulado disponível');
      assert.match(end.total, /Incompleto/i);
      await click(hour(finalDay,19));
      assert.deepEqual(await metrics(), [chance,'0,0 mm']);
      await click('#table');
      const labels = await p.locator('#content .option').allTextContents();
      assert.ok(labels[19].includes(chance));
      assert.ok(labels.slice(20).every(s => !s.includes('%') && !s.includes('0,0 mm')),
        'A hora encerrada fora do limite UTC não recebe zeros fictícios');
      await click('#close');
      // A última temperatura é instantânea. A chuva da mesma hora exigiria
      // outra amostra após o limite. Nunca selecionar uma linha desabilitada.
      await click('#tabs [data-mode="temp"]');
      await click('#next');
      assert.equal(await text('#time'), '20h');
      assert.deepEqual(await metrics(), ['25,0 °C']);
      await click('#tabs [data-mode="rain"]');
      assert.equal(await text('#time'), '19h');
      assert.deepEqual(await metrics(), [chance,'0,0 mm']);
      await click('#table');
      assert.equal(await p.locator('#content .option.active:enabled').count(), 1);
      await click('#close');
      await click('#day');
      assert.equal(await p.locator('#days button').count(), finalDay + 3, 'Dois dias anteriores e todos os futuros');
      await p.fill('#date', date(finalDay + 1));
      await click('#go');
      assert.equal(await p.inputValue('#period'), date(finalDay + 1).slice(0,7), 'Fora da previsão, abrir o clima');
      await click('#close');
      await openDay(2);
    }
    await p.goto(site);
    await ready();
    assert.match(await text('#at'), /America\/Sao Paulo/);
    // Abrir a tabela imediatamente após escolher um dia ainda sem dados.
    let finish;
    pauseDay = new Promise(resolve => { finish = resolve; });
    await click('#day');
    await p.fill('#date', date(5));
    await click('#go');
    await click('#table');
    assert.match(await text('#content'), /Buscando os horários/);
    finish();
    pauseDay = null;
    await p.waitForSelector('#content .option');
    assert.equal(await p.locator('#content .option').count(),24);
    assert.match(await text('#content'),/40%/);
    await click('#close');
    await checkSource(false);
    // O provedor acima envia temperatura, mas omite o vento por completo.
    await click('#tabs [data-mode="wind"]');
    assert.match(await text('#caption'), /Sem dados/i);
    await click('#table');
    assert.match(await text('#content .option.active'), /Sem dados/i);
    await click('#close');
    await click('#tabs [data-mode="rain"]');
    await click('#alt');
    await ready();
    await checkSource(true);

    // Novo ponto, sem reutilizar as séries já consultadas.
    gaps = true;
    await p.evaluate(() => { location.hash = '-22.92,-43.19'; });
    await p.waitForFunction(() => document.querySelector('#coords').textContent.includes('-22.9200'));
    await ready();
    for (const chance of [band,'40%']) {
      if (chance !== band) { await click('#alt'); await ready(); }
      await openDay(2);
      const days = await week();
      assert.equal(days[1].peak, chance);
      assert.equal(days[1].total, '—', 'Chance disponível sem nenhum volume');
      assert.match(days[2].peak, /Incompleto/i);
      assert.match(days[2].total, /Incompleto/i);
      assert.equal(days[3].peak, '—', 'Sem chance disponível');
      assert.match(days[3].total, /^0(?:,0)?\s*mm$/);
      assert.match(days[4].total, /^1,2\s*mm$/, 'Somar a primeira e a última hora locais');
      assert.equal(await p.locator(hour(5,17)+'.missing').count(), 1);
      await click('#week-volume');
      assert.equal(await p.locator(hour(3,17)+'.missing').count(), 1);
      assert.equal(await p.locator(hour(5,17)+'.missing').count(), 0);
      await click(hour(4,14));
      assert.deepEqual(await metrics(), ['—','—']);
      assert.match(await text('#caption'), /Sem dados/i);
      await click('#table');
      const labels = await p.locator('#content .option').allTextContents();
      assert.ok(labels[13].includes(chance) && labels[15].includes(chance));
      assert.ok(!labels[14].includes('%') && !labels[14].includes('0,0 mm'));
      assert.match(labels[14], /Sem dados/i);
      await click('#close');
      await openDay(3);
      assert.deepEqual(await metrics(), [chance,'—']);
      await click('#table');
      assert.match(await text('#content .option.active'), /Chance de chover.*[Vv]olume indisponível/);
      await click('#close');
    }

    // Interromper a consulta semanal no meio e trocar de fonte.
    await openDay(8);
    let release;
    hold = new Promise(resolve => { release = resolve; });
    const started = p.waitForRequest(req => {
      const q = new URL(req.url()).searchParams;
      return q.get('models') === 'best_match' && Date.parse(q.get('end_hour')+'Z') >= local(14);
    });
    await click('#week');
    await started;
    await click('#close');
    await click('#alt');
    release();
    await ready();
    assert.deepEqual(await metrics(), [band,'0,0 mm']);
    assert.equal(await p.isVisible('#dialog'), false);

    // O histórico continua respondendo, mas o WeatherNext recusa a atualização.
    await click('#now');
    await ready();
    assert.equal(await text('#time'), '17h');
    assert.deepEqual(await metrics(), [band,'0,0 mm']);
    const before = requests.length;
    limited = true;
    await click('#refresh');
    await p.waitForSelector('#warning #retry');
    assert.match(await text('#warning'), /Limite/);
    assert.match(await text('#source'), /WeatherNext 3/);
    assert.deepEqual(await metrics(), [band,'0,0 mm'], 'A previsão anterior deve permanecer com aviso');
    const current = local(0,17);
    assert.ok(requests.slice(before).some(q => q.model === 'best_match' && q.end === current));
    assert.ok(requests.slice(before).some(q => q.model === wnModel && q.start === current));
    const after = requests.length;
    limited = false;
    await click('#retry');
    await ready();
    assert.ok(requests.slice(after).some(q => q.model === wnModel && q.start === current));
    assert.equal(await p.isVisible('#warning'), false);
    assert.deepEqual(await metrics(), [band,'0,0 mm']);

    // Uma falha total não pode manter uma data futura sem atualização nem
    // gerar novas chamadas a cada retorno ao primeiro plano.
    await openDay(8);
    unavailable = true;
    await click('#refresh');
    await p.waitForSelector('#warning #retry');
    assert.match(await text('#error'), /indisponível/);
    assert.deepEqual(await metrics(), [band,'0,0 mm']);
    unavailable = false;
    const failed = requests.length;
    const wake = async minutes => {
      await p.clock.setFixedTime(new Date(current + (40 + minutes) * 60000));
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    };
    await wake(20);
    assert.doesNotMatch(await text('#at'), /atualizando/);
    await wake(32);
    await ready();
    assert.equal(requests.length, failed + 1);
    assert.equal(await p.isVisible('#warning'), false);
    assert.deepEqual(await metrics(), [band,'0,0 mm']);

    gaps = false;
    await click('#alt');
    await ready();
    await openDay(2);
    // Uma atualização lenta pode trazer um aviso ausente na consulta anterior.
    storms = true;
    pauseDay = new Promise(resolve => { finish = resolve; });
    await click('#refresh');
    await click('#conditions');
    assert.match(await text('#content'), /Buscando as condições/);
    finish();
    pauseDay = null;
    await p.waitForSelector('#content .option.active');
    const warnings = /trovoada forte.*rajadas de 89 km\/h.*neblina.*visibilidade abaixo de 1 km/i;
    assert.match(await text('#caption'), warnings);
    assert.match(await text('#content .option.active'), warnings);
    await click('#close');
    await click('#extras [data-mode="gust"]');
    await click('#table');
    assert.match(await text('#content .option.active'), /17h a 18h/);
    await click('#close');

    // Em Paris a última temperatura ocorre à meia-noite do dia seguinte.
    // Uma mudança de indicador precisa ajustar também a data.
    storms = false;
    await click('#tabs [data-mode="rain"]');
    await p.evaluate(stamp => { location.hash = '48.8566,2.3522@' + stamp; }, today + 16*D-H);
    await p.waitForFunction(() => document.querySelector('#at').textContent.includes('Europe/Paris'));
    await ready();
    for (const last of [15,14]) {
      if (last === 14) { await click('#alt'); await ready(); }
      assert.equal(await text('#time'), '23h');
      await click('#tabs [data-mode="temp"]');
      await click('#next');
      await ready();
      assert.equal(await text('#time'), '00h');
      assert.ok((await text('#day')).includes(date(last+1).slice(-2)));
      await click('#extras [data-mode="rain"]');
      await ready();
      assert.equal(await text('#time'), '23h');
      assert.ok((await text('#day')).includes(date(last).slice(-2)));
      assert.deepEqual(await metrics(), [last === 15 ? '40%' : band,'0,0 mm']);
    }
    await click('#now');
    await p.evaluate(() => { location.hash = '27.7172,85.3240'; });
    await p.waitForFunction(() => document.querySelector('#at').textContent.includes('Kath'));
    await ready();
    await click('#tabs [data-mode="temp"]');
    await click('#week');
    await p.waitForSelector('#content .hours');
    assert.match(await text('#content .hours'), /00h45.*06h45.*12h45.*18h45.*23h45/);
    assert.equal(await p.locator('#content .heat i').count(),168);
    await click('#close');

    assert.ok(requests.some(q => q.model === wnModel) && requests.some(q => q.model === 'best_match'));
    for (const q of requests)
      assert.ok(q.end < today + (q.model === wnModel ? 15 : 16) * D, 'Consulta além do limite UTC de ' + q.model);
    assert.deepEqual(errors,[]);
    console.log('OK · D+2 a D+8, semana, lacunas, soma, limite UTC, riscos simultâneos, cancelamento e recuperação após 429 e 503.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
