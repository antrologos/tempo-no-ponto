const $ = (id) => document.getElementById(id),
  { round, min, max, floor } = Math,
  clamp = (v, a, b) => min(b, max(a, v)),
  num = (v, d = 1) => v.toFixed(d).replace('.', ',');
const glyphs = {
  search: 'M17 17l5 5 M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z',
  bookmark: 'M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-5Z',
  x: 'M5 5l14 14M19 5L5 19',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  prev: 'm14 5-7 7 7 7',
  next: 'm10 5 7 7-7 7',
  down: 'm6 9 6 6 6-6',
  play: 'M7 4v16l13-8Z',
  pause: 'M6 5h3v14H6zM15 5h3v14h-3z',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  rain: 'M12 2Q5 11 5 15a7 7 0 1 0 14 0Q19 11 12 2Z',
  temp: 'M15 13V5a3 3 0 0 0-6 0v8a5 5 0 1 0 6 0ZM12 9v8',
  wind: 'M3 8h11a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2-4M4 16h9a3 3 0 1 1-3 3',
  target: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 2v5M12 17v5M2 12h5M17 12h5',
  sun: 'M3 18h18M7 15a5 5 0 0 1 10 0M12 3v5m-8 0 2 2m14-2-2 2M6 21h12',
  check: 'm4 12 6 6L21 6',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z'
};
const icon = (s, fill = false) =>
  '<svg aria-hidden="true" class="ic ' +
  (s === 'down' ? 'arrow' : '') +
  '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" fill="' +
  (fill ? 'currentColor' : 'none') +
  '"><path d="' +
  glyphs[s] +
  '"/></svg>';
document.querySelectorAll('[data-icon]').forEach((e) => (e.innerHTML = icon(e.dataset.icon)));
const meta = {
  rain: ['Chuva', 'mm', 1],
  temp: ['Temperatura', '°C', 1],
  wind: ['Vento', 'km/h', 1],
  gust: ['Rajadas', 'km/h', 0],
  feel: ['Sensação', '°C', 0],
  humid: ['Umidade', '%', 0],
  cloud: ['Nuvens', '%', 0],
  uv: ['Índice UV', '', 0],
  vis: ['Visibilidade', 'km', 1],
  dew: ['Ponto de orvalho', '°C', 0]
};
function notify(m) {
  $('msg').textContent = m;
  $('msg').hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => ($('msg').hidden = true), 3000);
}
Object.assign(meta, {
  dir: ['Direção do vento', '°', 0],
  pressure: ['Pressão ao nível do mar', 'hPa', 0],
  snow: ['Neve', 'cm', 1]
});
const gridModes = Object.keys(meta);
const modes = () => gridModes.filter((m) => !wn || PointLayers.weatherNext.includes(m));
const layerHints = {
  rain: 'Quantidade em uma hora, em mm', temp: 'Temperatura do ar, em °C',
  wind: 'Velocidade a 10 m de altura, em km/h', gust: 'Pico de vento na hora, em km/h',
  feel: 'Como a temperatura é sentida, em °C', humid: 'Umidade relativa do ar, em %',
  cloud: 'Porcentagem do céu coberto por nuvens', uv: 'Radiação ultravioleta · 3 moderada, 6 alta, 8 muito alta, 11 extrema',
  vis: 'Distância que se consegue enxergar, em km', dew: 'Temperatura em que o vapor condensa, em °C',
  dir: 'De onde sopra · Norte, Leste, Sul ou Oeste', pressure: 'Pressão do ar ajustada ao nível do mar, em hPa',
  snow: 'Neve que cai em uma hora, em cm'
};
const escapeHTML = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const finite = Number.isFinite,
  valid = (p) => p && finite(p.lat) && finite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
const coord = (p) => p.lat.toFixed(4) + ', ' + p.lon.toFixed(4);
const key = (p) => p.lat.toFixed(6) + ',' + p.lon.toFixed(6);
const fp = (v, k) =>
  !finite(v) ? '—' : k === 'rain' ? PointWeek.mm(v) :
    num(v, meta[k][2]) + (['%', '°'].includes(meta[k][1]) ? '' : ' ') + meta[k][1];
const neutral = 'Ponto no mapa',
  now = () => PointTime.today(Date.now()),
  quickModes = ['rain', 'temp', 'wind'];
const toTop = () => {
  window.scrollTo(0, 0);
  $('sheet').scrollTo(0, 0);
};
const forecastMaps = [new Map(), new Map()];
let t = now(),
  place,
  zone,
  clock,
  times = [],
  mode = 'rain',
  wn = false,
  rows = forecastMaps[0],
  msgTimer;
let rolling = true;
let observationRequest,
  task,
  problem = '',
  observations = new Map(),
  obsStatus = '',
  timer,
  follow = true;
let map,
  marker,
  layers,
  layer = 'rain',
  showSurface = true,
  fixedRange = null,
  frames = [],
  radarTime = null,
  radarTimer = null;
