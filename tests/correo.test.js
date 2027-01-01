'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { nombreComercio, esPropio, aplicarAvisos, notaDeError, esLimite, resumenCorreo } = require('../correo.js');

const gs = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../correo/Codigo.gs'), 'utf8'), gs);
const leer = html => { const r = gs.interpretar(gs.aTexto(html), Date.parse('2026-03-02T01:30:00Z')); return r && { ...r }; };

const bcp = (monto, tarjeta, comercio) => `<style>p{}</style><p>Hola <b>Ana,</b></p><p>Realizaste un consumo de <b>${monto}</b> con tu <b>Tarjeta de ${tarjeta} BCP</b> en <b>${comercio}.</b></p>
<p>Por tu seguridad, te enviamos los <b>datos</b></p><td>Total del consumo</td><td>${monto}</td><td>Fecha y hora</td><td><a>01 de marzo de 2026 - 08:30 PM</a></td>
<td>Número de Tarjeta de Débito</td><td><b>************1234</b></td><td>Empresa</td> <td><b>${comercio}</b></td><td>Número de operación</td><td>1</td>`;

test('BCP débito, crédito, dólares y miles', () => {
  assert.deepStrictEqual(leer(bcp('S/ 1,250.50', 'Débito', 'IZI*TIENDA X*001')),
    { tipo: 'gasto', medio: 'Débito', comercio: 'IZI*TIENDA X*001', cuenta: 'BCP 1234', moneda: 'PEN', monto: 1250.5, fecha: '2026-03-01' });
  const c = leer(bcp('US$ 20.00', 'Crédito', 'WEB'));
  assert.deepStrictEqual([c.medio, c.moneda, c.monto], ['Crédito', 'USD', 20]);
});
test('BBVA Plin y QR, BCP devolución y aviso desconocido', () => {
  const p = leer("<p>Plineaste S/&nbsp;9.50&nbsp;a Rosa M Paz T</p><p>Detalles de tu plineo</p><td>ITF:</td><td>S/&nbsp;0.00</td><td>Fecha y hora:</td><td>5 de setiembre, 2026 13:55</td>");
  assert.deepStrictEqual([p.cuenta, p.comercio, p.monto, p.fecha, p.medio], ['BBVA', 'PLIN-Rosa M Paz T', 9.5, '2026-09-05', 'Yape/Plin']);
  assert.strictEqual(leer('<p>Plineaste S/&nbsp;1,190&nbsp;a ANA PEREZ SOTO</p><p>Detalles de tu plineo</p>').monto, 1190); // el BBVA omite los decimales .00
  const q = leer('<p>Importe pagado </p><p>S/ 5.90</p><p>Fecha de la operaci&oacute;n </p><p>28 de octubre, 2026</p><p>Comercio </p><p>TIENDA Y</p><p>Forma de pago </p><p>VISA COMPRAS</p><p>N&uacute;mero de tarjeta </p><p>&bull; 5678</p>');
  assert.deepStrictEqual([q.cuenta, q.comercio, q.monto, q.fecha], ['BBVA 5678', 'TIENDA Y', 5.9, '2026-10-28']);
  const d = leer('<p>Se ha devuelto el monto de <b>S/ 2.00</b> a tu <b>cuenta BCP.</b></p><td>Nombre del Comercio</td><td>EBN*MUSICA</td><td>Número de operación</td>');
  assert.deepStrictEqual([d.tipo, d.comercio, d.fecha], ['devolucion', 'EBN*MUSICA', '2026-03-01']); // sin fecha: usa la del correo, en Lima
  assert.strictEqual(leer('<p>Activaste tu Token</p>'), null);
});
test('deudas del correo: recibo de Sip y aviso de crédito del BCP', () => {
  const de = (html, quien) => { const r = gs.interpretarDeuda(gs.aTexto(html), quien, Date.parse('2026-03-02T01:30:00Z')); return r && { ...r }; };
  const sip = 'no-reply@servicioalcliente.sip.pe', bcpC = 'estadodecuenta@notificacionesbcp.com.pe';
  const recibo = 'Aquí verás los movimientos realizados <br> con tu Tarjeta de Crédito del: <b> 16/01/2026 al 15/02/2026 </b><span>Pago del mes<br> <b>S/ 1,203.50</b></span><span>Pago mínimo<br><b>S/ 40.00</b></span><span>Último día de pago<br><b>08/03/2026</b></span>';
  assert.deepStrictEqual(de(recibo, sip), { tipo: 'recibo', emisor: 'Sip', monto: 1203.5, minimo: 40, hasta: '2026-02-15', vence: '2026-03-08' });
  assert.strictEqual(de('<p>Tu Tarjeta de Crédito tiene una promoción</p>', sip), null);
  assert.deepStrictEqual(de('te hacemos llegar la información de tu <b>CREDITO</b>.', bcpC), { tipo: 'credito', emisor: 'BCP', fecha: '2026-03-01' });
  assert.strictEqual(de('la información de tu CUENTA', bcpC), null);
});
test('nombres y transferencias propias', () => {
  assert.strictEqual(nombreComercio('IZI*TIENDA X*001'), 'Tienda X');
  assert.strictEqual(nombreComercio('FACEBK* AB12'), 'Facebook Ads');
  const yo = 'Ana María Pérez Soto';
  assert.ok(esPropio('PLIN-Ana M Perez S', yo));
  assert.ok(esPropio('PLIN-ANA MARIA PEREZ S', yo));
  assert.ok(!esPropio('PLIN-Ana M Lopez S', yo));
  assert.ok(!esPropio('ANA MARIA PEREZ', yo));
});

