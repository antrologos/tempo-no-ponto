/* Posição aparente do Sol segundo as equações NOAA/Meeus.
   https://gml.noaa.gov/grad/solcalc/calcdetails.html
   UTC em milissegundos. Longitudes positivas para leste. Centro do Sol,
   horizonte geométrico local horizontal. O limiar de -0,833° já inclui
   semidiâmetro e refração padrão. A altitude do terreno, sozinha, não
   informa a altura relativa do observador sobre o horizonte visível. */
const Solar = (() => {
  const RAD = Math.PI/180, DAY = 86400000, SUN = -0.833;
  const levels = [[SUN,'sunrise','sunset'],[-6,'civilDawn','civilDusk'],
    [-12,'nauticalDawn','nauticalDusk'],[-18,'astronomicalDawn','astronomicalDusk']];
  const mod = (x,n) => ((x % n)+n)%n;
  const wrap = x => mod(x+180,360)-180;
  const valid = (lat,lon,t) => [lat,lon,t].every(Number.isFinite) &&
    Math.abs(lat)<=90 && Math.abs(lon)<=180 && Math.abs(t)<1e14;
  const {sin,cos,tan,asin,atan2} = Math;
  function position(lat,lon,t){
    if(!valid(lat,lon,t)) return null;
    const T = (t/DAY-10957.5)/36525;
    const L = mod(280.46646 + T*(36000.76983+0.0003032*T),360)*RAD;
    const M = (357.52911 + T*(35999.05029-0.0001537*T))*RAD;
    const e = 0.016708634-T*(0.000042037+0.0000001267*T);
    const c = (1.914602-T*(0.004817+0.000014*T))*sin(M)+(0.019993-0.000101*T)*sin(2*M)+0.000289*sin(3*M);
    const u = (125.04-1934.136*T)*RAD;
    const lambda = L+(c-0.00569-0.00478*sin(u))*RAD;
    const eps = (23+(26+(21.448-T*(46.815+T*(0.00059-0.001813*T)))/60)/60+0.00256*cos(u))*RAD;
    const dec = asin(sin(eps)*sin(lambda)), y = tan(eps/2)**2;
    const eq = y*sin(2*L)-2*e*sin(M)+4*e*y*sin(M)*cos(2*L)-0.5*y*y*sin(4*L)-1.25*e*e*sin(2*M);
    const h = (mod(t,DAY)/DAY*360 + lon - 180)*RAD + eq, phi = lat*RAD;
    const up = sin(phi)*sin(dec) + cos(phi)*cos(dec)*cos(h);
    const east = -cos(dec)*sin(h), north = cos(phi)*sin(dec)-sin(phi)*cos(dec)*cos(h);
    const elevation = asin(Math.max(-1,Math.min(1,up)))/RAD;
    const azimuth = Math.abs(lat) === 90 || Math.hypot(east,north)<1e-9 ? null : mod(atan2(east,north)/RAD,360);
    const phase = elevation >= SUN ? 'day' : elevation >= -6 ? 'civil' :
      elevation >= -12 ? 'nautical' : elevation >= -18 ? 'astronomical' : 'night';
    return {elevation,azimuth,phase,night:elevation<SUN,rising:sin(h)<0};
  }

  // Rumo no trecho próximo, a partir da geometria ordenada da estrada.
  // Ignorar intervalos degenerados, cotovelos e retornos que confundiriam
  // o rumo médio entre as duas extremidades da amostra.
  const bearings = new WeakMap();
  function bearing(s){
    if(!Array.isArray(s?.piece) || s.piece.length<2 || !valid(s.lat,s.lon,0)) return null;
    if(bearings.get(s)?.piece===s.piece) return bearings.get(s).result;
    const scale = cos(s.lat*RAD);
    let dx=0, dy=0, total=0;
    for(let i=1;i<s.piece.length;i++){
      const a=s.piece[i-1], b=s.piece[i];
      if(!valid(a?.[1],a?.[0],0) || !valid(b?.[1],b?.[0],0)) return null;
      const x = wrap(b[0]-a[0])*scale*111195, y=(b[1]-a[1])*111195;
      const length = Math.hypot(x,y);
      if(!length) continue;
      const ax=wrap(a[0]-s.lon)*scale*111195, ay=(a[1]-s.lat)*111195;
      // Recorte do segmento pela janela de 250 m ao redor da passagem.
      const f=-(ax*x+ay*y)/(length*length);
      const d2=(ax*y-ay*x)**2/(length*length);
      if(d2>250**2) continue;
      const span=Math.sqrt(250**2-d2)/length;
      const weight=Math.max(0,Math.min(1,f+span)-Math.max(0,f-span));
      dx+=x*weight; dy+=y*weight; total+=length*weight;
    }
    const result = total<30 || Math.hypot(dx,dy)<0.97*total ? null : mod(atan2(dx,dy)/RAD,360);
    bearings.set(s,{piece:s.piece,result});
    return result;
  }
  // Só o perfil efetivamente amostrado ao longo da estrada. Sem uma crista
  // observada, a sombra é desconhecida. Não extrapolar o terreno dos lados,
  // o efeito de construções ou o horizonte visível a partir da altitude.
  function shadow(s,sun,relief,route){
    const trace=relief?.sourceProfile, path=route?.coords, axis=route?.cumDist;
    if(!trace || !['terreno','om'].includes(relief.src) || !Number.isFinite(s?.dist) ||
       s.roadInfo?.bridge || s.roadInfo?.tunnel || s.tunnel || !valid(s.lat,s.lon,0) ||
       !Number.isFinite(sun?.azimuth) || !Number.isFinite(sun?.elevation) ||
       sun.elevation<1.5 || sun.elevation>12 || !Array.isArray(path) ||
       path.length<2 || axis?.length!==path.length) return null;
    const {raw,treated,cuts=[],step}=trace;
    if(!Array.isArray(raw) || raw.length<3 || raw.length!==treated?.length || !Array.isArray(cuts) ||
       !Number.isFinite(step) || !(step>=30 && step<=200) || !Number.isFinite(route.dist) ||
       s.dist<0 || s.dist>route.dist || Math.abs(route.dist-(raw.length-1)*step)>1 ||
       (relief.src==='terreno' && (!(relief.fine?.z>=11) || Math.abs(s.lat)>85))) return null;
    const measured = i => Number.isFinite(raw[i]) && raw[i]>-450 && raw[i]<9000 &&
      Number.isFinite(treated[i]) && Math.abs(raw[i]-treated[i])<=12 &&
      !cuts.some(c=>i>=c.a && i<=c.b);
    const idx=s.dist/step, a=Math.floor(idx), b=Math.min(Math.ceil(idx),raw.length-1);
    if(!measured(a) || !measured(b)) return null;
    // Elevar o observador 2 m acima da maior cota local. Reservar 30 m para
    // incerteza vertical, 0,8° para refração e bordo superior do disco solar.
    // Margens conservadoras do filtro, sem garantia de obstrução do Sol.
    const observer=Math.max(raw[a],raw[b],treated[a],treated[b],Number.isFinite(s.alt)?s.alt:-450)+2;
    const phi=s.lat*RAD, az=sun.azimuth*RAD, R=6371008.8;
    let prev=null;
    for(let i=Math.max(0,Math.floor(idx-12000/step));i<=Math.min(raw.length-1,idx+12000/step);i++){
      if(!measured(i)) continue;
      const h=Math.min(raw[i],treated[i])-observer-30;
      if(h<=0) continue;
      // Reconstituir apenas posições originais de alongByDist, a cada step.
      const {lo,hi,f}=bracket(axis,i*step), p=path[lo], q=path[hi];
      if(!valid(p?.[1],p?.[0],0) || !valid(q?.[1],q?.[0],0) || Math.abs(q[0]-p[0])>180) continue;
      const lat=(p[1]+f*(q[1]-p[1]))*RAD, dl=wrap(p[0]+f*(q[0]-p[0])-s.lon)*RAD;
      const east=R*cos(lat)*sin(dl), north=R*(cos(phi)*sin(lat)-sin(phi)*cos(lat)*cos(dl));
      const d=Math.hypot(east,north), across=Math.abs(east*cos(az)-north*sin(az));
      if(d<500 || d>8000 || across>Math.min(35,d*sin(RAD)) ||
         east*sin(az)+north*cos(az)<=0) continue;
      const angle=atan2(h-d*d/(2*R),d)/RAD;
      if(angle<=sun.elevation+0.8) continue;
      // Dois pontos consecutivos no rumo do Sol reduzem o efeito de picos espúrios.
      if(prev?.i===i-1 && Math.abs(prev.d-d)>0.7*step){
        return {angle:Math.min(angle,prev.angle),distance:Math.min(prev.d,d),points:2};
      }
      prev={i,d,angle};
    }
    return null;
  }
  function at(s,t,p={},googleType,relief,route){
    const sun = position(s?.lat,s?.lon,t);
    if(!sun) return null;
    const heading = bearing(s);
    const offset = heading==null || sun.azimuth==null ? null : Math.abs(wrap(heading-sun.azimuth));
    const aligned = offset!=null && offset<=15 && sun.elevation>=1.5 && sun.elevation<=12;
    const codes = Object.values(p?.per || {}).map(v=>v?.code).filter(Number.isFinite);
    if(Number.isFinite(p?.sky)) codes.push(p.sky);
    const clear = (!googleType || ['CLEAR','MOSTLY_CLEAR'].includes(googleType)) &&
      (codes.length>0 || !!googleType) && codes.every(x=>x===0 || x===1);
    const shade = aligned ? shadow(s,sun,relief,route) : null;
    const glare = aligned && !shade && clear && !p?.fog && !p?.lowVis && !p?.thunder && !p?.past &&
      (p?.vis==null || p.vis>=5000) && (p?.pop==null || p.pop<0.3) &&
      !(p?.gqpf>0 || p?.med>0) && !s.tunnel && !s.roadInfo?.tunnel;
    return {...sun,heading,offset,aligned,shade,glare};
  }

  // Cruzamentos refinados no ponto ocupado a cada instante, sem arredondar
  // a hora de passagem para a hora meteorológica nem para a amostra vizinha.
  function crossings(start,end,locate,knots){
    const result=[];
    const height = t => {
      const p=locate(t);
      return position(p.lat,p.lon,t)?.elevation;
    };
    let left=start, h0=height(left);
    for(const right of knots){
      if(right<=left || right>end) continue;
      const h1=height(right);
      if(h0!=null && h1!=null) for(const [angle,up,down] of levels){
        if((h0>=angle)===(h1>=angle)) continue;
        let a=left, b=right;
        while(b-a>100){
          const m=(a+b)/2;
          if((height(m)>=angle)===(h0>=angle)) a=m; else b=m;
        }
        const t=Math.round((a+b)/2);
        result.push({kind:h1>=angle ? up : down,t,...locate(t)});
      }
      left=right; h0=h1;
    }
    return result.sort((a,b)=>a.t-b.t);
  }
  function day(lat,lon,t){
    if(!valid(lat,lon,t)) return null;
    const shift=lon*DAY/360, start=Math.floor((t+shift)/DAY)*DAY-shift, end=start+DAY;
    const place=()=>({lat,lon});
    const height=x=>position(lat,lon,x).elevation;
    // Incluir os extremos para não perder dias e noites muito curtos
    // nas proximidades dos círculos polares.
    function extreme(a,b,sign){
      while(b-a>100){
        const l=(2*a+b)/3, r=(a+2*b)/3;
        if(sign*height(l)<sign*height(r)) a=l; else b=r;
      }
      return (a+b)/2;
    }
    const knots=[extreme(start,start+DAY/4,-1),extreme(start+DAY/4,start+3*DAY/4,1),
      extreme(start+3*DAY/4,end,-1),end];
    const events=crossings(start,end,place,knots);
    const lookup=k=>events.find(e=>e.kind===k)?.t ?? null;
    const sunrise=lookup('sunrise'), sunset=lookup('sunset');
    const polar=sunrise==null && sunset==null ? (height(t)>=SUN ? 'day' : 'night') : null;
    return {sunrise,sunset,polar,events};
  }
  function bracket(axis,value){
    let lo=0, hi=axis.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(axis[mid]<=value) lo=mid; else hi=mid;
    }
    const size=axis[hi]-axis[lo];
    return {lo,hi,f:size>0 ? Math.max(0,Math.min(1,(value-axis[lo])/size)) : 0};
  }
  function roadPosition(axis,distances,elapsed,live){
    // Inverter o perfil de tempo medido a partir da posição atual.
    // O primeiro vértice posterior ao GPS pode estar longe da posição exata.
    const profile=live?.profile;
    if(profile?.cumDur?.length>=2 && profile.cumDur.length===profile.cumDist?.length &&
       live.ratio>0 && Number.isFinite(live.d) && elapsed>=live.t){
      const {lo,hi,f}=bracket(profile.cumDur,elapsed-live.t);
      const d=profile.cumDist[lo]+f*(profile.cumDist[hi]-profile.cumDist[lo]);
      return bracket(distances,live.d+d/live.ratio);
    }
    return bracket(axis,elapsed);
  }
  function transitions(samples,pts,first=0,route=null){
    const events=[];
    if(!Array.isArray(samples) || !Array.isArray(pts)) return events;
    for(let i=Math.max(0,first);i<Math.min(samples.length,pts.length)-1;i++){
      const a=samples[i], b=samples[i+1], start=pts[i]?.t, end=pts[i+1]?.t;
      if(!valid(a?.lat,a?.lon,start) || !valid(b?.lat,b?.lon,end) ||
         end<=start || pts[i].past || pts[i+1].past) continue;
      const path=route?.coords, axis=route?.cumDur, distances=route?.cumDist;
      const usable=path?.length>=2 && path.length===axis?.length && path.length===distances?.length &&
        a.t>=axis[0] && b.t>a.t && b.t<=axis[axis.length-1]+0.001;
      function locate(t){
        const f=Math.max(0,Math.min(1,(t-start)/(end-start)));
        let p=a, q=b, ratio=f;
        if(usable && f>0 && f<1){
          const elapsed=a.t+(b.t-a.t)*f;
          const segment=roadPosition(axis,distances,elapsed,route.liveTiming);
          const {lo,hi}=segment;
          ratio=segment.f;
          p={lon:path[lo][0],lat:path[lo][1],dist:distances[lo]};
          q={lon:path[hi][0],lat:path[hi][1],dist:distances[hi]};
        }
        const d=p.dist+(q.dist-p.dist)*ratio;
        return {lat:p.lat+(q.lat-p.lat)*ratio,lon:wrap(p.lon+wrap(q.lon-p.lon)*ratio),
          km:Number.isFinite(d) ? d/1000 : null,i:f<0.5 ? i : i+1};
      }
      const n=Math.min(10080,Math.ceil((end-start)/60000));
      const knots=Array.from({length:n},(_,j)=>start+(end-start)*(j+1)/n);
      events.push(...crossings(start,end,locate,knots));
    }
    return events;
  }
  return {position,at,bearing,transitions,day,shadow};
})();
