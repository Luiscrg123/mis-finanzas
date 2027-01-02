const test = require('node:test'), assert = require('node:assert');
const correo = require('../correo.js'), { anotarAjenos, estadoCuenta } = require('../cuentas.js'), { agregarSuelto } = require('../ingresos.js');
let n = 0; const id = () => 'n' + ++n;
const cuenta = (i, clave, fecha = '2026-03-01') => ({ id: i, nombre: clave, claves: [clave], saldo: 100, fecha, vistos: [], contados: [] });
const estado = () => ({ tx: [], ajenos: [], ingresos: [], cobrar: [], cuentas: [cuenta('a', 'BCP'), cuenta('b', 'BBVA'), cuenta('e', 'Efectivo')], cats: { gasto: ['Otros'], ingreso: ['Otros ingresos'] }, correo: { nombre: '', tc: 0, ignorados: [], pagadores: [], ingresosDesde: '2026-01-01', reglas: {} } });
const venta = (cuentaId, o) => ({ id: id(), tipo: 'ingreso', fecha: '2026-03-05', monto: 900, categoria: 'Otros ingresos', desc: 'Venta', medio: cuentaId === 'e' ? 'Efectivo' : 'Transferencia', cuentaId, ...o });
const aviso = { id: 'bb1', tipo: 'ingreso', medio: 'Yape/Plin', cuenta: 'BCP', moneda: 'PEN', monto: 900, fecha: '2026-03-06', comercio: 'Comprador Prueba' };
const leer = (s, l) => { correo.aplicarAvisos(s, l, id); anotarAjenos(s, l, () => false, correo.parejaYape, correo.unirYape); };
const saldo = (s, i) => estadoCuenta(s, s.cuentas.find(c => c.id === i), '2026-03-10').saldo;

for (const primero of ['venta', 'aviso']) test(`la venta y el aviso del banco son el mismo dinero (primero: ${primero})`, () => {
  const s = estado();
  if (primero === 'aviso') leer(s, [aviso]);
  const unido = agregarSuelto(s, venta('a'), false, correo.mismoBanco);
  assert.strictEqual(!!unido, primero === 'aviso');
  leer(s, [aviso]); leer(s, [aviso]);
  assert.strictEqual(saldo(s, 'a'), 1000); assert.strictEqual(s.tx.length, 1);
});
test('en efectivo o en otro banco no se une', () => {
  for (const c of ['e', 'b']) { const s = estado(); agregarSuelto(s, venta(c), false, correo.mismoBanco); leer(s, [aviso]); assert.deepStrictEqual([saldo(s, c), saldo(s, 'a')], [1000, 1000]); }
});
test('si el saldo de ese día ya lo incluía, no lo sube', () => {
  const s = estado(); s.cuentas[0].fecha = '2026-03-05';
  agregarSuelto(s, venta('a'), true, correo.mismoBanco); assert.strictEqual(saldo(s, 'a'), 100);
  agregarSuelto(s, venta('a'), false, correo.mismoBanco); assert.strictEqual(saldo(s, 'a'), 1000);
});
