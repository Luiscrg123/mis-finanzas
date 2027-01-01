'use strict';
/* Todos los datos de estas pruebas son inventados. */
const test = require('node:test');
const assert = require('node:assert');
const { leerNotificaciones, aplicarAvisos, parejaYape, unirYape, esPropio, envioPropio } = require('../correo.js');
const { anotarAjenos, estadoCuenta } = require('../cuentas.js');

let n = 0; const id = () => 't' + ++n;
const estado = () => ({ tx: [], ajenos: [], cobrar: [], ingresos: [], cuentas: [{ id: 'c', nombre: 'BCP', claves: ['BCP', 'BCP 1234'], saldo: 500, fecha: '2026-03-01', vistos: [] }],
  cats: { gasto: ['Alimentación', 'Transporte', 'Otros'], ingreso: ['Otros ingresos'] },
  correo: { nombre: 'Ana Maria Perez Soto', reglas: {}, ignorados: [], tc: 0, pagadores: ['Eva Rojas'] } });
const lee = (texto, fecha = '2026-03-06') => leerNotificaciones([{ id: 'm', asunto: 'aviso yape', texto: texto.replace(/\s+/g, ' '), fecha }]);
const cabeza = '2:53 1 Buscar en Yape Descúbrelo aquí Mostrar saldo Ocultar movimientos ';
const FILAS = cabeza + `BCP - Rojas Paz Eva Luc... S/ 80.00 Hoy 12:07 am Leo Gil* - S/ 40.00 Ayer 10:11 pm Pk Tienda - S/ 16.50 Ayer 9:57 pm
  Rosa Lun* - S/ 30.00 Ayer 9:41 pm Apparka - S/ 1.50 Ayer 9:32 pm Plin - Ana Maria Perez Soto - S/ 1.00 Aver 2-5 Escanear QR Yapear`;
const correo = (i, comercio, monto, mas) => ({ id: 'e' + i, tipo: 'gasto', medio: 'Débito', cuenta: 'BCP 1234', moneda: 'PEN', comercio, monto, fecha: '2026-03-05', ...mas });
const aplicar = (s, items) => { const r = aplicarAvisos(s, items, id);
  anotarAjenos(s, items, x => (x.tipo === 'ingreso' ? envioPropio : esPropio)(x.comercio, s.correo.nombre), parejaYape, unirYape); return r; };
const saldo = s => estadoCuenta(s, s.cuentas[0], '2026-03-06').saldo;

