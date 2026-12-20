/* Desambiguação local, sem enviar nomes ou endereços ao Photon. */
const fs = require('node:fs'), assert = require('node:assert/strict');
const code = fs.readFileSync(__dirname + '/../src/ponto/recent.js', 'utf8');
const saved = {label:'IESP-UERJ',detail:'Rua da Matriz, 82, Botafogo, Rio de Janeiro, RJ, 22260-100',
  lat:-22.953095,lon:-43.1921552};
const ref = {lat:-22.9,lon:-43.2};
const fold = s => String(s).normalize('NFD').replace(/\p{M}/gu,'')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const catalog = {local:()=>[],inLargeCity:()=>false,localName:s=>s};
const search = new Function('fold','catalog','valid','key','localStorage','distance','neutral',
  code + '\nreturn PointSearch;')(fold, catalog, p=>!!p, p=>[p.lat,p.lon].join(','),
    {getItem:()=>null}, ()=>1, 'Ponto no mapa');
const remote = (name,state,countrycode) => search.fromPhoton({
  properties:{name,state,countrycode}, geometry:{coordinates:[-46.63,-23.55]}
});
for (const query of ['Rua da Matriz, 82','R. Matriz 82 RJ', '22260-100', '22260100']) {
  const result = search.rank(query,[saved],null);
  assert.equal(result[0]?.label,saved.label,query);
  assert.equal(result[0]?.badge,'Favorito',query);
}
for (const q of ['Rua da Matriz 81','Rua da Matriz, 82 SP','22260-101','Rua'])
  assert.deepEqual(search.rank(q,[saved],null),[],q);
const square = remote('Praça da Sé','São Paulo','BR');
for (const q of ['Praça da Sé','Praca da Se']) {
  assert.equal(search.reference(q,ref,null),ref);
  assert.equal(search.rank(q,[],ref,[square])[0]?.uf,'SP');
}
assert.deepEqual(search.rank('Praça da Sé, SE',[],null,[square]),[]);
assert.deepEqual(search.rank('Ipanema, RJ',[],null,[remote('Rua RJ','Minas Gerais','BR')]),[]);
assert.equal(search.rank('Boston, MA',[],null,[remote('Boston','Massachusetts','US')])[0]?.label,'Boston');
console.log('OK · Endereço e CEP de favorito, número, estado, acentos e sigla internacional.');
