/* Série horária de um ponto. t inicia o intervalo [t, t + 1 h) em UTC.
   O Open-Meteo data os acumulados, máximos e médias pelo fim da hora. */
const PointWeather = (() => {
  const forecast = 'https://api.open-meteo.com/v1/forecast';
  const archive = 'https://archive-api.open-meteo.com/v1/archive';
  const ensemble = 'https://ensemble-api.open-meteo.com/v1/ensemble';
  const wnModel = 'google_weathernext3_ensemble_mean';
  const wnFields = ['precipitation','temperature_2m','wind_speed_10m']
    .flatMap(name => [name, name+'_p10', name+'_p50', name+'_p90'])
    .concat('precipitation_p25','precipitation_p75','dew_point_2m','cloud_cover',
      'relative_humidity_2m','wind_direction_10m','snowfall','pressure_msl','apparent_temperature');

  // https://open-meteo.com/en/docs — precipitation_probability é a chance
  // de MAIS DE 0,1 mm em uma hora. Precipitação inclui o equivalente da neve.
  // O código descreve a precipitação da hora e nuvens/neblina ao fim dela.
  const fields = {
    rain:     ['precipitation',             'mm',        0, Infinity, HOUR],
    chance:   ['precipitation_probability', '%',         0, 100, HOUR],
    temp:     ['temperature_2m',            '°C',     -100, 65],
    feel:     ['apparent_temperature',      '°C',     -150, 100],
    wind:     ['wind_speed_10m',            'km/h',      0, 500],
    gust:     ['wind_gusts_10m',            'km/h',      0, 600, HOUR],
    dir:      ['wind_direction_10m',        '°',         0, 360],
    humid:    ['relative_humidity_2m',      '%',         0, 100],
    cloud:    ['cloud_cover',               '%',         0, 100],
    pressure: ['pressure_msl',              'hPa',     800, 1150],
    dew:      ['dew_point_2m',              '°C',     -110, 60],
    uv:       ['uv_index',                  '',          0, 50, HOUR],
    vis:      ['visibility',                'm',         0, Infinity],
    snow:     ['snowfall',                  'cm',        0, Infinity, HOUR],
    code:     ['weather_code',              'wmo code',  0, 99, HOUR]
  };
  const keys = Object.keys(fields);
  const bandKeys = ['rain','temp','wind'];
  const variables = names => names.map(key => fields[key][0]);
  const hourText = t => new Date(t).toISOString().slice(0,16);
  const cancelled = signal => {
    if(signal?.aborted) throw new DOMException('Consulta cancelada.', 'AbortError');
  };

  function grid(doc,lat,lon){
    const times = doc?.hourly?.time;
    // Uma célula pode ficar a alguns km do ponto. Admitir também a troca
    // de sinal na linha internacional de data e a convergência nos polos.
    const dy = doc?.latitude - lat, dx = Math.abs(doc?.longitude - lon);
    if(!Number.isFinite(doc?.latitude) || !Number.isFinite(doc.longitude) ||
       Math.abs(doc.latitude)>90 || Math.abs(doc.longitude)>180 ||
       Math.hypot(dy,Math.min(dx,360-dx)*Math.cos(lat*Math.PI/180)) > 0.5 ||
       doc.utc_offset_seconds !== 0 || doc.hourly_units?.time !== 'unixtime' ||
       !Array.isArray(times) || !times.length || times.some((v,i) =>
         !Number.isSafeInteger(v) || v%3600 || (i>0 && v<=times[i-1])))
      throw new AppError('A resposta meteorológica não corresponde ao ponto ou às horas solicitadas.');
    const index = new Map(times.map((s,i) => [s*1000,i]));
    function value(key,t,suffix=''){
      const [field,unit,min,max] = fields[key], name = field+suffix;
      const data = doc.hourly[name];
      if(doc.hourly_units[name]!==unit || !Array.isArray(data) || data.length!==times.length) return null;
      const v = data[index.get(t)];
      return Number.isFinite(v) && v>=min && v<=max ? v : null;
    }
    return {doc,value};
  }

  async function request(lat,lon,signal,{url,model,names,first,last}){
    cancelled(signal);
    const params = new URLSearchParams({
      latitude:lat.toFixed(4), longitude:lon.toFixed(4), models:model, hourly:names.join(','),
      timezone:'GMT', timeformat:'unixtime', start_hour:hourText(first), end_hour:hourText(last)
    });
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort',abort,{once:true});
    const timer = setTimeout(abort,model==='gfs_seamless' ? 7000 : 15000);
    try {
      const response = await fetch(url+'?'+params,{signal:controller.signal,cache:'no-store',
        credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
      if(response.status===429)
        throw Object.assign(new AppError('Limite de consultas atingido. Tente mais tarde.'),{status:429});
      if(!response.ok) throw Object.assign(new AppError('O serviço de meteorologia está indisponível.'),
        {retryable:response.status>=500});
      return grid(await response.json(),lat,lon);
    } catch(error){
      cancelled(signal);
      if(controller.signal.aborted) throw Object.assign(new AppError('A consulta demorou demais. Tente novamente.'),{retryable:true});
      if(error instanceof AppError) throw error;
      throw Object.assign(new AppError('Não foi possível consultar o tempo. Verifique a conexão.'),{retryable:true});
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
    }
  }

  function readMain(row,{value},historical,now){
    for(const key of keys){
      if(key==='chance' && row.t<now) continue;
      // https://open-meteo.com/en/docs/historical-weather-api — no arquivo
      // a rajada refere-se ao instante indicado.
      const offset = historical && key==='gust' ? 0 : fields[key][4] || 0;
      row[key] = value(key,row.t+offset);
    }
    if(row.vis!==null) row.vis /= 1000;
    if(!Number.isInteger(row.code)) row.code = null;
    // A neblina é instantânea. A trovoada acompanha a precipitação no intervalo.
    const instant = value('code',row.t);
    row.instantCode = Number.isInteger(instant) ? instant : null;
  }

  // P10, P50 e P90 pertencem ao mesmo conjunto e instante. A previsão
  // principal (best_match) não é a mediana do GFS, mesmo no mesmo ponto.
  function scenarios(row,key,p10,p50,p90){
    if(![p10,p50,p90].every(Number.isFinite) || p10>p50 || p50>p90) return;
    row.ranges[key] = [p10,p90];
    row.medians[key] = p50;
  }

  // GFS completo: controle + 30 perturbações. Nas 31 previsões ordenadas,
  // os percentis ficam nas posições 4, 16 e 28, contando a partir de 1.
  const members = Array.from({length:31},(_,i) => i ? '_member'+String(i).padStart(2,'0') : '');
  function readGFS(row,{value}){
    for(const key of bandKeys){
      if(row[key]===null) continue;
      const t = key==='rain' ? row.t+HOUR : row.t;
      const values = members.map(s => value(key,t,s));
      if(!values.every(Number.isFinite)) continue;
      values.sort((a,b) => a-b);
      scenarios(row,key,values[3],values[15],values[27]);
      // Frequência bruta, somente com os 31 membros no mesmo intervalo.
      // Zero ocorrências no conjunto não significa probabilidade zero.
      if(key==='rain') row.heavyCount = values.filter(v => v >= 6).length;
    }
  }

  function readWN(row,{doc,value}){
    const data = WeatherNext.read(doc,row.t);
    if(data){
      for(const [i,key] of bandKeys.entries()){
        const [mean,p10,p50,p90] = data.series[i];
        row[key] = mean;
        scenarios(row,key,p10,p50,p90);
      }
      Object.assign(row,{humid:data.humidity,dir:data.direction,cloud:data.clouds,dew:data.dew,
        snow:data.snow,prob:data.ranges[0],heavyRange:data.ranges[2]});
    }
    row.pressure = value('pressure',row.t);
    row.feel = value('feel',row.t);
  }

  // Fim exclusivo da janela publicada, contado em dias UTC, inclusive hoje.
  const horizon = (wn, now=Date.now()) => (Math.floor(now/DAY) + (wn ? 15 : 16)) * DAY;

  async function load({lat,lon,start,end,source='main',signal,retryOnReconnect}){
    cancelled(signal);
    if(!Number.isFinite(lat) || Math.abs(lat)>90 || !Number.isFinite(lon) || Math.abs(lon)>180)
      throw new AppError('Coordenadas inválidas.');
    if(![start,end].every(t => Number.isSafeInteger(t) && t%HOUR===0) ||
       start>=end || end-start>17*DAY || !['main','wn'].includes(source))
      throw new AppError('Período ou fonte inválidos.');

    const rows = Array.from({length:(end-start)/HOUR},(_,i) => ({
      t:start+i*HOUR,...Object.fromEntries(keys.map(key => [key,null])),
      ranges:{rain:null,temp:null,wind:null},medians:{rain:null,temp:null,wind:null},
      prob:null,elevation:null,origin:null
    }));
    const now = Math.floor(Date.now()/HOUR)*HOUR, today = Math.floor(now/DAY)*DAY;
    const recent = today-7*DAY, limit = horizon(source==='wn',now);
    // Fim inclusivo no provedor. Pedir uma amostra extra para a chuva
    // da última hora, respeitando o limite UTC de cada fonte.
    const jobs = [];
    function add(url,model,names,from,until,origin){
      const first = Math.max(start,from), stop = Math.min(end,until);
      if(first<stop) jobs.push({url,model,names,first,stop,last:Math.min(stop,limit-HOUR),origin});
    }
    add(archive,'best_match',variables(keys.filter(k => !['chance','uv','vis'].includes(k))),
      Date.UTC(1940,0,1),recent,'Arquivo');
    const mainEnd = source==='wn' ? now : limit;
    add(forecast,'best_match',variables(keys.filter(k => k!=='chance' || Math.min(end,mainEnd)>now)),
      recent,mainEnd,'Open-Meteo');
    if(source==='wn') add(ensemble,wnModel,wnFields,now,limit,'WeatherNext 3');
    else add(ensemble,'gfs_seamless',variables(bandKeys),now,limit,null);

    // Mesclar por timestamp, sem deslocar os valores quando há lacunas.
    // A falha do GFS tira só as faixas. A do arquivo preserva a previsão.
    const run = job => request(lat,lon,signal,job);
    const results = await Promise.allSettled(jobs.map(run));
    cancelled(signal);
    // A rede pode ter voltado enquanto uma resposta ainda estava pendente.
    // Repetir uma vez somente as consultas essenciais com falha transitória.
    if(retryOnReconnect?.() && !results.some(r => r.reason?.status === 429)){
      const pending = jobs.map((job,i) => i).filter(i => jobs[i].origin && results[i].reason?.retryable);
      const retries = await Promise.allSettled(pending.map(i => run(jobs[i])));
      cancelled(signal);
      pending.forEach((i,j) => { results[i] = retries[j]; });
    }
    let failure;
    for(const [i,job] of jobs.entries()){
      const result = results[i];
      if(result.status==='rejected'){
        if(job.origin){
          failure = result.reason;
          // O histórico pode estar disponível mesmo quando a previsão falhou.
          // Manter o motivo por período para que as lacunas possam ser retentadas.
          for(const row of rows) if(row.t>=job.first && row.t<job.stop){
            row.issue = failure instanceof AppError ? failure.message : 'Não foi possível consultar a previsão.';
            if(failure.status===429) row.limited = true;
          }
        }
        continue;
      }
      const data = result.value;
      for(const row of rows){
        if(row.t<job.first || row.t>=job.stop) continue;
        if(!job.origin){ readGFS(row,data); continue; }
        if(job.model===wnModel) readWN(row,data);
        else readMain(row,data,job.url===archive,now);
        if(keys.some(key => row[key]!==null) || row.prob || Object.values(row.ranges).some(Boolean)){
          row.origin = job.origin;
          if(Number.isFinite(data.doc.elevation)) row.elevation = data.doc.elevation;
        }
      }
    }
    if(!rows.some(row => row.origin)) throw failure || new AppError('Sem dados para o período solicitado.');
    return rows;
  }

  return {load,fields,limit:horizon,memberCount:members.length};
})();
