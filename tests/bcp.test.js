const test = require('node:test'), assert = require('node:assert');
const correo = require('../correo.js'), { anotarAjenos, estadoCuenta } = require('../cuentas.js');
Object.assign(globalThis, { nombreComercio: correo.nombreComercio });
const { interpretarBcp, avisosDelBcp, aplicarBcp } = require('../bcp.js');

/* Datos inventados con la forma del PDF: una fila es un solo texto de ancho fijo. */
const it = (str, x, y) => ({ str, width: str.length * 7.2, transform: [12, 0, 0, 12, x, y] });
const fila = (dia, desc, cargo, abono, marca = '') => (`${dia} ${dia} ${desc.padEnd(22)}${marca.padEnd(1)}`.padEnd(35) + (cargo || '').padStart(19) + (abono || '').padStart(19) + ' ');
const MOVS = [['30SET', 'Yape Pedro Sal', '', '35.00'], ['01OCT', 'Yape Rosita Per', '4.00'], ['01OCT', 'Yape Rosita Per', '4.00'], ['02OCT', 'YQ-AUTO ATENDIDO R', '6.90'], ['03OCT', 'YAPE', '8.00'],
  ['05OCT', 'PLIN-Eva Maria R', '50.00'], ['06OCT', 'ABON PLIN-Eva Mar', '', '1,180.00', '*'], ['07OCT', 'PLIN-Jorge Luis Q', '20.00'], ['10OCT', 'EBN*SPOTIFY', '20.90'], ['11OCT', 'EXT EBN*SPOTIFY', '', '20.90', '*'], ['12OCT', 'OPENAI *CHATGPT', '75.00'], ['31OCT', 'MANT. CUENTA OCT26', '1.00', '', '1']];
const pdf = (movs = MOVS, [c, a, f] = ['189.80', '1,235.90', '1,146.10']) => {
  const cab = n => [it('Estado de Cuenta de Ahorros Cuenta Digital BCP', 100, 800), it('DEL  01/10/26  AL  31/10/26', 300, 780), it('191-12345678-0-99', 100, 780), it('TOTAL MOVIMIENTO', 100, 176)];
  const hoja = (l, y0) => l.map((m, i) => it(fila(...m), 36.85, y0 - i * 14));
  return [[...cab(), it(' '.repeat(12) + 'SALDO ANTERIOR' + '100.00'.padStart(47), 36.85, 700), ...hoja(movs.slice(0, 6), 680)], [...cab(), ...hoja(movs.slice(6), 700), it(c, 337, 176), it(a, 471, 176), it(f, 454, 152)]];
};
let n = 0; const id = () => 'n' + ++n;
const estado = (extra = {}) => ({ tx: [], ajenos: [], cuentas: [], ingresos: [], cobrar: [], cats: { gasto: ['Suscripciones', 'Otros'], ingreso: ['Otros ingresos'] }, correo: { nombre: 'Eva Maria Rojas Paz', ignorados: [], reglas: {}, pagadores: [], ingresosDesde: '2026-10-01', tc: 0, pendientes: [] }, ...extra });
const cargar = s => aplicarBcp(s, interpretarBcp(pdf()), id, (s, f) => anotarAjenos(s, f, x => !!x.propio, correo.parejaYape, correo.unirYape));
const aviso = (idc, fecha, monto, comercio, mas = {}) => ({ id: id(), tipo: 'gasto', fecha, monto, categoria: 'Otros', desc: comercio, comercio, medio: 'Yape/Plin', cuenta: 'BCP', correoId: idc, ...mas });

