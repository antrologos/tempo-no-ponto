/* Todos os relógios do ponto são de validade, nunca do computador.
   Percorrer instantes UTC preserva horas repetidas e omitidas pelo horário de verão. */
const HOUR = 3600000,
  DAY = 24 * HOUR,
  isoUTC = (t) => new Date(t).toISOString().slice(0, 10);
class AppError extends Error {}
const PointTime = (() => {
  const today = (t) => Math.floor(t / HOUR) * HOUR;
  function at(zone) {
    const fmt = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    });
    const dayLabel = new Intl.DateTimeFormat('pt-BR', {
      timeZone: zone,
      day: '2-digit',
      weekday: 'short',
      month: 'short'
    });
    const cache = new Map();
    function parts(t) {
      if (!cache.has(t)) {
        if (cache.size > 2000) cache.clear();
        const p = Object.fromEntries(fmt.formatToParts(t).map((x) => [x.type, x.value]));
        const date = p.year + '-' + p.month + '-' + p.day;
        const offset =
          (Date.parse(date + 'T' + p.hour + ':' + p.minute + 'Z') - Math.floor(t / 60000) * 60000) / 60000;
        cache.set(t, { date, h: p.hour + 'h' + (p.minute === '00' ? '' : p.minute), offset });
      }
      return cache.get(t);
    }
    function hours(date) {
      const midnight = Date.parse(date + 'T00:00Z');
      if (!Number.isFinite(midnight)) return [];
      const result = [];
      for (let i = -14; i < 37; i++) {
        const t = midnight + i * HOUR;
        if (parts(t).date === date) result.push(t);
      }
      return result;
    }
    function hour(t, disambiguate = false) {
      const { h, offset } = parts(t);
      if (disambiguate && (h === parts(t - HOUR).h || h === parts(t + HOUR).h)) {
        return (
          h +
          ' UTC' +
          (offset >= 0 ? '+' : '−') +
          Math.floor(Math.abs(offset) / 60) +
          (offset % 60 ? ':' + String(Math.abs(offset) % 60).padStart(2, '0') : '')
        );
      }
      return h;
    }
    return {
      hours,
      hour,
      parts,
      date: (t) => parts(t).date,
      label: (t) => dayLabel.format(t).replaceAll(' de ', ' ').replaceAll('.', '')
    };
  }
  return { at, today, add: (date, n) => isoUTC(Date.parse(date + 'T00:00Z') + n * DAY) };
})();
function hav(a, b) {
  /* distância em metros entre [lon, lat] */
  const R = 6371008.8,
    k = Math.PI / 180;
  const dLat = (b[1] - a[1]) * k,
    dLon = (b[0] - a[0]) * k;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * k) * Math.cos(b[1] * k) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