function readPins() {
  try {
    return JSON.parse(localStorage.getItem('tnp-pins') || '[]')
      .filter((p) => valid(p) && typeof p.label === 'string')
      .slice(0, 60);
  } catch { return null; }
}
let pins = readPins() || [], sessionPins = false;
function stop() {
  clearInterval(timer);
  timer = null;
  $('play').innerHTML = icon('play', true);
  $('play').setAttribute('aria-label', 'Animar por hora');
}
let dialogController, weatherView;
function closeModal() {
  dialogController?.abort();
  $('dialog').close();
}
function modal(title, body, view = null) {
  // Uma resposta atrasada do GPS não pode fechar uma escolha em andamento.
  keepView();
  stop();
  pauseRadar();
  dialogController?.abort();
  dialogController = new AbortController();
  weatherView = view;
  $('title').textContent = title;
  $('content').innerHTML = body;
  if (!$('dialog').open) $('dialog').showModal();
  $('dialog').scrollTop = 0;
}
$('close').onclick = closeModal;
$('dialog').addEventListener('cancel', () => dialogController?.abort());
$('dialog').onclick = (e) => {
  if (e.target !== $('dialog')) return;
  const r = e.target.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeModal();
};
function options(title, list, current, fn, lead = '') {
  modal(
    title,
    lead +
      list
        .map(
          ([id, label, sub]) =>
            '<button class="option ' +
            (id === current ? 'active' : '') +
            '"><span>' +
            escapeHTML(label) +
            (sub ? '<small>' + escapeHTML(sub) + '</small>' : '') +
            '</span>' +
            icon(id === current ? 'check' : 'next') +
            '</button>'
        )
        .join('')
  );
  $('content')
    .querySelectorAll('.option')
    .forEach(
      (b, i) =>
        (b.onclick = () => {
          closeModal();
          fn(list[i][0]);
        })
    );
}
function choose(p) {
  if (!valid(p)) return;
  stop();
  pauseRadar();
  radarTime = null;
  follow = follow || t === now();
  if (follow) t = now();
  if ($('dialog').open) closeModal();
  cancelRequest();
  observationRequest?.abort();
  observationRequest = null;
  reverseGPS?.abort();
  place = {
    lat: p.lat, lon: p.lon, label: p.label || neutral,
    detail: typeof p.detail === 'string' ? p.detail : '',
    gps: !!p.gps, demo: !!p.demo, restored: !!p.restored
  };
  if (p.gps) Object.assign(place, { accuracy: p.accuracy, fixTime: p.fixTime });
  zone = 'UTC';
  try {
    const name = tzlookup(place.lat, place.lon);
    new Intl.DateTimeFormat('pt-BR', { timeZone: name });
    zone = name;
  } catch {}
  clock = PointTime.at(zone);
  fitForecast();
  forecastMaps.forEach((m) => m.clear());
  for (const saved of PointCache.load(place)) forecastMaps[0].set(saved.t, saved);
  observations.clear();
  obsStatus = '';
  problem = '';
  cancelSearch();
  $('search').value = '';
  $('search').blur();
  if (marker) {
    marker.setLngLat([place.lon, place.lat]);
    recenter(p.zoom);
  }
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  refreshWindow();
}
function refreshWindow(force = false) {
  const today = clock.date(Date.now()),
    date = clock.date(t);
  if (date >= PointTime.add(today, -1) && date <= PointTime.add(today, 3)) {
    const start = clock.hours(PointTime.add(today, -1))[0] ?? now() - DAY;
    request(start, (clock.hours(PointTime.add(today, 3)).at(-1) ?? now() + 3 * DAY) + HOUR, force);
  } else {
    const h = clock.hours(date);
    request(h[0], min(h.at(-1) + HOUR, maxTime()), force);
  }
}
function readObservations(elevation) {
  observationRequest?.abort();
  observationRequest = new AbortController();
  const { signal } = observationRequest;
  obsStatus = 'Buscando leituras próximas…';
  observations.clear();

  PointObs.load({ ...place, start: now() - 30 * DAY, end: now(), elevation, signal })
    .then((list) => {
      if (signal.aborted) return;
      observations = new Map(list.map((o) => [o.field + o.t, o]));
      obsStatus = '';
      render();
    })
    .catch(() => {
      if (!signal.aborted) {
        obsStatus = 'Não foi possível consultar as estações.';
        render();
      }
    });
}
function cancelRequest() {
  task?.controller.abort();
  task = null;
}
function freshRow(row) {
  return row?.origin && !row.issue && row.loaded <= Date.now() && Date.now() - row.loaded < 30 * 60000 &&
    !(row.t >= PointTime.today(row.loaded) && row.t < now());
}
function remember(row, loaded) {
  const prior = rows.get(row.t);
  // Falhas totais e parciais têm o mesmo intervalo de nova tentativa. A idade
  // da previsão preservada continua sendo a da última consulta com sucesso.
  const wasForecast = prior?.origin && row.t >= PointTime.today(prior.loaded) && row.t < now();
  if (row.issue) {
    const usable = prior?.origin && !wasForecast && prior.loaded <= loaded && loaded - prior.loaded < PointCache.lifetime;
    rows.set(row.t, {...(usable ? prior : row), issue:row.issue, limited:row.limited, failedAt:loaded});
  } else rows.set(row.t, {...row, loaded});
}
function cached(start, end) {
  for (let time = start; time < end; time += HOUR) {
    const r = rows.get(time);
    if (!freshRow(r)) return false;
  }
  return true;
}
async function request(start, end, force = false, owner, weekDate) {
  if (!force && cached(start, end)) {
    if (rows.get(t)?.fromCache) {
      PointRecent.record(place);
      if (!observationRequest) readObservations(rows.get(t).elevation);
    }
    problem = '';
    render();
    return;
  }
  if (!force && task && task.start <= start && task.end >= end && task.wn === wn) {
    render();
    return task.promise;
  }
  cancelRequest();
  const controller = new AbortController(), { signal } = controller;
  const job = (task = { start, end, wn, controller });
  owner?.addEventListener('abort', () => {
    if (task !== job) return;
    cancelRequest();
    if (!rows.get(t)?.origin) refreshWindow();
    else render();
  }, { once: true });
  problem = '';
  render();
  job.promise = (async () => {
    try {
      // Ignorar toques substituídos antes de consultar os provedores.
      await new Promise((resolve) => setTimeout(resolve, 220));
      if (signal.aborted) return;
      const started = now();
      job.reconnected = false;
      const result = await PointWeather.load({ ...place, start, end, source: wn ? 'wn' : 'main', signal,
        retryOnReconnect: () => job.reconnected && !document.hidden && navigator.onLine });
      if (signal.aborted) return;
      if (now() !== started && end > started && start < now()) {
        // O modelo consultado antes da virada não descreve o passado.
        if (follow) t = now();
        cancelRequest();
        // openWeek vai buscar a nova semana. Evitar repetir a semana anterior.
        if (weekDate && weekDate !== weekStart()) return;
        return request(start, end, true, owner, weekDate);
      }
      const loaded = Date.now();
      if (result.some(r => r.t === t && r.origin)) PointRecent.record(place);
      if (!wn) PointCache.save(place, result, loaded);
      for (const row of result) remember(row, loaded);
      if (start < now() && end > now() - 30 * DAY) {
        readObservations(result.find((p) => finite(p.elevation))?.elevation);
      }
    } catch (e) {
      if (!signal.aborted) {
        problem =
          e instanceof AppError ? e.message : 'Não foi possível consultar o tempo. Confira a conexão.';
        const failedAt = Date.now();
        for (let ts=start; ts<end; ts+=HOUR) remember({t:ts, issue:problem, limited:e.status === 429},failedAt);
        if (start < now() && end > now() - 30 * DAY) readObservations();
      }
    } finally {
      if (!signal.aborted) {
        while (rows.size > 1700) rows.delete(rows.keys().next().value);
        task = null;
        render();
      }
    }
  })();
  return job.promise;
}
function jump(target, auto = false) {
  if (!auto) stop();
  if (layer === 'radar') setLayer(showSurface ? mode : 'off');
  if (target < Date.UTC(1940, 0, 1) || target > lastSlot()) {
    stop();
    if (target > lastSlot()) climate(clock.date(target).slice(0, 7));
    else notify('Arquivo disponível a partir de 1940.');
    return;
  }
  if (auto && !freshRow(rows.get(target))) {
    stop();
    notify('Para continuar, abra o próximo dia.');
    return;
  }
  follow = target === now() && !auto;
  t = target;
  if (task && (t < task.start || t >= task.end)) cancelRequest();
  problem = '';
  if (!freshRow(rows.get(t)) && !task) {
    refreshWindow();
    return;
  }
  render();
}
function maxTime() {
  return PointWeather.limit(wn);
}
function lastSlot() {
  return maxTime() - HOUR - (PointWeather.fields[mode][4] || 0);
}
// Uma temperatura às 23h UTC pode existir mesmo sem o acumulado 23h–00h.
// Ao mudar o indicador, a hora válida mais próxima pode até cair na véspera.
function fitForecast() {
  const last = lastSlot();
  if (t <= last) return false;
  t = last;
  follow = false;
  notify('Mostrando a última hora disponível para ' + meta[mode][0].toLowerCase() + '.');
  return true;
}
function showIndicator() {
  if (!fitForecast()) return render();
  if (task && (t < task.start || t >= task.end)) cancelRequest();
  refreshWindow();
}
function setMode(m) {
  stop();
  mode = m;
  if (layer === 'radar') {
    pauseRadar();
    radarTime = null;
  }
  layer = showSurface ? m : 'off';
  showIndicator();
}
function switchSource() {
  stop();
  for (const [ts, row] of forecastMaps[1]) {
    if (ts < now() && row.origin === 'WeatherNext 3') forecastMaps[1].delete(ts);
  }
  wn = !wn;
  if (!modes().includes(mode)) {
    mode = 'rain';
    notify('Indicador indisponível no WeatherNext. Mostrando chuva.');
  }
  if (layer !== 'radar' && showSurface && gridModes.includes(mode)) layer = mode;
  fitForecast();
  if (t < now()) notify('A troca muda apenas a previsão futura.');
  rows = forecastMaps[Number(wn)];
  problem = '';
  cancelRequest();
  refreshWindow();
  toTop();
}
function chance(r) {
  if (r?.prob) return r.prob.join('–') + '%';
  if (!finite(r?.chance)) return '—';
  if (r.chance > 0 && r.chance < 1) return '<1%';
  if (r.chance > 99 && r.chance < 100) return '>99%';
  return round(r.chance) + '%';
}
function interval(ts) {
  return clock.hour(ts, true) + ' a ' + clock.hour(ts + HOUR, true);
}
function slotTitle(ts = t) {
  const instantGust = mode === 'gust' && rows.get(ts)?.origin === 'Arquivo';
  return PointWeather.fields[mode][4] && !instantGust ? interval(ts) : clock.hour(ts, true);
}
function available(r, past) {
  return !!r?.origin && (finite(r[mode]) || (mode === 'rain' && !past && chance(r) !== '—'));
}
const frozen = source => source === 'snow' || source === 'ice';
const chanceLabel = source => frozen(source) ? 'Chance de precipitação' : 'Chance de chover';
function rainNotice({source, warning}) {
  return source === 'code' ? warning + ' segundo o modelo' : warning;
}
function risks(r, intensity = rainNotice(RainGuide.assess(r))) {
  const tags = [];
  if (r.code === 97) tags.push('Trovoada forte');
  else if ([96,99].includes(r.code)) tags.push('Trovoada com granizo');
  else if (r.code === 95) tags.push('Trovoada');
  if (intensity) tags.push(intensity);
  if (r.wind >= 45) tags.push('Vento de ' + fp(r.wind, 'wind'));
  if (r.gust >= 45) tags.push('Rajadas de ' + fp(r.gust, 'gust'));
  if ([45,48].includes(r.instantCode)) tags.push('Neblina');
  if (finite(r.vis) && r.vis < 1) tags.push('Visibilidade abaixo de 1 km');
  if (RainGuide.hasSnow(r)) tags.push('Neve');
  return tags;
}
function rainInfo() {
  // Só confrontar consultas válidas, já presentes na memória deste ponto.
  // Ao mudar a localização, choose() apaga as duas séries.
  const box = $('rain-info'), body = $('rain-info-body');
  const pair = forecastMaps.map(series => series.get(t));
  const current = pair[Number(wn)];
  const hasRain = r => freshRow(r) && (finite(r.rain) || chance(r) !== '—');
  box.hidden = mode !== 'rain' || t < now() || !hasRain(current);
  if (box.hidden) {
    body.replaceChildren();
    return;
  }
  const [main, experimental] = pair, both = pair.every(hasRain);
  const {source} = RainGuide.assess(current);
  $('rain-info-label').textContent = frozen(source)
    ? both ? 'Comparar a precipitação' : 'Pode acumular 6 mm nesta hora?'
    : both ? 'Comparar a chuva nesta hora' : 'Pode chover forte nesta hora?';
  const sourceRow = (name, r) => '<tr><th scope="row">' + name + '</th><td>' + escapeHTML(chance(r)) +
    '</td><td>' + fp(r.rain, 'rain') + '</td></tr>';
  const summary = both ? '<table><caption>' + interval(t) + ' · hora local</caption>' +
    '<thead><tr><th>Previsão</th><th>Chance</th><th>Volume</th></tr></thead><tbody>' +
    sourceRow('Principal', main) + sourceRow('WeatherNext 3', experimental) + '</tbody></table>' +
    '<p class="meta">A principal indica a chance de mais de 0,1 mm. O WeatherNext 3 estima uma faixa para 0,2 mm ou mais e mostra o volume médio.' +
    (pair.some(r => !finite(r.rain) || chance(r) === '—') ? ' O traço indica falta de dados.' : '') +
    (main.chance === 0 && !frozen(source) ? ' Mesmo com 0%, ainda pode chover no local.' : '') + '</p>' : '';
  const info = [];
  if (!wn || both) {
    const n = main.heavyCount;
    info.push(Number.isInteger(n)
      ? '<b>GFS</b> · ' + n + ' de ' + PointWeather.memberCount + ' cenários com 6 mm ou mais.' +
        (n === 0 && !frozen(source) ? ' Mesmo assim, uma pancada forte pode ocorrer.' : ' Essa contagem serve de comparação com a previsão principal.')
      : '<b>GFS</b> · Sem o conjunto completo de cenários para conferir a intensidade.');
  }
  if (wn || both) {
    const range = experimental.heavyRange;
    info.push('<b>WeatherNext 3</b> · ' + (range ?
      'Chance estimada de <span>' + range.join('–') + '%</span> de atingir 6 mm ou mais.' :
      'Sem faixa de chance para esse volume.'));
  }
  body.innerHTML = summary + '<p><b>Acumulado de 6 mm ou mais</b> · ' +
    (frozen(source) ? 'O total inclui a precipitação em equivalente de água.' : 'Limite de chuva forte na escala de uma hora do app.') +
    (source === 'code' ? ' O modelo também pode indicar uma pancada forte abaixo desse total.' : '') + '</p>' +
    info.map(line => '<p>' + line + '</p>').join('');
}
$('conditions').onclick = async () => {
  if (task && task.start <= t && task.end > t) {
    modal('Condições por hora', '<p>Buscando as condições do dia…</p>', 'conditions');
    const owner = dialogController;
    await task.promise;
    if (owner.signal.aborted) return;
  }
  const issue = problem || times.map(ts => rows.get(ts)?.issue).find(Boolean);
  modal(
    'Condições por hora',
    (issue ? '<p class="week-warning">' + escapeHTML(issue) + ' Alguns horários podem estar desatualizados ou sem dados.</p>' : '') +
    '<p>' + (wn ? 'Esta previsão do WeatherNext 3 não informa trovoadas, rajadas ou visibilidade.' :
      'O modelo pode indicar neblina ou trovoadas. Visibilidade baixa também pode ocorrer por outras causas.') +
      ' Uma hora sem indicação não garante céu limpo.</p><p class="meta">Previsão e estimativa passada. Para alertas no Brasil, consulte o <a href="https://alertas2.inmet.gov.br/" target="_blank" rel="noopener">INMET</a>.</p>' +
      times
        .map((time) => {
          const r = rows.get(time) || {};
          const tags = risks(r);
          const forecastWN = r.origin === 'WeatherNext 3';
          const condition = tags.join(' · ') || (!r.origin ? 'Sem dados' :
            forecastWN || (finite(r.code) && finite(r.instantCode)) ? 'Sem indicação entre os dados disponíveis' : 'Sem código de tempo');
          return (
            '<button class="option ' +
            (time === t ? 'active' : '') +
            '"><span>' +
            clock.label(time) +
            ' · ' +
            clock.hour(time, true) +
            ' · ' +
            condition +
            '<small>' +
            (time < now() ? 'Passado · ' : '') +
            'Precipitação ' + fp(r.rain, 'rain') + ' · Vento ' + fp(r.wind, 'wind') +
            (forecastWN ? '' : ' · Visibilidade ' + fp(r.vis, 'vis') + ' · Rajadas ' + fp(r.gust, 'gust')) +
            '</small></span>' +
            icon('next') +
            '</button>'
          );
        })
        .join(''),
    'conditions'
  );
  const slots = times.slice();
  $('content')
    .querySelectorAll('.option')
    .forEach(
      (b, i) =>
        (b.onclick = () => {
          closeModal();
          jump(slots[i]);
          toTop();
        })
    );
};
function description(r, past) {
  if (!r?.origin) return task ? 'Consultando o tempo…' : 'Sem dados para esta hora.';
  if (!past) {
    const {source, warning} = RainGuide.assess(r);
    const tags = risks(r, warning);
    if (tags.length) {
      const list = tags.map(tag => tag[0].toLowerCase() + tag.slice(1));
      const last = list.pop();
      const conditions = (list.length ? list.join(', ') + ' e ' : '') + last + '.';
      if (source === 'code') {
        const amount = !finite(r.rain) ? 'O volume da hora está indisponível.' :
          r.rain > 0 && r.rain < .1 ? 'O total previsto para a hora é inferior a 0,1 mm.' :
          'O total previsto é de ' + fp(r.rain, 'rain') + ' em uma hora.';
        return 'O modelo indica ' + conditions + ' ' + amount;
      }
      return 'Pode haver ' + conditions +
        (RainGuide.hasSnow(r) && mode === 'rain' ? ' A precipitação inclui a neve em equivalente de água.' : '');
    }
  }
  if (!available(r, past)) return 'Sem dados de ' + meta[mode][0].toLowerCase() + ' para esta hora.';
  if (mode !== 'rain')
    return (past ? 'Estimativa para a área' : 'Previsão para a área') + ' · ' + meta[mode][0].toLowerCase();
  if (past) return 'Chuva estimada para esta área';
  const low = r.prob?.[0] ?? r.chance,
    high = r.prob?.[1] ?? r.chance;
  if (!finite(low)) return 'Chance de chuva indisponível para esta hora.';
  if (!finite(r.rain)) return 'A chance está disponível. Falta o volume para esta hora.';
  if (!wn && r.rain >= .2 && high < 25)
    return 'A chance é baixa, mas há previsão de ' + fp(r.rain, 'rain') + ' nesta hora.';
  return (
    (low >= 60 ? 'Chuva provável' : high < 25 ? 'Pouca chance de chuva' : 'Pode chover') +
    ' entre ' +
    clock.hour(t, true) +
    ' e ' +
    clock.hour(t + HOUR, true) +
    '.'
  );
}
function render() {
  const date = clock.date(t),
    today = clock.date(Date.now()),
    past = t < now(),
    r = rows.get(t) || {};
  const obs = observations.get(mode + t),
    saved = pins.some((p) => key(p) === key(place));
  const dayTimes = clock.hours(date);
  // Mesmo no fim da noite a abertura mostra as próximas horas.
  if (t < now() - 4 * HOUR || t >= now() + 20 * HOUR) rolling = false;
  times = rolling ? Array.from({ length: 24 }, (_, i) => now() + (i - 4) * HOUR) : dayTimes;
  $('heart').setAttribute('aria-pressed', saved);
  $('heart').setAttribute('aria-label', saved ? 'Remover dos favoritos' : 'Salvar este ponto');
  $('heart').innerHTML = icon('bookmark', saved);
  $('place').textContent = place.label;
  $('gps-label').hidden = !place.gps && !place.demo;
  $('gps-label').textContent = place.gps ? fixCaption(place) :
    place.demo ? 'Local de exemplo · Toque em GPS para usar sua localização.' : '';
  $('coords').textContent =
    coord(place) + (finite(r.elevation) ? ' · Altitude da área ≈ ' + round(r.elevation) + ' m' : '');
  $('caption').textContent = description(r, past);
  $('cache-status').hidden = !r.fromCache;
  if (r.fromCache) {
    const age = Math.max(0, floor((Date.now() - r.loaded) / 60000));
    $('cache-status').textContent = 'Previsão salva às ' + localTime(r.loaded) +
      (age > 0 ? ' · há ' + age + ' min' : ' · agora') +
      (task ? ' · Atualizando…' : age >= 30 ? ' · Pode estar desatualizada.' : '');
  }
  const missing = !available(r,past);
  $('warning').hidden =
    !problem && !r.issue && (!r.loaded || Date.now() - r.loaded < 30 * 60000) && (!missing || !!task);
  $('retry').hidden = !!task;
  $('error').textContent =
    (problem || r.issue ? (problem || r.issue) + (r.origin ? ' Mostrando a consulta anterior.' : '') : '') ||
    (missing ? 'Sem cobertura para este indicador nesta hora.' : 'Os dados têm mais de 30 minutos.');
  $('day').innerHTML =
    (date === today
      ? 'Hoje · ' + date.slice(8)
      : date === PointTime.add(today, -1)
        ? 'Ontem · ' + date.slice(8)
        : date === PointTime.add(today, 1)
          ? 'Amanhã · ' + date.slice(8)
          : clock.label(t)) + icon('down');
  $('time').textContent = clock.hour(t);
  $('now').setAttribute('aria-pressed', t === now());
  $('prev').disabled = t <= Date.UTC(1940, 0, 1);
  $('kicker').className = $('metrics').className = past ? 'old' : '';
  $('kicker').textContent =
    (past ? 'Histórico' : wn ? 'WeatherNext 3 · experimental' : 'Previsão') +
    ' · ' +
    slotTitle() +
    (t - now() > 7 * DAY ? ' · prazo longo' : '');
  const metric = (v, l) => '<div><b>' + v + '</b><span>' + l + '</span></div>';
  const rain = mode === 'rain',
    v = r[mode],
    band = r.ranges?.[mode];
  const bandValue = x => num(x, rain && x > 0 && x < .1 ? 2 : 1);
  const bandText = band ? bandValue(band[0]) + ' a ' + bandValue(band[1]) + ' ' + meta[mode][1] : '';
  const median = r.medians?.[mode],
    ensemble = wn ? 'WeatherNext' : 'GFS';
  const hasBand = !past && !rain && band && finite(median) && median >= band[0] && median <= band[1];
  const value = fp(v, mode);
  const signal = rain && RainGuide.assess(r).source;
  const zeroRisk = rain && v === 0 && !past && ((wn ? r.prob?.[1] : r.chance) ?? 0) > 0;
  const label =
    rain && finite(v)
      ? zeroRisk || (past && v === 0)
        ? 'Volume zero'
        : frozen(signal)
          ? 'Equivalente em água'
          : RainGuide.label(v)
      : meta[mode][0];
  const volumeLabel = wn ? 'Volume médio na hora' : 'Acumulado na hora';
  const qualitative = signal === 'code' || signal === 'ice';
  $('metrics').innerHTML =
    rain && !past
      ? metric(escapeHTML(chance(r)), chance(r) === '—' ? 'Chance indisponível' : chanceLabel(signal)) +
        metric(
          value,
          volumeLabel + (!finite(v) ? ' · sem dados' : v === 0 || qualitative ? '' : ' · ' + label.toLowerCase())
        )
      : metric(value, past ? 'Estimativa para a área · ' + label :
          hasBand ? (wn ? 'Média WeatherNext' : 'Previsão principal') : label) +
        (hasBand ? metric(fp(median, mode), 'Mediana ' + ensemble) : '');
  $('metrics').classList.toggle('comparison', !!hasBand);
  const detail = [];
  if (rain && past && v === 0)
    detail.push('O modelo estimou 0 mm na área. Isso não confirma que o local ficou seco.');
  if (past) {
    if (v !== 0 || !rain)
      detail.push(
        r.origin === 'Arquivo'
          ? 'Reconstrução do tempo na região com modelo e observações.'
          : 'O modelo estima o que aconteceu na área. Não é uma medição no marcador.'
      );
  } else if (rain) {
    if (!available(r, past)) {
      if (!task) detail.push('Faltam a chance e a quantidade de chuva para esta hora.');
    } else if (!finite(v)) detail.push('O volume da hora está indisponível.');
    else if (signal === 'code') {
      detail.push(v < 6 ? RainGuide.burst :
        'O modelo descreve as pancadas. Os milímetros indicam o total previsto na hora.');
      if (chance(r) === '—') detail.push('A chance de chuva está indisponível.');
    } else if (frozen(signal)) detail.push('Os milímetros indicam o total de precipitação em equivalente de água.');
    else if (chance(r) === '—') detail.push('O volume previsto não indica a chance de chover.');
    else if (zeroRisk)
      detail.push(
        wn ? 'A média arredondada é 0,0 mm. Alguns cenários ainda podem ter chuva.' :
          'Ainda pode chover. A chance e a quantidade de chuva são calculadas separadamente.'
      );
    else if (!wn && v >= .2 && finite(r.chance) && r.chance < 25)
      detail.push('As duas estimativas divergem. A porcentagem indica a chance de chover e o volume vem de outro cálculo.');
    else detail.push('A chance indica se pode chover. A barra mostra quanta água pode cair em uma hora.');
    if (!wn && r.chance === 0 && !frozen(signal)) detail.push('Mesmo com 0% informado pela fonte, ainda pode chover no local.');
    if (wn && available(r, past))
      detail.push(
        'A faixa de chance é aproximada. O volume é a média de todos os cenários, inclusive os secos.'
      );
    if (band && band[1] > 0)
      detail.push(
        'A faixa central ' +
          (wn ? 'do WeatherNext' : 'do GFS, um modelo de comparação,') +
          ' vai de ' +
          bandText +
          '.'
      );
  } else if (hasBand)
    detail.push(
      'Às ' + clock.hour(t) + ', os cenários centrais do ' + ensemble + ' vão de ' + bandText +
      '. A linha verde mostra o valor do meio (mediana).' +
      (wn ? ' A azul mostra a média.' : ' A azul mostra a previsão principal, calculada separadamente.')
    );
  if (!past && t - now() > 7 * DAY) detail.push('Quanto mais longe, mais a previsão pode mudar.');
  $('explain').textContent = detail.join(' ');
  $('observation').hidden = !past || !['rain', 'temp', 'wind', 'gust', 'humid', 'dew'].includes(mode);
  $('observation').innerHTML = obs
    ? '<b>Um instrumento registrou ' +
      fp(obs.value, mode) +
      '</b><p>' +
      escapeHTML(obs.network + ' · ' + obs.station) +
      ' · a ' +
      num(obs.distance) +
      ' km, ' +
      round(obs.elevation) +
      (obs.network === 'Cemaden' ? ' m de altitude estimada do terreno' : ' m de altitude') +
      '. É outro local e pode ter tido condições diferentes.</p>'
    : escapeHTML(obsStatus || 'Sem medição próxima para conferir esta hora.');
  $('source').textContent = wn ? 'WeatherNext 3' : 'Principal · Open-Meteo';
  $('alt').innerHTML = (wn ? 'Voltar à principal' : 'Ver WeatherNext 3') + icon('next');
  rainInfo();
  $('plot').setAttribute('aria-valuemax', times.length - 1);
  $('plot').setAttribute('aria-valuenow', times.indexOf(t));
  $('plot').setAttribute(
    'aria-valuetext',
    slotTitle() + ', ' + (rain && !past ? 'chance ' + chance(r) + ', ' : '') + value +
      (hasBand ? ', mediana ' + ensemble + ' ' + fp(median, mode) + ', faixa de ' + bandText : '')
  );
  drawChart($('chart'), { times, t, now: now(), rows, clock, field: mode, wn, place });
  for (const b of $('tabs').children)
    b.setAttribute(
      'aria-pressed',
      b.dataset.mode === 'more' ? !quickModes.includes(mode) : mode === b.dataset.mode
    );
  $('conditions').textContent = wn ? 'Chuva, vento e neve por hora' : 'Chuva, vento e outros riscos por hora';
  $('other').textContent = (past ? 'Estimativas' : 'Outros indicadores') + ' às ' + clock.hour(t);
  $('extras').innerHTML = modes()
    .filter((m) => m !== mode)
    .map(
      (m) =>
        '<button data-mode="' +
        m +
        '">' +
        icon('next') +
        '<span class="meta">' +
        meta[m][0] +
        '</span><b>' +
        fp(r[m], m) +
        '</b></button>'
    )
    .join('');
  const solar = Solar.day(place.lat, place.lon, dayTimes[floor(dayTimes.length / 2)]);
  $('sun').textContent = !solar
    ? ''
    : solar.polar
      ? solar.polar === 'day'
        ? 'Sol acima do horizonte o dia inteiro'
        : 'Sol abaixo do horizonte o dia inteiro'
      : 'Nascer do sol ' + localTime(solar.sunrise) + '  ·  Pôr do sol ' + localTime(solar.sunset);
  $('at').textContent =
    'Horário local · ' +
    zone.replaceAll('_', ' ') +
    (task ? ' · atualizando…' : r.loaded ? ' · consulta às ' + localTime(r.loaded) +
      (clock.date(r.loaded) === today ? '' : ' de ' + clock.label(r.loaded)) : '');
  $('bubble').textContent = (finite(v) ? value : task ? '…' : 'Sem dados') + ' · ' + clock.hour(t);
  updateLayer();
}
function localTime(ms) {
  return finite(ms)
    ? new Date(ms).toLocaleTimeString('pt-BR', { timeZone: zone, hour: '2-digit', minute: '2-digit' })
    : '—';
}

