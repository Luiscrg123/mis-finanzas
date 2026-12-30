'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test');
const assert = require('node:assert');
const D = require('../deudas.js');
const { aplicarAvisos } = require('../correo.js');

const prestamo = o => ({ id: 'p', tipo: 'prestamo', nombre: 'Préstamo Acme', cuota: 100, ultima: 90, total: 5, previas: 2, primera: '2026-01-31', ...o });
const tarjeta = o => ({ id: 'c', tipo: 'tarjeta', nombre: 'Tarjeta Sip', linea: 1000, cierre: 15, dia: 8, recibos: [{ vence: '2026-02-08', monto: 200 }], ...o });
const gasto = o => ({ id: 'g', tipo: 'gasto', fecha: '2026-01-31', monto: 100, categoria: 'Deudas', desc: 'Acme', ...o });

test('préstamo: vencimientos a fin de mes, saldo y última cuota distinta', () => {
  const d = prestamo(), e = D.estadoDeuda(d, [], '2026-01-29');
  assert.deepStrictEqual(e.cuotas.map(c => c.vence), ['2026-01-31', '2026-02-28', '2026-03-31']);
  assert.deepStrictEqual([e.pagadas, e.saldo, e.pend, e.dias], [2, 290, 100, 2]);
});
test('préstamo: pagar avanza y cancelar por adelantado lo termina', () => {
  const d = prestamo(), t = gasto(); D.enlazar(d, t, 3);
  assert.deepStrictEqual([D.estadoDeuda(d, [t], '2026-02-01').sig.n, D.estadoDeuda(d, [t], '2026-02-01').saldo], [4, 190]);
  t.deudaFin = true;
  const e = D.estadoDeuda(d, [t], '2026-02-01');
  assert.deepStrictEqual([e.fin, e.saldo, e.pagadas], [true, 0, 5]);
});
test('tarjeta: ciclo, pago parcial y cambio de año', () => {
  const d = tarjeta();
  assert.strictEqual(D.cierreDe(d, '2026-01-08'), '2025-12-15');
  assert.strictEqual(D.cierreDe({ cierre: 5 }, '2026-01-28'), '2026-01-05');
  const antes = gasto({ id: 'a', fecha: '2026-01-15', deudaId: 'c' }), t = gasto({ monto: 50, deudaId: 'c' });
  const e = D.estadoDeuda(d, [antes, t], '2026-02-10');
  assert.deepStrictEqual([e.pend, e.dias, e.nuevoCiclo], [150, -2, false]);
  assert.ok(D.estadoDeuda(d, [t], '2026-02-16').nuevoCiclo);
  d.recibos.push({ vence: '2026-03-08', monto: 300 });
  const pago2 = gasto({ id: 'h', fecha: '2026-02-20', monto: 300, deudaId: 'c' });
  assert.deepStrictEqual(D.recibosDe(d, [t, pago2]).map(r => r.falta), [150, 0]);
});
test('tarjeta sin monto: queda por ingresar', () => {
  const e = D.estadoDeuda(tarjeta({ recibos: [{ vence: '2026-02-08', monto: null }] }), [], '2026-02-01');
  assert.deepStrictEqual([e.pend, e.saldo, e.dias], [null, 0, 7]);
});
test('aviso del día de pago y de la última cuota', () => {
  assert.strictEqual(D.avisoDePago('2026-11-05', 10, 7), 'Se entiende que usted paga el día 5 de cada mes. Le quedan 3 cuotas; la última vence el 5 de enero de 2027.');
  assert.match(D.avisoDePago('2026-11-05', 10, 9), /Le queda 1 cuota, que vence el 5 de noviembre de 2026/);
  assert.strictEqual(D.avisoDePago('2026-11-05', NaN, 0), 'Se entiende que usted paga el día 5 de cada mes.');
  assert.match(D.avisoDePago('2027-01-31', 2, 0), /último día si el mes es más corto.*28 de febrero de 2027/);
  assert.strictEqual(D.avisoDePago('', 10, 0), '');
});
test('pendiente del mes', () => {
  const s = { deudas: [prestamo(), tarjeta()], tx: [] };
  assert.strictEqual(D.pendienteEnMes(s, '2026-02'), 300);
  s.deudas[1].comprasAnotadas = true;
  assert.strictEqual(D.pendienteEnMes(s, '2026-02'), 100);
});

const estado = deudas => ({ deudas, tx: [], cats: { gasto: ['Deudas', 'Otros'], ingreso: ['Otros ingresos'] }, correo: { nombre: '', tc: 0, ignorados: [], reglas: {} } });
const aviso = o => ({ id: 'm1', tipo: 'gasto', medio: 'Yape/Plin', cuenta: 'BBVA', moneda: 'PEN', monto: 200, fecha: '2026-02-03', comercio: 'PLIN-X', ...o });
let n = 0; const id = () => 't' + n++;

test('el pago que llega del correo se une solo a la tarjeta, una vez', () => {
  const s = estado([tarjeta()]);
  aplicarAvisos(s, [aviso({ comercio: 'FINANCIERA OH SA' })], id);
  assert.strictEqual(D.vincularPagos(s, '2026-02-04'), 1);
  assert.strictEqual(D.vincularPagos(s, '2026-02-04'), 0);
  assert.strictEqual(D.estadoDeuda(s.deudas[0], s.tx, '2026-02-04').pend, 0);
});
test('un pago marcado a mano y su aviso del correo quedan en un solo movimiento', () => {
  for (const comprasAnotadas of [false, true]) {
    const s = estado([tarjeta({ comprasAnotadas })]);
    const t = gasto({ monto: 200, fecha: '2026-02-07', desc: 'Pago Tarjeta Sip' }); D.enlazar(s.deudas[0], t); s.tx.push(t);
    assert.strictEqual(aplicarAvisos(s, [aviso({ comercio: 'FINANCIERA OH SA' })], id).enlazados, 1);
    assert.deepStrictEqual([s.tx.length, s.tx[0].correoId, s.tx[0].tipo], [1, 'm1', comprasAnotadas ? 'pago' : 'gasto']);
  }
});
test('no une compras ajenas ni lo que el usuario separó', () => {
  const s = estado([tarjeta(), prestamo()]);
  s.tx = [gasto({ id: '1', categoria: 'Otros', desc: 'Bodega', fecha: '2026-02-01' }), gasto({ id: '2', monto: 77 }),
    gasto({ id: '3', desc: 'Pago Tarjeta Sip', monto: 200, fecha: '2026-02-02', deudaNo: true })];
  assert.strictEqual(D.vincularPagos(s, '2026-02-04'), 0);
  assert.deepStrictEqual(D.candidatos(s.deudas[0], s.tx, '2026-02-04').map(t => t.id), ['3', '2']);
});
test('con las compras ya anotadas el pago no suma como gasto, y separarlo lo revierte', () => {
  const t = gasto(); D.enlazar(tarjeta({ comprasAnotadas: true }), t);
  assert.strictEqual(t.tipo, 'pago');
  D.desenlazar(t);
  assert.deepStrictEqual([t.tipo, t.deudaId, t.deudaNo], ['gasto', undefined, true]);
});