test('lee la lista fila por fila o por columnas', () => {
  const { items, sinLeer } = lee(FILAS);
  assert.deepStrictEqual(items.map(x => [x.tipo, x.comercio, x.monto, x.fecha]), [['ingreso', 'Rojas Paz Eva Luc', 80, '2026-03-06'], ['gasto', 'Leo Gil', 40, '2026-03-05'],
    ['gasto', 'Pk Tienda', 16.5, '2026-03-05'], ['gasto', 'Rosa Lun', 30, '2026-03-05'], ['gasto', 'Apparka', 1.5, '2026-03-05']]);
  assert.strictEqual(sinLeer, 0); assert.ok(FILAS.replace(/\s+/g, ' ').length < 400); // tope del script
  const col = lee(cabeza + 'BCP - Rojas Paz Eva Luc... Hoy 12:07 am Leo Gil* Ayer 10:11 pm Plin - Ana S/ 80.00 - S/ 40.00 - S/ 1.00').items;
  assert.deepStrictEqual(col, items.slice(0, 2));
  assert.deepStrictEqual(lee(cabeza + 'Leo Gil* Ayer 10:11 p. m. —S/ 1,040.00 Eva 28 dic. 2025, 1:05 am - S/ 2.00 Gil 30 dic 1:05 am - S/ 2.00').items.map(x => [x.monto, x.fecha]), [[1040, '2026-03-05'], [2, '2025-12-28'], [2, '2025-12-30']]);
});
test('si las piezas no calzan, no adivina', () => {
  assert.deepStrictEqual(lee(cabeza + 'Leo - S/ 40.00 Rosa - S/ 30.00 Ayer 9:41 pm'), { items: [], sinMonto: [], sinLeer: 1 });
  assert.deepStrictEqual(lee(cabeza + 'Leo Hoy 1:00 am Rosa Hoy 2:00 am Gil Hoy 3:00 am - S/ 40.00'), { items: [], sinMonto: [], sinLeer: 1 });
  assert.strictEqual(lee('Buscar en Yape Ayer 9:41 pm - S/ 30.00 Rosa - S/ 5.00 Ayer 9:00 pm').items[0].comercio, 'Rosa'); // fila cortada arriba
  assert.strictEqual(lee('Enviado desde mi iPhone').sinLeer, 0);
});
const LISTA = FILAS.replace('Aver 2-5', 'Ayer 2:58 pm');
const CORREOS = [correo(1, 'PK TIENDA', 16.5), correo(2, 'IZI*APPARKA OPE*001', 1.5), correo(3, 'PLIN-Ana Maria Perez S', 1)];
test('no duplica con el correo ni con lo anotado a mano, en cualquier orden', () => {
  for (const orden of [[CORREOS, 'y'], ['y', CORREOS], [CORREOS.concat('y')], ['y', CORREOS, 'y', CORREOS]]) {
    const s = estado(); s.tx.push({ id: 'mano', tipo: 'gasto', fecha: '2026-03-06', monto: 40, desc: 'Cena', medio: 'Yape/Plin' });
    for (const o of orden) aplicar(s, [o].flat().flatMap(x => x === 'y' ? lee(LISTA).items : [x]));
    assert.deepStrictEqual(s.tx.map(t => t.monto).sort((a, b) => a - b), [1.5, 16.5, 30, 40, 80]);
    assert.strictEqual(s.ajenos.length, 1);
    assert.strictEqual(saldo(s), 500 + 80 - 40 - 16.5 - 30 - 1.5 - 1);
  }
});
test('un pago a mano ya unido al correo con otra fecha tampoco se repite', () => {
  const s = estado(); s.tx.push({ id: 'mano', tipo: 'gasto', fecha: '2026-03-06', monto: 16.5, desc: 'Cena', medio: 'Yape/Plin' });
  aplicar(s, CORREOS); aplicar(s, lee(LISTA).items);
  assert.strictEqual(s.tx.filter(t => t.monto === 16.5).length, 1);
});
test('mismo monto y día: a persona es otro pago, y dos iguales son dos', () => {
  const s = estado(); aplicar(s, [correo(1, 'PK TIENDA', 40)]); aplicar(s, lee(cabeza + 'Leo Gil* - S/ 40.00 Ayer 10:11 pm').items);
  assert.strictEqual(s.tx.length, 2);
  const d = estado(), dos = cabeza + 'Bus - S/ 2.00 Ayer 8:00 am Bus - S/ 2.00 Ayer 8:00 am';
  aplicar(d, lee(dos).items); aplicar(d, lee(dos).items); assert.strictEqual(d.tx.length, 2);
});
test('lo que recibe de alguien fuera de la lista mueve el saldo una sola vez', () => {
  for (const alReves of [false, true]) {
    const s = estado(), y = lee(cabeza + 'Gil Mora Leo S/ 25.00 Ayer 8:00 am').items, e = [correo(9, 'Gil Mora Leo', 25, { tipo: 'ingreso', medio: 'Yape/Plin', cuenta: 'BCP' })];
    (alReves ? [e, y] : [y, e]).forEach(x => aplicar(s, x));
    assert.deepStrictEqual([s.tx.length, s.ajenos.length, saldo(s)], [0, 1, 525]);
    s.correo.pagadores.push('Leo Gil'); aplicar(s, [...y, ...e]);
    assert.deepStrictEqual([s.tx.length, saldo(s)], [1, 525]);
  }
});
test('tolera lo que la captura lee mal sin repetir el movimiento', () => {
  const bien = lee(cabeza + 'BCP - Rojas Paz Eva S/ 80.00 Hoy 12:07 am Leo Gil* - S/ 40.00 Ayer 10:11 pm').items;
  const mal = lee('2:53 Ocultar movimientos A BCP - Rojas Paz Eva S/ 80.00 Hoy 12:07 am . . * Leo Gil - S/ 40.00 Ayer 10:11 pm Do MITO').items;
  assert.deepStrictEqual(mal, bien); assert.ok(bien[1].persona);
  const sin = lee(cabeza + 'Leo Gil - S/ 40.00 Ayer 10:11 pm').items; assert.strictEqual(sin[0].id, bien[1].id);
});
const { porCompletar, pagoYape } = require('../correo.js');
const PIE = ' CÓDIGO DE SEGURIDAD DATOS DE LA TRANSACCIÓN Nro. de celular Destino Nro. de operación Más en Yape Nuevo Yapea en cuotas Compra S/ 50 después < Compartir 2 4 *** *** 000 Yape 123';
const constancia = (medio, monto = '') => lee(`2:16 ¡Yapeaste! ${monto}${medio}${PIE}`);
test('lee la constancia y es el mismo pago que en la lista', () => {
  const { items, sinMonto } = constancia('Leo Gil* • 5 mar. 2026 | O 10:11 p.m.', 'S/ 40 ');
  const [enLista] = lee(cabeza + 'Leo Gil* - S/ 40.00 Ayer 10:11 pm').items;
  assert.deepStrictEqual(items, [enLista]); assert.strictEqual(sinMonto.length, 0);
  assert.deepStrictEqual(['S/ 1,250.50 ', 'S/7 ', 'S/ 3.5 '].map(m => constancia('Tienda Sol • 5 mar. 2026 | 1:05 am', m).items[0].monto), [1250.5, 7, 3.5]);
  assert.deepStrictEqual(['sI 1 ', 'S| 40.00 ', 'S1 40 '].map(m => constancia('Leo Gil* • 5 mar. 2026 | O 2:16 p.m.', m).items.map(x => [x.monto, x.comercio]).flat()), [[1, 'Leo Gil'], [40, 'Leo Gil'], [40, 'Leo Gil']]);
  assert.strictEqual(constancia('Tienda Sol').sinLeer, 1);
});
test('si falta el monto lo pide, y deja de pedirlo cuando el pago ya entró', () => {
  const { items, sinMonto } = constancia('Leo Gil* • 5 mar. 2026 | O 10:11 p.m.');
  assert.deepStrictEqual([items.length, sinMonto[0].hora, sinMonto[0].fecha, sinMonto[0].comercio], [0, '2211', '2026-03-05', 'Leo Gil']);
  const z = estado(), otro = constancia('Leo Gil* • 5 mar. 2026 | O 10:11 p.m.', 'sI 1 ').items; // el segundo correo del mismo pago sí trae el monto
  aplicar(z, [...otro, ...otro]); assert.deepStrictEqual([z.tx.length, porCompletar(z, sinMonto).length], [1, 0]);
  const s = estado(); assert.strictEqual(porCompletar(s, [...sinMonto, ...sinMonto]).length, 1);
  aplicar(s, [correo(1, 'OTRA TIENDA', 5)]); assert.strictEqual(porCompletar(s, sinMonto).length, 1);
  aplicar(s, [pagoYape(sinMonto[0], sinMonto[0].hora, 40)]); aplicar(s, lee(cabeza + 'Leo Gil* - S/ 40.00 Ayer 10:11 pm').items);
  assert.deepStrictEqual([s.tx.length, porCompletar(s, sinMonto).length], [2, 0]);
  const b = estado(); aplicar(b, [correo(1, 'PK TIENDA', 16.5)]);
  assert.strictEqual(porCompletar(b, constancia('Pk Tienda • 5 mar. 2026 | 9:57 p.m.').sinMonto).length, 0);
  assert.strictEqual(porCompletar(b, constancia('Ana Maria Perez Soto • 5 mar. 2026 | 9:57 p.m.').sinMonto).length, 0); // traslado propio
});
const { ultimaParaLector } = require('../correo.js');
test('un formato nuevo relee lo reciente, y todo solo si nunca se terminó de leer', () => {
  const corte = Date.parse('2026-11-08'), del = [{ correoId: 'e1' }];
  assert.strictEqual(ultimaParaLector({ ultima: corte + 5, lector: 2 }, del), corte);
  assert.strictEqual(ultimaParaLector({ ultima: corte - 5, lector: 2 }, del), corte - 5);
  assert.strictEqual(ultimaParaLector({ ultima: 0, lector: 3 }, del), corte);
  assert.strictEqual(ultimaParaLector({ ultima: 0, lector: 3 }, []), 0);
  assert.strictEqual(ultimaParaLector({ ultima: 0 }, del), 0);
});
test('la hora sale del id del aviso y ordena el día', () => {
  const { horaDe, horaCorta, masReciente } = require('../hora.js');
  const gmail = iso => (BigInt(Date.parse(iso)) << 20n).toString(16);
  const plin = { fecha: '2026-03-06', correoId: gmail('2026-03-06T08:09:30Z') }, yape = { fecha: '2026-03-06', correoId: 'yape-2026-03-06-1416-g100' }, mano = { fecha: '2026-03-06' };
  assert.deepStrictEqual([plin, yape, mano].map(horaDe), ['03:09', '14:16', '']);
  assert.deepStrictEqual([plin, yape, mano].map(horaCorta), ['3:09 a.\u00a0m.', '2:16 p.\u00a0m.', '']);
  assert.strictEqual(horaDe({ ...plin, yapeId: 'yape-2026-03-06-0307-g100' }), '03:07'); // la de Yape es la del pago
  assert.strictEqual(horaDe({ ...plin, fecha: '2026-03-05' }), ''); // fecha corregida a mano
  assert.strictEqual(horaDe({ fecha: '2026-03-06', correoId: 'sip-2026-03-06-100-X' }), '');
  assert.strictEqual(horaDe({ fecha: '2026-03-06', correoId: gmail('2026-03-07T04:59:00Z') }), '23:59');
  assert.deepStrictEqual([mano, plin, { fecha: '2026-03-07' }, yape].sort(masReciente).map(t => t.fecha.slice(8) + horaDe(t)), ['07', '0614:16', '0603:09', '06']);
});
const gmailId = iso => (BigInt(Date.parse(iso)) << 20n).toString(16);
const recibe = (texto, iso = '2026-03-06T19:42:10Z') => leerNotificaciones([{ id: gmailId(iso), asunto: 'aviso yape', texto, fecha: '2026-03-06' }]);
test('lee la notificación de un yapeo recibido, sin el código', () => {
  const { items, sinLeer } = recibe('Confirmación de Pago Eva Roj* te envió un pago por S/ 1. El cód. de seguridad es: 123');
  assert.deepStrictEqual(items, [{ id: 'yape-2026-03-06-1442-i100n', tipo: 'ingreso', medio: 'Yape/Plin', cuenta: 'BCP', moneda: 'PEN', monto: 1, fecha: '2026-03-06', comercio: 'Eva Roj', persona: true }]);
  assert.strictEqual(sinLeer, 0);
  assert.strictEqual(recibe('Eva Roj* te envió un pago por S/ 1,250.50. El cód. de seguridad es: 123').items[0].monto, 1250.5);
  assert.strictEqual(recibe('2:42 Chat: Eva Roj* te envió un pago por S/ 1. Ver más').items.length, 0); // captura de otra pantalla
  assert.strictEqual(recibe('2:42 CHAT • Ya está. ¡Yapeaste! S/ 1 Leo Gil* 日s1dk.29261@2:16pm Si • Texto extraído').items.length, 0);
});
test('un yapeo recibido cuenta una vez aunque llegue también por el BCP, en cualquier orden', () => {
  const noti = recibe('Confirmación de Pago Eva Roj* te envió un pago por S/ 80. El cód. de seguridad es: 123').items[0];
  const bcp = { id: gmailId('2026-03-06T19:42:20Z'), tipo: 'ingreso', medio: 'Yape/Plin', cuenta: 'BCP', moneda: 'PEN', comercio: 'Rojas Paz Eva', monto: 80, fecha: '2026-03-06' };
  for (const orden of [[[noti], [bcp]], [[bcp], [noti]], [[noti, bcp]], [[noti], [noti], [bcp]]]) {
    const s = estado(); orden.forEach(l => aplicar(s, l));
    assert.strictEqual(s.tx.length, 1); assert.strictEqual(s.tx[0].tipo, 'ingreso'); assert.strictEqual(saldo(s), 580);
  }
  const s = estado(), otra = recibe('Leo Gil* te envió un pago por S/ 5.', '2026-03-06T19:50:00Z').items[0]; // fuera de la lista: mueve el saldo, no es ingreso
  aplicar(s, [otra]); assert.strictEqual(s.tx.length, 0); assert.strictEqual(saldo(s), 505);
});
test('la lista y la notificación del mismo yapeo no se suman', () => {
  const { sinEcoYape } = require('../correo.js');
  const noti = recibe('Eva Roj* te envió un pago por S/ 80.').items[0], lista = { ...noti, id: 'yape-2026-03-06-1441-i8000' };
  const s = estado(); assert.deepStrictEqual(sinEcoYape(s, [noti, lista]), [lista]);
  aplicar(s, [noti]); assert.deepStrictEqual(sinEcoYape(s, [noti, lista]), []); // ya estaba guardado
  assert.strictEqual(sinEcoYape(s, [{ ...lista, id: 'yape-2026-03-06-1100-i8000' }]).length, 1);
});
test('reconoce a quien paga por el nombre corto de Yape', () => {
  const { esPagador } = require('../correo.js');
  assert.ok(esPagador('Eva Rojas', 'Yape de Eva Roj')); assert.ok(esPagador('Ing. Eva', 'Eva Roj'));
  for (const no of ['Eva Paz', 'Ana Roj', 'Roj', 'Eva Ro']) assert.ok(!esPagador('Eva Rojas', no), no);
});
test('lo recibido de alguien fuera de la lista se guarda aunque no haya cuentas o sea anterior al saldo', () => {
  const x = recibe('Leo Gil* te envió un pago por S/ 5.').items[0], bcp = { ...x, id: gmailId('2026-03-06T19:42:20Z'), comercio: 'Gil Mora Leo', persona: undefined };
  const sin = estado(); sin.cuentas = []; aplicar(sin, [x]); aplicar(sin, [bcp, x]);
  assert.deepStrictEqual(sin.ajenos.map(a => [a.monto, a.desc, !!a.propio]), [[5, 'Recibido de Leo Gil', false]]); assert.strictEqual(sin.tx.length, 0);
  const propio = { ...bcp, id: 'p1', comercio: 'Ana Maria Perez Soto' }; aplicar(sin, [propio]); assert.strictEqual(sin.ajenos.length, 1);
  const s = estado(); aplicar(s, [{ ...bcp, fecha: '2026-02-10' }]); assert.strictEqual(s.ajenos.length, 1); assert.strictEqual(saldo(s), 500); // no cambia el saldo
  s.correo.pagadores.push('Leo Gil'); aplicar(s, [{ ...bcp, fecha: '2026-02-10' }]); assert.strictEqual(s.tx.length, 1); // al agregarlo a la lista pasa a ingreso
});
test('un yapeo anterior al saldo no se suma aunque su correo se lea después', () => {
  const { ponerSaldo } = require('../cuentas.js');
  const s = estado(), x = (iso, n = 1) => recibe(`Leo Gil* te envió un pago por S/ ${n}.`, iso).items[0];
  ponerSaldo(s, s.cuentas[0], 206.5, '2026-03-06', '15:00');
  aplicar(s, [x('2026-03-06T19:53:00Z')]); assert.strictEqual(saldo(s), 206.5); // 2:53 p. m., ya estaba en el banco
  aplicar(s, [x('2026-03-06T20:10:00Z', 5)]); assert.strictEqual(saldo(s), 211.5); // 3:10 p. m., llegó después
  s.cuentas[0].contados = [s.ajenos[0].id]; assert.strictEqual(saldo(s), 212.5); // el usuario pidió contarlo
  const viejo = estado(); viejo.cuentas[0].fecha = '2026-03-06'; aplicar(viejo, [x('2026-03-06T19:53:00Z')]); assert.strictEqual(saldo(viejo), 501); // saldo sin hora: como antes
});
test('una captura de otra pantalla se ignora sin avisar, y una constancia ilegible sí avisa', () => {
  const r = recibe('2:42 CHAT • Ya está. " Fotos ¡Yapeaste! S/ 1 Leo Gil* 日s1dk.29261@2:16pm y Si • Texto extraído • Enviar');
  assert.deepStrictEqual([r.items.length, r.sinMonto.length, r.sinLeer], [0, 0, 0]);
  assert.strictEqual(recibe('2:16 ¡Yapeaste! S/ 1 Leo Gil* • 3l d1c 2O26 CÓDIGO DE SEGURIDAD DATOS DE LA TRANSACCIÓN').sinLeer, 1);
  assert.strictEqual(recibe('2:16 ¡Yapeaste! S/ 1 Leo Gil* • 6 mar. 2026 | 2:16 pm').items.length, 1);
});
