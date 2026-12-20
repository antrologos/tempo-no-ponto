/* Referência visual de volumes em UMA hora. Não é um limiar oficial de alerta.
   Os cortes seguem a régua da viagem, distinguindo traços de zero. */
const RainGuide = {
  label(mm) {
    if (!Number.isFinite(mm) || mm < 0) return 'Sem dados';
    if (mm === 0) return 'Sem chuva';
    if (mm < 0.2) return 'Traços de chuva';
    if (mm < 2) return 'Chuva fraca';
    if (mm < 6) return 'Chuva moderada';
    if (mm < 15) return 'Chuva forte';
    return 'Chuva muito forte';
  },
  hasSnow({snow, code}) {
    // O modelo pode indicar neve mesmo sem publicar a altura em centímetros.
    return snow > 0 || [71, 73, 75, 77, 85, 86].includes(code);
  },
  // Os três campos descrevem o mesmo intervalo, datado pelo fim da hora.
  // A indicação de uma pancada não mede a quantidade acumulada.
  assess(row) {
    const {rain, code} = row;
    const intense = Number.isFinite(rain) && rain >= 6;
    if ([56, 57, 66, 67].includes(code))
      return {source:'ice', warning:code === 67 ? 'Chuva congelante forte' : 'Precipitação congelante'};
    if (RainGuide.hasSnow(row)) return {source:'snow', warning:intense ? 'Precipitação intensa' : ''};
    if (code === 82) return {source:'code', warning:'Pancadas muito fortes'};
    if (intense) return {source:'volume', warning:RainGuide.label(rain)};
    if (code === 65) return {source:'code', warning:'Chuva forte'};
    return {source:null, warning:''};
  },
  warning(row) {
    return RainGuide.assess(row).warning;
  },
  heavyRain(row) {
    const {source} = RainGuide.assess(row);
    return source === 'volume' || source === 'code';
  },
  explanation: 'A chance (%) diz se pode chover. Os milímetros (mm) medem a água acumulada. Cada 1 mm equivale a 1 litro por metro quadrado. Na escala do app para uma hora, 1 mm é chuva fraca, 3 mm é moderada, 8 mm é forte e 15 mm ou mais é muito forte.',
  burst: 'Uma pancada forte pode durar poucos minutos e acumular pouca água na hora inteira.'
};

// O laboratório pode reproduzir a mesma decisão em Node, sem a interface.
if (typeof module !== 'undefined' && module.exports) module.exports = RainGuide;