// Pesquisa livre, com índice local de municípios e instituições. Os favoritos ficam no aparelho.
const fold = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const distance = (a, b) => hav([a.lon, a.lat], [b.lon, b.lat]);
const catalog = brazilPlaces(fold, distance);
let searchController,
  searchTimer,
  searchSeq = 0,
  locSeq = 0;
function parseCoords(str) {
  // Vírgula decimal nos dois números (por exemplo −22,95; −43,19).
  // Manter a vírgula entre latitude e longitude dos links convencionais.
  const raw = str.replaceAll('−', '-').trim();
  const pair = /^([+-]?\d+(?:[.,]\d+)?)(?:\s*[;,]\s*|\s+)([+-]?\d+(?:[.,]\d+)?)$/.exec(raw);
  if (!pair) return null;
  const p = { lat: +pair[1].replace(',', '.'), lon: +pair[2].replace(',', '.'), label: neutral };
  return valid(p) ? p : null;
}
function cancelSearch() {
  clearTimeout(searchTimer);
  searchController?.abort();
  searchSeq++;
  locSeq++;
  gpsStatus('');
  $('results').hidden = true;
}
function results(list, message) {
  const box = $('results');
  box.replaceChildren();
  for (const p of list.slice(0, 8)) {
    const b = document.createElement('button');
    b.innerHTML =
      icon('pin') +
      '<span>' +
      escapeHTML(p.label) +
      '<small>' +
      (p.badge ? '<b>' + escapeHTML(p.badge) + '</b> · ' : '') +
      escapeHTML(p.detail || coord(p)) +
      '</small></span>';
    b.onclick = () => choose({ ...p, zoom: 11 });
    box.appendChild(b);
  }
  if (message) {
    const p = document.createElement('p');
    p.textContent = message;
    box.appendChild(p);
  }
  box.hidden = false;
}
function search() {
  cancelSearch();
  const q = $('search').value.trim(),
    seq = searchSeq;
  const pair = parseCoords(q);
  if (pair) {
    results([pair]);
    return;
  }
  if (/^[\d\s.,;−+-]+$/.test(q) && /[,;]/.test(q)) {
    results([], 'Confira a latitude (−90 a 90) e a longitude (−180 a 180), como em −22,95 −43,19.');
    return;
  }
  const ref = PointSearch.reference(q, gpsReference(), place);
  const first = PointSearch.rank(q, pins, ref);
  if (q.length < 3) {
    results(first, 'Digite um lugar ou cole latitude e longitude, por exemplo −22.9845, −43.2044.');
    return;
  }
  results(first, 'Buscando lugares…');
  searchTimer = setTimeout(async () => {
    searchController = new AbortController();
    const ctrl = searchController,
      deadline = setTimeout(() => ctrl.abort(), 8500);
    try {
      const params = new URLSearchParams({ q, limit:'12', lang:'default' });
      if (ref) {
        params.set('lat', ref.lat.toFixed(2));
        params.set('lon', ref.lon.toFixed(2));
        params.set('zoom', '7');
        params.set('location_bias_scale', '0.5');
      }
      const response = await fetch('https://photon.komoot.io/api/?' + params, {
        cache: 'no-store',
        signal: ctrl.signal
      });
      if (!response.ok) throw Error();
      const doc = await response.json();
      if (seq !== searchSeq) return;
      const remote = (doc.features || []).map(PointSearch.fromPhoton).filter(Boolean);
      const items = PointSearch.rank(q, pins, ref, remote);
      results(items, items.length ? '' : 'Sem resultados. Tente tocar no mapa.');
    } catch {
      if (seq === searchSeq)
        results(first, 'Busca online indisponível. Você pode escolher um ponto no mapa.');
    } finally {
      clearTimeout(deadline);
    }
  }, 420);
}
$('search').onfocus = $('search').oninput = search;
$('search').onkeydown = (e) => {
  if (e.key === 'Enter') $('results').querySelector('button')?.click();
  if (e.key === 'Escape') cancelSearch();
};
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#searchbar') && !$('results').hidden) cancelSearch();
});
// Uma leitura por abertura ou toque. A posição de referência para buscas só
// existe em memória, mesmo se a pessoa escolher outro ponto em seguida.
let autoGPS = true, lastGPS, reverseGPS, gpsRequest = 0;
try { autoGPS = localStorage.getItem('tnp-gps-auto') !== 'off'; } catch {}
function gpsReference() {
  if (lastGPS && Date.now() - lastGPS.fixTime > 10 * 60000) lastGPS = null;
  if (!lastGPS || lastGPS.accuracy > 20000) return null;
  return { lat: lastGPS.lat, lon: lastGPS.lon };
}
function gpsStatus(text, busy = false) {
  $('gps-status').textContent = text;
  $('gps-status').hidden = !text;
  $('gps').setAttribute('aria-busy', busy);
}
function fixCaption(p) {
  const radius = p.accuracy < 1000 ? Math.ceil(p.accuracy) + ' m' : num(p.accuracy / 1000) + ' km';
  return (p.area ? 'Perto de ' + p.area + ' · ' : '') +
    'GPS às ' + localTime(p.fixTime) + (p.accuracy ? ' · Precisão de cerca de ' + radius : '');
}
async function identifyArea(p) {
  // Dado aproximado, só para orientar. Nunca usar um endereço ou nome de
  // estabelecimento, nem substituir o ponto pela coordenada do geocodificador.
  if (p.accuracy > 5000) return;
  const controller = reverseGPS = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const params = new URLSearchParams({lat:p.lat.toFixed(2), lon:p.lon.toFixed(2), limit:1, lang:'default'});
    const response = await fetch('https://photon.komoot.io/reverse?' + params, {
      cache:'no-store', signal:controller.signal, referrerPolicy:'no-referrer', credentials:'omit'
    });
    if (!response.ok) return;
    const feature = (await response.json()).features?.[0];
    if (!feature || p !== place || controller.signal.aborted) return;
    const [lon,lat] = feature.geometry?.coordinates || [];
    if (!valid({lat,lon}) || distance(p,{lat,lon}) > 2500) return;
    const {district,city} = feature.properties || {};
    const names = [p.accuracy <= 500 && district, city].filter(name =>
      typeof name === 'string' && name.trim() && name.length <= 80);
    p.area = [...new Set(names)].join(', ');
    $('gps-label').textContent = fixCaption(p);
  } catch {} finally { clearTimeout(timer); }
}
function locate() {
  cancelSearch();
  const id = locSeq, requestId = ++gpsRequest;
  if (!navigator.geolocation) return gpsStatus('GPS indisponível neste navegador. Escolha um ponto no mapa.');
  gpsStatus('Buscando sua localização…', true);
  function failed(error) {
    if (requestId !== gpsRequest) return;
    if (error?.code === 1) lastGPS = null;
    if (id !== locSeq) return;
    gpsStatus(error?.code === 1
      ? 'Localização bloqueada. Confira a permissão do site e do navegador ou toque no mapa.'
      : 'Não foi possível localizar você agora. Toque em GPS para tentar de novo ou escolha outro ponto.');
  }
  function located({coords, timestamp}) {
    if (requestId !== gpsRequest) return;
    const fix = { lat:coords?.latitude, lon:coords?.longitude, accuracy:coords?.accuracy, fixTime:timestamp };
    const age = Date.now() - fix.fixTime;
    if (!valid(fix) || !finite(fix.accuracy) || fix.accuracy < 0 ||
        !finite(fix.fixTime) || age > 90000 || age < -5000) return failed();
    lastGPS = fix;
    if (id !== locSeq) return; // Uma escolha manual posterior sempre prevalece.
    choose({ ...fix, label:'Minha localização', gps:true, zoom:fix.accuracy <= 500 ? 12 : 9 });
    identifyArea(place);
  }
  try {
    navigator.geolocation.getCurrentPosition(located, failed,
      { maximumAge:60000, timeout:14000, enableHighAccuracy:true });
  } catch { failed(); }
}
async function locateOnOpen() {
  const id = locSeq;
  if (!navigator.permissions?.query || !navigator.geolocation) return;
  try {
    const permission = await navigator.permissions.query({ name:'geolocation' });
    permission.onchange = () => {
      if (permission.state !== 'granted') {
        lastGPS = null;
        gpsRequest++;
        reverseGPS?.abort();
        gpsStatus('Permissão de localização desativada. Você ainda pode escolher um ponto no mapa.');
      }
    };
    // Nunca abrir a caixa de permissão sem um toque no GPS.
    const begin = () => {
      if (autoGPS && !selected && permission.state === 'granted' && id === locSeq && !document.hidden)
        locate();
    };
    if (document.hidden) document.addEventListener('visibilitychange', begin, {once:true});
    else begin();
  } catch {}
}
function gpsOptions() {
  options('Minha localização', [
    ['now','Usar GPS agora','Ver a previsão na minha posição atual'],
    ['auto','Localizar ao abrir','Se a permissão já estiver liberada e o link não indicar um lugar'],
    ['manual','Só ao tocar em GPS','Manter o lugar anterior ao abrir']
  ], autoGPS ? 'auto' : 'manual', (choice) => {
    if (choice === 'now') { toTop(); locate(); return; }
    autoGPS = choice === 'auto';
    try {
      localStorage.setItem('tnp-gps-auto', autoGPS ? 'on' : 'off');
      notify(autoGPS ? 'GPS ao abrir se autorizado.' : 'GPS somente ao tocar.');
    } catch { notify('Preferência válida apenas nesta sessão.'); }
  }, '<p>A posição é consultada uma vez. O mapa não acompanha seus movimentos. O GPS só vira favorito se você salvar o ponto.</p>');
}
$('gps').onclick = locate;
// Não puxar o mapa de volta se o usuário já começou a navegar enquanto
// a localização estava sendo obtida. Uma leitura válida ainda ajuda a busca.
function keepView() {
  locSeq++;
  gpsStatus('');
}
for (const type of ['pointerdown', 'wheel', 'keydown'])
  $('base').addEventListener(type, keepView, {passive:true});
