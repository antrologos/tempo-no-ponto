/* Histórico diário e referência de dez anos. Somente após ação explícita.
   Uma requisição por mês, sem baixar os demais dias de cada ano. */
const PointClimate = (() => {
  const cache = new Map();
  const fieldNames = ['precipitation_sum', 'temperature_2m_min', 'temperature_2m_max'];
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const val = (v) => (Number.isFinite(v) ? v.toFixed(1).replace('.', ',') : '—');
  async function month(lat, lon, zone, period, signal, through, cacheOnly) {
    const [y, m] = period.split('-').map(Number),
      days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const last = period + '-' + days;
    // O arquivo recusa datas futuras em UTC. Manter os dias faltantes
    // como lacunas para não chamar o acumulado parcial de total mensal.
    if (period + '-01' > through) return [];
    const params = new URLSearchParams({
      latitude: lat.toFixed(4),
      longitude: lon.toFixed(4),
      timezone: zone,
      models: 'era5',
      start_date: period + '-01',
      end_date: last < through ? last : through,
      daily: fieldNames.join(',')
    });
    const key = params.toString();
    if (cache.has(key)) return cache.get(key);
    if (cacheOnly) return [];
    const ctrl = new AbortController(),
      abort = () => ctrl.abort(),
      timer = setTimeout(abort, 18000);
    signal.addEventListener('abort', abort, { once: true });
    try {
      const r = await fetch('https://archive-api.open-meteo.com/v1/archive?' + params, {
        signal: ctrl.signal,
        cache: 'no-store'
      });
      if (!r.ok) throw Object.assign(new Error('Arquivo indisponível'), {status:r.status});
      const { daily: d, daily_units: u } = await r.json();
      if (
        !Array.isArray(d?.time) ||
        fieldNames.some(
          (k, i) =>
            u?.[k] !== ['mm', '°C', '°C'][i] || !Array.isArray(d[k]) || d[k].length !== d.time.length
        )
      )
        throw new Error('Resposta incompleta');
      const rows = Array.from({ length: days }, (_, i) => {
        const date = period + '-' + String(i + 1).padStart(2, '0'),
          index = date <= through ? d.time.indexOf(date) : -1;
        const [rain, low, high] = fieldNames.map((k) =>
          Number.isFinite(d[k][index]) ? d[k][index] : null
        );
        return { date, rain: rain >= 0 ? rain : null, low, high };
      });
      if (rows.every((r) => r.rain !== null && r.low !== null && r.high !== null)) {
        if (cache.size >= 36) cache.delete(cache.keys().next().value);
        cache.set(key, rows);
      }
      return rows;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
  function summarize(rows) {
    const rain = rows.map((x) => x.rain).filter(Number.isFinite);
    return {
      covered: rain.length,
      wet: rain.filter((x) => x >= 1).length,
      total: rain.length && rain.length === rows.length ? rain.reduce((a, b) => a + b, 0) : null,
      low: mean(rows.map((x) => x.low).filter(Number.isFinite)),
      high: mean(rows.map((x) => x.high).filter(Number.isFinite))
    };
  }
  function open(el, { lat, lon, zone, signal, onDay, initial }) {
    const now = Date.now(), date = PointTime.at(zone).date(now),
      through = date < isoUTC(now) ? date : isoUTC(now),
      year = +date.slice(0, 4);
    const base = initial || PointTime.add(date.slice(0, 7) + '-01', -1).slice(0, 7);
    el.innerHTML =
      '<p>Veja como foi um mês passado ou como costuma ser nessa época do ano. A reanálise ERA5 combina medições com um modelo para estimar o tempo na região.</p>' +
      '<label>Mês e ano <input type="month" id="period" value="' +
      base +
      '" required min="1940-01" max="' +
      (year + 100) +
      '-12"></label>' +
      '<button class="primary" id="history">Ver os dias deste mês</button><button class="option" id="typical">Comparar este mês em dez anos</button>' +
      '<small>A comparação usa o mesmo mês de ' + (year-10) + ' a ' + (year-1) +
      ', em até dez consultas ao arquivo. É uma referência de clima, sem previsão para um dia futuro.</small><div id="climateResult" role="status"></div>';
    const result = el.querySelector('#climateResult'),
      input = el.querySelector('input');
    const buttons = Array.from(el.querySelectorAll('button'));
    input.onchange = () => {
      result.textContent = '';
      buttons[0].disabled = input.value > date.slice(0, 7);
    };
    input.onchange();
    async function show(long) {
      const period = input.value;
      if (!/^\d{4}-(0[1-9]|1[012])$/.test(period) || !input.checkValidity()) return input.reportValidity();
      for (const b of buttons) b.disabled = true;
      input.disabled = true;
      const rows = [],
        annual = [];
      let warning = '', stopped = false;
      try {
        for (let i = 0; i < (long ? 10 : 1); i++) {
          if (signal.aborted) return;
          const p = long ? year - 1 - i + period.slice(4) : period;
          result.textContent = 'Consultando ' + p.slice(5) + '/' + p.slice(0, 4) + '…';
          let data;
          try {
            data = await month(lat, lon, zone, p, signal, through, stopped);
          } catch (e) {
            if (signal.aborted) return;
            warning = e.status === 429 ? 'Limite de consultas atingido. Tente mais tarde.' :
              'O arquivo não respondeu por completo. Tente de novo mais tarde.';
            if (!long) { result.textContent = warning; return; }
            // Um mês ausente permite consultar os outros. Após cota, queda
            // da rede ou falha do serviço, só aproveitar os dados já salvos.
            if (e.status !== 404) stopped = true;
            data = [];
          }
          if (signal.aborted) return;
          if (long) {
            const summary = summarize(data);
            for (const k of ['low','high']) if (data.some(r => r[k] === null)) summary[k] = null;
            annual.push({ date: p, ...summary });
          } else rows.push(...data);
          if (long && !stopped && i < 9) await new Promise((resolve) => setTimeout(resolve, 230));
        }
      } finally {
        input.disabled = false;
        buttons[1].disabled = false;
        buttons[0].disabled = period > date.slice(0, 7);
      }
      const valid = annual.filter((r) => Number.isFinite(r.total));
      const summary = summarize(rows);
      const text = long
        ? valid.length
          ? 'Média de ' +
            val(mean(valid.map((r) => r.wet))) +
            ' dias com pelo menos 1 mm de chuva e ' +
            val(mean(valid.map((r) => r.total))) +
            ' mm no mês. Base de ' +
            valid.length +
            ' meses completos em dez.'
          : 'Sem meses completos.'
        : summary.covered
          ? 'Chuva em ' +
            summary.wet +
            ' dos ' +
            summary.covered +
            ' dias com dados (1 mm ou mais). ' +
            (summary.total === null ? 'Mês incompleto.' : 'Total de ' + val(summary.total) + ' mm.')
          : 'Sem dados neste mês. O arquivo tem atraso de alguns dias.';
      const list = long ? annual.reverse() : rows.filter(r => r.date <= date);
      const value = (r) => (long ? r.total : r.rain),
        max = Math.max(1, ...list.map(value));
      result.innerHTML =
        (warning ? '<p class="week-warning">' + warning + '</p>' : '') +
        '<p><b>' +
        text +
        '</b></p><p class="meta">Barras de chuva acumulada. Temperaturas ' +
        (long ? 'mínimas e máximas médias de meses completos.' :
          'mínimas e máximas. Toque no dia para ver as horas. Os valores por hora podem diferir do total diário do ERA5 porque usam outra seleção de modelos.') +
        ' Traço indica dado ausente.</p>' +
        list
          .map((r, i) => {
            const tag = long ? 'div' : 'button',
              v = value(r);
            return (
              '<' +
              tag +
              ' class="climate-row" data-idx="' +
              i +
              '"' +
              '><b>' +
              (long ? r.date.slice(0, 4) : r.date.slice(8)) +
              '</b><span style="--p:' +
              (100 * (v || 0)) / max +
              '%">' +
              val(v) +
              ' mm</span><span>' +
              val(r.low) +
              '° / ' +
              val(r.high) +
              '°</span></' +
              tag +
              '>'
            );
          })
          .join('');
      result
        .querySelectorAll('button')
        .forEach((b) => (b.onclick = () => onDay(rows[Number(b.dataset.idx)].date)));
    }
    buttons[0].onclick = () => show(false);
    buttons[1].onclick = () => show(true);
  }
  return { open, summarize };
})();