const estado = () => ({ tx: [], cats: { gasto: ['Alimentación', 'Suscripciones', 'Otros'], ingreso: ['Otros ingresos'] },
  correo: { nombre: 'Ana María Pérez Soto', tc: 0, ignorados: [], reglas: {} } });
let n = 0; const id = () => 't' + n++;
const g = (i, o) => ({ id: 'm' + i, tipo: 'gasto', medio: 'Débito', cuenta: 'BCP 1234', moneda: 'PEN', monto: 10, fecha: '2026-03-01', comercio: 'PANA MARKET', ...o });

test('no duplica al repetir y no revive borrados', () => {
  const s = estado();
  assert.strictEqual(aplicarAvisos(s, [g(1), g(2)], id).nuevos, 2);
  assert.strictEqual(aplicarAvisos(s, [g(1), g(2)], id).nuevos, 0);
  assert.strictEqual(s.tx[0].categoria, 'Alimentación');
  s.correo.ignorados.push('m1'); s.tx = [];
  aplicarAvisos(s, [g(1)], id);
  assert.strictEqual(s.tx.length, 0);
});
test('enlaza anotados a mano y fijos, omite propios y dólares sin tipo de cambio', () => {
  const s = estado();
  s.tx.push({ id: 'a', tipo: 'gasto', monto: 10, fecha: '2026-03-02' }, { id: 'b', tipo: 'gasto', monto: 21, fecha: '2026-03-28', fijoId: 'f' });
  const items = [g(1), g(2, { monto: 21 }), g(3, { comercio: 'PLIN-Ana M Perez S' }), g(4, { moneda: 'USD' })];
  assert.deepStrictEqual(aplicarAvisos(s, items, id), { nuevos: 0, enlazados: 2, propios: 1, otros: 0, anulados: 0, enDolares: 1, cobrados: 0 });
  s.correo.tc = 3.5;
  assert.strictEqual(aplicarAvisos(s, items, id).nuevos, 1);
  assert.strictEqual(s.tx.at(-1).monto, 35);
});
test('una devolución anula su compra y no vuelve', () => {
  const s = estado(), items = [g(2, { tipo: 'devolucion' }), g(1)];
  assert.strictEqual(aplicarAvisos(s, items, id).anulados, 1);
  aplicarAvisos(s, items, id);
  assert.strictEqual(s.tx.length, 0);
});
test('descarta datos inválidos y recuerda reglas', () => {
  const s = estado(); s.correo.reglas['Pana Market'] = 'Otros';
  aplicarAvisos(s, [g(1), g(2, { id: '"><img>' }), g(3, { monto: 'x' }), null], id);
  assert.deepStrictEqual(s.tx.map(t => t.categoria), ['Otros']);
});
test('el script distingue la clave mala de la falla de Gmail, y el detalle exige la clave', () => {
  const clave = 'a'.repeat(64);
  const c = vm.createContext({ ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../correo/Codigo.gs'), 'utf8').replace('__CLAVE__', clave), c);
  const post = x => c.doPost({ postData: { contents: JSON.stringify(x) } });
  assert.deepStrictEqual(post({ clave: 'x' }), { ok: false, error: 'clave' });
  const r = post({ clave });
  assert.strictEqual(r.error, 'gmail'); assert.match(r.detalle, /Gmail is not defined/);
  assert.match(notaDeError(Object.assign(new Error(r.error), r)), /Servicios.*Gmail is not defined/);
  assert.match(notaDeError(new Error('acceso')), /Cualquier usuario/);
});
test('reconoce el límite por minuto de Gmail y no lo confunde con otras fallas', () => {
  const e = d => Object.assign(new Error('gmail'), { detalle: d });
  const cuota = e("API call to gmail.users.messages.get failed with error: Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user'");
  assert.ok(esLimite(cuota)); assert.match(notaDeError(cuota), /limitando/);
  assert.ok(!esLimite(e('Gmail is not defined'))); assert.ok(!esLimite(new Error('acceso')));
});
test('resume los movimientos que vinieron del correo por cuenta', () => {
  const r = resumenCorreo([{ correoId: 'a', cuenta: 'BCP 1234', fecha: '2026-03-02' }, { correoId: 'b', cuenta: 'BCP 1234', fecha: '2026-01-05' }, { correoId: 'c', cuenta: 'BBVA', fecha: '2026-02-01' }, { fecha: '2025-01-01' }]);
  assert.deepStrictEqual(r, { total: 3, desde: '2026-01-05', hasta: '2026-03-02', cuentas: [['BCP 1234', 2], ['BBVA', 1]] });
  assert.strictEqual(resumenCorreo([]).total, 0);
});
test('el script solo entrega el PDF de un correo de Sip', () => {
  const correos = { sip: ['Sip <no-reply@servicioalcliente.sip.pe>', 'Estado.pdf'], otro: ['Sip <no-reply@otro.pe>', 'Estado.pdf'], sinpdf: ['no-reply@servicioalcliente.sip.pe', 'logo.png'] };
  gs.Utilities = { base64Encode: x => 'b64:' + x, base64DecodeWebSafe: x => 'bytes:' + x };
  gs.Gmail = { Users: { Messages: { get: (_, id) => ({ payload: { headers: [{ name: 'From', value: correos[id][0] }], parts: [{ filename: correos[id][1], body: { attachmentId: 'a' } }] } }),
    Attachments: { get: () => ({ data: 'XYZ' }) } } } };
  assert.deepStrictEqual({ ...gs.pdfDeSip('sip') }, { ok: true, pdf: 'b64:bytes:XYZ' });
  for (const id of ['otro', 'sinpdf', '../x']) assert.strictEqual(gs.pdfDeSip(id).ok, false);
});