window.addEventListener('storage', (event) => {
  if (PointRecent.invalidated(place, event)) place.noCache = true;
  if (event.key === 'tnp-pins' || event.key === null) {
    pins = readPins() || [];
    sessionPins = false;
    render();
  }
});
$('heart').onclick = () => {
  // Outra aba pode ter gravado favoritos antes da entrega de "storage".
  if (!sessionPins) pins = readPins() || pins;
  const index = pins.findIndex((p) => key(p) === key(place)),
    list = pins.slice();
  if (index >= 0) list.splice(index, 1);
  else list.unshift({ lat:place.lat, lon:place.lon, label:place.gps ? neutral : place.label, detail:place.detail });
  try {
    pins = list.slice(0, 60);
    localStorage.setItem('tnp-pins', JSON.stringify(pins));
    sessionPins = false;
    notify(index >= 0 ? 'Ponto removido' : 'Ponto salvo neste aparelho.');
  } catch {
    sessionPins = true;
    notify('Favoritos disponíveis só nesta sessão.');
  }
  render();
};
function recentMenu() {
  const list = PointRecent.entries(), on = PointRecent.enabled();
  modal(
    'Lugares recentes',
    '<p>Até 60 lugares consultados com sucesso nos últimos dois anos, só neste navegador. O GPS automático e o texto digitado ficam de fora.</p>' +
    '<p class="meta">Podemos guardar a previsão principal de até seis lugares por seis horas. Limpar ou desativar também apaga essas cópias. Os favoritos permanecem.</p>' +
    '<div class="row"><button class="link" id="recent-toggle">' +
      (on ? 'Desativar histórico' : 'Ativar histórico') + '</button>' +
      (on ? '<button class="link" id="recent-clear">Limpar tudo</button>' : '') + '</div>' +
    '<p id="recent-status" class="meta" role="status"></p>' +
    (list.length ? list.map(({p,at},i) =>
      '<div class="row recent-item">' +
        '<button class="option" data-recent="' + i + '"><span>' + escapeHTML(p.label) +
          '<small>' + escapeHTML(p.detail || coord(p)) + ' · ' + new Date(at).toLocaleDateString('pt-BR') +
          '</small></span></button>' +
        '<button data-remove="' + i + '" aria-label="Remover ' + escapeHTML(p.label) + '">' + icon('x') +
        '</button></div>'
    ).join('') : '<p>' + (on ? 'Nenhum lugar recente.' : 'Histórico desativado.') + '</p>')
  );
  const finish = ok => {
    if (ok) recentMenu();
    else $('recent-status').textContent = 'O navegador não permitiu alterar o histórico.';
  };
  $('recent-toggle').onclick = () => {
    if (on) place.noCache = true;
    finish(PointRecent.setEnabled(!on));
  };
  if (on) $('recent-clear').onclick = () => {
    place.noCache = true;
    finish(PointRecent.clear());
  };
  for (const b of $('content').querySelectorAll('[data-recent]')) b.onclick = () => {
    closeModal();
    choose({...list[+b.dataset.recent].p, zoom:11});
    toTop();
  };
  for (const b of $('content').querySelectorAll('[data-remove]')) b.onclick = () => {
    const p = list[+b.dataset.remove].p;
    if (key(place) === key(p)) place.noCache = true;
    finish(PointRecent.remove(p));
  };
}
function favorites() {
  cancelSearch();
  // Um favorito inserido em outra aba pode mudar a ordem enquanto o menu está aberto.
  const list = pins.slice();
  options(
    'Pontos salvos',
    list.map((p, i) => [i, p.label, coord(p)]),
    -1,
    (i) => choose({ ...list[i], zoom: 11 }),
    list.length
      ? ''
      : '<p>Use o marcador ao lado do nome para salvar um ponto. Tocar no mapa não salva lugares.</p>'
  );
}
$('saved').onclick = favorites;
function recenter(zoom) {
  if (map) map.jumpTo({ center: [place.lon, place.lat], ...(finite(zoom) ? { zoom } : {}) });
}
$('center').onclick = $('loc').onclick = () => recenter();
$('loc').onkeydown = (e) => {
  if (['Enter', ' '].includes(e.key)) {
    e.preventDefault();
    recenter();
  }
};
function pauseRadar() {
  clearInterval(radarTimer);
  radarTimer = null;
  $('movie').innerHTML = icon('play', true);
  $('movie').setAttribute('aria-label', 'Animar radar');
}
function layerKey() {
  const name = layer === 'off' ? 'Camadas' : layer === 'radar' ? 'Radar' : meta[layer][0];
  const short = { pressure: 'Pressão', dir: 'Direção', dew: 'Orvalho' }[layer] || name;
  const locked = layer === 'temp' && fixedRange;
  const scale = PointLayers.scale(layer, locked || layers?.temperatureRange(layer));
  const temp = meta[layer]?.[1] === '°C';
  const type = locked ? 'Fixa' : 'Regional';
  const subtitle = temp ? type + ' · °C' : meta[layer]?.[1];
  const title = subtitle ? '<span>' + short + '<small>' + subtitle + '</small></span>' : short;
  $('key').innerHTML = icon('layers') + title +
    (scale ? '<span class="ramp"><i style="background:' + scale.gradient + '"></i>' +
      '<span class="scale" style="--tick:' + scale.position + '%">' + scale.labels.map(v => '<span>' + v + '</span>').join('') + '</span></span>' : '');
  $('key').setAttribute('aria-label', 'Camadas do mapa' + (layer === 'off' ? '' : ', ' + name) +
    (layer === 'dir' ? ', de onde sopra, norte, leste, sul, oeste' : scale ? ', escala ' + (temp ? type + ' em graus Celsius ' : '') + 'de ' + scale.labels[0] + ' até ' + scale.labels.at(-1) + (temp ? '' : ' ' + subtitle) : ''));
}
function updateLayer() {
  if (layer === 'off') $('layerbox').hidden = true;
  $('radar').hidden = layer !== 'radar' || !frames.length;
  if (layers)
    layers.set({ mode: layer, t: layer === 'radar' ? radarTime : t, lat: place.lat, lon: place.lon, zone, fixedRange, wn });
  layerKey();
}
function layerNotice({ text, frames: list, status }) {
  layerKey();
  $('layertext').textContent = text;
  $('layerbox').hidden = !text || status === 'field' || status === 'loading';
  $('key').dataset.state = status;
  $('key').setAttribute('aria-busy', status === 'loading');
  frames = list || [];
  $('radar').hidden = layer !== 'radar' || !frames.length;
  $('frame').max = max(0, frames.length - 1);
  $('frame').value = frames.includes(radarTime) ? frames.indexOf(radarTime) : frames.length - 1;
  if (!frames.length) pauseRadar();
}
function setLayer(next) {
  stop();
  if (next === 'scale') {
    fixedRange = fixedRange ? null : layers?.temperatureRange()?.slice();
    render();
    notify(fixedRange ? 'Escala fixada nesta sessão. Você pode comparar outras regiões.' : 'Escala regional automática.');
    return;
  }
  pauseRadar();
  radarTime = null;
  layer = next;
  if (next !== 'radar') showSurface = next !== 'off';
  if (gridModes.includes(next)) mode = next;
  if (next === 'radar') recenter();
  if (gridModes.includes(next) || next === 'radar') layers?.retry();
  showIndicator();
}
$('key').onclick = () => {
  if (!layers) {
    notify('Mapa indisponível. Consulte o gráfico.');
    return;
  }
  const choices = [
    ['off', 'Só o mapa'],
    [
      'radar',
      'Radar recente',
      'Últimas imagens disponíveis onde houver cobertura. O horário do radar é independente da previsão.'
    ]
  ];
  for (const k of modes()) choices.push([k, meta[k][0], layerHints[k]]);
  const range = fixedRange || layers.temperatureRange();
  const gap = layers.spacing();
  const info = gap ? '<p class="meta">Neste mapa, as consultas estão separadas por cerca de ' +
    num(gap[0]) + ' km de leste a oeste e ' + num(gap[1]) +
    ' km de norte a sul. O modelo pode ter menos detalhe. Ampliar o mapa não aumenta a precisão.</p>' : '';
  if (range && layer === 'temp')
    choices.unshift(['scale', fixedRange ? 'Voltar à escala regional' : 'Fixar esta escala',
      fixedRange ? 'Ajustar as cores ao mudar de região.' :
        'Manter ' + range.join(' a ') + ' °C para comparar lugares distantes.']);
  options(
    'Camadas do mapa',
    choices,
    layer,
    setLayer,
    (meta[layer]?.[1] === '°C' ? '<p>A escala considera vários dias em uma região de cerca de 100 km. Ampliar o mapa ou mudar a hora mantém as cores comparáveis. Nos extremos, confira o valor no marcador.</p>' : '') +
    (wn && t >= now() ? '<p>WeatherNext 3 experimental · Média via Open-Meteo. A grade original tem cerca de 5 km para temperatura, sensação, ponto de orvalho e umidade, e 10 km para os demais indicadores. O passado usa a estimativa principal.</p>' : '') +
    '<p>As cores estimam o tempo entre pontos próximos. Você pode consultar as últimas 24 horas e os dias de previsão até ' +
    clock.label(lastSlot()) + '. As últimas horas podem ter menos dados.</p>' + info
  );
};
$('movie').onclick = () => {
  if (radarTimer) {
    pauseRadar();
    return;
  }
  stop();
  $('movie').innerHTML = icon('pause', true);
  $('movie').setAttribute('aria-label', 'Pausar radar');
  radarTimer = setInterval(() => {
    if (!frames.length) return pauseRadar();
    radarTime = frames[(frames.indexOf(radarTime) + 1) % frames.length];
    updateLayer();
  }, 850);
};
$('endradar').onclick = () => setLayer(showSurface ? mode : 'off');
$('frame').oninput = () => {
  pauseRadar();
  radarTime = frames[+$('frame').value];
  updateLayer();
};
function startMap() {
  const fail = () => {
    $('maperror').hidden = false;
    $('maperror').textContent = 'O mapa não carregou. Use a busca, coordenadas ou sua localização.';
  };
  try {
    map = new maplibregl.Map({
      container: 'base',
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [place.lon, place.lat],
      zoom: 11,
      attributionControl: false,
      touchZoomRotate: true,
      dragRotate: true,
      pitchWithRotate: false,
      touchPitch: false,
      cooperativeGestures: false,
      locale: {
        'NavigationControl.ZoomIn': 'Ampliar',
        'NavigationControl.ZoomOut': 'Reduzir',
        'NavigationControl.ResetBearing': 'Voltar ao norte'
      }
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.touchZoomRotate.enableRotation();
    $('pin').hidden = false;
    marker = new maplibregl.Marker({ element: $('pin') }).setLngLat([place.lon, place.lat]).addTo(map);
    layers = PointLayers.create(map, layerNotice);
    let multi = 0;
    map.on('touchstart', (e) => {
      if (e.originalEvent.touches.length > 1) multi = Date.now();
    });
    map.on('touchend', (e) => {
      if (e.originalEvent.touches.length) multi = Date.now();
    });
    map.on('click', (e) => {
      if (Date.now() - multi < 420) return;
      const q = e.lngLat.wrap();
      choose({ lat: q.lat, lon: q.lng, label: neutral });
    });
    map.on('error', (e) => {
      if (!map.getStyle()?.layers?.length) fail();
    });
    map.once('load', () => {
      $('maperror').hidden = true;
      const attribution = $('base').querySelector('.maplibregl-ctrl-attrib');
      if (attribution && innerWidth <= 870) {
        attribution.removeAttribute('open');
        attribution.classList.remove('maplibregl-compact-show');
      }
    });
    updateLayer();
  } catch {
    fail();
  }
}

$('tabs').innerHTML = [...quickModes, 'more']
  .map(
    (k) =>
      '<button data-mode="' +
      k +
      '">' +
      (k === 'more' ? 'Mais ' + icon('down') : icon(k) + meta[k][0]) +
      '</button>'
  )
  .join('');
$('tabs').onclick = (e) => {
  const k = e.target.closest('button')?.dataset.mode;
  if (k === 'more')
    options(
      'Indicadores',
      modes().map((m) => [m, meta[m][0], fp(rows.get(t)?.[m], m)]),
      mode,
      setMode
    );
  else if (k) setMode(k);
};
$('extras').onclick = (e) => {
  const k = e.target.closest('button')?.dataset.mode;
  if (k) {
    setMode(k);
    toTop();
  }
};
$('alt').onclick = switchSource;
$('play').onclick = () => {
  if (timer) {
    stop();
    return;
  }
  if (layer === 'radar') setLayer(showSurface ? mode : 'off');
  const end = t + DAY;
  timer = setInterval(() => {
    const next = t + HOUR;
    if (next > lastSlot() || !rows.has(next)) {
      stop();
      notify('Fim do período carregado. Escolha outro dia.');
      return;
    }
    if (next === now() || next >= end) stop();
    jump(next, true);
  }, 1050);
  $('play').innerHTML = icon('pause', true);
  $('play').setAttribute('aria-label', 'Pausar');
};
$('prev').onclick = () => jump(t - HOUR);
$('next').onclick = () => jump(t + HOUR);
$('now').onclick = () => {
  rolling = true;
  jump(now());
  if (!task && (problem || Date.now() - (rows.get(t)?.loaded || 0) > 30 * 60000)) refreshWindow(true);
};
$('retry').onclick = $('refresh').onclick = () => {
  stop();
  layers?.retry({force:true});
  refreshWindow(true);
};
const plot = $('plot');
function scrub(e) {
  const r = plot.getBoundingClientRect(),
    i = clamp(floor(((e.clientX - r.left) * times.length) / r.width), 0, times.length - 1);
  if (times[i] !== t) jump(times[i]);
}
// No celular, o mesmo gesto pode selecionar uma hora ou rolar a página.
// Não alterar a previsão até distinguir um toque de um arraste vertical.
let plotGesture;
plot.onpointerdown = (e) => {
  if (!e.isPrimary) { plotGesture = null; return; }
  if (e.button !== 0) return;
  plot.setPointerCapture(e.pointerId);
  plotGesture = { id:e.pointerId, x:e.clientX, y:e.clientY, drag:e.pointerType !== 'touch' };
  if (plotGesture.drag) scrub(e);
};
plot.onpointermove = (e) => {
  if (plotGesture?.id !== e.pointerId) return;
  if (!plotGesture.drag) {
    const dx = Math.abs(e.clientX - plotGesture.x), dy = Math.abs(e.clientY - plotGesture.y);
    if (Math.max(dx,dy) < 8) return;
    if (dy >= dx) { plotGesture = null; return; }
    plotGesture.drag = true;
  }
  scrub(e);
};
plot.onpointerup = (e) => {
  if (plotGesture?.id !== e.pointerId) return;
  const {drag, y} = plotGesture;
  plotGesture = null;
  if (drag || Math.abs(e.clientY - y) < 8) scrub(e);
};
plot.onpointercancel = plot.onlostpointercapture = (e) => {
  if (plotGesture?.id === e.pointerId) plotGesture = null;
};
plot.onkeydown = (e) => {
  const next = {
    ArrowLeft: t - HOUR,
    ArrowRight: t + HOUR,
    Home: times[0],
    End: times.at(-1),
    ArrowUp: t + HOUR,
    ArrowDown: t - HOUR
  }[e.key];
  if (finite(next)) {
    e.preventDefault();
    jump(next);
  }
};
function openDay(date) {
  rolling = false;
  const options = clock.hours(date).filter(ts => ts >= Date.UTC(1940,0,1) && ts <= lastSlot());
  if (!options.length) {
    if (date > clock.date(lastSlot())) climate(date.slice(0, 7));
    else notify('Data indisponível neste fuso.');
    return;
  }
  const hour = clock.hour(t);
  const same = options.includes(t) ? t : options.find(x => clock.hour(x) === hour);
  // No último dia local, o fim UTC pode cortar a hora habitual da consulta.
  const distance = ts => Math.abs(parseInt(clock.hour(ts)) - parseInt(hour));
  const selected = same ?? options.reduce((a,b) => distance(b) < distance(a) ? b : a);
  jump(selected);
  if (selected !== same) notify('Mostrando a hora disponível mais próxima nesta data.');
}
function climate(initial) {
  modal('Histórico e clima', '');
  PointClimate.open($('content'), {
    ...place,
    zone,
    signal: dialogController.signal,
    initial,
    onDay: (date) => {
      closeModal();
      openDay(date);
      toTop();
    }
  });
}
$('archive').onclick = () => climate();
$('day').onclick = () => {
  const today = clock.date(Date.now()), last = clock.date(lastSlot()), days = [];
  for (let d = PointTime.add(today, -2); d <= last; d = PointTime.add(d, 1))
    if (clock.hours(d).length) days.push(d);
  const short = (d) =>
    new Date(d + 'T12:00Z')
      .toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'short' })
      .replace('.', '');
  modal(
    'Escolha a data',
    '<div class="row"><input aria-label="Data" type="date" min="1940-01-01" id="date" value="' +
      clock.date(t) +
      '"><button class="link" id="go">Abrir data</button></div><div id="days">' +
      days
        .map(
          (date, i) =>
            '<button class="' +
            (date === clock.date(t) ? 'active' : '') +
            '"><small>' +
            (['', 'Ontem', 'Hoje', 'Amanhã'][i] || short(date)) +
            '</small>' +
            date.slice(8) +
            '/' +
            date.slice(5, 7) +
            '</button>'
        )
        .join('') +
      '</div><p class="meta">Escolha uma data passada para consultar o arquivo. Além do horizonte da previsão, veja como costuma ser o mês.</p><button id="long" class="primary">Ver meses e anos</button>'
  );
  $('go').onclick = () => {
    if (!$('date').value || !$('date').reportValidity()) return;
    const day = $('date').value;
    closeModal();
    openDay(day);
  };
  $('days')
    .querySelectorAll('button')
    .forEach(
      (b, i) =>
        (b.onclick = () => {
          closeModal();
          openDay(days[i]);
        })
    );
  $('long').onclick = () => climate();
};
function tableDetails(time, r) {
  if (time > lastSlot()) return 'Fora do período da previsão';
  if (!r?.origin) return 'Sem dados';
  const past = time < now();
  if (past || mode !== 'rain') return !available(r,past) ? 'Sem dados' :
    past ? 'Estimativa passada' : 'Previsão';
  const assessment = RainGuide.assess(r);
  const notice = rainNotice(assessment);
  const parts = [];
  if (!available(r,past)) parts.push(notice || RainGuide.hasSnow(r) ? 'Chance e volume indisponíveis' : 'Sem dados');
  else {
    const probability = chance(r);
    parts.push(probability === '—' ? 'Chance indisponível' : chanceLabel(assessment.source) + ' ' + escapeHTML(probability));
    if (!finite(r.rain)) parts.push('Volume indisponível');
  }
  if (notice) parts.push(notice);
  if (RainGuide.hasSnow(r)) parts.push('Neve');
  return parts.join(' · ');
}
$('table').onclick = async () => {
  const rain = mode === 'rain';
  const title = () => meta[mode][0] + ' · ' + clock.label(t);
  // Se a pessoa abriu a tabela enquanto a data carregava, a primeira
  // renderização com lacunas não deve ficar congelada na tela.
  if (task && task.start <= t && task.end > t) {
    modal(title(), '<p>Buscando os horários do dia…</p>', 'table');
    const owner = dialogController;
    await task.promise;
    if (owner.signal.aborted) return;
  }
  const slots = times.slice();
  const selected = t;
  const issue = problem || slots.map(ts => rows.get(ts)?.issue).find(Boolean);
  const source = slots.every(ts => ts < now()) ? 'Estimativa passada' : wn ? 'WeatherNext 3' : 'Previsão principal';
  modal(
    title(),
    (issue ? '<p class="week-warning">' + escapeHTML(issue) + ' Feche a tabela e toque em Atualizar.</p>' : '') +
    '<p class="meta">' + source + ' · Hora local. Toque em uma hora para ver no mapa.</p>' +
      (rain && slots.some(ts => ts >= now()) ? '<p class="meta">Mesmo com 0,0 mm pode chover. ' +
        (wn ? 'A faixa estima a chance de pelo menos 0,2 mm em uma hora.' :
          'A chance considera mais de 0,1 mm em uma hora.') + '</p>' : '') +
      slots
        .map((time) => {
          const r = rows.get(time);
          return (
            '<button class="option ' +
            (time === selected ? 'active' : '') +
            '"' + (time > lastSlot() ? ' disabled' : '') + '><span>' +
            (clock.date(time) !== clock.date(selected) ? clock.label(time) + ' · ' : '') +
            slotTitle(time) +
            '<small>' +
            tableDetails(time, r) +
            '</small></span><span>' +
            fp(r?.[mode], mode) +
            '</span></button>'
          );
        })
        .join(''),
    'table'
  );
  $('content')
    .querySelectorAll('button')
    .forEach(
      (b, i) =>
        (b.onclick = () => {
          const time = slots[i];
          if (time > lastSlot()) return;
          closeModal();
          jump(time);
          toTop();
        })
    );
};
$('week').onclick = () => openWeek();
function weekStart() {
  // O intervalo em curso pode ter começado ontem em fusos como UTC+5:45.
  const selected = clock.date(follow ? Date.now() : t);
  const lastStart = PointTime.add(clock.date(lastSlot()), -6);
  return selected < lastStart ? selected : lastStart;
}
async function openWeek(force = false, choice) {
  const start = weekStart(),
    days = Array.from({ length: 7 }, (_, i) => clock.hours(PointTime.add(start, i)));
  const flat = days.flat();
  if (!flat.length) return;
  modal(meta[mode][0] + ' em sete dias', '<p>Buscando os horários da semana…</p>', 'week');
  const controller = dialogController;
  // Ao virar o dia, a janela de Agora ainda inclui horas da véspera.
  const first = rolling ? min(flat[0], now() - 4*HOUR) : flat[0];
  await request(max(first, Date.UTC(1940,0,1)), min(flat.at(-1) + HOUR, maxTime()), force, controller.signal, start);
  if (controller.signal.aborted) return;
  if (start !== weekStart()) return openWeek(false, choice);
  const issue = problem || flat.map(ts => rows.get(ts)?.issue).find(Boolean);
  const warning = issue ? '<div class="week-warning" role="status">' + escapeHTML(issue) +
    ' Alguns horários podem estar desatualizados ou sem dados.<button class="link" id="retry-week">Tentar de novo</button></div>' : '';
  function connect() {
    if ($('retry-week')) $('retry-week').onclick = () => openWeek(true, weekTab());
    $('content').querySelectorAll('.heat').forEach(b => {
      b.onclick = e => {
        const time = Number(e.target.dataset.time);
        closeModal();
        rolling = false;
        if (finite(time) && time <= lastSlot() && time >= Date.UTC(1940,0,1)) jump(time);
        else openDay(clock.date(Number(b.dataset.day)));
        toTop();
      };
    });
  }
  if (mode === 'rain') {
    const draw = choice => {
      $('content').innerHTML = warning + PointWeek.rain(days, rows, clock, now(), wn, t, choice);
      for (const k of ['chance','volume']) {
        const button = $('week-' + k);
        if (button) button.onclick = () => draw(k);
      }
      if (choice) $('week-' + choice)?.focus({preventScroll:true});
      connect();
    };
    draw(choice);
    return;
  }
  const values = flat.map((x) => rows.get(x)?.[mode]).filter(finite);
  if (!values.length) {
    $('content').innerHTML = warning + '<p>Sem dados para esses dias.</p>';
    connect();
    return;
  }
  const low = min(...values),
    high = max(...values);
  const regular = days.every(day => day.length === 24);
  const axis = regular
    ? '<div class="hours">Dia<span class="strip">' +
      [0,6,12,18,23].map(i => '<span>' + clock.hour(days[0][i]) + '</span>').join('') + '</span></div>'
    : '<p class="meta">O relógio local muda nesta semana. Cada faixa segue as horas do próprio dia.</p>';
  $('content').innerHTML = warning +
    '<p>Escolha um dia e uma hora. As cores mais escuras indicam valores maiores de ' +
    meta[mode][0].toLowerCase() +
    '.</p>' +
    axis +
    days
      .map((day) =>
        !day.length
          ? ''
          : '<button class="heat" data-day="' +
            day[0] +
            '"><span>' +
            clock.label(day[0]) +
            '</span><span class="strip">' +
            day
              .map((ts) => {
                const v = rows.get(ts)?.[mode],
                  light = finite(v) ? 97 - (62 * (v - low)) / (high - low || 1) : 0;
                const color = !finite(v)
                  ? 'repeating-linear-gradient(45deg,#cbd4e1 0 2px,white 2px 5px)'
                  : 'hsl(215 ' + (ts < now() ? '12' : '80') + '% ' + light + '%)';
                return (
                  '<i data-time="' +
                  ts +
                  '" title="' +
                  slotTitle(ts) +
                  ' · ' +
                  fp(v, mode) +
                  '" style="background:' +
                  color +
                  '"></i>'
                );
              })
              .join('') +
            '</span></button>'
      )
      .join('') +
    '<p class="meta">De ' +
    fp(low, mode) +
    ' a ' +
    fp(high, mode) +
    '. Cinza indica o passado estimado, azul a previsão e listras as lacunas. Abra o dia para conferir a incerteza.</p>';
  connect();
}
$('how').onclick = () =>
  modal(
    'Como ler o gráfico?',
    (mode === 'rain'
      ? '<p><b>Vai chover?</b> Veja a chance em porcentagem no gráfico de cima. 70% indica que é provável chover. Essa porcentagem não mede a força nem a duração da chuva.</p>' +
        '<p><b>Quanto pode cair?</b> Veja a altura das barras embaixo. ' +
        RainGuide.explanation +
        '</p>' + (wn ? '' : '<p><b>Chuva forte com poucos milímetros?</b> ' + RainGuide.burst +
          ' O aviso pode vir da descrição do tempo pelo modelo, mesmo com menos de 6 mm previstos.</p>') +
        '<p>É possível ter 80% de chance com apenas 1 mm de água. Uma chuva provável pode ser fraca.</p>' +
        '<p>' +
        (wn
          ? 'No WeatherNext 3 a faixa de chance se refere a pelo menos 0,2 mm na hora. A média inclui cenários secos.'
          : 'A chance do Open-Meteo se refere a mais de 0,1 mm na hora. O volume é uma previsão separada. Pode incluir neve em equivalente de água.') +
        '</p>'
      : '') +
      '<p>Arraste no gráfico para mudar a hora. A faixa amarela acompanha sua seleção. O fundo cinza marca a noite. As lacunas ficam sem traçado.</p>' +
      '<p>Depois de cada hora, a previsão dá lugar a uma estimativa passada para a área. Uma medição próxima vem de um instrumento em outro local.</p>' +
      '<p>Para temperatura e vento, o gráfico de cima mostra a previsão. Quando há cenários disponíveis, a linha verde de baixo mostra o valor do meio (mediana) e a faixa reúne os 80% centrais do mesmo conjunto. Os dois gráficos usam as mesmas horas e a mesma escala. O tempo real pode ficar fora dessa faixa.</p>'
  );
