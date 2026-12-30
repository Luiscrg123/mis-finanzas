'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const I = require('../ingresos.js');
const { leerNotificaciones, aplicarAvisos, envioPropio, esPagador, SCRIPT_ACTUAL } = require('../correo.js');

const gs = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../correo/Codigo.gs'), 'utf8') + ';this.V = VERSION; this.Q = CONSULTA;', gs);
const estado = () => ({ tx: [], ingresos: [], cats: { gasto: ['Otros'], ingreso: ['Freelance', 'Otros ingresos'] }, correo: { nombre: 'Ana María Pérez Soto', tc: 0, ignorados: [], pagadores: ['Eva Rojas', 'Ana Pérez'], ingresosDesde: '2026-03-01', reglas: {} } });
const y = (i, o) => ({ id: 'y' + i, tipo: 'ingreso', medio: 'Yape/Plin', cuenta: 'BCP', moneda: 'PEN', monto: 80, fecha: '2026-03-06', comercio: 'Rojas Paz Eva', ...o });
let n = 0; const id = () => 'i' + n++;
const semanal = { id: 'f', nombre: 'Ing. Eva', monto: 80, cada: 'semana', dia: 5, desde: '2026-03-01' };
const coincide = (f, t) => /eva/i.test(f.nombre) && /eva/i.test(t);

