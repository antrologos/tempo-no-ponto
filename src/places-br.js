/* Índices públicos incorporados pelo build. Ver src/data/ORIGEM.md.
   Uma sede municipal nunca fornece as coordenadas de uma instituição. */
function brazilPlaces(fold, distance){
  const towns=/*__MUNICIPIOS__*/[];
  const schools=/*__UNIVERSIDADES__*/[];
  const landmarks=[
    {label:'USP — Cidade Universitária',detail:'Portaria 1 · Butantã, São Paulo, SP',
     city:'São Paulo',uf:'SP',street:'Avenida Afrânio Peixoto',lat:-23.5651106,lon:-46.712553,
     aliases:['USP','Universidade de São Paulo','Cidade Universitária Armando de Salles Oliveira',
       'USP Cidade Universitária','Cidade Universitária USP','USP Butantã','USP campus principal',
       'USP Portaria 1','USP Portão 1','Campus USP Butantã','Universidade de São Paulo Butantã']},
    {label:'IESP-UERJ',detail:'Rua da Matriz, 82 · Botafogo, Rio de Janeiro, RJ',
     city:'Rio de Janeiro',uf:'RJ',street:'Rua da Matriz',number:'82',postcode:'22260-100',
     lat:-22.953095,lon:-43.1921552,
     aliases:['IESP','IESP UERJ','IESPUERJ','UERJ IESP','IESP Botafogo','IESP Rio',
       'Instituto de Estudos Sociais e Políticos','Instituto de Estudos Sociais e Políticos da UERJ']}
  ];
  const byId=new Map(towns.map(row=>[row[4],row]));
  const largeCities=new Set(towns.slice(0,25).map(([name,uf])=>fold(name)+' '+uf));
  const inLargeCity=p=>largeCities.has(fold(p.city)+' '+p.uf);
  let index;
  // Compatibilidade com respostas antigas traduzidas. Não trocar um nome
  // estrangeiro só por proximidade a uma cidade brasileira.
  const localName=(name,uf)=>uf==='RJ' && fold(name)==='new fribourg' ? 'Nova Friburgo' : name;
  function local(q,ref){
    const text=fold(q);
    if(text.length<3) return [];
    const out=[];
    for(const p of landmarks){
      const city=fold(p.city), uf=fold(p.uf);
      // Um CEP pode abranger vários imóveis. Usar o peso de uma busca pelo
      // endereço e deixar o histórico e os favoritos distinguirem os locais.
      if(p.postcode && /^\d{5}-?\d{3}$/.test(q.trim()) &&
         q.trim().replace('-','') === p.postcode.replace('-','')){
        out.push({place:{...p,detail:p.detail+', '+p.postcode},score:48,completion:false});
        continue;
      }
      const names=p.aliases.map(fold);
      const exact=names.some(n=>[n,n+' '+city,n+' '+uf,n+' '+city+' '+uf].includes(text));
      if(exact || (text.length>=5 && names.some(n=>n.startsWith(text)))){
        out.push({place:p,score:exact ? 128 : 66,completion:!exact});
      }
    }
    // Ordenadas pela população. A proximidade pode trazer uma sede menor
    // para a lista mesmo no início de uma busca como "Santa".
    index ??= towns.map(([label,uf,lat,lon],i)=>({name:fold(label),label,uf,lat,lon,i}));
    const exact=[], partial=[];
    for(const t of index){
      const {name,label,uf,lat,lon,i}=t;
      const full=text===name || text===name+' '+uf.toLowerCase();
      if(!full && (text.length<4 || !name.startsWith(text))) continue;
      const place={label,city:label,uf,kind:'cidade',detail:uf,lat,lon};
      const size=10/(1+i/120);
      if(full) exact.push({place,score:100+size,completion:false});
      else partial.push({place,score:56+size,completion:true,
        priority:size+(ref ? 16/(1+distance(ref,place)/25000) : 0)});
    }
    partial.sort((a,b)=>b.priority-a.priority);
    return out.concat(exact,partial.slice(0,4));
  }
  function university(q){
    const text=fold(q);
    const options=schools.filter(([abbr,,id])=>{
      const [city,uf]=byId.get(id);
      const key=fold(abbr);
      return [key,key+' '+fold(city),key+' '+fold(uf),key+' '+fold(city)+' '+fold(uf)].includes(text);
    });
    // Siglas ambíguas exigem uma indicação mais específica de cidade ou UF.
    if(options.length!==1) return null;
    const [abbr,name,id]=options[0], [city,uf,lat,lon]=byId.get(id);
    return {abbr,name,city,uf,lat,lon};
  }
  return {local,localName,university,inLargeCity};
}