function sources() {
  modal(
    'Fontes e precisão',
    '<p><b>Local escolhido</b> · ' +
      escapeHTML(place.label) +
      ' · ' +
      coord(place) +
      '. Os dados cobrem uma área. A altitude é aproximada. Ruas, encostas e vales próximos podem ter tempo diferente.</p>' +
      '<p>A previsão principal usa a seleção automática do <a href="https://open-meteo.com/en/docs" target="_blank" rel="noopener">Open-Meteo</a>. As cores do mapa são estimativas entre pontos próximos. A previsão no marcador considera a altitude local e pode diferir da cor ao redor. Ampliar a imagem não aumenta a precisão do modelo. O painel de comparação usa 31 cenários do GFS. Os últimos dias são estimados por modelos. Datas mais antigas usam o arquivo meteorológico.</p>' +
      '<p><b>WeatherNext 3</b> · previsões experimentais do Google DeepMind via <a href="https://open-meteo.com/en/docs/google-weathernext3-api" target="_blank" rel="noopener">Open-Meteo</a>. A fonte fornece percentis que permitem estimar faixas de chance. Não é a Weather API do Google. Não use o experimento para decisões de segurança.</p>' +
      '<p>Buscamos medições brasileiras do INMET, Cemaden e NOAA a até 5 km, limitando a diferença de altitude a 100 m quando possível. A disponibilidade varia por local e horário. A falta de medição não significa tempo seco.</p>' +
      '<p>Radar recente por <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a>, para uso pessoal. A detecção de ecos é diferente do volume de água no solo. Consulte os avisos oficiais da sua região.</p>' +
      '<p>A busca envia o termo e uma referência aproximada ao Photon. A previsão envia o ponto ao Open-Meteo. O mapa usa OpenFreeMap, OpenMapTiles e colaboradores do OpenStreetMap. GPS só com autorização. O Photon recebe coordenadas aproximadas para identificar o bairro ou a cidade. Favoritos, lugares recentes e cópias temporárias da previsão ficam neste navegador. Gerencie isso em Menu → Lugares recentes. O laboratório usa locais públicos fixos.</p>' +
      '<p><a href="https://github.com/antrologos/tempo-no-caminho/blob/lab-open-data/reports/point.md" target="_blank" rel="noopener">Avaliação contínua das previsões</a></p>'
  );
}
$('origin').onclick = sources;
function installHelp() {
  modal('Instalar o Tempo no Ponto', '');
  PointInstall.render($('content'), installApp);
}
async function installApp() {
  if (!PointInstall.canPrompt()) return installHelp();
  if ($('dialog').open) closeModal();
  const outcome = await PointInstall.prompt();
  if (outcome === 'dismissed') notify('Instalação cancelada.');
  if (outcome === 'failed') installHelp();
}
$('install').onclick = installApp;
PointInstall.listen(installed => {
  $('install').hidden = PointInstall.isApp();
  if (installed && $('install-now') && $('dialog').open) closeModal();
  if (installed) notify('Instalação confirmada pelo navegador.');
});
$('intro').onclick = () => {
  cancelSearch();
  options(
    'Tempo no Ponto',
    [
      ['saved', 'Pontos salvos'],
      ['recent', 'Lugares recentes', 'Reabrir, remover ou desativar o histórico'],
      ['history', 'Histórico e clima', 'Veja o passado ou compare dez anos'],
      ['wn', wn ? 'Voltar à principal' : 'Ver WeatherNext 3'],
      ['layers', 'Camadas do mapa'],
      ['gps', 'Minha localização', autoGPS ? 'GPS ao abrir se autorizado' : 'GPS somente ao tocar'],
      ['guide', 'Como ler o gráfico?'],
      ['about', 'Fontes, precisão e privacidade'],
      ['install', $('install').hidden ? 'Instalação e link do aplicativo' : 'Instalar este aplicativo'],
      ['keys', 'Chave do Google']
    ],
    '',
    (k) =>
      ({
        saved: favorites,
        recent: recentMenu,
        history: () => climate(),
        wn: switchSource,
        layers: () => $('key').click(),
        gps: gpsOptions,
        guide: () => $('how').click(),
        about: sources,
        install: installApp,
        keys: () => pointApiSettings()
      })[k](),
    '<p>Toque no mapa ou procure um lugar. Use dois dedos para ampliar e girar. A bússola volta ao norte.</p>'
  );
};
function weekTab() {
  if ($('week-volume')?.getAttribute('aria-pressed') === 'true') return 'volume';
  if ($('week-chance')?.getAttribute('aria-pressed') === 'true') return 'chance';
}
function updateVisible(view) {
  const top = $('dialog').scrollTop;
  let pending;
  if (view === 'week') {
    pending = openWeek(true, weekTab());
  } else {
    refreshWindow(true);
    if (view) pending = $(view).onclick();
  }
  pending?.then(() => {
    if ($('dialog').open && weatherView === view) $('dialog').scrollTop = top;
  });
}
let checkedAt = Date.now(), connectionRestored = false;
function tick() {
  if (document.hidden) return;
  const reconnected = connectionRestored;
  connectionRestored = false;
  if (reconnected) {
    layers?.retry();
    if (task) task.reconnected = true;
  }
  const time = now(),
    changed = follow && t !== time;
  const view = $('dialog').open ? weatherView : null;
  const checkedHour = PointTime.today(checkedAt);
  const crossed = view === 'week'
    ? checkedHour !== time || clock.date(checkedAt) !== clock.date(Date.now())
    : checkedHour !== time && times.some(ts => ts >= checkedHour && ts < time);
  checkedAt = Date.now();
  if (changed) t = time;
  // A mesma validade vale na memória e no armazenamento do aparelho.
  // Uma previsão vencida nunca passa a ser uma estimativa histórica.
  for (const series of forecastMaps) {
    for (const [ts, row] of series) {
      if (row.loaded > checkedAt || checkedAt - row.loaded >= PointCache.lifetime ||
          (ts >= PointTime.today(row.loaded) && ts < time)) series.delete(ts);
    }
  }
  const row = rows.get(t);
  const lastAttempt = row?.failedAt ?? row?.loaded;
  const expired = !finite(lastAttempt) || Date.now() - lastAttempt >= 30 * 60000;
  const retry = reconnected && !row?.limited && (problem || row?.issue || (view && $('content').querySelector('.week-warning')));
  if (!task && (changed || crossed || expired || retry))
    updateVisible(view);
  else render();
}
document.addEventListener('visibilitychange', () => {
  stop();
  pauseRadar();
  if (!document.hidden) tick();
});
window.addEventListener('hashchange', () => {
  const [raw, stamp] = location.hash.slice(1).split('@'),
    target = parseCoords(raw);
  if (!target) return;
  if (/^\d{13}$/.test(stamp) && +stamp < maxTime()) {
    t = PointTime.today(+stamp);
    rolling = false;
    follow = false;
  }
  choose(target);
});
// Alinhar o relógio ao minuto civil em vez de contar da abertura do app.
function scheduleTick() {
  setTimeout(() => {
    scheduleTick();
    tick();
  }, 60000 - Date.now() % 60000);
}
scheduleTick();
window.addEventListener('resize', () => render());
window.addEventListener('online', () => {
  // Se a rede voltar com o app em segundo plano, aguardar a próxima
  // abertura sem perder o sinal nem consumir a cota em segundo plano.
  connectionRestored = true;
  tick();
});
const [coordinates, passage] = location.hash.slice(1).split('@');
const selected = parseCoords(coordinates);
if (selected && /^\d{13}$/.test(passage) && +passage >= Date.UTC(1940, 0, 1) && +passage < maxTime()) {
  t = PointTime.today(+passage);
  rolling = false;
  follow = false;
}
choose(selected || PointRecent.last() || { label: 'Ipanema, Rio de Janeiro', lat: -22.9845, lon: -43.2044, demo:true });
startMap();
locateOnOpen();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .catch(() => notify('Modo offline indisponível.'));
}
