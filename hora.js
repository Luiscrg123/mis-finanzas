'use strict';
/* Hora de Lima 'HH:MM', sin volver a leer el correo: la de Yape va en su id, y el id de un correo de Gmail empieza con el instante en que llegó.
 * Devuelve '' si no se sabe (anotado a mano, estado de Sip) o si esa hora es de otro día que el del movimiento. */
function horaDe(t) {
  const y = [t.yapeId, t.correoId].map(id => /^yape-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})-/.exec(id || '')).find(Boolean);
  if (y) return y[1] === t.fecha ? `${y[2]}:${y[3]}` : '';
  if (!/^1[0-9a-f]{15}$/.test(t.correoId || '')) return '';
  const iso = new Date(Number(BigInt('0x' + t.correoId) >> 20n) - 5 * 3600000).toISOString();
  return iso.slice(0, 10) === t.fecha ? iso.slice(11, 16) : '';
}
const horaCorta = t => { const h = horaDe(t); return h && `${Number(h.slice(0, 2)) % 12 || 12}${h.slice(2)} ${h < '12' ? 'a.' : 'p.'}\u00a0m.`; };
/* Del más reciente al más antiguo. Los que no tienen hora van al final de su día. */
const masReciente = (a, b) => b.fecha.localeCompare(a.fecha) || horaDe(b).localeCompare(horaDe(a));

if (typeof module !== 'undefined') module.exports = { horaDe, horaCorta, masReciente };
