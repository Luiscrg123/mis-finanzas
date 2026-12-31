'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test');
const assert = require('node:assert');
const { iguales, fusionar, sinRepetir } = require('../nube.js');

test('une cambios hechos en dos equipos', () => {
  const base = { tx: [{ id: 'a', monto: 1 }, { id: 'b', monto: 2 }, { id: 'c', monto: 3 }], correo: { tc: 0, reglas: {} } };
  const local = { tx: [{ id: 'a', monto: 1 }, { id: 'c', monto: 30 }, { id: 'd', monto: 4 }], correo: { tc: 3.7, reglas: { X: 'Salud' } } };
  const remoto = { tx: [{ id: 'a', monto: 10 }, { id: 'b', monto: 2 }, { id: 'c', monto: 3 }, { id: 'e', monto: 5 }], correo: { tc: 0, reglas: { Y: 'Ropa' } } };
  const r = fusionar(base, local, remoto);
  assert.deepStrictEqual(r.tx.map(t => [t.id, t.monto]).sort(), [['a', 10], ['c', 30], ['d', 4], ['e', 5]]); // b se borró aquí y no vuelve
  assert.deepStrictEqual(r.correo, { tc: 3.7, reglas: { X: 'Salud', Y: 'Ropa' } });
});
test('si ambos cambian lo mismo gana local, y lo borrado en el otro equipo no vuelve', () => {
  assert.strictEqual(fusionar({ m: 1 }, { m: 2 }, { m: 3 }).m, 2);
  assert.deepStrictEqual(fusionar({ l: ['x', 'y'] }, { l: ['x', 'y', 'z'] }, { l: ['y'] }).l, ['y', 'z']);
  assert.deepStrictEqual(fusionar({ a: 1, b: { n: 1 } }, { a: 2, b: { n: 1 } }, { a: 1 }), { a: 2 });
});
test('los recibos se reconocen por mes y quedan en orden', () => {
  const b = [{ vence: '2026-03-03', monto: 10 }];
  const r = fusionar(b, [...b, { vence: '2026-05-03', monto: 7 }], [{ vence: '2026-03-04', monto: 12 }, { vence: '2026-04-03', monto: 5 }]);
  assert.deepStrictEqual(r.map(x => [x.vence, x.monto]), [['2026-03-04', 12], ['2026-04-03', 5], ['2026-05-03', 7]]);
});
test('no importa el orden de las claves', () => {
  assert.ok(iguales({ a: 1, b: [{ c: 2, d: undefined }] }, { b: [{ c: 2 }], a: 1 }));
  assert.ok(!iguales({ a: 1 }, { a: 1, b: null }));
});
test('el mismo correo leído en dos equipos queda una vez', () => {
  const tarjeta = (id, vence) => ({ id, tipo: 'tarjeta', nombre: 'Tarjeta Sip', comprasAnotadas: id === 'd2', recibos: [{ vence, monto: 5 }] });
  const s = sinRepetir({ deudas: [tarjeta('d1', '2026-03-03'), tarjeta('d2', '2026-04-03')],
    tx: [{ id: '1', correoId: 'm' }, { id: '2', correoId: 'm', deudaId: 'd2' }, { id: '3' }, { id: '4' }] });
  assert.deepStrictEqual(s.tx, [{ id: '2', correoId: 'm', deudaId: 'd1' }, { id: '3' }, { id: '4' }]);
  assert.strictEqual(s.deudas.length, 1);
  assert.strictEqual(s.deudas[0].recibos.length, 2);
  assert.ok(s.deudas[0].comprasAnotadas);
});
test('la misma cuenta puesta en dos equipos no suma dos veces', () => {
  const s = sinRepetir({ deudas: [], tx: [{ id: '1', cuentaId: 'c2' }], ajenos: [{ id: 'aj', cuentaId: 'c2' }], cuentas: [{ id: 'c1', nombre: 'BCP', saldo: 10 }, { id: 'c2', nombre: 'bcp ', saldo: 9 }, { id: 'c3', nombre: 'BBVA', saldo: 1 }] });
  assert.deepStrictEqual(s.cuentas.map(c => c.id), ['c1', 'c3']);
  assert.deepStrictEqual([s.tx[0].cuentaId, s.ajenos[0].cuentaId], ['c1', 'c1']);
});
test('un yapeo unido al aviso del banco en un equipo no se repite con el del otro', () => {
  const unido = { id: '1', correoId: 'bcp', yapeId: 'yape-1', cuenta: 'BCP *1', persona: true };
  const s = sinRepetir({ deudas: [], tx: [{ id: '2', correoId: 'yape-1', cuenta: 'BCP' }, { ...unido }, { id: '3', correoId: 'bcp', cuenta: 'BCP *1' }, { id: '4', correoId: 'yape-2' }],
    ajenos: [{ id: 'aj-yape-9', correoId: 'yape-9' }, { id: 'aj-b', correoId: 'b', yapeId: 'yape-9' }, { id: 'par-x', par: 'aj-yape-9' }] });
  assert.deepStrictEqual(s.tx, [unido, { id: '4', correoId: 'yape-2' }]);
  assert.deepStrictEqual(s.ajenos, [{ id: 'aj-b', correoId: 'b', yapeId: 'yape-9' }, { id: 'par-x', par: 'aj-b' }]);
});
test('si queda el movimiento de la deuda, conserva los avisos y la marca de persona', () => {
  const s = sinRepetir({ deudas: [], tx: [{ id: '1', correoId: 'bcp', yapeId: 'yape-1', cuenta: 'BCP *1', persona: true }, { id: '2', correoId: 'yape-1', cuenta: 'BCP', deudaId: 'd' }] });
  assert.deepStrictEqual(s.tx, [{ id: '2', correoId: 'bcp', yapeId: 'yape-1', cuenta: 'BCP *1', deudaId: 'd', persona: true }]);
});
