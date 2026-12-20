/* Um extrato público para todos os pontos. O filtro espacial roda no aparelho. */
const PointObs = (() => {
  const url = 'https://raw.githubusercontent.com/antrologos/tempo-no-caminho/lab-open-data/reports/point-observations.json';
  const maxBytes = 3000000;
  const limits = {temp:[-60,60], dew:[-85,55], rain:[0,500], humid:[0,100], wind:[0,450], gust:[0,450]};
  const fields = {
    'INMET': Object.keys(limits), 'Cemaden':['rain'],
    'INMET via NOAA/GHCNh':['rain'], 'NOAA/AWC':['temp','dew','wind']
  };
  const valid = (n,lo,hi) => Number.isFinite(n) && n>=lo && n<=hi;
  let cache;

  async function read(res){
    if(!res.ok || !res.body || Number(res.headers.get('Content-Length'))>maxBytes)
      throw new Error('Medições indisponíveis');
    // Content-Length pode faltar ou indicar apenas o tamanho comprimido.
    const stream = res.body.getReader(), decoder = new TextDecoder();
    let text='', size=0;
    for(;;){
      const {value,done}=await stream.read();
      if(done) break;
      if((size+=value.byteLength)>maxBytes){
        await stream.cancel();
        throw new Error('Arquivo de medições grande demais');
      }
      text+=decoder.decode(value,{stream:true});
    }
    const data=JSON.parse(text+decoder.decode());
    const generated=Date.parse(data?.generated_at);
    if(data?.schema!==1 || !/Z$/.test(data.generated_at) || !valid(generated,0,Date.now()) ||
       !Array.isArray(data.stations) || !valid(data.stations.length,1,600))
      throw new Error('Arquivo de medições inválido');
    return {stations:data.stations, hour:Math.floor(generated/HOUR), received:Date.now()};
  }

  async function snapshot(signal){
    if(cache && valid(Date.now()-cache.received,0,HOUR/2)) return cache;
    const controller=new AbortController(), stop=()=>controller.abort();
    signal?.addEventListener('abort',stop,{once:true});
    const timer=setTimeout(stop,15000);
    try{
      const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
        redirect:'error',signal:controller.signal});
      const data=await read(res);
      if(controller.signal.aborted) throw new DOMException('Consulta interrompida','AbortError');
      cache=data;
      return data;
    }finally{
      clearTimeout(timer);
      signal?.removeEventListener('abort',stop);
    }
  }

  async function load({lat,lon,elevation,start,end,signal}){
    if(signal?.aborted) throw new DOMException('Consulta interrompida','AbortError');
    // O extrato brasileiro cobre somente as últimas 720 horas.
    if(!valid(lat,-35,6) || !valid(lon,-75,-28) || !Number.isFinite(start) || !Number.isFinite(end) ||
       start>=end || start>Date.now() || end<=Math.floor(Date.now()/HOUR)*HOUR-720*HOUR) return [];
    const {stations,hour}=await snapshot(signal);
    const nearest=new Map();
    for(const site of stations){
      if(!site || !Object.hasOwn(fields,site.network) || typeof site.station!=='string' ||
         !site.station || site.station.length>120 || /[<>\u0000-\u001f]/.test(site.station) ||
         !valid(site.lat,-90,90) || !valid(site.lon,-180,180) || !valid(site.elevation,-500,9000)) continue;
      const distance=hav([lon,lat],[site.lon,site.lat])/1000;
      if(distance>5 || (Number.isFinite(elevation) && Math.abs(elevation-site.elevation)>100)) continue;
      const {network,station}=site;
      for(const field of fields[network]){
        const values=site.series?.[field];
        if(!Array.isArray(values) || !valid(values.length,2,721) || !Number.isSafeInteger(values[0])) continue;
        // A primeira posição é a hora Unix. Chuva e rajada já vêm no início da hora.
        const first=values[0], last=first+values.length-2;
        const interval=field==='rain' || field==='gust';
        if(first<hour-720 || last>hour-(interval?1:0)) continue;
        for(let i=1;i<values.length;i++){
          const t=(first+i-1)*HOUR, value=values[i];
          if(t<start || t>=end || !valid(value,...limits[field])) continue;
          const key=field+t, old=nearest.get(key);
          if(!old || distance<old.distance)
            nearest.set(key,{t,field,value,station,network,distance,elevation:site.elevation});
        }
      }
    }
    return [...nearest.values()].sort((a,b)=>a.t-b.t);
  }
  return {load};
})();