test('lee el yapeo recibido y la versión del script coincide con la app', () => {
  const html = '<p>Hola <b>Ana,</b></p><p>Recibiste un <b>yapeo de S/ 1,080.50</b> de Rojas Paz Eva. Por tu seguridad te enviamos</p><td>Fecha y hora</td><td>05 de marzo de 2026 - 09:31 PM</td><td>Enviado por</td><td>Rojas Paz Eva</td><p>El BCP nunca</p>';
  assert.deepStrictEqual({ ...gs.interpretar(gs.aTexto(html), Date.parse('2026-03-06T02:31:00Z')) },
    { tipo: 'ingreso', medio: 'Yape/Plin', comercio: 'Rojas Paz Eva', cuenta: 'BCP', moneda: 'PEN', monto: 1080.5, fecha: '2026-03-05' });
  assert.strictEqual(gs.V, SCRIPT_ACTUAL); assert.match(gs.Q, /recepción/);
});
test('entra como ingreso una sola vez, recuerda la categoría y omite los propios', () => {
  const s = estado(); s.correo.reglas['Yape de Rojas Paz Eva'] = 'Freelance';
  const items = [y(1), y(2, { comercio: 'Ana María Pérez Soto' }), y(3, { comercio: 'Perez Soto Ana Maria' }), y(4, { comercio: 'Ana Pérez' })];
  const r = aplicarAvisos(s, items, id);
  assert.deepStrictEqual([r.nuevos, r.propios], [2, 2]);
  assert.deepStrictEqual(s.tx.map(t => [t.tipo, t.categoria]), [['ingreso', 'Freelance'], ['ingreso', 'Otros ingresos']]);
  assert.strictEqual(aplicarAvisos(s, items, id).nuevos, 0);
  assert.ok(!envioPropio('Ana Lopez Soto', 'Ana María Pérez Soto'));
});
test('no duplica lo anotado a mano ni confunde un gasto del mismo monto', () => {
  const s = estado();
  s.tx.push({ id: 'g', tipo: 'gasto', monto: 80, fecha: '2026-03-06' }, { id: 'a', tipo: 'ingreso', monto: 80, fecha: '2026-03-05' });
  assert.strictEqual(aplicarAvisos(s, [y(1)], id).enlazados, 1);
  assert.deepStrictEqual(s.tx.map(t => t.correoId), [undefined, 'y1']);
  s.tx.push({ id: 'c', tipo: 'ingreso', monto: 80, fecha: '2026-03-13', ingresoId: 'f' });
  assert.strictEqual(aplicarAvisos(s, [y(2, { fecha: '2026-03-16' })], id).enlazados, 1);
});
test('fechas semanales y mensuales, desde que empieza', () => {
  assert.deepStrictEqual(I.fechasDe(semanal, '2026-03'), ['2026-03-06', '2026-03-13', '2026-03-20', '2026-03-27']);
  assert.deepStrictEqual(I.fechasDe({ ...semanal, desde: '2026-03-14' }, '2026-03'), ['2026-03-20', '2026-03-27']);
  assert.deepStrictEqual(I.fechasDe({ cada: 'mes', dia: 31, desde: '2026-01-01' }, '2026-02'), ['2026-02-28']);
});
test('une cada yapeo con el cobro que tocaba, también al cambiar de mes', () => {
  const s = estado(); s.ingresos.push({ ...semanal });
  s.tx.push(...['2026-03-07', '2026-03-08', '2026-03-29', '2026-04-01'].map((fecha, i) => ({ id: 't' + i, tipo: 'ingreso', correoId: 'c' + i, comercio: 'Yape de Rojas Paz Eva', fecha, monto: 80 })));
  assert.strictEqual(I.vincularCobros(s, coincide), 3);
  assert.deepStrictEqual(s.tx.map(t => t.ingresoVence), ['2026-03-06', undefined, '2026-03-27', '2026-04-03']);
  assert.strictEqual(I.vincularCobros(s, coincide), 0);
});
test('lee las notificaciones del BBVA que reenvía el iPhone', () => {
  const lee = t => { const [x] = leerNotificaciones([{ fecha: '2026-03-06', texto: gs.aTexto(t) }]).items; if (!x) return null; const { id, ...r } = x; return r; };
  const plin = { tipo: 'ingreso', medio: 'Yape/Plin', comercio: 'EVA ROJAS', cuenta: 'BBVA', moneda: 'PEN', monto: 1100.5, fecha: '2026-03-06' };
  assert.deepStrictEqual(lee('¡Recibiste un Plin! 💸<br/>EVA ROJAS te plineó S/1,100.50 .\n\nEnviado desde mi iPhone'), plin);
  assert.deepStrictEqual(lee('EVA ROJAS te plineó S/1,100.50 .'), plin);
  assert.deepStrictEqual(lee('COMPRA ACEPTADA Tu compra fue realizada con éxito en GRIFO SOL por 30 PEN con tarjeta de débito *0000'),
    { tipo: 'gasto', medio: 'Débito', comercio: 'GRIFO SOL', cuenta: 'BBVA 0000', moneda: 'PEN', monto: 30, fecha: '2026-03-06' });
  assert.strictEqual(lee('¡Enviaste un Plin! 💸 Plineaste S/73 a Eva Rojas .'), null);
  assert.strictEqual(lee('Enviado desde mi iPhone'), null);
  assert.strictEqual(leerNotificaciones([{ texto: '' }, { texto: 'Enviado desde mi iPhone' }, { texto: 'Otro banco' }]).sinLeer, 1);
  const s = estado(); s.correo.pagadores = ['Eva Lucía Rojas Paz'];
  const r = aplicarAvisos(s, [{ ...plin, id: 'p1' }, { ...plin, id: 'p2', comercio: 'ANA MARIA PEREZ SO' }, { ...plin, id: 'p3', comercio: 'GIL MORA' }], id);
  assert.deepStrictEqual([r.nuevos, r.propios, r.otros, s.tx[0].desc], [1, 1, 1, 'Plin de Eva Rojas']);
  assert.ok(esPagador('Eva Lucía Rojas Paz', 'Plin de Eva Lucia Rojas P')); assert.ok(!esPagador('Eva Lucía Rojas Paz', 'EVA GIL'));
});
test('del iPhone solo acepta lo que salió de la misma cuenta', () => {
  const dato = t => ({ mimeType: 'text/plain', headers: [{ name: 'From', value: 'ana@example.com' }, { name: 'Subject', value: 'Plin recibido' }], body: { data: [...Buffer.from(t)] } });
  const m = { a: ['SENT', 'INBOX'], b: ['INBOX'], c: ['SENT'] };
  gs.Utilities = { newBlob: d => ({ getDataAsString: () => Buffer.from(d).toString('utf8') }) };
  gs.Gmail = { Users: { Messages: { list: () => ({ messages: Object.keys(m).map(id => ({ id })) }),
    get: (_, id) => ({ labelIds: m[id], internalDate: '1772850660000', payload: dato(id === 'c' ? 'Enviado desde mi iPhone' : 'EVA ROJAS te plineó S/80 .') }) } } };
  const r = gs.leer({});
  assert.deepStrictEqual([r.notis.map(x => x.id).join(), leerNotificaciones(r.notis).items.length, leerNotificaciones(r.notis).sinLeer, r.notis[0].fecha], ['a,c', 1, 0, '2026-03-06']);
});
test('solo entran las personas de la lista y desde la fecha elegida', () => {
  const s = estado();
  const items = [y(1), y(2, { comercio: 'Luna Paz Eva' }), y(3, { comercio: 'Gil Mora Leo' }), y(4, { fecha: '2026-02-27' })];
  const r = aplicarAvisos(s, items, id);
  assert.deepStrictEqual([r.nuevos, r.otros], [1, 3]);
  s.ingresos.push({ ...semanal, nombre: 'Ing. Leo' }); // un ingreso fijo también cuenta como pagador
  assert.strictEqual(aplicarAvisos(s, items, id).nuevos, 1);
  assert.ok(esPagador('Eva Rojas', 'Eva M Rojas P')); assert.ok(esPagador('Eva Lucía Rojas', 'Eva L Rojas P'));
  assert.ok(!esPagador('Ing.', 'Rojas Paz Eva')); assert.ok(!esPagador('', 'Eva'));
});
