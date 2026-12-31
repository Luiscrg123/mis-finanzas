'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../cuentas.js');

const HOY = '2026-03-10';
const estado = () => ({ tx: [], ajenos: [], correo: { ignorados: [] }, cuentas: [
  { id: 'a', nombre: 'BCP', claves: ['BCP', 'BCP 1111'], saldo: 100, fecha: '2026-03-05', vistos: [] },
  { id: 'b', nombre: 'BBVA', claves: ['BBVA'], saldo: 50, fecha: '2026-03-05', vistos: [] },
  { id: 'e', nombre: 'Efectivo', claves: ['Efectivo'], saldo: 20, fecha: '2026-03-05', vistos: [] }] });
let n = 0;
const t = o => ({ id: 't' + n++, tipo: 'gasto', monto: 10, fecha: '2026-03-06', medio: 'Débito', categoria: 'Otros', desc: 'x', ...o });
const saldos = s => s.cuentas.map(c => C.estadoCuenta(s, c, HOY).saldo);
const x = (id, o) => ({ id, tipo: 'gasto', medio: 'Yape/Plin', cuenta: 'BCP 1111', moneda: 'PEN', monto: 30, fecha: '2026-03-07', comercio: 'PLIN-YO', ...o });
const propio = i => /YO$/.test(i.comercio);

test('los movimientos posteriores suben o bajan su cuenta', () => {
  const s = estado();
  s.tx.push(t({ cuenta: 'BCP 1111' }), t({ cuenta: 'BCP', tipo: 'ingreso', monto: 0.1 }), t({ medio: 'Efectivo', monto: 4 }), t({ cuenta: 'BBVA', tipo: 'pago' }),
    t({ cuenta: 'BCP 1111', medio: 'Crédito' }), t({ cuenta: 'BCP', fecha: '2026-03-04' }), t({ cuenta: 'BCP', fecha: '2026-03-20' }), t({ medio: 'Transferencia', cuentaId: 'b', monto: 1 }));
  assert.deepStrictEqual(saldos(s), [90.1, 39, 16]);
});
test('el saldo puesto hoy ya incluye lo de hoy, y lo que llega después sí cuenta', () => {
  const s = estado(), a = s.cuentas[0];
  s.tx.push(t({ cuenta: 'BCP', fecha: HOY, correoId: 'c1' }), t({ id: 'mano', cuenta: 'BCP', fecha: HOY }));
  C.ponerSaldo(s, a, 200, HOY);
  s.tx.find(q => q.id === 'mano').correoId = 'c2'; // el aviso llega luego y se une al anotado a mano
  assert.strictEqual(C.estadoCuenta(s, a, HOY).saldo, 200);
  s.tx.push(t({ cuenta: 'BCP', fecha: HOY, monto: 4 }));
  assert.strictEqual(C.estadoCuenta(s, a, HOY).saldo, 196);
});
test('un traslado propio mueve las dos cuentas y no cambia el total', () => {
  const s = estado(), items = [x('s1'), x('l1', { tipo: 'ingreso', cuenta: 'BBVA', fecha: '2026-03-08' })];
  assert.strictEqual(C.anotarAjenos(s, items, propio), 2); assert.strictEqual(C.anotarAjenos(s, items, propio), 0);
  assert.deepStrictEqual(saldos(s), [70, 80, 20]); assert.deepStrictEqual(C.trasladosSueltos(s, HOY), []);
});
test('si solo avisó un banco se pregunta la otra cuenta, y un aviso tardío no duplica', () => {
  const s = estado();
  C.anotarAjenos(s, [x('s1')], propio);
  assert.deepStrictEqual(C.trasladosSueltos(s, HOY).map(m => m.id), ['aj-s1']);
  s.ajenos.push({ id: 'par-aj-s1', par: 'aj-s1', propio: true, fecha: '2026-03-07', monto: 30, cuentaId: 'b', desc: '' });
  assert.deepStrictEqual([saldos(s), C.trasladosSueltos(s, HOY).length], [[70, 80, 20], 0]);
  C.anotarAjenos(s, [x('l1', { tipo: 'ingreso', cuenta: 'BBVA' })], propio);
  assert.deepStrictEqual([saldos(s), C.trasladosSueltos(s, HOY).length], [[70, 80, 20], 0]);
});
test('lo recibido de alguien fuera de la lista sube el saldo, y deja de contar aparte si pasa a ser ingreso', () => {
  const s = estado();
  C.anotarAjenos(s, [x('o1', { tipo: 'ingreso', cuenta: 'BBVA', comercio: 'GIL MORA' }), x('v', { fecha: '2026-03-01' })], propio);
  assert.deepStrictEqual(saldos(s), [100, 80, 20]);
  s.tx.push(t({ tipo: 'ingreso', cuenta: 'BBVA', monto: 30, correoId: 'o1' }));
  assert.deepStrictEqual(saldos(s), [100, 80, 20]);
});
test('avisa qué movimientos no tienen cuenta', () => {
  const s = estado(); s.tx.push(t({ id: 'q', cuenta: 'BCP 9999' }), t({ medio: 'Crédito' }), t({ cuenta: 'BCP' }), t({ medio: 'Débito', fecha: '2026-03-01' }));
  assert.deepStrictEqual(C.sinCuenta(s, HOY).map(m => m.id), ['q']);
});
