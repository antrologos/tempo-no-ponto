/* Preferências de lugares do Ponto. Cada objeto place representa uma escolha,
   mesmo que haja várias consultas de horas, modelos e atualizações automáticas. */
const PointRecent = (() => {
  const KEY = 'tnp-recentes-v1', OFF = 'tnp-sem-historico', LIMIT = 60;
  const seen = new WeakSet();
  const text = v => typeof v === 'string' ? v.trim().slice(0,240) : '';
  function clean(p) {
    if (!valid(p) || !text(p.label) || p.gps || p.demo) return null;
    return {lat:p.lat, lon:p.lon, label:text(p.label), detail:text(p.detail)};
  }
  function enabled() {
    try { return localStorage.getItem(OFF) !== '1'; } catch { return false; }
  }
  function expiresAt(at) {
    const date = new Date(at);
    if (date.getUTCMonth() === 1 && date.getUTCDate() === 29) date.setUTCDate(28);
    return date.setUTCFullYear(date.getUTCFullYear() + 2);
  }
  function save(list) {
    try {
      if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
      else localStorage.removeItem(KEY);
      return true;
    } catch { return false; }
  }
  function entries() {
    if (!enabled()) return [];
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      const now = Date.now(), list = [];
      for (const item of raw.slice(0, LIMIT)) {
        const p = clean(item?.p), at = item?.at;
        if (!p || !Number.isSafeInteger(at) || at > now || !(expiresAt(at) > now)) continue;
        list.push({p, at, uses:Number.isSafeInteger(item.uses) ? clamp(item.uses,1,100) : 1});
      }
      if (list.length !== raw.length) save(list);
      return list;
    } catch { return []; }
  }
  function last() {
    const row = entries()[0];
    return row ? {...row.p, restored:true} : null;
  }
  // A confirmação vem do histórico persistido, mesmo quando uma aba em
  // segundo plano ainda não recebeu o evento de remoção da outra aba.
  function canCache(place) {
    return entries().some(({p}) => p.lat === place.lat && p.lon === place.lon);
  }
  function invalidated(place, event) {
    if (!place) return false;
    if (event.key === null || (event.key === OFF && event.newValue === '1')) return true;
    if (event.key !== KEY) return false;
    if (!event.newValue) return true;
    const includes = value => JSON.parse(value || '[]').some(({p}) =>
      valid(p) && key(p) === key(place));
    try { return includes(event.oldValue) && !includes(event.newValue); }
    catch { return true; }
  }
  function record(place) {
    if (!place || seen.has(place)) return;
    seen.add(place);
    const p = clean(place);
    if (!p || place.restored || place.noCache || !enabled()) return;
    const list = entries(), index = list.findIndex(item => key(item.p) === key(p));
    const prior = index < 0 ? null : list.splice(index,1)[0];
    if (prior && (p.lat !== prior.p.lat || p.lon !== prior.p.lon)) PointCache.remove(prior.p);
    // Um toque no ponto já nomeado conserva o nome, com a nova coordenada.
    if (prior && p.label === neutral) Object.assign(p,{label:prior.p.label,detail:prior.p.detail});
    list.unshift({p, at:Date.now(), uses:Math.min(100,(prior?.uses || 0)+1)});
    save(list.slice(0,LIMIT));
  }
  function remove(p) {
    PointCache.remove(p);
    return save(entries().filter(item => key(item.p) !== key(p)));
  }
  function clear() {
    PointCache.clear();
    return save([]);
  }
  function setEnabled(on) {
    try {
      if (on) localStorage.removeItem(OFF);
      else {
        localStorage.setItem(OFF,'1');
        return clear();
      }
      return true;
    } catch { return false; }
  }
  return {entries,last,enabled,record,remove,clear,setEnabled,canCache,invalidated};
})();

