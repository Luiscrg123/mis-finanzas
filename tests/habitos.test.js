'use strict';
const test = require('node:test'), assert = require('node:assert');
const { mesesConGastos, destinoDe, esDePareja, analizar, recortes } = require('../habitos.js');

const h = (x = {}) => ({ tope: 15, pareja: '', reglas: {}, ...x });
let n = 0;
const g = (comercio, monto, x = {}) => ({ id: 't' + n++, tipo: 'gasto', fecha: '2026-12-10', monto, categoria: 'Otros', desc: comercio, comercio, ...x });

test('deduce el destino por el lugar y, en una tienda, por el monto', () => {
  assert.deepEqual(destinoDe(g('Market Prueba', 6), h()), { d: 'snacks', probable: true });
  assert.deepEqual(destinoDe(g('Market Prueba', 60), h()), { d: 'mercado', probable: true });
  assert.equal(destinoDe(g('Pizza Prueba', 30), h()).d, 'comer');
  assert.equal(destinoDe(g('Cine Prueba Dulcer', 30), h()).d, 'ocio');
  assert.equal(destinoDe(g('Lugar Raro', 5), h()).d, null);
  assert.equal(destinoDe(g('Plin a Market Prueba', 5), h()).d, null);
  assert.equal(destinoDe(g(undefined, 3, { desc: 'Botella de agua', categoria: 'Alimentación' }), h()).d, 'snacks');
});

test('lo que elige el usuario manda sobre lo deducido', () => {
  const reglas = { 'Market Prueba': 'comer', 'Lugar Raro': 'tienda' };
  assert.equal(destinoDe(g('Market Prueba', 6), h({ reglas })).d, 'comer');
  assert.deepEqual(destinoDe(g('Lugar Raro', 5), h({ reglas })), { d: 'snacks', probable: false });
  assert.equal(destinoDe(g('Lugar Raro', 50), h({ reglas })).d, 'mercado');
  assert.equal(destinoDe(g('constructor', 5), h()).d, null);
});

test('reconoce a la pareja por nombre y apellido, o por la marca en la compra', () => {
  const p = h({ pareja: 'Eva Rojas' });
  assert.ok(esDePareja(g('Plin a Eva L Rojas P', 20), p));
  assert.ok(esDePareja(g('Eva Roj*', 20, { persona: true }), p));
  assert.ok(!esDePareja(g('Plin a Eva Paz Luna', 20), p));
  assert.ok(!esDePareja(g('Plin a Eva Rojas', 20), h({ pareja: 'Eva' })));
  assert.ok(!esDePareja(g('Plin a Eva Rojas', 20, { pareja: false }), p));
  assert.ok(esDePareja(g('Pizza Prueba', 40, { pareja: true }), h()));
});

test('resume el mes sin contar dos veces lo enviado a la pareja ni incluir lo fijo', () => {
  const s = { habitos: h({ pareja: 'Eva Rojas', hormiga: { dudas: true, comer: false } }), tx: [g('Lugar Raro', 5), g('Lugar Raro', 4), g('Pizza Prueba', 40, { pareja: true }), g('Plin a Eva Rojas', 20),
    g('Renta', 10, { fijoId: 'f' }), g('Cuota', 10, { categoria: 'Deudas' }), g('Otro Mes', 5, { fecha: '2026-11-10' }), g('Yape de X', 9, { tipo: 'ingreso' })] };
  const a = analizar(s, '2026-12');
  assert.equal(a.total, 69);
  assert.deepEqual([a.hormiga.total, a.hormiga.lugares[0].veces], [9, 2]);
  assert.deepEqual([a.pareja.total, a.pareja.enviado], [60, 20]);
  assert.equal(a.grupos.comer.total, 40);
  assert.equal(a.dudas.total, 9);
  assert.equal(analizar(s, '2026-12', 9).total, 0);
});

test('los recortes cubren 30 días, sin lo no identificado y de mayor a menor', () => {
  const s = { habitos: h(), tx: [g('Market Prueba', 6), g('Pizza Prueba', 40), g('Lugar Raro', 5), g('Pizza Prueba', 99, { fecha: '2026-11-10' })] };
  assert.deepEqual(recortes(s, '2026-12-20'), [{ nombre: 'Salir a comer', mes: 40 }, { nombre: 'Agua, refrescos y snacks', mes: 6 }]);
});

