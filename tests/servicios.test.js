'use strict';
/* Recibos que manda el propio servicio. Datos inventados. */
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
Object.assign(globalThis, require('../correo.js'), require('../deudas.js'));
const { listar } = require('../suscripciones.js'), { aplicarSip } = require('../sip.js');
const gs = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../correo/Codigo.gs'), 'utf8'), gs);

const PAGO = '<div>&#847;&#173; Here are the details</div><p>Hi Ana,</p><p>A payment of $8.00 was applied to <a href="x">Ana Demo\'s financial account</a>.</p><b>Amount&nbsp;credited:</b> $8.00 <b>Payment&nbsp;method:</b><span>Credit Card</span>';
const PLAN = '<p>Welcome to Freelancer Plus!</p><p>After the promotion period ends on 04/03/2026, your membership will auto-renew for $16.50 plus tax each month.</p>';
const correos = { a1: ['Upwork <upwork@t.upwork.com>', 'Your payment of $8.00 was received', PAGO], a2: ['<donotreply@upwork.com>', 'Congrats on upgrading to Freelancer Plus!', PLAN],
  a3: ['<donotreply@upwork.com>', 'Reset your password to keep your membership', 'secreto'], a4: ['<x@upwork.com.malo.net>', 'Your payment was received', PAGO] };
gs.Utilities = { base64DecodeWebSafe: x => Buffer.from(x, 'base64url'), newBlob: b => ({ getDataAsString: () => Buffer.from(b).toString() }) };
gs.Gmail = { Users: { Messages: { list: () => ({ messages: Object.keys(correos).map(id => ({ id })) }), get: (_, id) => { const [de, asunto, html] = correos[id];
  return { internalDate: String(Date.parse('2026-03-03T15:00:00Z')), payload: { mimeType: 'text/html', body: { data: Buffer.from(html).toString('base64url') }, headers: [{ name: 'From', value: de }, { name: 'Subject', value: asunto }] } }; } } } };
const leido = () => JSON.parse(JSON.stringify(gs.leer({ desde: 0 }).servicios));
const estado = () => ({ tx: [], ajenos: [], deudas: [], cuentas: [], cats: { gasto: ['Suscripciones', 'Otros'], ingreso: ['Otros ingresos'] }, suscripciones: { avisos: [], manuales: [], ajustes: {} },
  correo: { nombre: 'Ana Demo', tc: 0, ignorados: [], pendientes: [], pagadores: [], reglas: {}, cuentas: {} } });
let n = 0; const id = () => 'n' + ++n;
const banco = o => ({ id: 'b1', tipo: 'gasto', medio: 'Débito', cuenta: 'BCP 1234', moneda: 'PEN', monto: 29.1, fecha: '2026-03-04', comercio: 'UPWORK *ESCROW', ...o });

test('el script entrega recibos de servicios, no correos privados ni de otros dominios', () => assert.deepStrictEqual(leido().map(x => x.id), ['a1', 'a2']));
test('lee el pago y la renovación de Upwork', () => {
  const { items, avisos } = leerServicios([...leido(), null, { id: 'z', de: 'x@upwork.com', texto: 'Hola' }]);
  assert.deepStrictEqual(items.map(x => [x.monto, x.moneda, x.cuenta, x.fecha]), [[8, 'USD', '', '2026-03-03']]);
  assert.deepStrictEqual(avisos.map(x => [x.servicio, x.fecha, x.monto, x.cada]), [['Upwork Freelancer Plus', '2026-04-03', 16.5, 'mes']]);
});
test('entra una sola vez aunque lo avise también el banco, en cualquier orden', () => {
  const { items } = leerServicios(leido());
  for (const orden of [[items, [banco()]], [[banco()], items], [[...items, banco()]], [items, [banco({ moneda: 'USD', monto: 8 })]]]) {
    const s = estado();
    for (const lote of [...orden, ...orden]) aplicarAvisos(s, lote, id, 3.5);
    assert.deepStrictEqual(s.tx.map(t => [t.cuenta, t.correoId, t.servicio]), [['BCP 1234', 'b1', undefined]]);
  }
  const s = estado(); aplicarAvisos(s, items, id, 3.5);
  assert.deepStrictEqual([s.tx[0].monto, s.tx[0].desc, s.tx[0].categoria], [28, 'Upwork (US$ 8.00)', 'Suscripciones']);
  aplicarSip(s, { movimientos: [{ fecha: '2026-03-04', texto: 'UPWORK', monto: 29.3 }], desde: '2026-02-11', hasta: '2026-03-10', vence: '2026-04-03', pago: 29.3, linea: 0, cuenta: 'Sip 9' }, id);
  assert.deepStrictEqual(s.tx.map(t => [t.monto, t.medio, t.cuenta]), [[29.3, 'Crédito', 'Sip 9']]);
});
test('en Suscripciones sale solo la renovación, con su precio nuevo', () => {
  const s = estado(), { items, avisos } = leerServicios(leido());
  aplicarAvisos(s, items, id, 3.5); s.suscripciones.avisos = avisos;
  assert.deepStrictEqual(listar(s, '2026-03-05').map(f => [f.nombre, f.estado, f.monto]), [['Upwork Freelancer Plus', 'renueva', 16.5]]);
});
test('al pasar de la versión 7 no se relee todo', () => { assert.ok(ultimaParaScript(7, Date.parse('2027-01-02')) > 0); assert.strictEqual(ultimaParaScript(5, 1e12), 0); });