test('lee periodo, saldos y columnas', () => {
  const e = interpretarBcp(pdf());
  assert.deepStrictEqual([e.desde, e.hasta, e.numero, e.anterior, e.final, e.movimientos.length], ['2026-10-01', '2026-10-31', '8099', 100, 1146.1, 12]);
  assert.deepStrictEqual(e.movimientos[0], { fecha: '2026-09-30', texto: 'Yape Pedro Sal', centavos: 3500, abono: true });
  assert.deepStrictEqual(e.movimientos.at(-1), { fecha: '2026-10-31', texto: 'MANT. CUENTA OCT26', centavos: 100, abono: false });
});
test('quita la marca del banco, no el número final del comercio', () => {
  const e = interpretarBcp(pdf([['05OCT', 'FERRETERIA LIMA 2', '10.00'], ['06OCT', 'CASA 3', '5.00', '', '1']], ['15.00', '', '85.00']));
  assert.deepStrictEqual(e.movimientos.map(m => m.texto), ['FERRETERIA LIMA 2', 'CASA 3']);
  assert.match(avisosDelBcp(e, '')[0].id, /FERRETERIALIMA-1$/); // mismo id que en la primera versión: recargar no duplica
});
test('rechaza otro documento o uno que no cuadra', () => {
  assert.throws(() => interpretarBcp([[it('Otra cosa', 0, 0)]]), /formato/);
  assert.throws(() => interpretarBcp(pdf(MOVS.slice(1))), /suma/);
});
test('agrega todo una sola vez: repetidos reales, traslados propios y devolución', () => {
  const s = estado(), r = cargar(s);
  assert.deepStrictEqual(s.tx.map(t => t.monto), [4, 4, 6.9, 8, 20, 75, 1]);
  assert.deepStrictEqual(s.ajenos.filter(a => !a.propio).map(a => [a.desc, a.monto]), [['Recibido de Pedro Sal', 35]]);
  assert.deepStrictEqual([r.nuevos, r.propios, r.recibidos], [8, 2, 1]);
  const antes = JSON.stringify([s.tx, s.ajenos]), r2 = cargar(s);
  assert.strictEqual(JSON.stringify([s.tx, s.ajenos]), antes); assert.strictEqual(r2.nuevos, 0);
});
test('enlaza lo que ya llegó por correo, lista de Yape o dólares', () => {
  const s = estado({ tx: [aviso('yape-2026-10-01-0900-g400', '2026-10-01', 4, 'Rosita Perez'), aviso('1a', '2026-10-02', 6.9, 'Kiosko Sac', { cuenta: 'BCP 1111' }), aviso('1b', '2026-10-10', 73.5, 'Openai Chatgpt', { desc: 'Openai Chatgpt (US$ 20.00)', medio: 'Débito', cuenta: 'BCP 1111' }),
    aviso('1c', '2026-10-03', 8, 'Bodega', { cuenta: 'BBVA 2222' }), aviso('1d', '2026-10-07', 20, 'Jorge', { medio: 'Crédito', cuenta: 'BCP 3333' })],
    ajenos: [{ id: 'aj', correoId: 'yape-2026-09-30-1000-i3500', fecha: '2026-09-30', monto: 35, cuenta: 'BCP', desc: 'Recibido de Pedro Salas' }] });
  const r = cargar(s);
  assert.strictEqual(r.enlazados, 4); // los de otro banco y la tarjeta de crédito no son de esta cuenta
  assert.strictEqual(s.ajenos.filter(a => !a.propio).length, 1);
  assert.strictEqual(s.tx.filter(t => t.monto === 4).length, 2);
  assert.strictEqual(s.tx.filter(t => t.monto === 8).length, 2);
});
test('si el aviso se lee después del estado, no se repite', () => {
  const s = estado(); cargar(s); const antes = s.tx.length;
  const x = (i, fecha, monto, comercio, cuenta) => ({ id: i, tipo: 'gasto', medio: 'Yape/Plin', moneda: 'PEN', fecha, monto, comercio, cuenta });
  correo.aplicarAvisos(s, [x('19aa', '2026-10-07', 20, 'PLIN-Jorge Luis Q', 'BCP 1111'), x('yape-2026-10-01-0900-g400', '2026-10-01', 4, 'Rosita Perez', 'BCP')], id);
  assert.strictEqual(s.tx.length, antes);
  assert.strictEqual(cargar(s).nuevos, 0);
  correo.aplicarAvisos(s, [x('19ab', '2026-10-07', 20, 'PLIN-Jorge Luis Q', 'BBVA')], id);
  assert.strictEqual(s.tx.length, antes + 1);
});
test('un yapeo borrado a mano no vuelve', () => {
  const s = estado(); s.correo.ignorados.push('yape-2026-10-03-1200-g800'); cargar(s);
  assert.ok(!s.tx.some(t => t.monto === 8));
});
test('el saldo final reemplaza solo a uno anterior', () => {
  const c = fecha => ({ id: 'c', nombre: 'BCP', claves: ['BCP'], saldo: 5, fecha, hora: '10:00', vistos: [], contados: [] });
  let s = estado({ cuentas: [c('2026-10-31')] }); cargar(s);
  assert.strictEqual(estadoCuenta(s, s.cuentas[0], '2026-11-05').saldo, 1146.1);
  s = estado({ cuentas: [c('2026-11-02')] }); cargar(s);
  assert.strictEqual(estadoCuenta(s, s.cuentas[0], '2026-11-05').saldo, 5);
});
