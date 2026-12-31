const test = require('node:test'), assert = require('node:assert');
Object.assign(globalThis, require('../correo.js'), require('../deudas.js'));
const { filasDePdf, interpretarSip, aplicarSip } = require('../sip.js');

const filas = (movs, pago, previo = '100.00') => [
  ['* No incluye ITF', '123456******9999'], ['PERSONA DE PRUEBA', '(A) PAGO DEL MES', pago],
  ['CICLO DE FACTURACIÓN', 'del 11/03/2026 al 10/04/2026', 'FECHA LÍMITE DE PAGO', '03/05/2026'],
  ['TARJETA DE CRÉDITO SIP', 'S/. 1,500.0', 'S/. 90.00', 'S/. 1,410.00'],
  ['SALDO MES ANTERIOR', previo], ['DETALLE DEL MOVIMIENTO DEL MES', 'TIT/ADIC'], ...movs, ['(A) PAGO DEL MES', 'S/. ' + pago],
];
const MOVS = [['12/03/2026', 'IZI*TIENDA', 'QPS', 'T', '20.00'], ['12/03/2026', 'IZI*TIENDA', 'QPS', 'T', '20.00'], ['20/03/2026', 'CINE PRUEBA', 'T', '1,040.50'],
  ['01/04/2026', 'PAGO-PAGO POR APP 202604', '-100.00'], ['08/04/2026', 'SEGURO DE DESGRAVAMEN', '9.50', 'Razón social R.U.C.']];
const estado = () => ({ tx: [], deudas: [], cats: { gasto: ['Entretenimiento', 'Deudas', 'Otros'], ingreso: ['Otros ingresos'] }, correo: { ignorados: [], reglas: {}, cuentas: {} } });
let n = 0; const id = () => 'n' + ++n;

test('ordena los textos del PDF en filas', () => {
  const t = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y] });
  assert.deepStrictEqual(filasDePdf([t('b', 50, 10), t('a', 5, 11), t(' ', 0, 11), t('c', 0, 90)]), [['c'], ['a', 'b']]);
});
test('lee ciclo, vencimiento, línea y movimientos', () => {
  const e = interpretarSip(filas(MOVS, '1,090.00'));
  assert.deepStrictEqual([e.desde, e.hasta, e.vence, e.pago, e.linea, e.cuenta], ['2026-03-11', '2026-04-10', '2026-05-03', 1090, 1500, 'Sip 9999']);
  assert.deepStrictEqual(e.movimientos.map(m => [m.texto, m.monto]), [['IZI*TIENDA', 20], ['IZI*TIENDA', 20], ['CINE PRUEBA', 1040.5], ['PAGO-PAGO POR APP 202604', -100], ['SEGURO DE DESGRAVAMEN', 9.5]]);
});
test('no acepta un recibo que no cuadra ni otro documento', () => {
  assert.throws(() => interpretarSip(filas(MOVS.slice(1), '1,090.00')), /suma/);
  assert.throws(() => interpretarSip([['OTRO BANCO']]), /formato/);
});
test('agrega las compras una sola vez y crea la tarjeta en Deudas', () => {
  const s = estado(), e = interpretarSip(filas(MOVS, '1,090.00'));
  assert.strictEqual(aplicarSip(s, e, id).nuevos, 4);
  assert.deepStrictEqual(s.tx.map(t => [t.tipo, t.monto, t.categoria]), [['gasto', 20, 'Otros'], ['gasto', 20, 'Otros'], ['gasto', 1040.5, 'Entretenimiento'], ['gasto', 9.5, 'Otros']]);
  assert.deepStrictEqual([s.deudas[0].cierre, s.deudas[0].dia, s.deudas[0].comprasAnotadas, s.deudas[0].recibos], [10, 3, true, [{ vence: '2026-05-03', monto: 1090 }]]);
  const r = aplicarSip(s, e, id);
  assert.deepStrictEqual([r.nuevos, r.repetidos, s.tx.length, s.deudas.length, s.deudas[0].recibos.length], [0, 4, 4, 1, 1]);
});
test('una compra borrada no vuelve y una anotada a mano no se duplica', () => {
  const s = estado(), e = interpretarSip(filas(MOVS, '1,090.00'));
  s.tx.push({ id: 'm', tipo: 'gasto', fecha: '2026-03-19', monto: 1040.5, medio: 'Crédito', categoria: 'Otros', desc: 'Cine' });
  assert.deepStrictEqual([aplicarSip(s, e, id).enlazados, s.tx.length], [1, 4]);
  const b = s.tx.pop(); s.correo.ignorados.push(b.correoId);
  aplicarSip(s, e, id); assert.strictEqual(s.tx.length, 3);
});
test('solo el pago de un recibo cargado deja de sumar, llegue antes o después', () => {
  const pago = (i, fecha) => ({ id: i, tipo: 'gasto', fecha, monto: 1090, medio: 'Yape/Plin', categoria: 'Deudas', desc: 'Pago Tarjeta Sip', comercio: 'Pago Tarjeta Sip', correoId: i });
  const s = estado(), e = interpretarSip(filas(MOVS, '1,090.00'));
  s.tx.push(pago('viejo', '2026-04-01'), pago('antes', '2026-04-28'));
  assert.strictEqual(aplicarSip(s, e, id).pagos, 1);
  assert.deepStrictEqual(s.tx.slice(0, 2).map(t => t.tipo), ['gasto', 'pago']);
  const s2 = estado(); aplicarSip(s2, e, id); s2.tx.push(pago('despues', '2026-05-02'));
  vincularPagos(s2, '2026-05-03'); assert.strictEqual(s2.tx.at(-1).tipo, 'pago');
  assert.strictEqual(estadoDeuda(s2.deudas[0], s2.tx, '2026-05-03').pend, 0);
});
test('un recibo nuevo se suma a la tarjeta que ya existe', () => {
  const s = estado(), e = interpretarSip(filas(MOVS, '1,090.00'));
  s.deudas.push({ id: 'd', tipo: 'tarjeta', nombre: 'Sip crédito', linea: 0, cierre: 10, dia: 3, recibos: [{ vence: '2026-04-03', monto: 100 }] });
  aplicarSip(s, e, id);
  assert.deepStrictEqual([s.deudas.length, s.deudas[0].recibos.length, s.deudas[0].linea], [1, 2, 1500]);
});
test('el correo y el PDF del mismo recibo dejan una sola tarjeta, en cualquier orden', () => {
  const { aplicarDeudas } = require('../deudas.js');
  const correo = [{ id: 'm1', tipo: 'recibo', emisor: 'Sip', monto: 1090, hasta: '2026-04-10', vence: '2026-05-03' }];
  for (const orden of [['correo', 'pdf'], ['pdf', 'correo'], ['correo', 'pdf', 'correo']]) {
    const s = estado();
    for (const o of orden) o === 'pdf' ? aplicarSip(s, interpretarSip(filas(MOVS, '1,090.00')), id) : aplicarDeudas(s, correo, id);
    assert.deepStrictEqual([s.deudas.length, s.deudas[0].recibos.length, s.deudas[0].recibos[0].monto, s.deudas[0].comprasAnotadas, s.deudas[0].linea], [1, 1, 1090, true, 1500], orden.join());
  }
});