// O índice de municípios e instituições é o mesmo do Caminho. O histórico,
// os favoritos e as regras de desempate ficam no aparelho.
const PointSearch = (() => {
  const states = new Map(Object.entries({
    AC:'acre',AL:'alagoas',AP:'amapa',AM:'amazonas',BA:'bahia',CE:'ceara',DF:'distrito federal',
    ES:'espirito santo',GO:'goias',MA:'maranhao',MT:'mato grosso',MS:'mato grosso do sul',
    MG:'minas gerais',PA:'para',PB:'paraiba',PR:'parana',PE:'pernambuco',PI:'piaui',RJ:'rio de janeiro',
    RN:'rio grande do norte',RS:'rio grande do sul',RO:'rondonia',RR:'roraima',SC:'santa catarina',
    SP:'sao paulo',SE:'sergipe',TO:'tocantins'
  }));
  const abbrev = {r:'rua',av:'avenida',rod:'rodovia',pca:'praca',dr:'doutor',prof:'professor'};
  function terms(s) {
    return fold(String(s).replace(/\b(\d{5})-(\d{3})\b/g,'$1$2')).split(' ').filter(t => t && !/^(da|das|de|do|dos|e)$/.test(t))
      .map(t => Object.hasOwn(abbrev,t) ? abbrev[t] : t);
  }
  function state(q) {
    // Ler a sigla antes de remover acentos. "Praça da Sé" não pede Sergipe.
    const last = q.trim().match(/(?:^|[\s,/-])([a-z]{2})$/i)?.[1].toUpperCase();
    if (terms(q).length > 1 && states.has(last) && !/\bda\s+se$/i.test(q.trim())) return last;
    const parts = q.split(/[,/]/);
    if (parts.length > 1) {
      const suffix = fold(parts.at(-1));
      for (const [uf,name] of states) if (suffix === name) return uf;
    }
    return '';
  }
  function reference(q, gps, place) {
    if (state(q) || /[,/]\s*\p{L}/u.test(q) || terms(q).length >= 4 || /\b\d{5}-?\d{3}\b/.test(q)) return null;
    if (valid(gps)) return gps;
    return valid(place) && !place.demo && !place.gps && !place.restored ? place : null;
  }
  function fromPhoton(f) {
    const props = f?.properties || {}, coords = f?.geometry?.coordinates;
    if (!Array.isArray(coords)) return null;
    const [lon, lat] = coords;
    if (!valid({lat,lon})) return null;
    const br = String(props.countrycode).toUpperCase() === 'BR';
    let region = props.state;
    if (br) for (const [uf,name] of states) if (name === fold(region)) region = uf;
    const city = catalog.localName(props.city || props.town || props.village, region);
    const town = props.type === 'city' || (props.osm_key === 'place' && /^(city|town)$/.test(props.osm_value));
    const address = [props.street, props.housenumber].filter(Boolean).join(', ');
    const label = props.name || address || city;
    if (typeof label !== 'string' || !label.trim()) return null;
    const detail = [address, props.district, city, region, props.postcode, !br && props.country]
      .filter((s,i,a) => s && s !== label && a.indexOf(s) === i).join(', ');
    return {lat,lon,label:town ? catalog.localName(label,region) : label,detail,city,uf:br ? region : '',
      kind:town ? 'cidade' : props.type === 'district' ? 'bairro' : ''};
  }
  function rank(q, pins, ref, remote = []) {
    const uf = state(q);
    const qualified = uf && !fold(q).endsWith(' '+uf.toLowerCase())
      ? q.replace(/[,/][^,/]*$/, ' '+uf) : q;
    const list = [], target = terms(qualified), query = target.join(' ');
    const location = uf ? target.slice(0,-1) : target;
    const address = location.some(w => /^\d{8}$/.test(w)) ||
      (location.length > 1 && location.some(w => /^\d+$/.test(w) ||
        ['rua','avenida','rodovia','praca','travessa','alameda','estrada'].includes(w)));
    function add(p, attrs) {
      if (!valid(p) || !p.label) return;
      const item = list.find(r => key(r.p) === key(p) || (
        fold(r.p.label) === fold(p.label) && p.label !== neutral &&
        distance(r.p,p) < 35 && fold(r.p.detail || '') === fold(p.detail || '')
      ));
      if (item) {
        Object.assign(item,attrs);
        if (attrs.catalog || (item.p.label === neutral && p.label !== neutral)) item.p = p;
      } else list.push({p,...attrs});
    }
    for (const {p,at,uses} of PointRecent.entries()) add(p,{at,uses});
    for (const p of pins) add(p,{saved:true});
    for (const c of catalog.local(qualified,ref)) add(c.place,{catalog:c});
    remote.forEach((p,index) => add(p,{index}));
    const out = [];
    for (const {p,at,uses,saved,catalog:local,index} of list) {
      const label = terms(p.label), name = label.join(' ');
      const words = label.concat(terms(p.detail || ''));
      const fits = w => words.some(v => /^\d+$/.test(w) ? v === w : v.startsWith(w));
      const exact = name === query, named = target.some(t => label.some(v => v.startsWith(t)));
      // Um estabelecimento pode ter apenas o endereço nos detalhes. Evitar
      // que uma palavra genérica como "Rua" promova todos os favoritos.
      const match = target.every(fits) && (!query || named || address);
      // A sigla precisa descrever a região, não uma palavra do logradouro.
      // Os itens guardados pelo app têm a UF no fim do detalhe, antes do CEP.
      if (!local && uf) {
        const region = p.uf ?? String(p.detail).match(/(?:^|,\s*)([A-Z]{2})(?:,\s*\d{5}-?\d{3})?$/)?.[1];
        if (region && region !== uf) continue;
        // Uma sigla ambígua também pode ser estrangeira, como Boston, MA.
        if (!region && !(index != null && target.slice(0,-1).every(fits)) &&
            !words.includes(uf.toLowerCase())) continue;
      }
      if (!local && target.some(t => /^\d+$/.test(t) && !fits(t))) continue;
      if (!local && !match && index == null) continue;
      let score = !query ? 0 : local ? local.score :
        !match ? -20 : exact ? 90 : !named ? 48 : name.startsWith(query) ? 70 : 55;
      if (score >= 0) {
        if (saved) score += 18;
        if (at) score += 12 + 13/(1+(Date.now()-at)/604800000) + 5*Math.log2(Math.min(8,uses));
        if (ref) score += 20/(1+distance(ref,p)/20000);
        if (exact && p.kind === 'bairro' && catalog.inLargeCity(p)) score += 20;
        if (index != null) score += 4/(1+index/3);
      }
      const badge = score < 0 ? 'Aproximado' : saved ? 'Favorito' :
        uses >= 3 ? 'Frequente' : at ? 'Recente' : '';
      out.push({...p,badge,score});
    }
    return out.sort((a,b) => b.score-a.score).slice(0,8);
  }
  return {rank,reference,fromPhoton};
})();