test('un grupo creado por el usuario tiene su propio total, y si se quita se vuelve a preguntar', () => {
  const grupos = [{ id: 'g-1', nombre: 'Grupo Prueba' }], reglas = { 'Lugar Raro': 'g-1' }, tx = [g('Lugar Raro', 5), g('Lugar Raro', 50)];
  const a = analizar({ habitos: h({ grupos, reglas }), tx }, '2026-12');
  assert.deepEqual([a.grupos['g-1'].total, a.dudas.total, Object.keys(a.grupos).at(-1)], [55, 0, 'otros']);
  assert.equal(analizar({ habitos: h({ reglas }), tx }, '2026-12').dudas.total, 55);
});

test('parqueo y gasolina van aparte del resto del transporte', () => {
  const d = (c, x = {}) => destinoDe(g(c, 5, { categoria: 'Transporte', ...x }), h()).d;
  assert.deepEqual(['Apparka Ope', 'Estacion De Servicio Ne', 'E S Prueba', 'Uber Prueba', 'Estacion Central'].map(c => d(c)), ['parqueo', 'gasolina', 'gasolina', 'movil', 'movil']);
  assert.equal(d(undefined, { desc: 'Gasolina' }), 'gasolina');
  assert.equal(d('Plin a Rosa Grifo P'), 'movil');
  assert.equal(destinoDe(g('Apparka Ope', 5), h({ reglas: { 'Apparka Ope': 'movil' } })).d, 'movil');
});

test('lista los meses con gastos del día a día, del más reciente al más antiguo', () => {
  const tx = [g('Lugar Raro', 5, { fecha: '2026-10-02' }), g('Lugar Raro', 5), g('Lugar Raro', 5), g('Renta', 9, { fecha: '2026-09-01', fijoId: 'f' })];
  assert.deepEqual(mesesConGastos({ tx }), ['2026-12', '2026-10']);
});

test('el nombre que pone el usuario se usa también en los recortes', () => {
  const s = { habitos: h({ nombres: { comer: 'Comida fuera' } }), tx: [g('Pizza Prueba', 40)] };
  assert.deepEqual(recortes(s, '2026-12-20'), [{ nombre: 'Comida fuera', mes: 40 }]);
});

test('hormiga son las etiquetas elegidas, sin límite de monto, y sus lugares suman el total', () => {
  const grupos = [{ id: 'g-1', nombre: 'Grupo Prueba' }], reglas = { 'Otro Lugar': 'g-1' };
  const tx = [g('Market Prueba', 6), g('Pizza Prueba', 80), g('Lugar Raro', 5), g('Plin a Eva Rojas', 4), g('Otro Lugar', 30)];
  const ver = hormiga => analizar({ habitos: h({ pareja: 'Eva Rojas', grupos, reglas, hormiga }), tx }, '2026-12').hormiga;
  assert.equal(ver({}).total, 86); // de inicio: snacks y salir a comer
  const mio = ver({ comer: false, dudas: true, 'g-1': true });
  assert.deepEqual([mio.total, mio.tx.length, mio.lugares.reduce((a, l) => a + l.total, 0)], [41, 3, 41]);
  assert.equal(Object.values(mio.porEtiqueta).reduce((a, b) => a + b), 125);
});

test('las suscripciones entran una sola vez en su propia etiqueta', () => {
  const tx = [g('Anthropic Claude Sub', 75, { categoria: 'Suscripciones' }), g('Openai Chatgpt Subscr', 70), g(undefined, 20, { desc: 'Musica', categoria: 'Suscripciones', fijoId: 'f' }), g('Renta', 9, { fijoId: 'r' })];
  const a = analizar({ habitos: h({ hormiga: { suscripciones: true } }), tx }, '2026-12');
  assert.deepEqual([a.total, a.grupos.suscripciones.total, a.grupos.suscripciones.tx.length, a.hormiga.total], [165, 165, 3, 165]);
});
