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
    await page.addScriptTag({path:root + 'src/ponto/layers.js'});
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
          const rows = q.get('latitude').split(',').map((lat,i) => ({
            location_id:i || undefined, latitude:+lat, longitude:longitude[i], utc_offset_seconds:0,
            hourly_units:{time:'unixtime', precipitation:'mm', temperature_2m:'°C',
              wind_speed_10m:'km/h',wind_direction_10m:'°'},
            hourly:{time:[-1,0,1,2,3].map(k=>(now+k*H)/1000), precipitation:[3,1,2.5,0,null],
              temperature_2m:[7,15+i%5*5,34,15,20], wind_speed_10m:[0,12,15,33,5], wind_direction_10m:[0,90,180,270,0]}
          }));
          if (rows.length === 30 || rows.length === 20 || rows.length === 14) {
            for(const p of rows.slice(-5)) {
              const base = window.referenceBase ?? 25;
              p.hourly.time = Array.from({length:97}, (_,i)=>(now+(i-24)*H)/1000);
              p.hourly.temperature_2m = p.hourly.time.map((_,i)=> base + (i%2 ? 8 : -8));
            }
          }
          rows[0].hourly_units.precipitation = 'in';
          rows[1].hourly.precipitation[2] = null;
          rows.push(rows[2]);
          return Response.json(rows.reverse());
        }
        if(u.hostname === 'api.rainviewer.com'){
          const generated = now/1000;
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
    await set('off');
    await set('rain',{t:now+73*H});
    assert.match(await text(),/72 h/);
    assert.deepEqual(await calls(),[]);

    await set('rain');
    await wait();
    const q = new URL((await calls())[0]).searchParams;
    assert.equal(q.get('latitude').split(',').length,30);
    assert.equal(q.get('models'),'best_match');
    assert.equal(q.get('forecast_hours'),'74');
    assert.equal(q.get('past_hours'),'24');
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

    await page.evaluate(()=>{ window.offline=true; });
    await set('temp');
    await page.waitForFunction(()=>statusLayer.status==='unavailable');
    assert.ok(!await active());
    await page.evaluate(()=>{ window.offline=false; layers.retry(); });
    await wait();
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
    await set('wind',{wn:true});
    await wait();
    assert.ok((await spacing()).every(n=>n>10 && n<12));
    const count = (await calls()).length;
    await set('rain',{wn:true});
    await wait();
    assert.equal((await calls()).length,count);
    await set('temp',{wn:true,t:now-H});
    await wait();
    assert.doesNotMatch(await text(),/WeatherNext/);
    assert.match(await text(),/Estimativa/);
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
