/* Superfície horária de previsão e mosaicos recentes de radar. */
const PointLayers = (() => {
  const MIN = 60000, HOUR = 60 * MIN, RAD = Math.PI / 180;
  const API = 'https://api.rainviewer.com/public/weather-maps.json';
  const HOST = 'https://tilecache.rainviewer.com', RADAR = 'ponto-radar';
  // As mesmas variáveis, unidades e janelas de tempo da previsão pontual.
  // Até dez variáveis por consulta. O segundo grupo só é pedido ao ser usado.
  const common = ['rain','temp','wind','feel','humid','cloud','dir','pressure','dew'];
  const primary = [...common,'gust'], extraFields = ['uv','vis','snow'];
  const weatherNext = [...common,'snow'];
  const temperatures = ['temp','feel','dew'];
  const fine = [...temperatures,'humid'];
  const FIELDS = {
    rain:'Precipitação', temp:'Temperatura', wind:'Vento a 10 m', gust:'Rajadas',
    feel:'Sensação térmica', humid:'Umidade relativa', cloud:'Cobertura de nuvens',
    uv:'Índice UV', vis:'Visibilidade', dew:'Ponto de orvalho', dir:'Direção do vento',
    pressure:'Pressão ao nível do mar', snow:'Neve'
  };
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  const wrap = lon => lon - 360 * Math.floor((lon + 180) / 360);
  const nowHour = () => Math.floor(Date.now() / HOUR) * HOUR;
  const fresh = t => t <= Date.now() && Date.now() - t < 30 * MIN;

  // Mesmos dias UTC do gráfico. A janela normal ainda traz uma amostra a mais
  // para o acumulado da hora +72. Só ao avançar pedimos o restante da rodada.
  function forecastWindow(hour,t,wn){
    const limit = PointWeather.limit(wn,hour);
    const split = hour + 73*HOUR;
    const late = t >= split;
    return {late,limit,first:late ? split : hour-(wn ? 0 : 24)*HOUR,end:late ? limit : split};
  }

  function stamp(t, zone, interval){
    const format = opt => new Intl.DateTimeFormat('pt-BR', {
      hour:'2-digit', minute:'2-digit', timeZone:zone || 'UTC', ...opt
    });
    try {
      // Na volta do horário de verão até o radar pode ter duas imagens às
      // 01:00 locais. Exibir o deslocamento dos dois lados da mudança.
      const zoned = zone && format({timeZoneName:'shortOffset'});
      const offset = ts => zoned.formatToParts(ts).find(p => p.type === 'timeZoneName')?.value;
      const changed = zone && offset(t - 2*HOUR) !== offset(t + (interval ? 3 : 2)*HOUR);
      const label = (ts, options) => format(changed ? {...options,timeZoneName:'shortOffset'} : options)
        .format(ts).replace('GMT','UTC').replace('UTC-', 'UTC−');
      return label(t,{day:'2-digit',month:'2-digit'}) +
        (interval ? '–' + label(t + HOUR) : '') + (!zone ? ' UTC' : '');
    } catch (_) { return stamp(t, null, interval); }
  }

  async function get(url, task, png = false){
    const control = new AbortController(), abort = () => control.abort();
    task.signal.addEventListener('abort', abort, {once:true});
    const timer = setTimeout(abort, 12000);
    try {
      if(task.signal.aborted) throw Error('cancelado');
      const res = await fetch(url, {signal:control.signal, mode:'cors', credentials:'omit',
        redirect:'error', referrerPolicy:'no-referrer', cache:png ? 'default' : 'no-store'});
      if(!res.ok) throw Error('rede');
      if(!png) return await res.json();
      const blob = await res.blob();
      if(blob.type !== 'image/png' || blob.size > 2e6) throw Error('imagem');
      const img = new Image(), src = URL.createObjectURL(blob);
      try {
        img.src = src;
        await img.decode();
        if(img.naturalWidth !== 512 || img.naturalHeight !== 512) throw Error('dimensão');
        return img;
      } finally { URL.revokeObjectURL(src); }
    } finally { clearTimeout(timer); task.signal.removeEventListener('abort', abort); }
  }

  // Grade regular na projeção do mapa. A API estima o tempo e a altitude nas
  // coordenadas pedidas. Os centros de célula devolvidos podem ser irregulares.
  const FIELD = 'ponto-superficie';
  const merc = lat => Math.asinh(Math.tan(lat * RAD)) / RAD;
  const inverse = y => Math.atan(Math.sinh(y * RAD)) / RAD;
  function viewport(map){
    const {lng,lat} = map.getCenter(), bounds = map.getBounds();
    const x = wrap(lng), y = merc(lat);
    const w = bounds.getEast() - bounds.getWest(), h = merc(bounds.getNorth()) - merc(bounds.getSouth());
    if(![x,y,w,h].every(Number.isFinite) || w <= 0 || h <= 0 ||
       Math.max(w,h) > 8 || Math.abs(y) + h/2 > 180) return null;
    return {x,y,w,h,spacing:.07 / Math.cos(lat * RAD)};
  }

  function regionGrid(view){
    const {x,y,w,h,spacing} = view;
    // Uma margem permite arrastar e girar sem repetir consultas a cada gesto.
    const axis = size => {
      const n = size <= 2 * spacing ? 3 : 5;
      return [n, Math.max(spacing, 1.55 * size / (n-1))];
    };
    const [nx,dx] = axis(w), [ny,dy] = axis(h);
    const width = dx * (nx-1), height = dy * (ny-1);
    const left = x - width/2, right = left + width;
    const top = clamp(y + height/2, height-180, 180), bottom = top-height;
    const north = inverse(top), south = inverse(bottom);
    return {nx,ny,dx,dy,left,right,top,bottom,
      coordinates:[[left,north],[right,north],[right,south],[left,south]]};
  }

  // Nós da grade publicada pelo Open-Meteo para WeatherNext 3. Temperaturas
  // e umidade usam 0,05°, as demais variáveis usam 0,10°. Em vistas mais amplas,
  // pular nós inteiros em vez de consultar mais locais ou criar resolução.
  function nativeGrid({x,y,w,h},res){
    const cx = wrap(Math.round(x/res)*res), cy = Math.round(inverse(y)/res)*res;
    const axis = extent => {
      const cells = Math.ceil(extent / res);
      return cells <= 1 ? [3,res] : [5,Math.ceil(cells/2)*res];
    };
    const [nx,dx] = axis(Math.abs(wrap(x-cx))+w/2);
    const [ny,stepLat] = axis(Math.max(inverse(y+h/2)-cy,cy-inverse(y-h/2)));
    const left = cx - dx*(nx-1)/2, right = left + dx*(nx-1);
    const bound = Math.floor(85.05/res + 1e-7)*res;
    const north = clamp(cy + stepLat*(ny-1)/2, -bound + stepLat*(ny-1),bound);
    const south = north - stepLat*(ny-1);
    const top = merc(north), bottom = merc(south);
    const latitudes = Array.from({length:ny},(_,i)=>north-i*stepLat);
    const offsets = latitudes.map(lat=>(top-merc(lat))/(top-bottom));
    // O centro da textura deve cair dentro de [0,1) no MapLibre, mesmo
    // com o arredondamento no antimeridiano. Preservar os nós consultados.
    const shift = clamp(cx,-180+1e-9,180-1e-9)-cx;
    return {nx,ny,dx,dy:(top-bottom)/(ny-1),left,right,top,bottom,res,latitudes,offsets,
      coordinates:[[left+shift,north],[right+shift,north],[right+shift,south],[left+shift,south]]};
  }

  function spacingKm(area){
    if(!area) return;
    const mid = inverse((area.top+area.bottom)/2);
    return [area.dx*Math.cos(mid*RAD),(inverse(area.top)-inverse(area.bottom))/(area.ny-1)]
      .map(deg=>Math.round(1111.95*deg)/10);
  }

  function covers(area, view){
    const {x,y,w,h,spacing} = view;
    const center = (area.left + area.right)/2;
    const eps = 1e-7;
    if(Math.abs(wrap(x-center)) + w/2 > (area.right-area.left)/2 + eps ||
       y+h/2 > area.top + eps || y-h/2 < area.bottom - eps) return false;
    if(area.res){
      const target = nativeGrid(view,area.res);
      return area.dx <= target.dx+eps &&
        area.latitudes[0]-area.latitudes[1] <= target.latitudes[0]-target.latitudes[1]+eps;
    }
    return area.dx <= Math.max(spacing*2,w) && area.dy <= Math.max(spacing*2,h);
  }

  // O centro fica numa malha de ~50 km. A janela espacial é independente do
  // nível de zoom, e as cinco referências reutilizam a consulta da superfície.
  const step = 50/111.195;
  function reference(view){
    const lat = Math.round(inverse(view.y)/step)*step;
    const dx = 360/Math.round(360*Math.cos(lat*RAD)/step);
    return {lat,lon:wrap(Math.round(view.x/dx)*dx),dx};
  }
  function near(ref,view){
    return Math.hypot((inverse(view.y)-ref.lat)/step,wrap(view.x-ref.lon)/ref.dx) <= 1;
  }
  function limits(points,span,mode){
    const values = [];
    let locations = 0;
    for(const p of points){
      const series = [];
      for(let t=span.first;t<span.end;t+=HOUR){
        const v = sample(p,mode,t);
        if(v != null) series.push(v);
      }
      if(series.length >= 24){ values.push(...series); locations++; }
    }
    if(locations < 3) return;
    values.sort((a,b)=>a-b);
    // Percentis da janela inteira e folga nas duas pontas. Evitar que décimos
    // de diferença pareçam contrastes extremos em uma região homogênea.
    const low = Math.floor(values[Math.floor(.05*(values.length-1))])-1;
    const high = Math.ceil(values[Math.ceil(.95*(values.length-1))])+1;
    const middle = Math.round((low+high)/2), radius = Math.max(5,middle-low,high-middle);
    return [middle-radius,middle+radius];
  }

  async function grid({area,ref,extra,span},task){
    const {nx,ny,left,top,dx,dy,res,latitudes} = area;
    const latitude = [], longitude = [];
    for(let j=0; j<ny; j++) for(let i=0; i<nx; i++){
      latitude.push((latitudes?.[j] ?? inverse(top-j*dy)).toFixed(4));
      longitude.push(wrap(left+i*dx).toFixed(4));
    }
    if(!ref.ranges && !extra){
      for(const [x,y] of [[0,0],[-1,0],[1,0],[0,-1],[0,1]]){
        latitude.push((ref.lat + step*y).toFixed(4));
        longitude.push(wrap(ref.lon + ref.dx*x).toFixed(4));
      }
    }
    const variables = res ? weatherNext : extra ? extraFields : primary;
    const params = new URLSearchParams({
      latitude, longitude, models:'best_match', hourly:variables.map(k=>PointWeather.fields[k][0]).join(','),
      timezone:'GMT', timeformat:'unixtime'
    });
    if(span.late){
      // end_hour é inclusivo. No fim da rodada não há hora extra.
      const iso = t => new Date(t).toISOString().slice(0,16);
      params.set('start_hour',iso(span.first));
      params.set('end_hour',iso(span.end-HOUR));
    } else {
      params.set('past_hours',res ? '0' : '24');
      params.set('forecast_hours','74');
    }
    if(res){
      params.set('cell_selection','nearest');
      params.set('models','google_weathernext3_ensemble_mean');
    }
    const endpoint = res ? 'https://ensemble-api.open-meteo.com/v1/ensemble' : 'https://api.open-meteo.com/v1/forecast';
    const rows = await get(endpoint + '?' + params, task);
    if(!Array.isArray(rows)) throw Error('formato');
    const points = Array(latitude.length).fill(null);
    // O provedor omite location_id para o primeiro ponto. Nunca deslocar
    // uma coluna para preencher o espaço de uma resposta ausente.
    const ids = rows.some(r => r?.location_id != null);
    if(!ids && rows.length !== points.length) throw Error('ordem');
    rows.forEach((row,i) => {
      const {latitude:y, longitude:x, hourly, hourly_units:units} = row || {};
      const k = ids ? row?.location_id ?? 0 : i;
      if(!Number.isInteger(k) || k < 0 || k >= points.length ||
         !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90 ||
         Math.hypot(wrap(x-longitude[k])*Math.cos(y*RAD), y-latitude[k]) > (res && k < nx*ny ? .002 : .5) ||
         !Array.isArray(hourly?.time) || units?.time !== 'unixtime' || row.utc_offset_seconds !== 0 ||
         hourly.time.some((v,j,a) => !Number.isSafeInteger(v) || v % 3600 || (j > 0 && v <= a[j-1]))) return;
      points[k] = {hourly,units};
    });
    const samples = points.slice(0,nx*ny);
    if(!samples.some(Boolean)) throw Error('grade');
    if(!ref.ranges && !extra){
      const refs = points.slice(nx*ny);
      const regional = Math.min(dx*(nx-1),dy*(ny-1)) >= step / Math.cos(ref.lat*RAD);
      const ranges = {};
      for(const mode of temperatures){
        ranges[mode] = limits(refs,span,mode);
        if(!ranges[mode] && regional) ranges[mode] = limits(samples,span,mode);
      }
      if(temperatures.some(k => ranges[k])) ref.ranges = ranges;
    }
    return samples;
  }

  function sample(point, mode, t){
    if(!point) return null;
    const {hourly,units} = point;
    const [field,unit,min,max,offset=0] = PointWeather.fields[mode];
    const i = hourly.time.indexOf((t+offset)/1000);
    const v = hourly[field]?.[i];
    if(i < 0 || units[field] !== unit || !Array.isArray(hourly[field]) ||
       hourly[field].length !== hourly.time.length || !Number.isFinite(v) || v < min || v > max) return null;
    return mode === 'vis' ? v/1000 : v;
  }

  // A régua e a superfície usam as mesmas cores. Mantemos a escala no tempo.
  const scales = {
    rain: [[0,'#d2edf3'],[.1,'#90daf9'],[.5,'#4bb5f4'],[2,'#2168df'],[6,'#472da9'],[15,'#b51d78']],
    wind: [[0,'#cbefd0'],[8,'#66d6bf'],[15,'#19aecf'],[25,'#206ed1'],[45,'#753fbc'],[70,'#b01e73']],
    gust: [[0,'#cbefd0'],[20,'#4bd8be'],[40,'#1592d3'],[60,'#8341bb'],[90,'#b01e44']],
    humid: [[0,'#b95c37'],[25,'#ecaf52'],[50,'#bce1b0'],[75,'#25b9db'],[100,'#2543ac']],
    cloud: [[0,'#29a5ff'],[25,'#88cdf6'],[50,'#eef2f5'],[75,'#929fb3'],[100,'#404b61']],
    uv: [[0,'#239969'],[3,'#f3d840'],[6,'#f29533'],[8,'#d42e47'],[11,'#843ea6']],
    vis: [[0,'#a52d54'],[1,'#e87932'],[5,'#efcb67'],[10,'#79daca'],[30,'#3092c1']],
    pressure: [[970,'#673aa4'],[990,'#3f8cda'],[1010,'#a2ded0'],[1025,'#f9c758'],[1040,'#b94842']],
    snow: [[0,'#e6f4fa'],[.1,'#91e0ec'],[1,'#4599df'],[3,'#554cbf'],[5,'#911473']],
    dir: [[0,'#4264cf'],[90,'#28b9a9'],[180,'#eb9f36'],[270,'#b83e8b'],[360,'#4264cf']]
  };
  const temperatureColors = ['#385bbb','#40a4df','#51c9b0','#ffe681','#ffac44','#ee6534','#b62853'];
  function scale(mode,range){
    const temp = temperatures.includes(mode);
    if(temp ? !range : !Object.hasOwn(scales,mode)) return;
    const stops = temp ? temperatureColors.map((hex,i)=>
      [range[0]+(range[1]-range[0])*i/(temperatureColors.length-1),hex]) : scales[mode];
    const tick = Math.floor((stops.length-1)/2);
    return {
      palette:stops.map(([at,hex]) => [at,...hex.slice(1).match(/../g).map(x=>parseInt(x,16))]),
      gradient:'linear-gradient(to right,' + stops.map(s=>s[1]).join(',') + ')',
      position:100*tick/(stops.length-1),
      labels:mode === 'dir' ? ['N','L','S','O','N'] :
        mode === 'pressure' ? ['≤970','1010','≥1040'] :
        mode === 'humid' || mode === 'cloud' ? [0,50,100] :
        temp ? ['≤'+range[0],stops[tick][0],'≥'+range[1]] :
        [stops[0][0],String(stops[tick][0]).replace('.',','),stops.at(-1)[0] + '+']
    };
  }
  function paint(ctx, {points,area:{nx,ny,offsets}}, mode, t, palette){
    const values = points.map(p => sample(p,mode,t));
    // Interpolar vetores unitários evita que 359° e 1° produzam vento sul.
    const direction = mode === 'dir';
    const east = direction && values.map(v=>Math.sin(v*RAD));
    const north = direction && values.map(v=>Math.cos(v*RAD));
    const size = ctx.canvas.width;
    const image = ctx.createImageData(size,size), out = image.data;
    let valid = 0;
    // Interpolar a grandeza física antes de colorir. Sem os quatro vizinhos
    // a célula continua transparente. Nenhuma extrapolação ou chuva inventada.
    for(let j=0; j<ny-1; j++) for(let i=0; i<nx-1; i++){
      const k = j*nx+i;
      const a=values[k], b=values[k+1], c=values[k+nx], d=values[k+nx+1];
      if(![a,b,c,d].every(Number.isFinite)) continue;
      valid++;
      const w = size/(nx-1);
      const start = (offsets?.[j] ?? j/(ny-1))*size;
      const end = (offsets?.[j+1] ?? (j+1)/(ny-1))*size;
      for(let y=Math.round(start); y<Math.round(end); y++){
        const v = (y+.5-start)/(end-start);
        const l = a+(c-a)*v, r = b+(d-b)*v;
        let el,er,nl,nr;
        if(direction){
          el = east[k]*(1-v)+east[k+nx]*v;
          er = east[k+1]*(1-v)+east[k+nx+1]*v;
          nl = north[k]*(1-v)+north[k+nx]*v;
          nr = north[k+1]*(1-v)+north[k+nx+1]*v;
        }
        let p = 4*(y*size+i*w);
        for(let x=0; x<w; x++){
          const u = (x+.5)/w;
          let z = l+(r-l)*u;
          if(direction){
            const e = el+(er-el)*u, n = nl+(nr-nl)*u;
            if(e*e+n*n < .0025){ p+=4; continue; }
            z = (360+Math.atan2(e,n)/RAD)%360;
          }
          let n=1;
          while(n < palette.length-1 && z > palette[n][0]) n++;
          const low=palette[n-1], high=palette[n], f=clamp((z-low[0])/(high[0]-low[0]),0,1);
          for(let k=1;k<=3;k++) out[p++] = low[k]+(high[k]-low[k])*f;
          out[p++] = mode === 'rain' ? 95 + 110*clamp(z/.35,0,1) : 166;
        }
      }
    }
    ctx.putImageData(image,0,0);
    return {valid,partial:valid < (nx-1)*(ny-1)};
  }

  // https://www.rainviewer.com/api/weather-maps-api.html
  // Exibe apenas mosaicos passados, recentes e consecutivos. Um salto na
  // sequência não pode parecer uma mudança de velocidade da chuva.
  function timeline(data){
    if(data?.host !== HOST || !Number.isSafeInteger(data.generated) ||
       !fresh(data.generated * 1000) || !Array.isArray(data.radar?.past)) return [];
    const times = new Map();
    for(const item of data.radar.past){
      if(Number.isSafeInteger(item?.time) && item.time <= data.generated &&
         typeof item.path === 'string' && /^\/v2\/radar\/[0-9a-f]{8,64}$/.test(item.path))
        times.set(item.time * 1000, item.path);
    }
    const list = [...times].sort((a,b) => a[0] - b[0]).slice(-6);
    if(!fresh(list.at(-1)?.[0])) return [];
    for(let i = list.length - 1; i > 0; i--){
      if(list[i][0] - list[i-1][0] !== 10 * MIN) return list.slice(i);
    }
    return list;
  }

  // Um mosaico por quadro, centrado em coordenadas arredondadas a meio grau.
  // Cada lado ocupa 1/2^z do mundo Web Mercator, mesmo no tamanho de 512 px.
  function region(map, {lat, lon}){
    const {clientWidth:w, clientHeight:h} = map.getContainer();
    const z = clamp(Math.floor(map.getZoom() - Math.log2(Math.max(w,h) / 512) - .5), 3, 7);
    const x = clamp(Math.round(lon * 2) / 2, -179.5, 179.5), y = Math.round(lat * 2) / 2;
    const half = 180 / 2 ** z;
    const edge = d => Math.atan(Math.sinh(Math.asinh(Math.tan(y * RAD)) + d * RAD)) / RAD;
    const n = edge(half), s = edge(-half);
    return {path:'/512/' + z + '/' + y.toFixed(1) + '/' + x.toFixed(1),
      coordinates:[[x-half,n],[x+half,n],[x+half,s],[x-half,s]]};
  }

  function create(map, callback){
    let state, current, task, expiry, closed = false, last, timer;
    const cache = {grid:[],references:[]};
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const surface = document.createElement('canvas');
    surface.width = surface.height = 256;
    const field = surface.getContext('2d');
    let ready = !!map.getStyle()?.layers;

    function publish(text, frames = [], status = ''){
      const key = text + '|' + frames.join(',') + '|' + status;
      if(key === last || closed) return;
      last = key;
      callback({text,frames,status});
    }

    function remove(id){
      if(!map.getStyle()) return;
      if(map.getLayer(id)) map.removeLayer(id);
      if(map.getSource(id)) map.removeSource(id);
    }

    function drawGrid(){
      if(!ready) return;
      const {mode,t,zone} = state;
      const [,rawUnit,,,offset] = PointWeather.fields[mode];
      const unit = mode === 'vis' ? 'km' : rawUnit;
      const kind = t < nowHour() ? 'Estimativa' : 'Previsão';
      const range = (mode === 'temp' && state.fixedRange) || current.ref.ranges?.[mode];
      const stampKey = mode + '/' + t + '/' + range;
      const style = scale(mode,range);
      if(!style){
        remove(FIELD);
        publish('Sem temperaturas suficientes para definir a escala regional.', [], 'unavailable');
        return;
      }
      let source = map.getSource(FIELD);
      if(!source || current.painted !== stampKey){
        const {valid,partial} = paint(field,current,mode,t,style.palette);
        if(!valid){
          remove(FIELD);
          publish('Open-Meteo · Sem dados suficientes para colorir esta hora.', [], 'unavailable');
          return;
        }
        current.painted = stampKey;
        current.partial = partial;
        if(!source){
          // Símbolos (ruas e nomes das localidades) ficam sobre as cores.
          const before = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
          map.addSource(FIELD,{type:'canvas',canvas:surface,coordinates:current.area.coordinates,animate:false});
          map.addLayer({id:FIELD,type:'raster',source:FIELD,
            paint:{'raster-fade-duration':0,'raster-resampling':'linear'}},before);
        } else {
          source.play();
          source.pause();
        }
      }
      publish((current.area.res ? 'WeatherNext 3 · Média · ' : 'Open-Meteo · ') + kind + ' regional · ' + stamp(t,zone,!!offset) +
        ' · ' + FIELDS[mode] + (unit ? ' (' + unit + ')' : '') + (current.partial ? ' · Há áreas sem dados.' : ''), [], current.partial ? 'partial' : 'field');
    }

    function drawRadar(){
      if(!ready) return;
      const {frames, mask, coordinates} = current;
      const [t,img] = frames.find(([time]) => time === state.t) || frames.at(-1);
      ctx.clearRect(0,0,512,512);
      ctx.drawImage(img,0,0);
      if(mask){
        ctx.globalAlpha = .32;
        ctx.drawImage(mask,0,0);
        ctx.globalAlpha = 1;
      }
      const source = map.getSource(RADAR);
      if(!source){
        const before = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
        map.addSource(RADAR, {type:'canvas', canvas, coordinates, animate:false});
        map.addLayer({id:RADAR, type:'raster', source:RADAR,
          paint:{'raster-opacity':.8,'raster-fade-duration':0}}, before);
      } else {
        source.play();
        source.pause();
      }
      const [[w,n],,[e,s]] = coordinates, bounds = map.getBounds();
      const delta = 360 * Math.round((bounds.getCenter().lng - (e+w)/2) / 360);
      const outside = bounds.getWest() < w+delta || bounds.getEast() > e+delta ||
        bounds.getNorth() > n || bounds.getSouth() < s;
      const coverage = mask ? 'Cinza sem cobertura indicada.' : 'Cobertura desconhecida.';
      const key = outside ? 'Imagem limitada à região do ponto. Aproxime o mapa ou volte ao ponto.' :
        'dBZ azul 20–30, laranja 40, vermelho 50 · ' + coverage;
      publish('RainViewer · Mosaico ' + stamp(t,state.zone) + ' · ' + key, frames.map(f => f[0]));
    }

    function clear(){
      if(!current) return;
      clearTimeout(timer);
      clearTimeout(expiry);
      task?.abort();
      remove(current.kind === 'radar' ? RADAR : FIELD);
      current = null;
    }

    function show(){
      if(current.points) drawGrid();
      else if(current.frames){
        clearTimeout(expiry);
        const at = current.frames.at(-1)[0];
        if(!fresh(at)){
          clear();
          publish('RainViewer · O mosaico expirou. Reabra o radar para atualizar.');
          return;
        }
        expiry = setTimeout(show, at + 30 * MIN - Date.now());
        drawRadar();
      }
    }

    async function load(entry, job){
      const radar = entry.kind === 'radar';
      if(radar) publish('RainViewer · Buscando mosaicos recentes…');
      try {
        if(radar){
          const seq = timeline(await get(API,job));
          if(job.signal.aborted) return;
          if(!seq.length){
            entry.failed = true;
            publish('RainViewer · Sem mosaicos recentes.');
            return;
          }
          const {path, coordinates} = region(map,state);
          const tile = p => get(HOST + p + path + '/2/0_0.png', job, true);
          const [time, latest] = seq.pop();
          const [image, mask] = await Promise.all([tile(latest),
            get(HOST + '/v2/coverage/0' + path + '/0/0_0.png', job, true).catch(() => null)]);
          if(job.signal.aborted) return;
          Object.assign(entry, {coordinates, mask, frames:[[time,image]]});
          show();
          const frames = entry.frames.slice();
          while(seq.length && !job.signal.aborted){
            const [t, p] = seq.pop();
            const img = await tile(p).catch(() => null);
            if(!img) break;
            frames.unshift([t,img]);
          }
          entry.frames = frames;
        } else entry.points = await grid(entry,job);
        if(job.signal.aborted) return;
        if(radar) cache.radar = entry;
        else {
          cache.grid = [entry,...cache.grid.slice(0,4)];
          if(entry.ref.ranges) cache.references = [entry.ref,...cache.references.filter(r=>r!==entry.ref).slice(0,7)];
        }
        show();
      } catch (_) {
        if(job.signal.aborted) return;
        job.abort();
        entry.failed = true;
        publish(radar ? 'RainViewer · Radar indisponível.' : 'Cores indisponíveis. Tente de novo em Camadas.', [], 'unavailable');
      }
    }

    function set(next,refresh = false){
      if(closed) return;
      state = next;
      const {mode,t,lat,lon} = state;
      const kind = mode === 'radar' ? 'radar' : Object.hasOwn(FIELDS,mode) ? 'grid' : '';
      const view = kind === 'grid' && viewport(map);
      const hour = nowHour();
      const wn = state.wn && t >= hour;
      const span = kind === 'grid' && forecastWindow(hour,t,wn);
      let message = '';
      if(!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>85 || Math.abs(lon)>180)
        message = 'Camada indisponível nesta região.';
      else if(kind === 'radar' && Math.abs(lat) > 70)
        message = 'RainViewer · Fora da região atendida.';
      else if(kind === 'grid' && (!Number.isSafeInteger(t) || t%HOUR || t < hour-24*HOUR))
        message = 'O histórico em cores cobre as últimas 24 horas.';
      else if(kind === 'grid' && t + (PointWeather.fields[mode][4] || 0) >= span.limit)
        message = 'Sem previsão para esta hora no fim do período disponível.';
      else if(kind === 'grid' && !view)
        message = 'Aproxime o mapa para ver a previsão regional.';
      if(!kind || message){
        clear();
        publish(message,[],message ? 'unavailable' : '');
        return;
      }
      const res = kind === 'grid' && wn ? (fine.includes(mode) ? .05 : .1) : undefined;
      const extra = !res && extraFields.includes(mode);
      const key = [kind,lat,lon].join('/');
      const isValid = entry => entry?.kind === kind && entry.at <= Date.now() && (kind === 'radar'
        ? entry.key === key && Date.now()-entry.at < 5*MIN
        : entry.extra === extra && entry.area.res === res && entry.hour === hour &&
          entry.span.late === span.late && Date.now()-entry.at < 30*MIN && covers(entry.area,view));
      if(isValid(current)){ show(); return; }
      clear();
      // Uma resposta HTTP 200 pode ter lacunas ou unidades incompatíveis.
      // Na atualização explícita, não recuperar a mesma grade nem outra
      // anterior que cubra a vista. Preservar outros períodos e fontes.
      if(refresh && kind === 'grid') cache.grid = cache.grid.filter(entry => !isValid(entry));
      const cached = kind === 'grid' ? cache.grid.find(isValid) : cache.radar;
      if(isValid(cached)){
        current = cached;
        show();
        return;
      }
      current = {kind,key,extra,at:Date.now(),hour,span,area:view && (res ? nativeGrid(view,res) : regionGrid(view))};
      task = new AbortController();
      if(kind === 'radar') load(current,task);
      else {
        // A escala sobrevive à troca de janela e de modelo. Ao abrir o mapa
        // já em uma data distante, as referências vêm do período consultado.
        current.ref = cache.references.find(r => r.hour <= hour && hour-r.hour < 6*HOUR && near(r,view) &&
          (!temperatures.includes(mode) || r.ranges?.[mode])) ||
          {...reference(view),hour};
        publish('Buscando previsão regional…',[],'loading');
        timer = setTimeout(() => load(current,task), 350);
      }
    }

    function styleReady(){
      ready = true;
      if(current) show();
    }
    function moved(){
      if(current?.frames) show();
      else if(state && Object.hasOwn(FIELDS,state.mode)) set(state);
    }
    map.on('style.load',styleReady);
    map.on('moveend',moved);
    map.on('resize',moved);
    function destroy(){
      if(closed) return;
      closed = true;
      map.off('style.load',styleReady);
      map.off('moveend',moved);
      map.off('resize',moved);
      clear();
    }
    function retry({force = false} = {}){
      // Somente o botão Atualizar força uma grade já recebida. Uma consulta
      // em andamento continua atendendo toques repetidos.
      if(!closed && (current?.failed || (force && current?.points))){
        clear();
        set(state,true);
      }
    }
    return {set,destroy,retry,temperatureRange:(mode='temp') => current?.ref?.ranges?.[mode],spacing:() => spacingKm(current?.area)};
  }
  return {create,scale,weatherNext};
})();
