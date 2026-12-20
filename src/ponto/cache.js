/* Só previsões principais de locais escolhidos. Posição automática, WeatherNext,
   observações de estações e resultados digitados ficam fora do armazenamento. */
const PointCache = (() => {
  const storageKey = 'tnp-weather-v1', lifetime = 6 * HOUR, limit = 6;
  const fields = ['rain','chance','temp','feel','wind','gust','dir','humid','cloud',
    'pressure','dew','uv','vis','snow','code','elevation'];
  const bands = ['rain','temp','wind'];
  const packedSize = 1 + fields.length + 3 * bands.length + 1;
  const hourLimit = 144;
  const finite = Number.isFinite;
  const id = p => p && !p.gps && !p.demo && finite(p.lat) && finite(p.lon) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? [p.lat,p.lon].join(',') : '';
  function write(list){
    try {
      if(list.length) localStorage.setItem(storageKey, JSON.stringify(list));
      else localStorage.removeItem(storageKey);
    } catch {
      // Uma cota cheia não pode interromper a previsão nem afetar favoritos.
    }
  }
  function list(){
    try {
      const data = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if(!Array.isArray(data)) return [];
      const now = Date.now();
      const usable = data.filter(item => typeof item?.id === 'string' &&
        Number.isSafeInteger(item.at) && item.at <= now && now-item.at < lifetime &&
        Array.isArray(item.hours) && item.hours.length > 0 && item.hours.length <= hourLimit).slice(0,limit);
      let changed = usable.length !== data.length;
      for(const item of usable){
        const before = item.hours.length;
        item.hours = item.hours.filter(data => Array.isArray(data) &&
          (data.length <= packedSize || now-data[packedSize] < lifetime));
        if(item.hours.length !== before) changed = true;
      }
      if(changed) write(usable.filter(item => item.hours.length));
      return usable;
    } catch { return []; }
  }
  // Gravar apenas números. Um null é uma lacuna mesmo quando há vizinhos válidos.
  function pack(row,at){
    const data = [row.t,...fields.map(k => row[k]),...bands.flatMap(k =>
      [row.ranges?.[k]?.[0],row.medians?.[k],row.ranges?.[k]?.[1]]),row.instantCode];
    // O último par estende o formato sem invalidar as horas já salvas.
    if(Number.isInteger(row.heavyCount)) data.push(row.loaded, row.heavyCount);
    else if(row.loaded !== at) data.push(row.loaded);
    return data;
  }
  function unpack(data,at){
    if(!Array.isArray(data) || data.length < packedSize-1 || data.length > packedSize+2) return;
    if(data.length > packedSize){
      const loaded = data[packedSize];
      if(!Number.isSafeInteger(loaded) || loaded > at || Date.now()-loaded >= lifetime) return;
      at = loaded;
    }
    if(
       !Number.isSafeInteger(data[0]) || data[0] % HOUR !== 0 || Math.abs(data[0]-at) > 5*DAY ||
       data.some(x => x !== null && !finite(x))) return;
    // Uma previsão guardada que já venceu não se torna histórico observado.
    if(data[0] >= Math.floor(at/HOUR)*HOUR && data[0] < Math.floor(Date.now()/HOUR)*HOUR) return;
    const row = {t:data[0],loaded:at,fromCache:true,origin:'Open-Meteo',prob:null,ranges:{},medians:{}};
    fields.forEach((field,i) => row[field] = data[1+i]);
    row.instantCode = data[packedSize-1] ?? null;
    if(row.t < Math.floor(Date.now()/HOUR)*HOUR) row.chance = null;
    bands.forEach((field,i) => {
      const j = 1+fields.length+i*3;
      const [lo,med,hi] = data.slice(j,j+3);
      const ok = [lo,med,hi].every(finite) && lo <= med && med <= hi && row.t >= Math.floor(Date.now()/HOUR)*HOUR;
      row.ranges[field] = ok ? [lo,hi] : null;
      row.medians[field] = ok ? med : null;
    });
    const count = data[packedSize+1];
    if(row.ranges.rain && Number.isInteger(count) && count >= 0 && count <= 31) row.heavyCount = count;
    return row;
  }
  function load(place){
    const key = id(place);
    const recent = list();
    if(!key || place.noCache || !PointRecent.canCache(place)) return [];
    const stored = recent.find(item => item.id===key);
    if(!stored) return [];
    return stored.hours.map(data => unpack(data,stored.at)).filter(Boolean);
  }
  function save(place,rows,at){
    const key = id(place);
    if(!key || place.noCache || !PointRecent.canCache(place) || rows.length > 17*DAY/HOUR ||
       !Number.isSafeInteger(at) || at > Date.now() ||
       !rows.every((r,i) => (!i || r.t > rows[i-1].t) && (r.origin==='Open-Meteo' || !r.origin))) return;
    const current = Math.floor(at/HOUR)*HOUR;
    const coversNow = rows.some(r => r.t===current && r.origin==='Open-Meteo');
    const recent = list(), stored = recent.find(item => item.id===key);
    if(!coversNow && !stored) return;
    const merged = new Map();
    for(const data of stored?.hours || []){
      const row = unpack(data,stored.at);
      if(row) merged.set(row.t,row);
    }
    // A semana pode ter mais de 144 horas. Substituir cada hora consultada,
    // inclusive lacunas. Uma consulta futura isolada só atualiza a interseção.
    let changed = false;
    for(const row of rows){
      const prior = merged.get(row.t);
      if((!coversNow && !prior) || row.issue || prior?.loaded > at) continue;
      if(row.origin) merged.set(row.t,{...row,loaded:at});
      else merged.delete(row.t);
      changed = true;
    }
    if(!changed) return;
    const selected = [...merged.values()].filter(r => r.t >= current-2*DAY && r.t <= current+5*DAY)
      .sort((a,b) => a.t-b.t).slice(0,hourLimit);
    const other = recent.filter(item => item.id!==key);
    if(!selected.length) return write(other);
    const latest = Math.max(...selected.map(r => r.loaded));
    const hours = selected.map(r => pack(r,latest));
    write([{id:key,at:latest,hours},...other].slice(0,limit));
  }
  const clear = () => write([]);
  const remove = place => write(list().filter(item => item.id !== id(place)));
  return {load,save,clear,remove,lifetime};
})();
