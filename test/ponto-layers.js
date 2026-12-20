/* MapLibre real no Chromium, sem chamadas externas. As imagens de cores
   sólidas permitem conferir qual quadro chegou à textura do mapa. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');
const H = 3600000, now = Date.UTC(2027,0,2,2);

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    (!fs.existsSync(chromium.executablePath()) && fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.setContent('<div id="map" style="width:320px;height:290px"></div>');
    const root = __dirname + '/../', lib = root + 'node_modules/maplibre-gl/dist/maplibre-gl';
    await page.addStyleTag({path:lib + '.css'});
    await page.addScriptTag({path:lib + '.js'});
    for(const file of ['time','weather','layers'])
      await page.addScriptTag({path:root + 'src/ponto/' + file + '.js'});
    await page.evaluate(async ({now,H})=>{
      const map = window.m = new maplibregl.Map({container:'map', center:[-43,-23], zoom:9,
        canvasContextAttributes:{preserveDrawingBuffer:true},
        style:{version:8,sources:{},layers:[{id:'base',type:'background'}]}});
      window.mapErrors = [];
      map.on('error', e => mapErrors.push(String(e.error)));
      await map.once('load');
      const point = {lat:-23,lon:-43,zone:'America/Sao_Paulo',t:now};
      const layers = window.layers = PointLayers.create(map, data => window.statusLayer = data);
      window.setLayer = (mode, changes) => layers.set({...point,mode,...changes});
      let clock = now + 5*60000;
      Date.now = () => clock;
      window.advance = () => { clock += 31*60000; };
      window.changeDate = ts => { now = ts; clock = ts + 5*60000; };
      window.calls = [];
      const png = async color => {
        const c = document.createElement('canvas');
        c.width = c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = color;
        ctx.fillRect(0,0,512,512);
        return new Promise(r => c.toBlob(r));
      };
      const [red,blue,empty] = await Promise.all(['red','blue','transparent'].map(png));
      window.fetch = async (url, opts) => {
        const u = new URL(url), q = u.searchParams;
        calls.push(url);
        if(opts.credentials !== 'omit' || opts.referrerPolicy !== 'no-referrer') throw Error('privacidade');
        if(['api.open-meteo.com','ensemble-api.open-meteo.com'].includes(u.hostname)){
          if(window.offline) throw Error('sem conexão');
          if(window.hold) return new Promise((_,fail) => opts.signal.addEventListener('abort',()=>{
            window.cancelled = true;
            fail(Error('cancelado'));
          }));
          const longitude = q.get('longitude').split(',').map(Number);
          const requested = q.get('hourly').split(',');
          if (q.has('start_hour')) {
            const start = Date.parse(q.get('start_hour')+'Z'), last = Date.parse(q.get('end_hour')+'Z');
            const time = Array.from({length:(last-start)/H+1}, (_,i)=>(start+i*H)/1000);
            const fields = {
              precipitation:['mm',time.map((_,i)=>i === 1 ? 5 : i === 2 ? window.fillRain ?? null : 2.5)],
              temperature_2m:['°C',time.map((_,i)=>i%2 ? 22 : 12)],
              cloud_cover:['%',time.map(()=>60)],
              relative_humidity_2m:['%',time.map(()=>80)],
              visibility:['m',time.map(()=>4000)]
            };
            return Response.json(q.get('latitude').split(',').map((lat,i)=>{
              const hourly = {time}, hourly_units = {time:'unixtime'};
              for(const k of requested) if(fields[k]) [hourly_units[k],hourly[k]]=fields[k];
              if(window.badUnit && !i) hourly_units.precipitation = 'in';
              return {location_id:i || undefined,latitude:+lat,longitude:longitude[i],
                utc_offset_seconds:0,hourly,hourly_units};
            }));
          }
          const rows = q.get('latitude').split(',').map((lat,i) => {
            // A posição 1 é o instante escolhido, a 2 é o fim da sua hora.
            const fields = {
              precipitation:['mm',[3,1,2.5,0,null]],
              temperature_2m:['°C',[7,15+i%5*5,34,15,20]],
              wind_speed_10m:['km/h',[0,12,15,33,5]],
              wind_direction_10m:['°',[90,i%2 ? 1 : 359,180,270,361]],
              cloud_cover:['%',[0,70,101,20,0]],
              relative_humidity_2m:['%',[10,40,-1,60,78]],
              apparent_temperature:['°C',[15,22,26,33,16]],
              dew_point_2m:['°C',[-5,-2,4,10,7]],
              pressure_msl:['hPa',[1002,1013,799,1014,1000]],
              wind_gusts_10m:['km/h',[5,null,45,9,601]],
              uv_index:['',[3,null,8,0,51]],
              visibility:['m',[2000,500,-1,7000,13000]],
              snowfall:['cm',[0,null,1.5,0,-1]]
            };
            const hourly = {time:[-1,0,1,2,3,72,73].map(k=>(now+k*H)/1000)};
            const hourly_units = {time:'unixtime'};
            // Uma consulta não pode fornecer por engano variáveis de outro grupo.
            for (const name of requested) {
              if (fields[name]) {
                const [unit,series] = fields[name];
                hourly_units[name] = unit;
                hourly[name] = series.concat(name==='precipitation' ? [0,2.5] : [null,null]);
              }
            }
            return {location_id:i || undefined, latitude:+lat, longitude:longitude[i],
              utc_offset_seconds:0, hourly_units, hourly};
          });
          if (requested.includes('temperature_2m') && [30,20,14].includes(rows.length)) {
            for(const p of rows.slice(-5)) {
              const base = window.referenceBase ?? 25;
              p.hourly.time = Array.from({length:97}, (_,i)=>(now+(i-24)*H)/1000);
              p.hourly.temperature_2m = p.hourly.time.map((_,i)=> base + (i%2 ? 8 : -8));
              if (requested.includes('apparent_temperature'))
                p.hourly.apparent_temperature = p.hourly.temperature_2m.map(t=>t+3);
              if (requested.includes('dew_point_2m'))
                p.hourly.dew_point_2m = p.hourly.temperature_2m.map(t=>t-27);
            }
          }
          if (requested.includes('precipitation')) {
            rows[0].hourly_units.precipitation = 'in';
            rows[1].hourly.precipitation[2] = null;
          }
          if (requested.includes('visibility')) rows[0].hourly_units.visibility = 'km';
          if (requested.includes('cloud_cover')) rows[0].hourly_units.cloud_cover = 'fraction';
          rows.push(rows[2]);
          return Response.json(rows.reverse());
        }
        if(u.hostname === 'api.rainviewer.com'){
          const generated = now/1000 + (window.freshRadar ? 31*60 : 0);
          const past = Array.from({length:8},(_,i) => ({time:generated-i*600,path:'/v2/radar/fedcba0'+i}));
          past.push(past[0],{time:generated+600,path:'/v2/radar/deadbeef'},
            {time:generated-1,path:'//bad.invalid/image'});
          if(window.gap) past.splice(2,1);
          return Response.json({generated,host:'https://tilecache.rainviewer.com',radar:{past,nowcast:past}});
        }
        if(u.hostname !== 'tilecache.rainviewer.com') throw Error('URL desconhecida');
        if(u.pathname.includes('/coverage/')) return new Response(empty);
        return new Response(u.pathname.includes('fedcba00') ? red : blue);
      };
    },{now,H});

    const set = (mode, changes) => page.evaluate(([m,o])=>setLayer(m,o),[mode,changes]);
    const text = () => page.evaluate(()=>statusLayer.text);
    const calls = () => page.evaluate(()=>calls);
    const surface = 'ponto-superficie';
    const wait = () => page.waitForFunction(id => !!m.getSource(id),surface);
    const active = () => page.evaluate(id => !!m.getSource(id),surface);
    const sample = (x,y) => page.evaluate(([id,x,y])=>{
      const ctx=m.getSource(id).getCanvas().getContext('2d');
      return [...ctx.getImageData(x,y,1,1).data];
    },[surface,x,y]);
    // Conferir valores em unidades de exibição contra a própria régua da
    // camada. O canvas premultiplica alfa e pode arredondar os canais.
    async function color(mode,value,x=151,y=145) {
      const palette = await page.evaluate(m=>PointLayers.scale(m,layers.temperatureRange(m)).palette,mode);
      const n = palette.findIndex(([v],i)=>i && v>=value);
      const hi = n<0 ? palette.length-1 : n;
      const a=palette[hi-1], b=palette[hi];
      const f = Math.max(0,Math.min(1,(value-a[0])/(b[0]-a[0])));
      const pixel=await sample(x,y);
      assert.ok(pixel[3]>0,mode+' sem cor');
      for(let i=1;i<=3;i++)
        assert.ok(Math.abs(pixel[i-1]-(a[i]+(b[i]-a[i])*f))<=2,mode+' '+value+' · '+pixel);
    }
    await set('off');
    await set('rain',{t:now-25*H});
    assert.match(await text(),/24 horas/);
    assert.deepEqual(await calls(),[]);

    await set('rain');
    await wait();
    const q = new URL((await calls())[0]).searchParams;
    assert.equal(q.get('latitude').split(',').length,30);
    assert.equal(q.get('models'),'best_match');
    assert.equal(q.get('forecast_hours'),'74');
    assert.equal(q.get('past_hours'),'24');
    assert.ok(!q.has('start_hour') && !q.has('end_hour'));
    assert.match(await text(),/Open-Meteo.*01\/01.*23:00–00:00.*mm/);
    assert.equal(await page.locator('.ponto-amostras').count(),0);
    assert.equal((await sample(45,45))[3],0,'unidade incorreta não vira zero');
    assert.equal((await sample(85,45))[3],0,'lacuna não vira zero');
    const rain=await sample(136,137);
    assert.ok(rain[2]>170 && rain[0]<65,'2,5 mm do fim da hora');
    await set('rain',{t:now+H});
    const dry=await sample(136,137);
    assert.ok(dry[0]>150 && dry[3]>0 && dry[3]<rain[3]);
    await set('rain',{t:now+2*H});
    assert.ok(!await active());
    assert.match(await text(),/Sem dados/);
    await set('temp',{t:now-H});
    assert.match(await text(),/Estimativa.*°C/);
    const range = () => page.evaluate(()=>layers.temperatureRange());
    assert.deepEqual(await range(),[16,34]);
    await set('temp');
    assert.deepEqual(await range(),[16,34]);
    const left=await sample(15,120), right=await sample(245,120);
    assert.ok(left[0]<left[2] && right[0]>right[2],'orientação oeste/leste mantida');
    const ramp = await page.evaluate(id=>{
      const ctx=m.getSource(id).getCanvas().getContext('2d');
      const px=ctx.getImageData(0,130,256,1).data;
      const colors=new Set();
      let jump=0;
      for(let i=4;i<px.length;i+=4){
        colors.add(px.slice(i,i+3).join(','));
        for(let k=i;k<i+3;k++) jump=Math.max(jump,Math.abs(px[k]-px[k-4]));
      }
      return {n:colors.size,jump};
    },surface);
    assert.ok(ramp.n>200 && ramp.jump<=8,JSON.stringify(ramp));
    await set('temp',{fixedRange:[10,24]});
    const fixedColor = await sample(15,120);
    assert.notDeepEqual(fixedColor,left);
    await set('temp');
    assert.deepEqual(await sample(15,120),left);
    await set('wind');
    assert.match(await text(),/km\/h/);
    assert.notDeepEqual(await sample(15,120),left);
    // A direção é circular. Os vizinhos alternam os dois lados do norte.
    await set('dir');
    const north=await sample(32,32);
    assert.ok(north[3]>0 && [0x42,0x64,0xcf].every((v,i)=>Math.abs(v-north[i])<=2),
      '359° e 1° devem resultar em norte, não sul · '+north);
    await set('dir',{t:now+3*H});
    assert.ok(!await active(),'361° não pode ser exibido como 1°');
    await set('cloud');
    await color('cloud',70);
    assert.equal((await sample(16,16))[3],0,'fração não é porcentagem');
    await set('cloud',{t:now+H});
    assert.ok(!await active(),'101% de nuvens é inválido');
    await set('humid');
    await color('humid',40);
    await set('humid',{t:now+H});
    assert.ok(!await active(),'umidade negativa é inválida');
    await set('pressure');
    await color('pressure',1013);
    await set('pressure',{t:now+H});
    assert.ok(!await active(),'pressão de 799 hPa fora da faixa configurada');
    await set('gust');
    await color('gust',45);
    assert.match(await text(),/23:00–00:00.*km\/h/);
    await set('gust',{t:now+2*H});
    assert.ok(!await active(),'rajada acima do limite é inválida');
    await set('feel');
    assert.deepEqual(await page.evaluate(()=>layers.temperatureRange('feel')),[19,37]);
    await color('feel',22);
    await set('dew');
    assert.deepEqual(await page.evaluate(()=>layers.temperatureRange('dew')),[-11,7]);
    await color('dew',-2);
    assert.equal((await calls()).length,1,'nuvens, umidade e direção compartilham a consulta inicial');
    await set('wind');
    await page.evaluate(()=>{ m.jumpTo({bearing:32}); });
    assert.ok(await active());
    await page.evaluate(()=>{ window.referenceBase = 10; m.jumpTo({center:[-45,-21],zoom:10}); });
    assert.ok(!await active(),'mover além da borda remove os dados antigos');
    await wait();
    assert.equal((await calls()).length,2);
    assert.deepEqual(await range(),[1,19]);
    await page.evaluate(()=>{ m.jumpTo({center:[-43,-23],zoom:9,bearing:0}); });
    await set('off');
    assert.ok(!await active());
    await set('temp');
    assert.deepEqual(await range(),[16,34]);
    assert.equal((await calls()).length,2,'hora, variável, voltar à área e giro reutilizam a consulta');

    await set('radar',{t:null});
    await page.waitForFunction(()=>statusLayer.frames.length===6);
    const frames = await page.evaluate(()=>statusLayer.frames);
    assert.deepEqual(frames, Array.from({length:6},(_,i) => now-(5-i)*600000));
    assert.ok(!await active());
    assert.match(await text(),/RainViewer.*23:00.*dBZ.*Cinza/);
    const urls = await calls();
    assert.equal(urls.length,10);
    assert.equal(new Set(urls).size,10);
    assert(urls.slice(3).every(url=>url.includes('/512/7/-23.0/-43.0/')));
    const pixel = () => page.evaluate(async ()=>{
      m.triggerRepaint();
      await m.once('idle');
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.drawImage(m.getCanvas(),0,0);
      return [...ctx.getImageData(140,130,1,1).data];
    });
    assert((await pixel())[0]>150);
    await set('radar',{t:frames[0]});
    assert((await pixel())[2]>150);
    assert.match(await text(),/22:10/);
    await page.evaluate(()=>{ m.jumpTo({center:[-50,-23]}); });
    assert.match(await text(),/limitada à região/);
    await page.evaluate(()=>{ m.jumpTo({center:[-43,-23]}); });
    assert.match(await text(),/22:10.*dBZ/);
    assert.equal((await calls()).length,10);
    await set('off');
    assert(await page.evaluate(()=>!m.getSource('ponto-radar')));
    await page.evaluate(()=>{ window.gap = true; });
    await set('radar',{lat:-22.4});
    await page.waitForFunction(()=>statusLayer.frames.length===2);
    await page.evaluate(()=>advance());
    await set('radar');
    await page.waitForFunction(()=>statusLayer.text.includes('Sem mosaicos'));
    assert(await page.evaluate(()=>!m.getSource('ponto-radar') && !statusLayer.frames.length));
    await page.evaluate(()=>{ window.freshRadar=true; layers.retry(); });
    await page.waitForFunction(()=>statusLayer.frames.length===2);
    assert(await page.evaluate(()=>!!m.getSource('ponto-radar')),'radar sem quadros pode ser atualizado');

    await page.evaluate(()=>{ window.offline=true; });
    await set('temp');
    await page.waitForFunction(()=>statusLayer.status==='unavailable');
    assert.ok(!await active());
    await page.evaluate(()=>{ window.offline=false; layers.retry(); });
    await wait();
    const beforeExtra = (await calls()).length;
    await set('uv');
    await wait();
    const extras = new URL((await calls()).at(-1)).searchParams.get('hourly').split(',');
    for(const field of ['uv_index','visibility','snowfall']) assert.ok(extras.includes(field),field);
    assert.equal((await calls()).length,beforeExtra+1,'segundo grupo só sob demanda');
    await color('uv',8);
    await set('uv',{t:now+H});
    await color('uv',0);
    await set('uv',{t:now+2*H});
    assert.ok(!await active(),'índice UV 51 acima do máximo aceito');
    await set('vis');
    await color('vis',.5);
    assert.equal((await sample(16,16))[3],0,'origem da visibilidade deve ser em metros');
    await set('vis',{t:now+H});
    assert.ok(!await active(),'visibilidade negativa é inválida');
    await set('snow');
    await color('snow',1.5);
    await set('snow',{t:now+2*H});
    assert.ok(!await active(),'neve negativa é inválida');
    await set('temp');
    await wait();
    assert.equal((await calls()).length,beforeExtra+1,'UV, neve e visibilidade reutilizam o segundo grupo sem invalidar a grade inicial');
    await page.evaluate(()=>{ m.jumpTo({center:[179.99,2],zoom:11}); });
    await wait();
    const longs = new URL((await calls()).at(-1)).searchParams.get('longitude').split(',').map(Number);
    assert.ok(longs.some(x=>x>179) && longs.some(x=>x< -179));
    await set('temp',{wn:true});
    await wait();
    const experiment = new URL((await calls()).at(-1));
    assert.equal(experiment.hostname,'ensemble-api.open-meteo.com');
    assert.equal(experiment.searchParams.get('models'),'google_weathernext3_ensemble_mean');
    assert.equal(experiment.searchParams.get('past_hours'),'0');
    assert.equal(experiment.searchParams.get('cell_selection'),'nearest');
    const spacing = async () => page.evaluate(()=>layers.spacing());
    const resolution = await spacing();
    assert.ok(resolution.every(n=>n>=5 && n<6),resolution.join(','));
    assert.match(await text(),/WeatherNext 3/);
    const fineCount = (await calls()).length;
    await set('humid',{wn:true});
    await wait();
    await color('humid',40);
    assert.equal((await calls()).length,fineCount,'umidade usa a grade de 0,05° do WeatherNext');
    await set('wind',{wn:true});
    await wait();
    assert.ok((await spacing()).every(n=>n>10 && n<12));
    const count = (await calls()).length;
    await set('cloud',{wn:true});
    await wait();
    await color('cloud',70);
    await set('rain',{wn:true});
    await wait();
    assert.equal((await calls()).length,count,'nuvens, vento e chuva compartilham a grade de 0,10° do WeatherNext');
    await set('temp',{wn:true,t:now-H});
    await wait();
    assert.doesNotMatch(await text(),/WeatherNext/);
    assert.match(await text(),/Estimativa/);

    // O total da hora +72 termina na marca de +73, comum às duas janelas.
    const beforeLate = (await calls()).length;
    const regionalRange = await range();
    const day = Math.floor(now/(24*H))*24*H;
    const mainEnd = day+16*24*H, wnEnd = day+15*24*H;
    const late = now+73*H;
    const checkLate = async wn => {
      const url = new URL((await calls()).at(-1)), params = url.searchParams;
      assert.equal(url.hostname,wn ? 'ensemble-api.open-meteo.com' : 'api.open-meteo.com');
      assert.equal(params.get('models'),wn ? 'google_weathernext3_ensemble_mean' : 'best_match');
      assert.equal(Date.parse(params.get('start_hour')+'Z'),late);
      assert.equal(Date.parse(params.get('end_hour')+'Z'),(wn ? wnEnd : mainEnd)-H);
      assert.ok(!params.has('forecast_hours') && !params.has('past_hours'));
    };
    await set('rain',{t:late-H});
    await color('rain',2.5);
    assert.equal((await calls()).length,beforeLate,'+72 h usa a amostra final da consulta normal');
    await set('rain',{t:late});
    await wait();
    await checkLate(false);
    await color('rain',5);
    await set('rain',{t:late+H});
    assert.ok(!await active(),'lacuna da previsão distante não vira chuva zero');
    await set('rain',{t:mainEnd-2*H});
    await color('rain',2.5);
    await set('rain',{t:mainEnd-H});
    assert.ok(!await active(),'sem o final da hora não há acumulado');
    await set('temp',{t:mainEnd-H});
    await wait();
    assert.deepEqual(await range(),regionalRange,'a escala regional é mantida entre períodos');
    await color('temp',12);
    await set('temp',{t:mainEnd});
    assert.ok(!await active());
    await set('temp');
    await wait();
    assert.equal((await calls()).length,beforeLate+1,'voltar à data inicial reutiliza a primeira consulta');
    await set('vis',{t:late});
    await wait();
    await checkLate(false);
    await color('vis',4);
    await set('humid',{wn:true,t:wnEnd-H});
    await wait();
    await checkLate(true);
    assert.ok((await spacing()).every(n=>n>=5 && n<6));
    await color('humid',80);
    await set('cloud',{wn:true,t:late});
    await wait();
    await checkLate(true);
    assert.ok((await spacing()).every(n=>n>10 && n<12));
    await color('cloud',60);
    await set('rain',{wn:true,t:wnEnd-H});
    assert.ok(!await active());
    await set('cloud',{wn:true,t:wnEnd});
    assert.ok(!await active());
    assert.equal((await calls()).length,beforeLate+4,'grupos, períodos e resoluções em caches distintos');
    // Abrir diretamente o último dia em uma região nova deve gerar escala
    // com os dados desse período, sem buscar uma janela adicional.
    await page.evaluate(()=>{ m.jumpTo({center:[-60,-3],zoom:11}); });
    await set('temp',{wn:true,t:wnEnd-H});
    await wait();
    assert.deepEqual(await range(),[11,23]);
    assert.equal((await calls()).length,beforeLate+5);
    // HTTP 200 com lacunas ou unidade errada. Só a ação explícita renova
    // a grade, sem duplicar pedidos durante o carregamento.
    const atGap = {wn:true,t:late+H};
    await set('rain',atGap);
    await page.waitForFunction(()=>statusLayer.status==='unavailable');
    assert.ok(!await active());
    const beforeRetry = (await calls()).length;
    await page.evaluate(()=>{ window.fillRain=3; window.badUnit=true; layers.retry(); });
    await set('cloud',atGap);
    await color('cloud',60);
    await set('rain',atGap);
    assert.ok(!await active());
    assert.equal((await calls()).length,beforeRetry);
    await page.evaluate(()=>{ layers.retry({force:true}); layers.retry({force:true}); });
    await wait();
    assert.equal((await calls()).length,beforeRetry+1);
    await checkLate(true);
    assert.equal(await page.evaluate(()=>statusLayer.status),'partial');
    assert.equal((await sample(15,15))[3],0);
    await color('rain',3);
    await page.evaluate(()=>{ window.badUnit=false; layers.retry({force:true}); });
    await wait();
    await color('rain',3,15,15);
    assert.equal(await page.evaluate(()=>statusLayer.status),'field');
    await set('temp',{wn:true,t:wnEnd-H});
    await wait();
    await set('rain',atGap);
    await wait();
    await color('rain',3,15,15);
    assert.equal((await calls()).length,beforeRetry+2,'outras grades e a nova resposta são reutilizadas');
    // A mesma hora local ocorre duas vezes na volta do horário de verão.
    // Usar os dois instantes UTC distintos sem mudar os dados consultados.
    const first = Date.UTC(2027,10,7,5), second = first+H, zone = 'America/New_York';
    await page.evaluate(ts=>{ window.gap=false; window.freshRadar=false; changeDate(ts); },first);
    await set('rain',{zone,t:first});
    await wait();
    assert.match(await text(),/07\/11, 01:00 UTC−4–01:00 UTC−5/);
    await color('rain',2.5);
    await set('rain',{zone,t:second});
    assert.match(await text(),/01:00 UTC−5–02:00 UTC−5/);
    await color('rain',0);
    await set('wind',{zone,t:first});
    assert.match(await text(),/01:00 UTC−4/);
    await set('wind',{zone,t:second});
    assert.match(await text(),/01:00 UTC−5/);
    for(const [ts,offset] of [[first,4],[second,5]]){
      await page.evaluate(ts=>changeDate(ts),ts);
      await set('radar',{zone,t:null,lat:40.71,lon:-74});
      await page.waitForFunction(()=>statusLayer.frames.length===6);
      assert.ok((await text()).includes('01:00 UTC−'+offset),await text());
      assert.equal(await page.evaluate(()=>statusLayer.frames.at(-1)),ts);
    }
    await page.evaluate(ts=>changeDate(ts),now);
    await set('temp');
    await wait();
    await page.evaluate(()=>{ m.jumpTo({zoom:2}); });
    assert.ok(!await active());
    assert.match(await text(),/Aproxime/);
    await page.evaluate(()=>{ window.hold = true; m.jumpTo({zoom:9,center:[-44,-24]}); });
    await page.waitForFunction(()=>calls.at(-1).includes('-44.'));

    await set('off');
    assert(await page.evaluate(()=>window.cancelled && !statusLayer.text));
    await page.evaluate(()=>{ layers.destroy(); setLayer('temp'); });
    assert.equal(await page.locator('.ponto-amostras').count(),0);
    assert.deepEqual(await page.evaluate(()=>mapErrors),[]);
    assert.deepEqual(errors,[]);
    console.log('OK · superfície contínua, bordas, giro, meridiano de 180°, unidades, horários, radar, animação, expiração e cancelamento.');
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
