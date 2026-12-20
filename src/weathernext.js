/* Consulta pessoal e temporária. O resumo horário contém cinco percentis,
   sem o número de cenários que ultrapassam cada limiar de precipitação. */
const WeatherNext = (() => {
  const model = 'google_weathernext3_ensemble_mean';
  const base = 'https://ensemble-api.open-meteo.com/';
  const variables = [
    ['precipitation','mm',0,Infinity],
    ['temperature_2m','°C',-100,65],
    ['wind_speed_10m','km/h',0,500]
  ];
  const fields = [...variables.flatMap(([v]) => [v,v+'_p10',v+'_p50',v+'_p90']), 'dew_point_2m','cloud_cover',
    'precipitation_p25','precipitation_p75','relative_humidity_2m','wind_direction_10m','snowfall'];
  const levels = [10,25,50,75,90];
  function ordered(values){
    const qs = values.filter(Number.isFinite);
    return qs.every((v,k) => !k || v >= qs[k-1]);
  }
  // Ex.: P50 abaixo e P75 acima sugerem 25–50%. O provedor arredonda em
  // décimos de mm. Um percentil igual ao limiar não restringe a faixa.
  function band(qs,threshold){
    let low=0, high=100;
    qs.forEach((q,k)=>{
      if(!Number.isFinite(q)) return;
      if(q<threshold) high=Math.min(high,100-levels[k]);
      if(q>threshold) low=Math.max(low,100-levels[k]);
    });
    return low===0 && high===100 ? null : [low,high];
  }
  function read(j, time){
    const h = j?.hourly, units = j?.hourly_units;
    if(!Number.isFinite(time) || !Array.isArray(h?.time) || units?.time !== 'unixtime' ||
       h.time.some((s,i)=>!Number.isSafeInteger(s) || s%3600 || (i && s<=h.time[i-1]))) return null;
    const start = Math.floor(time / HOUR) * HOUR, at = Math.round(time / HOUR) * HOUR;
    const end = h.time.indexOf((start + HOUR) / 1000), instant = h.time.indexOf(at / 1000);
    const val = (name, unit, idx, lo, hi) => {
      const v = h[name]?.[idx];
      return idx >= 0 && Array.isArray(h[name]) && h[name].length===h.time.length &&
        units[name] === unit && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
    };
    const rain = levels.map(q=>val('precipitation_p'+q,'mm',end,0,Infinity));
    if(!ordered(rain)) rain.fill(null);
    const ranges = [0.2,2,6].map(threshold=>band(rain,threshold));
    const series = variables.map(([name, unit, lo, hi], i) => {
      if(!i) return [val(name,unit,end,lo,hi),rain[0],rain[2],rain[4]];
      const values = ['','_p10','_p50','_p90'].map(s => val(name+s,unit,instant,lo,hi));
      if(!ordered(values.slice(1))) values.fill(null,1);
      return values;
    });
    const dew = val('dew_point_2m','°C',instant,-110,60), clouds = val('cloud_cover','%',instant,0,100);
    const humidity = val('relative_humidity_2m','%',instant,0,100);
    const direction = val('wind_direction_10m','°',instant,0,360);
    const snow = val('snowfall','cm',end,0,Infinity);
    if(![...series.flat(),...rain,dew,clouds,humidity,direction,snow].some(Number.isFinite)) return null;
    return {start, at, mm:series[0], series, ranges, dew, clouds, humidity, direction, snow};
  }

  function period(points,radius){
    const first = Math.min(...points.map(p => p.t)), last = Math.max(...points.map(p => p.t));
    const limit = Math.floor(Date.now()/DAY)*DAY+15*DAY;
    if(!Number.isFinite(first) || !Number.isFinite(last) || first+HOUR >= limit || last < Date.now()-HOUR)
      throw new AppError('Este horário está fora do período disponível. Escolha outra data.');
    const start = isoUTC(first-radius*HOUR), end = isoUTC(Math.min(limit-1,last+(radius+1)*HOUR));
    const days = 1+(Date.parse(end)-Date.parse(start))/DAY;
    const cost = n => Math.ceil(n*fields.length/10*Math.max(1,days/14));
    return {start,end,cost};
  }
  function cancelled(signal){
    if(signal?.aborted) throw new DOMException('Consulta cancelada','AbortError');
  }
  function pause(ms,signal){
    return new Promise((resolve,reject)=>{
      const abort=()=>{ clearTimeout(timer); reject(new DOMException('Consulta cancelada','AbortError')); };
      const timer=setTimeout(()=>{ signal?.removeEventListener('abort',abort); resolve(); },ms);
      signal?.addEventListener('abort',abort,{once:true});
    });
  }
  function limited(){
    return Object.assign(new AppError('Limite de consultas atingido. Tente mais tarde.'),{status:429});
  }
  async function request(group,span,signal,grid=false){
    cancelled(signal);
    const coords=key=>group.map(p=>p[key].toFixed(grid?2:4)).join(',');
    const q = new URLSearchParams({models:model,hourly:fields.join(','),latitude:coords('lat'),longitude:coords('lon'),
      timeformat:'unixtime',timezone:'GMT',start_date:span.start,end_date:span.end});
    if(grid) q.set('cell_selection','nearest');
    const cost=span.cost(group.length);
    if(Budget.wait(cost,true)) throw limited();
    Budget.spend(cost);
    const doc = await getJSON(base+'v1/ensemble?'+q,{signal,cache:'no-store'});
    cancelled(signal);
    const list = Array.isArray(doc) ? doc : [doc];
    if(list.length !== group.length) throw Error('Locais divergentes');
    return list;
  }
  function matches(item,point,index,grid=false){
    if(!Number.isFinite(item?.latitude) || !Number.isFinite(item.longitude) || item.utc_offset_seconds!==0 ||
       Math.abs(item.latitude)>90 || Math.abs(item.longitude)>180 ||
       (item.location_id!=null && item.location_id!==index)) return false;
    // A API devolve as coordenadas da grade de 0,05° em ponto flutuante.
    // A consulta pontual antiga também aceita seleção de célula em terra.
    return hav([item.longitude,item.latitude],[point.lon,point.lat])<=(grid ? 250 : 25000);
  }
  function windowRows(point,item,radius){
    const values=[];
    for(let d=-radius;d<=radius;d++){
      const time=point.t+d*HOUR;
      values.push({point,time,passage:d===0,data:item ? read(item,time) : null});
    }
    return values;
  }
  async function query(points, byHour, signal){
    const radius = byHour ? 3 : 0, span=period(points,radius);
    if(Budget.wait(span.cost(points.length),true)) throw limited();
    const values = [];
    for(let k=0;k<points.length;k+=10){
      const group=points.slice(k,k+10);
      const list=await request(group,span,signal);
      for(const [i,item] of list.entries()){
        if(!matches(item,group[i],i)) throw Error('Grade incompatível');
        values.push(...windowRows(group[i],item,radius));
      }
    }
    return values;
  }

  // Uma consulta por célula pública da grade de temperatura. Ordenação
  // geográfica e datas comuns evitam transmitir a sequência e a hora de
  // passagem. A posição dentro da viagem é recuperada apenas no aparelho.
  function cells(points){
    const byCell = new Map();
    for(const [index,p] of points.entries()){
      if(!Number.isFinite(p.lat) || Math.abs(p.lat)>90 || !Number.isFinite(p.lon) || Math.abs(p.lon)>180)
        throw new AppError('Um local da viagem não tem coordenadas válidas.');
      const lat=Math.round(p.lat*20)/20, x=Math.round(p.lon*20)/20;
      const lon=x===180 ? -180 : x;
      const key=lat+','+lon;
      if(!byCell.has(key)) byCell.set(key,{lat,lon,indices:[]});
      byCell.get(key).indices.push(index);
    }
    return [...byCell.values()].sort((a,b)=>a.lat-b.lat || a.lon-b.lon);
  }
  async function route(points,signal,onProgress,onPause){
    cancelled(signal);
    if(!points.length) return [];
    const span=period(points,3), ordered=cells(points), total=points.length;
    const docs=Array(total).fill(null);
    const snapshot=()=>points.map((point,index)=>{
      const hours=windowRows(point,docs[index],3);
      return {point,time:point.t,data:hours[3].data,hours};
    });
    let done=0, waited=0, failure;
    const progress=(waitMs=0)=>onProgress?.(done,total,waitMs);
    progress();
    for(let k=0;k<ordered.length;k+=10){
      cancelled(signal);
      const group=ordered.slice(k,k+10), cost=span.cost(group.length);
      let wait;
      while((wait=Budget.wait(cost,true))>0){
        if(Budget.wait(cost)>0 || waited+wait>62000){ failure=limited(); break; }
        waited+=wait;
        progress(wait);
        if(done && docs.some(Boolean)) onPause?.(snapshot());
        cancelled(signal);
        await pause(wait,signal);
        progress();
      }
      if(failure?.status===429) break;
      try{
        const items=await request(group,span,signal,true);
        for(const [i,cell] of group.entries()){
          if(!matches(items[i],cell,i,true)){
            failure=new AppError('O WeatherNext respondeu com um local diferente do solicitado.');
            continue;
          }
          for(const index of cell.indices) docs[index]=items[i];
        }
      }catch(e){
        cancelled(signal);
        if(e.status===429){ failure=limited(); break; }
        failure=new AppError('Não foi possível obter os dados do WeatherNext. Tente novamente.');
      }
      done+=group.reduce((n,cell)=>n+cell.indices.length,0);
      progress();
    }
    cancelled(signal);
    if(failure && !docs.some(Boolean)) throw failure;
    return snapshot();
  }
  async function runInfo(signal){
    const meta=await getJSON(base+'data/'+model+'/static/meta.json',{signal,timeout:6000});
    const init=meta?.last_run_initialisation_time*1000, avail=meta?.last_run_availability_time*1000;
    return init>0 && init<=avail && avail<=Date.now() ? {init,avail} : null;
  }
  return {read,query,route,runInfo};
})();
