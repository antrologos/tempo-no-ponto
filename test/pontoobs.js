/* Extrato público, horários e seleção espacial com a rede isolada. */
'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const code=['time','observations'].map(name=>fs.readFileSync(path.resolve(__dirname,'../src/ponto',name+'.js'),'utf8')).join('\n');
const api=new Function('fetch','Date',code+'\nreturn PointObs;');
const hour=3600000, start=Date.UTC(2026,11,19,20), h=start/hour, now=start+4*hour;
class Clock extends Date { static now(){ return now; } }
const query={lat:-22,lon:-43,elevation:100,start,end:start+3*hour};
const station={lat:-22.01,lon:-43,elevation:101,station:'A',network:'INMET'};
const doc={schema:1,generated_at:new Date(now).toISOString(),stations:[
  {...station,series:{temp:[h,20,21,22,23],wind:[h,0,false,450.1],humid:[h,'85',null,101],rain:[h,4,2,3]}},
  {...station,station:'B',network:'Cemaden',lat:-22.002,series:{rain:[h,0,null,5],temp:[h,17]}},
  {...station,station:'C',network:'NOAA/AWC',lat:-22.003,series:{temp:[h,25,null],dew:[h,12,-86],gust:[h,55],rain:[h,8]}},
  {...station,station:'D',lat:-22,series:{temp:[h,10]},elevation:201},
  {...station,station:'E',lat:-22.046,series:{gust:[h,20]}},
  {...station,station:'F',lat:-22,series:{temp:[h+4,20,21],rain:[h+4,10],gust:[h-.5,3]}},
  {...station,station:'G',network:'GFS',lat:-22,series:{humid:[h,98]}}
]};

(async()=>{
  let count=0;
  const {load}=api(async(url,options)=>{
    count++;
    assert.equal(url,'https://raw.githubusercontent.com/antrologos/tempo-no-caminho/lab-open-data/reports/point-observations.json');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.cache,'no-store');
    return Response.json(doc);
  },Clock);
  assert.deepEqual(await load({...query,start:now+hour,end:now+2*hour}),[]);
  assert.deepEqual(await load({...query,start:now-721*hour,end:now-720*hour}),[]);
  assert.deepEqual(await load({...query,lat:48}),[]);
  assert.equal(count,0);
  const records=await load(query);
  assert.equal(records.length,8);
  assert.ok(records.every((r,i)=>!i || r.t>=records[i-1].t));
  const series=key=>records.filter(r=>r.field===key).map(r=>[(r.t-start)/hour,r.value,r.station]);
  assert.deepEqual(series('temp'),[[0,25,'C'],[1,21,'A'],[2,22,'A']]);
  assert.deepEqual(series('dew'),[[0,12,'C']]);
  assert.deepEqual(series('rain'),[[0,0,'B'],[1,2,'A'],[2,5,'B']]);
  assert.deepEqual(series('wind'),[[0,0,'A']]);
  const rain=records.find(r=>r.field==='rain');
  assert.equal(rain.network,'Cemaden');
  assert.ok(Math.abs(rain.distance-0.2224)<0.001);
  assert.equal(rain.elevation,101);
  for(const elevation of [undefined,null,101]){
    const values=await load({...query,elevation});
    assert.equal(values.find(r=>r.field==='temp').station,'D');
  }
  assert.deepEqual(await load({...query,lon:-44}),[]);
  assert.equal(count,1,'Reutilizar o extrato no aparelho');
  await assert.rejects(load({...query,signal:AbortSignal.abort()}),{name:'AbortError'});

  for(const result of [
    new Response(null,{status:404}),
    Response.json({...doc,schema:2}),
    Response.json({...doc,generated_at:new Date(now+1).toISOString()}),
    Response.json(doc,{headers:{'Content-Length':'3000001'}}),
    new Response(' '.repeat(3000001)+JSON.stringify(doc))
  ]){
    await assert.rejects(api(async()=>result,Clock).load(query));
  }
  const controller=new AbortController();
  const slow=api((url,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason));
  }),Clock);
  const job=slow.load({...query,signal:controller.signal});
  controller.abort();
  await assert.rejects(job,{name:'AbortError'});
  console.log('Medições do Tempo no Ponto verificadas sem rede.');
})().catch(error=>{console.error(error);process.exitCode=1;});
