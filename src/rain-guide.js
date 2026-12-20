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
  explanation: 'A chance (%) diz se pode chover. Os milímetros (mm) medem a água acumulada. Cada 1 mm equivale a 1 litro por metro quadrado. Na escala do app para uma hora, 1 mm é chuva fraca, 3 mm é moderada, 8 mm é forte e 15 mm ou mais é muito forte. Uma pancada breve pode ser mais intensa que a média da hora.'
};
