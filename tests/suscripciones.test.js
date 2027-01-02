'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { sumarAvisos, listar, totales, porCobrar } = require('../suscripciones.js');
const { SCRIPT_ACTUAL } = require('../correo.js');

const gs = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../correo/Codigo.gs'), 'utf8'), gs);
const MS = Date.parse('2026-03-02T15:00:00Z');
const leer = html => JSON.parse(JSON.stringify(gs.interpretarSuscripcion(gs.aTexto(html), MS)));

let n = 0;
const cobro = (fecha, monto, comercio = 'Anthropic Claude Sub', o) => ({ id: 't' + n++, tipo: 'gasto', categoria: 'Suscripciones', fecha, monto, comercio, ...o });
const estado = (tx, o) => ({ tx, suscripciones: { avisos: [], manuales: [], ajustes: {}, ...o } });
const aviso = o => ({ id: 'a1', tipo: 'prueba', servicio: 'Botly', fecha: '2026-03-10', monto: 9, moneda: 'EUR', cada: 'mes', recibido: 1, ...o });
const ver = (s, hoy) => listar(s, hoy).map(f => [f.nombre, f.estado, f.proximo]);

test('el script lee prueba, renovación y vencimiento', () => {
  assert.deepStrictEqual(leer('<p>Your free trial for Botly with ACME BV (Botly) will end soon.\n You have an upcoming payment on March 10, 2026 at 12:05:37 PM GMT+1.</p><p>Your payment method on file will be charged €9.00 every month in PEN, unless you cancel.</p>'),
    [{ tipo: 'prueba', servicio: 'Botly', fecha: '2026-03-10', monto: 9, moneda: 'EUR', cada: 'mes', recibido: MS }]);
  const d = leer('<td>Registro de dominio .COM</td><td>S/ 40.00</td><td><a>uno-demo.com</a></td><td>1 a&ntilde;o</td><td>Se renueva autom&aacute;ticamente el 05/02/2027 por S/ 70.00*</td><td><a>dos.com.pe</a></td><td>2 años</td><td>Se renueva automáticamente el 06/02/2028 por $ 1,020.50*</td>');
  assert.deepStrictEqual(d.map(x => [x.servicio, x.fecha, x.monto, x.moneda, x.cada]), [['uno-demo.com', '2027-02-05', 70, 'PEN', 'anio'], ['dos.com.pe', '2028-02-06', 1020.5, 'USD', null]]);
  assert.strictEqual(leer('<p>Your Editor subscription will expire in 3 days.</p>')[0].fecha, '2026-03-05');
  assert.deepStrictEqual(leer('<p>Gracias por tu compra</p>'), []);
  assert.strictEqual(vm.runInContext('VERSION', gs), SCRIPT_ACTUAL);
  const f = vm.runInContext('FUENTES', gs);
  assert.ok(f.test('trial-ending+acct_1@stripe.com')); assert.ok(!f.test('x@stripe.com.malo.net')); assert.ok(!f.test('x@nostripe.com'));
});
test('separa dos cuentas del mismo servicio y no une cobros sueltos', () => {
  const s = estado([cobro('2026-01-19', 74.8), cobro('2026-02-19', 74.78), cobro('2026-02-05', 89.18), cobro('2026-02-11', 75.5), cobro('2025-11-17', 88.2)]);
  assert.deepStrictEqual(ver(s, '2026-03-01'), [['Claude', 'confirmar', '2026-03-05'], ['Claude', 'confirmar', '2026-03-11'], ['Claude', 'activa', '2026-03-19'], ['Claude', 'pasada', '2025-12-17']]);
  assert.deepStrictEqual(totales(listar(s, '2026-03-01')), { seguras: { PEN: 74.78 }, confirmar: { PEN: 164.68 } });
});
test('una cancelada que vuelve a cobrar se avisa', () => {
  const a = cobro('2026-01-19', 20), s = estado([a]);
  s.suscripciones.ajustes[a.id] = { estado: 'cancelada', fecha: '2026-01-25' };
  assert.strictEqual(listar(s, '2026-02-01')[0].estado, 'cancelada');
  s.tx.push(cobro('2026-02-19', 20));
  const f = listar(s, '2026-02-20');
  assert.deepStrictEqual([f.length, f[0].estado], [1, 'cobrada']);
  assert.strictEqual(porCobrar(f, '2026-02-20').length, 1);
});
test('el aviso cede ante el cobro real, aunque la categoría sea otra', () => {
  const s = estado([]); sumarAvisos(s.suscripciones, [aviso(), aviso({ id: '"><img>' }), null]);
  assert.deepStrictEqual(ver(s, '2026-03-05'), [['Botly', 'prueba', '2026-03-10']]);
  assert.strictEqual(listar(s, '2026-03-20')[0].estado, 'pasada');
  s.tx.push(cobro('2026-03-10', 38, 'Botly Eu', { categoria: 'Otros' }));
  assert.deepStrictEqual(ver(s, '2026-03-12'), [['Botly Eu', 'confirmar', '2026-04-10']]);
});
test('de cada servicio queda el aviso más reciente', () => {
  const s = estado([]);
  sumarAvisos(s.suscripciones, [aviso({ id: 'b', recibido: 2, fecha: '2026-04-10' }), aviso()]);
  sumarAvisos(s.suscripciones, [aviso()]);
  assert.deepStrictEqual(s.suscripciones.avisos.map(a => a.id), ['b']);
});
test('la anotada a mano avanza sola y se reemplaza por sus cobros', () => {
  const s = estado([], { manuales: [{ id: 'm', nombre: 'Spotify Premium', monto: 20, moneda: 'PEN', cada: 'mes', fecha: '2026-01-31' }] });
  assert.deepStrictEqual(ver(s, '2026-01-10'), [['Spotify Premium', 'anotada', '2026-01-31']]);
  assert.strictEqual(listar(s, '2026-02-10')[0].proximo, '2026-02-28');
  s.tx.push(cobro('2026-01-31', 20, 'Spotify'));
  assert.deepStrictEqual(ver(s, '2026-02-10'), [['Spotify', 'confirmar', '2026-02-28']]);
});
test('el total mensual va en soles y rechaza un tipo de cambio imposible', () => {
  const { leerCambio, sumaSoles, CAMBIO } = require('../suscripciones.js');
  const c = leerCambio({ date: '2026-03-01', pen: { usd: 0.25, eur: 0.2, gbp: 0.2 } });
  assert.deepStrictEqual(c, { fecha: '2026-03-01', USD: 4, EUR: 5, GBP: 5 });
  assert.strictEqual(sumaSoles({ PEN: 20.5, EUR: 9, USD: 1.1 }, c), 69.9);
  for (const malo of [null, {}, { date: '2026-03-01', pen: { usd: 0.25 } }, { date: '2026-03-01', pen: { usd: 25, eur: 0.2, gbp: 0.2 } }]) assert.strictEqual(leerCambio(malo), null);
  assert.ok(CAMBIO.EUR > 0);
});
