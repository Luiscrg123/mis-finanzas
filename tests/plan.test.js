'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test'), assert = require('node:assert');
const { planDeudas, limitePlan, gastoDiario } = require('../plan.js');
const HOY = '2026-03-01';
const estado = (saldo, o) => ({ tx: [], ajenos: [], fijos: [], ingresos: [], cobrar: [], plan: { diario: 0, esperados: [] }, correo: { ignorados: [] },
  cuentas: saldo === null ? [] : [{ id: 'c', nombre: 'Banco', claves: ['BCP'], saldo, fecha: HOY, vistos: [] }],
  deudas: [{ id: 'p', tipo: 'prestamo', nombre: 'Préstamo Acme', cuota: 100, ultima: 0, total: 5, previas: 2, primera: '2026-03-05' },
    { id: 't', tipo: 'tarjeta', nombre: 'Tarjeta Plaza', linea: 0, cierre: 15, dia: 8, comprasAnotadas: false, recibos: [{ vence: '2026-03-08', monto: 400, minimo: 50 }] }], ...o });
const pagos = p => p.pagos.map(x => [x.nombre, x.vence, x.pagar]);

test('el plan va hasta fin de mes, o del siguiente si queda poco', () => {
  assert.deepStrictEqual([limitePlan('2026-03-01'), limitePlan('2026-03-25'), limitePlan('2026-12-28')], ['2026-03-31', '2026-04-30', '2027-01-31']);
});
test('alcanza: paga todo y dice cuánto gastar por día', () => {
  const p = planDeudas(estado(810), HOY);
  assert.deepStrictEqual([p.estado, p.falta, p.totalPagos, p.porDia], ['alcanza', 0, 500, { hasta: '2026-03-31', monto: 10 }]);
  assert.deepStrictEqual(pagos(p), [['Préstamo Acme', '2026-03-05', 100], ['Tarjeta Plaza', '2026-03-08', 400]]);
});
test('no alcanza: primero el préstamo, luego a la tarjeta lo que queda', () => {
  const p = planDeudas(estado(300), HOY);
  assert.deepStrictEqual([p.estado, p.falta], ['falta', 200]);
  assert.deepStrictEqual(pagos(p).map(x => x[2]), [100, 200]);
  const r = planDeudas(estado(300, { plan: { diario: 10, esperados: [] } }), HOY); // reserva 15 días: hasta una semana después del pago
  assert.deepStrictEqual(pagos(r).map(x => x[2]), [100, 50]);
  const q = planDeudas(estado(120), HOY); // ni el mínimo entra completo
  assert.deepStrictEqual(q.pagos.map(x => [x.pagar, x.cubierto]), [[100, true], [50, false]]);
});
test('un ingreso posterior al vencimiento llega tarde; uno anterior lo cubre', () => {
  const con = fecha => planDeudas(estado(300, { plan: { diario: 0, esperados: [{ id: 'e', nombre: 'Trabajo', monto: 300, fecha }] } }), HOY);
  assert.deepStrictEqual([con('2026-03-20').estado, con('2026-03-20').falta], ['tarde', 200]);
  assert.strictEqual(con('2026-03-06').estado, 'alcanza');
  assert.strictEqual(con(HOY).ingresos.length, 0); // lo de hoy ya debería estar en el saldo
});
test('suma gastos fijos sin pagar, suscripciones e ingresos fijos, sin repetir', () => {
  const s = estado(2000, { fijos: [{ id: 'f', nombre: 'Internet', monto: 80, dia: 31 }, { id: 'g', nombre: 'Alquiler', monto: 500, dia: 2 }, { id: 'h', nombre: 'Cuota Acme', monto: 100, dia: 5 }, { id: 'i', nombre: 'Musica', monto: 20, dia: 9 }],
    tx: [{ id: 'x', tipo: 'gasto', fecha: HOY, monto: 500, fijoId: 'g', medio: 'Efectivo' }], ingresos: [{ id: 'n', nombre: 'Clases', monto: 50, cada: 'mes', dia: 10, desde: '2026-01-01' }] });
  const p = planDeudas(s, HOY, [{ nombre: 'Musica Plus', vence: '2026-03-10', monto: 20 }, { nombre: 'Editor', vence: '2026-03-12', monto: 30 }]);
  assert.deepStrictEqual(p.pagos.map(x => x.nombre), ['Préstamo Acme', 'Tarjeta Plaza', 'Musica', 'Editor', 'Internet']);
  assert.strictEqual(p.totalIngresos, 50);
});
test('lo vencido se paga ya, el mínimo descuenta lo abonado y sin saldo no inventa', () => {
  const s = estado(1000, { tx: [{ id: 'a', tipo: 'gasto', fecha: '2026-03-02', monto: 30, deudaId: 't', medio: 'Efectivo' }] }), p = planDeudas(s, '2026-03-09');
  assert.deepStrictEqual(p.pagos.map(x => [x.fecha, x.monto, x.minimo]), [['2026-03-09', 100, undefined], ['2026-03-09', 370, 20]]);
  assert.strictEqual(planDeudas(estado(null), HOY).estado, 'sinSaldo');
  assert.strictEqual(planDeudas(estado(10, { deudas: [] }), HOY).estado, 'libre');
});
test('gasto diario: sin fijos, deudas, suscripciones ni compras a crédito', () => {
  const g = (o) => ({ tipo: 'gasto', fecha: '2026-02-19', monto: 100, medio: 'Efectivo', categoria: 'Otros', ...o });
  assert.strictEqual(gastoDiario({ tx: [g(), g({ fijoId: 'f' }), g({ medio: 'Crédito' }), g({ categoria: 'Suscripciones' }), g({ fecha: '2026-01-01' })] }, HOY), 10);
  assert.strictEqual(gastoDiario({ tx: [] }, HOY), 0);
});
test('persona: entra al plan solo si tiene fecha, y no tapa un gasto fijo del mismo nombre', () => {
  const con = vence => planDeudas(estado(1000, { fijos: [{ id: 'f', nombre: 'Clases Rosa', monto: 40, dia: 20 }], deudas: [{ id: 'q', tipo: 'persona', nombre: 'Rosa Ejemplo', monto: 150, vence, desde: HOY }] }), HOY);
  assert.deepStrictEqual([con('').totalPagos, con('').sinFecha], [40, [{ nombre: 'Rosa Ejemplo', monto: 150 }]]);
  assert.deepStrictEqual([con('2026-03-12').totalPagos, con('2026-03-12').sinFecha], [190, []]);
});
