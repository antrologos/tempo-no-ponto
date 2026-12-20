/* Relógio e armazenamento isolados. A previsão em cache nunca vira observação. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync(__dirname + '/../src/ponto/cache.js','utf8');
const H = 3600000, D = 24*H, hour = Date.UTC(2027,3,4,21), at = hour + H/2;
let now = at, enabled = true;
class Clock extends Date { static now() { return now; } }
const store = new Map(), storageKey = 'tnp-weather-v1';
const storage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key,value) => store.set(key,value),
  removeItem: key => store.delete(key)
};
function create(target) {
  return new Function('HOUR','DAY','localStorage','Date','PointRecent', source+';return PointCache;')(
    H,D,target,Clock,{canCache:()=>enabled}
  );
}
const cache = create(storage);
const point = {lat:-22.9, lon:-43.2, label:'Endereço particular', detail:'Número 99'};
const forecast = (h,extra={}) => ({
  t:hour+h*H,origin:'Open-Meteo',rain:0,chance:33,temp:26,wind:null,
  ranges:{temp:[19,29],rain:[0,1],wind:[0,25]},
  medians:{temp:25,rain:0.2,wind:null},station:'XYZ', ...extra
});
const rows = [
  forecast(-1), forecast(0,{instantCode:45}), forecast(1,{rain:null,chance:null,temp:null,ranges:{},medians:{}}),
  forecast(2,{rain:4,ranges:{temp:[30,20],rain:[1,4]},medians:{temp:22,rain:5}}),
  forecast(3,{origin:null}), forecast(6)
];
const read = () => cache.load(point);
const save = () => cache.save(point,rows,at);
assert.equal(cache.lifetime,6*H);
for (const location of [{gps:true},{demo:true},{noCache:true},{lat:91},{lon:-181},{lat:NaN}])
  cache.save({...point,...location},rows,at);
cache.save(point,[forecast(0,{origin:'WeatherNext 3'})],at);
cache.save(point,[...rows,forecast(4,{origin:'WeatherNext 3'})],at);
cache.save(point,[...rows,forecast(-2,{origin:'Arquivo'})],at);
cache.save(point,[forecast(1)],at);
cache.save(point,Array(145).fill(forecast(0)),at);
enabled=false;
save();
assert.equal(store.size,0);
enabled=true;
save();
assert.deepEqual([...store.keys()],[storageKey]);
assert.doesNotMatch(store.get(storageKey),/particular|Número|XYZ/);
assert.deepEqual(cache.load({...point,gps:true}),[]);
assert.deepEqual(cache.load({...point,demo:true}),[]);
assert.deepEqual(cache.load({...point,lon:point.lon+0.001}),[]);
enabled=false;
assert.deepEqual(read(),[]);
enabled=true;
const [past,current,gap,wet] = read();
assert.equal(past.chance,null);
assert.equal(past.ranges.temp,null);
assert.equal(past.medians.rain,null);
assert.deepEqual([current.rain,current.chance,current.wind],[0,33,null]);
assert.deepEqual(current.ranges.temp,[19,29]);
assert.equal(current.medians.temp,25);
assert.equal(current.ranges.wind,null);
assert.equal(current.fromCache,true);
assert.equal(current.loaded,at);
assert.equal(current.instantCode,45);
const previous = JSON.parse(store.get(storageKey));
for (const row of previous[0].hours) row.pop();
store.set(storageKey, JSON.stringify(previous));
assert.equal(read()[1].instantCode,null);
assert.equal(read()[1].chance,33);
save();
assert.equal(gap.rain,null);
assert.equal(gap.chance,null);
assert.equal(gap.temp,null);
assert.equal(wet.rain,4);
assert.equal(wet.ranges.temp,null);
assert.equal(wet.medians.rain,null);
assert.deepEqual(read().map(r=>r.t),[-1,0,1,2,6].map(n=>hour+n*H));
now = hour + H;
assert.deepEqual(read().map(r=>r.t),[-1,1,2,6].map(n=>hour+n*H));
now = at + 6*H - 1;
assert.ok(read().some(r=>r.t===hour+6*H));
now++;
assert.deepEqual(read(),[]);
assert.ok(!store.has(storageKey));
now = at;
save();
now = at-1;
assert.deepEqual(read(),[],'registro com data futura');
now = at;
for(let i=0;i<7;i++) cache.save({...point,lat:i},rows,at);
assert.equal(JSON.parse(store.get(storageKey)).length,6);
assert.deepEqual(cache.load({...point,lat:0}),[]);
cache.save({...point,lat:1},rows,at);
assert.equal(JSON.parse(store.get(storageKey)).length,6);
cache.remove({...point,lat:1});
assert.deepEqual(cache.load({...point,lat:1}),[]);
assert.ok(cache.load({...point,lat:2}).length);
store.set('tnp-pins','favoritos');
cache.clear();
assert.deepEqual([...store.keys()],['tnp-pins']);
for(const invalid of ['{','null','[]','[null]','{"hours":[]}']) {
  store.set(storageKey,invalid);
  assert.deepEqual(read(),[]);
}
save();
const stored=JSON.parse(store.get(storageKey));
stored[0].hours[0][1]='texto';
stored[0].hours[1][0]+=1;
stored[0].hours[2][0]+=6*D;
assert.deepEqual(stored[0].hours.length,5);
store.set(storageKey,JSON.stringify(stored));
assert.deepEqual(read().map(r=>r.t),[hour+2*H,hour+6*H]);
const reject = () => { throw new Error('Armazenamento bloqueado'); };
const denied=create({getItem:reject,setItem:reject,removeItem:reject});
denied.save(point,rows,at);
assert.deepEqual(denied.load(point),[]);
denied.remove(point);
denied.clear();
const quota=create({...storage,setItem:reject});
quota.save(point,rows,at);
assert.deepEqual(read().map(r=>r.t),[hour+2*H,hour+6*H]);
console.log('OK · cache do Ponto, privacidade, seis locais, seis horas, lacunas, invalidação, remoção e falhas de armazenamento.');
