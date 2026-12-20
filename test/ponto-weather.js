/* Dados sintéticos, sem rede. Horas UTC na virada do ano. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = name => fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8');
const H = 3600000, D = 24*H, today = Date.UTC(2027,0,1), now = today+2*H;
class Clock extends Date { static now(){return now+35*60000;} }
class AppError extends Error {}
const create = new Function('HOUR','DAY','Date','AppError','fetch','setTimeout',
  read('weathernext')+read('ponto/weather')+';return PointWeather;');
const point = {lat:-23.5,lon:-46.6,start:now,end:now+2*H,source:'main'};

function sample(q){
  const stamp = key => Date.parse(q.get(key)+'Z');
  const first = stamp('start_hour'), last = stamp('end_hour');
  const time = Array.from({length:(last-first)/H+1},(_,i) => (first+i*H)/1000);
  const hourly = {time}, hourly_units = {time:'unixtime'};
  const requested = q.get('hourly').split(',');
  function put(name,unit,fn){
    if(!requested.includes(name.replace(/_member\d+$/,''))) return;
    hourly[name] = time.map((_,i) => fn(i));
    hourly_units[name] = unit;
  }
  put('precipitation','mm',i=>i);
  put('snowfall','cm',i=>i/10);
  put('temperature_2m','°C',i=>20+i%10);
  put('wind_speed_10m','km/h',i=>i);
  put('relative_humidity_2m','%',()=>82);
  put('wind_direction_10m','°',()=>310);
  put('apparent_temperature','°C',()=>19);
  put('pressure_msl','hPa',()=>1013);
  if(q.get('models')==='best_match'){
    put('precipitation_probability','%',i=>10*i);
    put('wind_gusts_10m','km/h',i=>i+30);
    put('uv_index','',i=>i);
    put('weather_code','wmo code',i=>[1,61,63][i]);
    put('visibility','m',i=>2500+i*1000);
  } else if(q.get('models')==='gfs_seamless'){
    for(let m=1;m<=30;m++){
      const suffix = '_member'+String(m).padStart(2,'0');
      put('precipitation'+suffix,'mm',i=>i+31-m);
      put('temperature_2m'+suffix,'°C',i=>20+i%10+m);
      put('wind_speed_10m'+suffix,'km/h',i=>i+m);
    }
  } else {
    [10,25,50,75,90].forEach((p,k) => {
      put('precipitation_p'+p,'mm',i=>i ? [0,0,0.1,1,2][k] : 0);
      put('temperature_2m_p'+p,'°C',i=>18+i%10+k);
      put('wind_speed_10m_p'+p,'km/h',i=>i+k);
    });
  }
  return {latitude:-23.51,longitude:-46.58,utc_offset_seconds:0,elevation:771,hourly,hourly_units};
}
function setup(edit=()=>{},timer=setTimeout){
  const urls = [];
  const api = create(H,D,Clock,AppError,async (url,opts) => {
    const u = new URL(url), q = u.searchParams;
    urls.push(u);
    const body = sample(q);
    const response = await edit(body,u,opts);
    return response || {ok:true,json:async()=>body};
  },timer);
  return {urls,load:(input={})=>api.load({...point,...input})};
}

// Gera o SVG sem DOM. O eixo X, escala comum e cortes podem ser conferidos
// mesmo quando a previsão principal está bem fora dos cenários do conjunto.
function chart(list,field='temp',wn=false){
  const svg = {parentElement:{clientWidth:320},setAttribute(){}}, legend = {};
  const draw = new Function('HOUR','Solar','meta','$',read('ponto/charts')+';return drawChart;')(
    H, {position:()=>({night:false})}, {temp:['Temperatura','°C'],wind:['Vento','km/h'],rain:['Chuva','mm']},
    ()=>legend);
  draw(svg,{times:list.map(r=>r.t),t:now,now,field,wn,rows:new Map(list.map(r=>[r.t,r])),
    place:point,clock:{date:()=>'',hour:ts=>new Date(ts).getUTCHours()+'h'}});
  return {svg:svg.innerHTML,legend:legend.innerHTML};
}

(async()=>{
  const main = setup(), [a,b] = await main.load();
  assert.equal(main.urls.length,2);
  const [url,gfs] = main.urls;
  assert.equal(url.hostname,'api.open-meteo.com');
  assert.equal(url.searchParams.get('models'),'best_match');
  assert.equal(url.searchParams.get('end_hour'),'2027-01-01T04:00');
  assert.equal(gfs.searchParams.get('hourly'),'precipitation,temperature_2m,wind_speed_10m');
  assert.equal(gfs.searchParams.get('models'),'gfs_seamless');
  for(const u of main.urls){
    assert.equal(u.searchParams.get('timezone'),'GMT');
    assert.equal(u.searchParams.get('timeformat'),'unixtime');
    assert(!u.searchParams.has('apikey'));
  }
  assert.deepEqual(a,{t:now,origin:'Open-Meteo',elevation:771,
    temp:20,feel:19,wind:0,dir:310,humid:82,pressure:1013,dew:null,cloud:null,vis:2.5,
    gust:31,rain:1,chance:10,snow:0.1,uv:1,code:61,instantCode:1,prob:null,heavyCount:26,
    ranges:{rain:[4,28],wind:[3,27],temp:[23,47]},medians:{rain:16,wind:15,temp:35}});
  assert.equal(b.t,now+H);
  assert.equal(b.rain,2);
  assert.equal(b.heavyCount,27);
  const extremes = setup(({hourly},u) => {
    if(u.searchParams.get('models')!=='gfs_seamless') return;
    for(const k of Object.keys(hourly).filter(k=>k.startsWith('precipitation'))){
      hourly[k] = [12,5.9,6];
    }
  });
  assert.deepEqual((await extremes.load()).map(r=>r.heavyCount),[0,31]);
  const oneMissing = setup(({hourly},u) => {
    if(u.searchParams.get('models')==='gfs_seamless') hourly.precipitation_member08[1]=null;
  });
  assert.deepEqual((await oneMissing.load()).map(r=>r.heavyCount),[undefined,27]);
  assert.equal(b.vis,3.5);
  assert.equal(b.medians.temp,36);
  const split = chart([a,b]);
  assert.match(split.legend,/Mediana.*Faixa central/);
  const [primary,scenarios] = split.svg.split('<g data-panel="scenarios">');
  assert.match(primary,/Temperatura.*polyline/);
  assert.doesNotMatch(primary,/polygon/);
  assert.match(scenarios,/Cenários GFS.*polygon.*polyline/);
  const points = (html,tag)=>html.match(new RegExp('<'+tag+' points="([^"]+)'))[1]
    .split(' ').map(x=>x.split(',').map(Number));
  const line = points(primary,'polyline'), median = points(scenarios,'polyline');
  const area = points(scenarios,'polygon');
  for(let i=0;i<2;i++){
    assert.equal(line[i][0],median[i][0]);
    assert.equal(median[i][0],area[i][0]);
    assert.ok(area[i][1] < median[i][1] && median[i][1] < area[3-i][1]);
    assert.ok(Math.abs(median[i][1]-(area[i][1]+area[3-i][1])/2)<1e-8);
  }
  // Nas duas séries, +1 °C deve deslocar a linha pela mesma altura.
  assert.ok(Math.abs(line[0][1]-line[1][1]-(median[0][1]-median[1][1]))<1e-8);
  assert.doesNotMatch(chart([a,b],'rain').svg,/Cenários|polygon/);
  assert.match(chart([a,b],'wind').svg,/Cenários GFS/);
  assert.doesNotMatch(chart([{...a,t:now-H}]).svg,/Cenários/);
  assert.doesNotMatch(chart([{...a,medians:{temp:48}}]).svg,/Cenários/);
  const interrupted = chart([a,{...b,medians:{temp:null}},{...b,t:now+2*H}]);
  const lower = interrupted.svg.split('<g data-panel="scenarios">')[1];
  assert.doesNotMatch(lower,/polygon|polyline/);
  assert.equal(lower.match(/<circle/g).length,2);
  assert.match(interrupted.legend,/Sem dados/);

  const wn = setup();
  const [before,at] = await wn.load({source:'wn',start:now-H});
  assert.equal(wn.urls.length,2);
  assert.equal(wn.urls[0].searchParams.get('end_hour'),'2027-01-01T02:00');
  assert.equal(wn.urls[1].searchParams.get('start_hour'),'2027-01-01T02:00');
  assert.equal(wn.urls[1].searchParams.get('models'),'google_weathernext3_ensemble_mean');
  assert.equal(before.origin,'Open-Meteo');
  assert.equal(before.chance,null);
  assert.equal(before.rain,1);
  assert.equal(at.origin,'WeatherNext 3');
  assert.deepEqual(at.prob,[25,50]);
  assert.deepEqual(at.heavyRange,[0,10]);
  assert.equal(at.heavyCount,undefined);
  assert.deepEqual(at.ranges,{rain:[0,2],temp:[18,22],wind:[0,4]});
  assert.deepEqual(at.medians,{rain:0.1,temp:20,wind:2});
  assert.equal(at.rain,1);
  assert.equal(at.temp,20);
  assert.equal(at.pressure,1013);
  assert.equal(at.chance,null);
  assert.equal(at.feel,19);
  assert.equal(at.gust,null);
  const diverge = setup(({hourly})=>{ hourly.temperature_2m[0]=27; });
  const wnRows = await diverge.load({source:'wn'});
  assert.equal(wnRows[0].temp,27); // a média pode ultrapassar P90
  assert.equal(wnRows[0].medians.temp,20);
  assert.deepEqual(wnRows[0].ranges.temp,[18,22]);
  assert.match(chart(wnRows,'temp',true).svg,/Cenários WeatherNext/);
  const incomplete = setup(({hourly,hourly_units})=>{
    hourly_units.temperature_2m_p50='°F';
    hourly.wind_speed_10m_p50[0]=7;
  });
  const [incompleteRow] = await incomplete.load({source:'wn'});
  for(const k of ['temp','wind']){
    assert.equal(incompleteRow.ranges[k],null);
    assert.equal(incompleteRow.medians[k],null);
  }
  assert.equal(incompleteRow.temp,20);
  const crossed = setup(({hourly})=>{hourly.precipitation_p90[1]=0;});
  const [bad] = await crossed.load({source:'wn'});
  assert.equal(bad.prob,null);
  assert.equal(bad.heavyRange,null);
  assert.equal(bad.ranges.rain,null);
  assert.equal(bad.medians.rain,null);
  assert.equal(bad.rain,1);

  const old = setup(), boundary = today-7*D;
  const [archived,recent] = await old.load({start:boundary-H,end:boundary+H,source:'wn'});
  assert.equal(old.urls.length,2);
  assert.equal(old.urls[0].hostname,'archive-api.open-meteo.com');
  assert.equal(archived.origin,'Arquivo');
  assert.equal(archived.gust,30);
  assert.equal(archived.rain,1);
  assert.equal(archived.uv,null);
  assert.equal(archived.vis,null);
  assert.equal(recent.origin,'Open-Meteo');
  assert.equal(recent.gust,31);
  for(const u of old.urls) assert(!u.searchParams.get('hourly').includes('probability'));
  const leap = setup();
  const hist = await leap.load({start:Date.UTC(1960,1,29),end:Date.UTC(1960,2,1)});
  assert.equal(hist.length,24);
  assert.equal(leap.urls.length,1);
  assert.equal(leap.urls[0].searchParams.get('end_hour'),'1960-03-01T00:00');
  const full = setup(), rows = await full.load({start:today,end:today+17*D});
  assert.equal(rows.length,17*24);
  assert.equal(full.urls[0].searchParams.get('end_hour'),'2027-01-16T23:00');
  assert.equal(rows[16*24-1].rain,null);
  assert.equal(rows[16*24].origin,null);
  assert.equal(rows[0].chance,null);
  assert.equal(rows[0].ranges.temp,null);
  assert.equal(rows[2].chance,30);
  const year = setup();
  const [dec,jan] = await year.load({start:today-H,end:today+H});
  assert.equal(year.urls.length,1);
  assert.equal(year.urls[0].searchParams.get('start_hour'),'2026-12-31T23:00');
  assert.equal(dec.rain,1);
  assert.equal(jan.rain,2);
  const gap = setup(({hourly,hourly_units},u) => {
    if(u.searchParams.get('models')==='gfs_seamless'){
      hourly.temperature_2m_member09[0]=null;
      return;
    }
    for(const arr of Object.values(hourly)) arr.splice(1,1);
    hourly_units.visibility='km';
    hourly.relative_humidity_2m[0]=101;
    hourly.wind_speed_10m.pop();
  });
  const [first,second] = await gap.load();
  assert.equal(first.temp,20);
  assert.equal(second.temp,null);
  assert.equal(first.rain,null);
  assert.equal(second.rain,2);
  assert.equal(first.vis,null);
  assert.equal(first.humid,null);
  assert.equal(first.wind,null);
  assert.equal(first.ranges.temp,null);
  assert.equal(first.medians.temp,null);
  assert.equal(second.medians.temp,null);
  assert.deepEqual(second.ranges.rain,[5,29]);
  const gfsGap = setup(({hourly,hourly_units},u)=>{
    if(u.searchParams.get('models')!=='gfs_seamless') return;
    hourly_units.wind_speed_10m_member15='m/s';
    for(const data of Object.values(hourly)) data.shift();
  });
  const [g0,g1] = await gfsGap.load();
  assert.equal(g0.medians.temp,null);
  assert.equal(g1.medians.temp,36);
  assert.equal(g1.medians.wind,null);
  assert.equal(g0.medians.rain,16);
  const partial = setup((body,u)=>{
    if(u.hostname.includes('ensemble')) return {ok:false,status:503};
  });
  assert.equal((await partial.load())[0].ranges.temp,null);
  const mixed = await partial.load({source:'wn',start:now-H});
  assert.equal(mixed[0].wind,0);
  assert.equal(mixed[1].origin,null);
  assert.match(mixed[1].issue,/indisponível/);
  assert.equal(mixed[0].issue,undefined);
  const fog = setup(({hourly}) => {
    if(hourly.weather_code) hourly.weather_code = [0,45,95];
  });
  const [dry,mist] = await fog.load();
  assert.equal(dry.instantCode,0);
  assert.equal(mist.instantCode,45);
  assert.equal(mist.code,95);
  await assert.rejects(partial.load({source:'wn'}),AppError);
  await assert.rejects(setup(()=>({ok:false,status:429})).load(),{status:429});
  // Reconexão no meio da consulta. Preservar o histórico já obtido e repetir
  // somente a parte indisponível. Não insistir quando a API limita consultas.
  for(const status of [503,429,400]){
    let attempts = 0;
    const reconnect = setup((body,u)=>{
      if(u.hostname.includes('ensemble') && !attempts++) return {ok:false,status};
    });
    const [past,next] = await reconnect.load({source:'wn',start:now-H,retryOnReconnect:()=>true});
    assert.equal(past.origin,'Open-Meteo');
    assert.equal(next.origin, status===503 ? 'WeatherNext 3' : null);
    assert.equal(reconnect.urls.length,status===503 ? 3 : 2);
    assert.equal(!!next.limited,status===429);
  }
  const down = setup(()=>({ok:false,status:503}));
  await assert.rejects(down.load({source:'wn',retryOnReconnect:()=>true}),AppError);
  assert.equal(down.urls.length,2);
  await assert.rejects(setup(body=>{body.latitude+=10;}).load(),AppError);
  await assert.rejects(setup(body=>{body.hourly.time[1]=body.hourly.time[0];}).load(),AppError);
  const invalid = setup();
  for(const q of [{lat:null},{lon:181},{end:now+17*D+H},{start:now+1},
    {start:now+17*D,end:now+18*D},{source:'other'}]) await assert.rejects(invalid.load(q),AppError);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(invalid.load({signal:controller.signal}),{name:'AbortError'});
  assert.equal(invalid.urls.length,0);
  const slow = (body,u,{signal}) => new Promise((_,reject) =>
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  const active = new AbortController(), request = setup(slow).load({signal:active.signal});
  active.abort();
  await assert.rejects(request,{name:'AbortError'});
  await assert.rejects(setup(slow,fn=>setTimeout(fn,1)).load(),/demorou/);
  console.log('OK · Tempo no Ponto, horas UTC, fontes, lacunas, faixas, cotas e cancelamento.');
})().catch(e=>{console.error(e);process.exitCode=1;});
