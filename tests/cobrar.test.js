'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test');
const assert = require('node:assert');
const { saldoDe, movimientosDe } = require('../cobrar.js');
const { aplicarAvisos } = require('../correo.js');
const { vincularCobros } = require('../ingresos.js');

let n = 0; const id = () => 'i' + n++;
const cargo = (monto, fecha = '2026-03-05') => ({ id: id(), fecha, monto, concepto: '' });
const estado = (...cargos) => ({ tx: [], ingresos: [], cobrar: [{ id: 'c', nombre: 'Eva Lucía Rojas', categoria: 'Freelance', cargos }],
  cats: { gasto: ['Otros'], ingreso: ['Freelance', 'Otros ingresos'] }, correo: { nombre: 'Ana María Pérez Soto', tc: 0, ignorados: [], pagadores: [], ingresosDesde: '2026-03-01', reglas: {} } });
const plin = (i, monto, o) => ({ id: 'p' + i, tipo: 'ingreso', medio: 'Yape/Plin', cuenta: 'BBVA', moneda: 'PEN', monto, fecha: '2026-03-06', comercio: 'EVA LUCIA ROJAS PA', ...o });
const saldo = s => saldoDe(s.cobrar[0], s.tx);

test('un Plin descuenta la deuda y entra como ingreso una sola vez', () => {
  const s = estado(cargo(100));
  assert.strictEqual(saldo(s), 100); assert.strictEqual(s.tx.length, 0);
  const r = aplicarAvisos(s, [plin(1, 60)], id);
  assert.deepStrictEqual([r.nuevos, r.cobrados, saldo(s), s.tx[0].tipo, s.tx[0].categoria], [1, 1, 40, 'ingreso', 'Freelance']);
  aplicarAvisos(s, [plin(1, 60)], id);
  assert.deepStrictEqual([s.tx.length, saldo(s)], [1, 40]);
});
test('al terminar de pagar deja de contar lo que envía quien no está en la lista', () => {
  const s = estado(cargo(100));
  const r = aplicarAvisos(s, [plin(1, 60), plin(2, 40, { fecha: '2026-03-07' }), plin(3, 20, { fecha: '2026-03-08' })], id);
  assert.deepStrictEqual([r.nuevos, r.otros, saldo(s)], [2, 1, 0]);
});
test('no descuenta pagos anteriores a la deuda, de otra persona ni con un solo nombre', () => {
  const s = estado(cargo(100));
  assert.strictEqual(aplicarAvisos(s, [plin(1, 50, { fecha: '2026-03-04' }), plin(2, 50, { comercio: 'EVA GIL' })], id).otros, 2);
  s.cobrar[0].nombre = 'Eva';
  assert.strictEqual(aplicarAvisos(s, [plin(3, 50)], id).cobrados, 0);
  assert.strictEqual(saldo(s), 100);
});
test('lo que sobra de un pago no queda a favor y una deuda nueva se suma', () => {
  const s = estado(cargo(100), cargo(80, '2026-03-20'));
  s.tx.push({ id: 'a', tipo: 'ingreso', cobroId: 'c', monto: 150, fecha: '2026-03-10' });
  assert.deepStrictEqual(movimientosDe(s.cobrar[0], s.tx).lista.map(m => m.descuenta), [0, 100, 0]);
  assert.strictEqual(saldo(s), 80);
  s.tx[0].monto = 30; assert.strictEqual(saldo(s), 150);
  s.tx = []; assert.strictEqual(saldo(s), 180);
});
test('suma céntimos sin error', () => {
  const s = estado(cargo(0.3)); s.tx.push(...[0.1, 0.2].map(monto => ({ id: id(), tipo: 'ingreso', cobroId: 'c', monto, fecha: '2026-03-06' })));
  assert.strictEqual(saldo(s), 0);
});
test('un pago anotado a mano se une con su aviso, no con el de otra persona', () => {
  const s = estado(cargo(100)); s.correo.pagadores = ['Eva Rojas', 'Leo Gil'];
  s.tx.push({ id: 'm', tipo: 'ingreso', cobroId: 'c', cobroCreado: true, monto: 100, fecha: '2026-03-08' });
  const r = aplicarAvisos(s, [plin(1, 100, { comercio: 'LEO GIL', fecha: '2026-03-08' }), plin(2, 100)], id);
  assert.deepStrictEqual([r.nuevos, r.enlazados, s.tx.length, s.tx[0].correoId], [1, 1, 2, 'p2']);
});
test('un ingreso ya anotado a mano también descuenta cuando llega su aviso', () => {
  const s = estado(cargo(100)); s.tx.push({ id: 'm', tipo: 'ingreso', monto: 100, fecha: '2026-03-06' });
  aplicarAvisos(s, [plin(1, 100)], id);
  assert.deepStrictEqual([s.tx.length, saldo(s)], [1, 0]);
});
test('con un ingreso fijo, solo descuenta si es justo lo que debe', () => {
  const s = estado(cargo(100)), coincide = () => true;
  s.ingresos.push({ id: 'f', nombre: 'Eva Rojas', monto: 80, cada: 'semana', dia: 5, desde: '2026-03-01' });
  const r = aplicarAvisos(s, [plin(1, 80), plin(2, 100)], id);
  assert.deepStrictEqual([r.nuevos, r.cobrados, saldo(s)], [2, 1, 0]);
  assert.strictEqual(vincularCobros(s, coincide), 1);
  assert.deepStrictEqual(s.tx.map(t => [t.monto, t.ingresoId]), [[80, 'f'], [100, undefined]]);
});
