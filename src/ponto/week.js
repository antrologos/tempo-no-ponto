/* A chance máxima de uma hora não é a chance de chover no dia.
   Somar apenas intervalos completos. Uma hora UTC pode atravessar a meia-noite local. */
const PointWeek = (() => {
  const valid = Number.isFinite;
  const mm = value => value > 0 && value < .1 ? 'Traço' : value.toFixed(1).replace('.', ',') + ' mm';
  const bands = {
    chance: [[0,'#edf2f7'],[1,'#cce8fb'],[20,'#8ac9fa'],[40,'#4394e8'],[60,'#195fbd'],[80,'#183c82']],
    volume: [[0,'#edf2f7'],[.1,'#cce8fb'],[.2,'#8ac9fa'],[2,'#2168df'],[6,'#5438a8'],[15,'#a82073']]
  };
  function color(value, type) {
    if (!valid(value)) return '';
    const stops = bands[type];
    // Um traço positivo, mesmo menor que 0,1 mm, não equivale a zero.
    if (value > 0 && value < stops[1][0]) return stops[1][1];
    for (let i=stops.length-1; i>=0; i--) if (value >= stops[i][0]) return stops[i][1];
    return '';
  }
  function chance(row, wn) {
    if (!row?.origin) return null;
    if (!wn && valid(row.chance)) return [row.chance, row.chance];
    return wn && row.prob?.length === 2 && row.prob.every(valid) ? row.prob : null;
  }
  const percent = pair => pair ? (pair[0] === pair[1] ? pair[0] : pair.join('–')) + '%' : '—';
  function summary(hours, rows, now, wn) {
    const slots = hours.map(ts => {
      const row = rows.get(ts);
      return {ts, past:ts < now, rain:row?.origin && valid(row.rain) ? row.rain : null,
        chance:ts < now ? null : chance(row,wn)};
    });
    const volumes = slots.filter(x => x.rain !== null);
    const forecast = slots.filter(x => !x.past);
    const chances = forecast.filter(x => x.chance);
    const complete = volumes.length === hours.length && hours.length > 0;
    const peak = chances.length && chances.length === forecast.length
      ? [0,1].map(i => Math.max(...chances.map(x => x.chance[i]))) : null;
    return {
      slots, peak, expected:forecast.length, chances:chances.length, volumes:volumes.length,
      total:complete ? volumes.reduce((sum,x) => sum+x.rain, 0) : null
    };
  }
  function legend(type) {
    const labels = type === 'chance' ? ['0%', '1–19', '20–39', '40–59', '60–79', '80+']
      : ['0 mm','Traço','0,2+', '2+', '6+', '15+'];
    return '<div class="week-scale">' + bands[type].map(([,hex],i) =>
      '<span><i style="background:'+hex+'"></i>'+labels[i]+'</span>').join('') + '</div>';
  }
  function rain(days, rows, clock, now, wn, selected, choice) {
    const list = days.filter(day => day.length).map(day => summary(day,rows,now,wn));
    const slots = list.flatMap(d => d.slots);
    const future = slots.filter(x => !x.past);
    const chances = future.filter(x => x.chance).length;
    const volumes = slots.filter(x => x.rain !== null).length;
    const type = choice || (chances ? 'chance' : 'volume');
    const isChance = type === 'chance';
    const partial = volumes < slots.length || chances < future.length;
    const covered = isChance ? chances : volumes, expected = isChance ? future.length : slots.length;
    // Há fusos em que as amostras começam aos 30 ou 45 minutos. Não temos
    // como repartir a chuva entre os dois dias civis sem dados mais finos.
    const periods = list.map(d => {
      const first = d.slots[0].ts, end = d.slots.at(-1).ts + HOUR;
      const shifted = [first,end].some(ts => clock.parts(ts).offset % 60 !== 0);
      return {shifted, span:'das ' + clock.hour(first,true) + ' às ' + clock.hour(end,true) + ' do dia seguinte'};
    });
    const shifted = periods.some(p => p.shifted);
    const sameSpan = periods.every(p => p.span === periods[0].span);
    const regular = list.every(d => d.slots.length === 24) && sameSpan;
    const totalLabel = shifted ? (regular ? 'Total em 24 h' : 'Soma') : 'Total do dia';
    const axis = regular ? '<div class="week-axis">' + [0,6,12,18,23].map(i =>
      '<span>'+clock.hour(list[0].slots[i].ts)+'</span>').join('') + '</div>' : '';
    const source = !future.length ? 'Estimativa passada' : wn ? 'WeatherNext 3' : 'Principal · Open-Meteo';
    const help = [];
    if (shifted) help.push(sameSpan
      ? 'Cada linha soma a chuva ' + periods[0].span + '. A hora que atravessa a meia-noite entra inteira na data em que começa.'
      : 'Os horários de cada linha mostram o período da soma. A hora que atravessa a meia-noite entra inteira na data em que começa.');
    if (!volumes && !chances) help.push('Sem dados para esses dias.');
    else if (future.length && future.every(x => x.rain === 0))
      help.push('A fonte informa 0,0 mm em todas as horas previstas. Ainda pode chover.');
    else if (future.length && future.every(x => x.rain !== null && x.rain < .2))
      help.push('A previsão indica, no máximo, traços de chuva em cada hora.');
    else if (!wn && future.some(x => x.rain === 0 && x.chance?.[0] >= 50))
      help.push('Em algumas horas, mesmo com 0,0 mm, a chance de chover chega a 50% ou mais.');
    if (partial) {
      if (chances < future.length) help.push('Falta a chance em ' + (future.length - chances) + ' h da previsão.');
      if (volumes < slots.length) help.push('Falta o volume em ' + (slots.length - volumes) + ' h do período.');
      help.push('Listras indicam horas sem dados na aba selecionada. Só mostramos o total com todas as horas do período.');
    }
    if (!regular) help.push('O relógio local muda nesta semana. Cada faixa segue as horas do próprio dia.');
    if (slots.some(x => x.past)) help.push('Cinza indica o passado estimado. A chance considera apenas as horas futuras.');
    if (future.length) {
      help.push('A chance máxima vale para uma hora, não para o dia inteiro.');
      help.push(wn ? 'A chance é de pelo menos 0,2 mm em uma hora. A cor da chance usa o topo da faixa. O volume é a média dos cenários.'
                   : 'A chance é de mais de 0,1 mm em uma hora. O volume é uma previsão separada.');
    }
    const button = (id, label) => '<button id="week-'+id+'" aria-pressed="'+(id===type)+'">'+label+'</button>';
    const header = '<div class="week-source"><span>'+source+'</span><span>'+covered+'/'+expected+' h com dados</span></div>' +
      (future.length ? '<div class="week-tabs" role="group" aria-label="Cores da semana">'+
        button('chance','Chance por hora')+button('volume','Volume por hora')+'</div>' : '') +
      legend(type) +
      '<div class="rain-head"><span>Dia</span><span>Maior chance em 1 h</span><span>'+totalLabel+'</span></div>';
    const body = list.map((d,i) => {
      const first = d.slots[0].ts, date = clock.label(first);
      const span = shifted ? periods[i].span : '';
      const total = d.total !== null ? mm(d.total) : d.volumes ? 'Incompleto' : '—';
      const peak = d.peak ? percent(d.peak) : d.chances ? 'Incompleto' : '—';
      // Mostrar o maior volume forte conhecido mesmo na aba de chance.
      // Uma lacuna no restante do dia impede afirmar que esse é o pico do dia.
      const intense = d.slots.filter(x => !x.past && x.rain >= 6)
        .sort((a,b) => b.rain - a.rain)[0];
      const emphasis = intense ? (wn ? 'Média de ' : 'Previsão de ') + mm(intense.rain) +
        ' de ' + clock.hour(intense.ts,true) + ' a ' + clock.hour(intense.ts + HOUR,true) : '';
      const selectedDay = clock.date(selected) === clock.date(first);
      const strip = d.slots.map(x => {
        const v = isChance ? x.chance?.[1] : x.rain;
        const past = isChance && x.past;
        const fill = past ? '#e3e7ea' : color(v,type);
        const desc = past ? 'Passado' : !valid(v) ? 'Sem dados' : isChance ? percent(x.chance) : mm(v);
        const hour = clock.hour(x.ts,true);
        return '<i data-time="'+x.ts+'" title="'+hour+' · '+desc+'" class="'+
          (fill ? '' : 'missing ')+(x.past ? 'past ' : '')+(parseInt(hour)%6 === 0 ? 'quarter' : '')+
          '" style="background-color:'+fill+'"></i>';
      }).join('');
      return '<button class="heat rain-day" data-day="'+first+'" aria-current="'+(selectedDay?'date':'false')+
        '" aria-label="'+date+', maior chance em uma hora '+peak+', total '+(span || 'do dia')+' '+total+
        (emphasis ? ', '+emphasis : '')+'">'+
        '<span class="rain-head"><span>'+date+'</span><span class="peak">'+peak+
        '</span><span class="total">'+total+'</span></span>'+
        (span && !sameSpan ? '<small>'+span+'</small>' : '')+'<span class="strip">'+strip+'</span>'+
        (emphasis ? '<small class="intense">'+emphasis+'</small>' : '')+'</button>';
    }).join('');
    return '<div class="rain-week">'+header+body+axis+
      '<p class="meta">Hora local. Toque no dia ou na faixa para escolher.</p>'+
      '<p class="meta">'+help.join(' ')+'</p></div>';
  }
  return {rain,summary,color,mm};
})();
