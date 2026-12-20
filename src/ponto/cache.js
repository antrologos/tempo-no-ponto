/* Só previsões principais de locais escolhidos. Posição automática, WeatherNext,
   observações de estações e resultados digitados ficam fora do armazenamento. */
const PointCache = (() => {
  const storageKey = 'tnp-weather-v1', lifetime = 6 * HOUR, limit = 6;
  const fields = ['rain','chance','temp','feel','wind','gust','dir','humid','cloud',
    'pressure','dew','uv','vis','snow','code','elevation'];
  const bands = ['rain','temp','wind'];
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
        Array.isArray(item.hours) && item.hours.length > 0 && item.hours.length <= 144).slice(0,limit);
      if(usable.length !== data.length) write(usable);
      return usable;
    } catch { return []; }
  }
  // Gravar apenas números. Um null é uma lacuna mesmo quando há vizinhos válidos.
  function pack(row){
    return [row.t,...fields.map(k => row[k]),...bands.flatMap(k =>
      [row.ranges?.[k]?.[0],row.medians?.[k],row.ranges?.[k]?.[1]]),row.instantCode];
  }
  function unpack(data,at){
    const oldLength = 1+fields.length+3*bands.length;
    if(!Array.isArray(data) || ![oldLength,oldLength+1].includes(data.length) ||
       !Number.isSafeInteger(data[0]) || data[0] % HOUR !== 0 || Math.abs(data[0]-at) > 5*DAY ||
       data.some(x => x !== null && !finite(x))) return;
    // Uma previsão guardada que já venceu não se torna histórico observado.
    if(data[0] >= Math.floor(at/HOUR)*HOUR && data[0] < Math.floor(Date.now()/HOUR)*HOUR) return;
    const row = {t:data[0],loaded:at,fromCache:true,origin:'Open-Meteo',prob:null,ranges:{},medians:{}};
    fields.forEach((field,i) => row[field] = data[1+i]);
    row.instantCode = data[oldLength] ?? null;
    if(row.t < Math.floor(Date.now()/HOUR)*HOUR) row.chance = null;
    bands.forEach((field,i) => {
      const j = 1+fields.length+i*3;
      const [lo,med,hi] = data.slice(j,j+3);
      const ok = [lo,med,hi].every(finite) && lo <= med && med <= hi && row.t >= Math.floor(Date.now()/HOUR)*HOUR;
      row.ranges[field] = ok ? [lo,hi] : null;
      row.medians[field] = ok ? med : null;
    });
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
    if(!key || place.noCache || !PointRecent.canCache(place) || rows.length > 144 ||
       !rows.some(r => r.t===Math.floor(at/HOUR)*HOUR && r.origin==='Open-Meteo') ||
       !rows.every(r => r.origin==='Open-Meteo' || !r.origin)) return;
    const hours = rows.filter(r => r.origin==='Open-Meteo').map(pack);
    write([{id:key,at,hours},...list().filter(item => item.id!==key)].slice(0,limit));
  }
  const clear = () => write([]);
  const remove = place => write(list().filter(item => item.id !== id(place)));
  return {load,save,clear,remove,lifetime};
})();
