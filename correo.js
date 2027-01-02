'use strict';
/* Gastos e ingresos desde el correo: pide los avisos bancarios al script que Luis instala en su propia cuenta de Google.
 * La dirección y la clave del script se guardan solo en este navegador, dentro de state.correo. */

const CORREO_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const DIA = 86400000;
const SCRIPT_ACTUAL = 8; // igual a VERSION en correo/Codigo.gs

const REGLAS = [
  [/FACEB(OO)?K|GOOGLE ?\*? ?ADS|TIKTOK ADS/, 'Publicidad'],
  [/SPOTIFY|NETFLIX|ANTHROPIC|OPENAI|YOUTUBE|DISNEY|ICLOUD|MICROSOFT|CLAUDE|CHATGPT|CAPCUT|GOOGLE ONE|CANVA|ADOBE|DUALHOOK|HBO|CRUNCHYROLL|UPWORK/, 'Suscripciones'],
  [/BOTICA|FARMA|CLINICA|HOSPITAL/, 'Salud'],
  [/^E ?S |GRIFO|ESTACION|APPARKA|UBER|CABIFY|INDRIVE|PRIMAX|REPSOL|PETROPERU/, 'Transporte'],
  [/CINE|STEAM|PLAYSTATION/, 'Entretenimiento'],
  [/FINANCIERA|CREDITO|PRESTAMO/, 'Deudas'],
  [/MARKET|MAXIAHORRO|TOTTUS|PLAZA ?VEA|METRO|TAMBO|KFC|RAPPI|FAST ?FOOD|VENDOMATICA|CAFE|RESTAUR|POLLER|PIZZA|BEMBOS|PANADER|CHIFA/, 'Alimentación'],
];

/* ---- Funciones puras ---- */
const sinTildes = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

function nombreComercio(c) {
  let n = String(c).trim();
  if (/^FACEBK/i.test(n)) return 'Facebook Ads';
  if (/^FINANCIERA OH/i.test(n)) return 'Pago Tarjeta Sip';
  if (/^GOOGLE ?\*? ?ADS/i.test(n)) return 'Google Ads';
  const plin = /^PLIN-(.+)/i.exec(n);
  n = (plin ? plin[1] : n.replace(/^(IZI|EBN)\*/i, '').replace(/\*\d+$/, '').replace(/\*/g, ' ')).replace(/\s+/g, ' ').trim();
  n = n.toLowerCase().replace(/(^|[\s.-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
  return plin ? 'Plin a ' + n : n;
}

/* "Luis C Ruiz G" coincide con "Luis Carlos Ruiz Guevara": cada palabra es el inicio de la correspondiente. */
function esPropio(comercio, nombre) {
  const m = /^PLIN-(.+)/i.exec(comercio); if (!m || !nombre) return false;
  const a = sinTildes(m[1]).split(/\s+/), b = sinTildes(nombre).split(/\s+/);
  return a.length >= 3 && a.length <= b.length && a.every((p, i) => b[i].startsWith(p));
}

/* Quien envía puede venir con los apellidos primero ("Ruiz Guevara Luis Carlos"). */
function envioPropio(remitente, nombre) {
  const p = String(remitente).trim().split(/\s+/);
  return p.some((_, i) => esPropio('PLIN-' + [...p.slice(i), ...p.slice(0, i)].join(' '), nombre));
}

/* Solo cuenta como ingreso lo que envía alguien de la lista. "Eva Rojas" reconoce "Rojas Paz Eva" y "Eva M Rojas P", pero no "Eva Paz Luna". */
const DE_QUIEN = /^(Yape|Plin) de /;
const TITULOS = new Set(['ING', 'INGENIERA', 'INGENIERO', 'ARQ', 'SR', 'SRA', 'DR', 'DRA', 'DE', 'DEL', 'LA']);
const trozos = s => sinTildes(s).split(/[^A-Z0-9]+/).filter(Boolean);
function esPagador(nombre, remitente) {
  const n = trozos(nombre).filter(p => !TITULOS.has(p)), r = trozos(String(remitente).replace(DE_QUIEN, ''));
  if (n.some(p => r.includes(p)) && n.every(p => r.some(x => x === p || (x.length === 1 && p.startsWith(x))))) return true;
  /* Yape muestra el nombre y tres letras del apellido: "Eva Roj*" es "Eva Rojas". */
  const corto = r[r.length - 1] || '';
  if (r.length >= 2 && corto.length === 3 && r.slice(0, -1).every(x => n.includes(x)) && n.some(p => !r.includes(p) && p.startsWith(corto))) return true;
  /* El BBVA abrevia: "EVA ROJAS" o "EVA LUCIA ROJAS PA" son "Eva Lucía Rojas Paz". */
  return r.filter(x => n.includes(x)).length >= 2 && r.every(x => n.some(p => p.startsWith(x)));
}
/* Para descontar solo de Por cobrar hace falta nombre y apellido: "Eva" sería cualquier Eva. */
const seReconoce = nombre => trozos(nombre).filter(p => !TITULOS.has(p)).length >= 2;
const horaCorreo = typeof module !== 'undefined' ? require('./hora.js').horaDe : horaDe;
const quienPaga = typeof module !== 'undefined' ? require('./cobrar.js').cuentaQuePaga : cuentaQuePaga;
const pagadoresDe = s => [...(s.correo.pagadores || []), ...(s.ingresos || []).map(f => f.nombre)];

function categoriaIngreso(desc, reglas, cats) {
  const c = Object.hasOwn(reglas, desc) && reglas[desc];
  return cats.includes(c) ? c : cats.includes('Otros ingresos') ? 'Otros ingresos' : cats[0];
}

function categoriaDe(comercio, reglas, cats) {
  const nombre = nombreComercio(comercio);
  const auto = REGLAS.find(([re]) => re.test(sinTildes(comercio)));
  const c = (Object.hasOwn(reglas, nombre) && reglas[nombre]) || (auto && !/^PLIN-/i.test(comercio) ? auto[1] : 'Otros');
  if (c === 'Publicidad' && !cats.includes(c)) cats.push(c);
  return cats.includes(c) ? c : cats.includes('Otros') ? 'Otros' : cats[cats.length - 1];
}

const itemValido = x => x && /^[\w-]{1,64}$/.test(x.id) && /^\d{4}-\d{2}-\d{2}$/.test(x.fecha) && x.monto > 0 && Number.isFinite(x.monto)
  && typeof x.comercio === 'string' && ['gasto', 'devolucion', 'ingreso'].includes(x.tipo) && ['PEN', 'USD'].includes(x.moneda)
  && ['Débito', 'Crédito', 'Yape/Plin'].includes(x.medio) && (/^(BCP|BBVA)( \d{4})?$/.test(x.cuenta) || (x.servicio === true && x.cuenta === ''));

/* Recibos y renovaciones que manda el propio servicio. Devuelve { items, avisos }. Para sumar un servicio basta agregar aquí su formato.
 * El recibo no dice de qué banco salió el pago: entra sin cuenta (servicio: true) y se elige en Cuentas. */
function leerServicios(lista) {
  const items = [], avisos = [], num = s => Number(s.replace(/,/g, ''));
  for (const c of lista) {
    if (!c || typeof c.texto !== 'string' || !/@(?:[\w-]+\.)*upwork\.com$/.test(c.de)) continue;
    const t = c.texto.replace(/\s+/g, ' ');
    let m = /A payment of \$(\d[\d,]*(?:\.\d{1,2})?) was applied to .{1,120}? financial account/i.exec(t);
    /* Lo pagado con saldo de Upwork no sale de una tarjeta. */
    if (m && /Payment method: ?(?:\w+ )?(?:card|paypal|visa|mastercard)/i.test(t)) items.push({ id: c.id, tipo: 'gasto', medio: 'Débito', cuenta: '', servicio: true, moneda: 'USD', monto: num(m[1]), fecha: c.fecha, comercio: 'Upwork' });
    m = /ends on (\d{2})\/(\d{2})\/(\d{4}), your membership will auto-renew for \$(\d[\d,]*(?:\.\d{1,2})?).{0,20}? each (month|year)/i.exec(t);
    if (m) avisos.push({ id: c.id, tipo: 'renueva', servicio: /(Freelancer Plus|Business Plus)/i.test(t) ? 'Upwork ' + RegExp.$1 : 'Upwork', fecha: `${m[3]}-${m[1]}-${m[2]}`, monto: num(m[4]), moneda: 'USD', cada: m[5] === 'year' ? 'anio' : 'mes', recibido: c.recibido });
  }
  return { items, avisos };
}
/* El mismo pago visto por el recibo del servicio y por el banco: mismo nombre, pocos días y casi el mismo monto en soles. */
const claveServicio = c => /UPWORK/.exec(sinTildes(c))?.[0];
function pagoDeServicio(s, { comercio, fecha, monto, usd }, delRecibo) {
  const k = claveServicio(comercio);
  return k && s.tx.find(t => t.tipo === 'gasto' && !!t.servicio === !delRecibo && claveServicio(t.comercio || t.desc) === k && Math.abs(Date.parse(t.fecha) - Date.parse(fecha)) <= 5 * DIA
    && (usd ? t.desc.includes(`(US$ ${usd.toFixed(2)})`) : Math.abs(t.monto / monto - 1) <= 0.15));
}
/* Manda lo que dice el banco: monto cobrado y cuenta. El recibo queda visto para que no vuelva. */
function confirmarServicio(s, t, { id, cuenta, medio, monto }) {
  s.correo.ignorados.push(t.correoId);
  Object.assign(t, { correoId: id, cuenta, medio, ...(monto > 0 && { monto }) });
  delete t.servicio; delete t.cuentaId;
}

/* Notificaciones que reenvía el atajo del iPhone. Para sumar un banco basta agregar aquí su formato y subir LECTOR. */
const LECTOR = 5;
const LECTOR_DESDE = '2026-11-08'; // se relee desde una semana antes, no todo. La versión 5 trae lo recibido desde noviembre, que antes no se guardaba
/* Desde cuándo leer al reconocer un formato nuevo. La versión 3 releía todo y podía cortarse: si ya había movimientos del correo, tampoco hace falta. */
function ultimaParaLector(c, tx) {
  const completa = c.ultima || (c.lector === 3 && tx.some(t => t.correoId && !/^(yape|sip)-/.test(t.correoId)));
  return completa ? Math.min(c.ultima || Infinity, Date.parse(LECTOR_DESDE)) : 0;
}
/* La versión 8 del script solo agrega recibos de servicios: viniendo de la 7 basta releer desde unos días antes, no todo. */
const ultimaParaScript = (antes, ultima) => antes === 7 ? Math.min(ultima, Date.parse('2026-12-31')) : 0;
function interpretarNotificacion(n) {
  const num = s => Number(s.replace(/,/g, '')), base = { id: n.id, fecha: n.fecha };
  let m = /(?:^|Plin\s*!?[^\p{L}\d]*)(\p{L}[\p{L} .'’-]*?) te plineó (S\/|US\$|\$) ?(\d[\d,]*(?:\.\d{1,2})?)/iu.exec(n.texto);
  if (m) return { ...base, tipo: 'ingreso', medio: 'Yape/Plin', comercio: m[1].trim().slice(0, 80), cuenta: 'BBVA', moneda: m[2] === 'S/' ? 'PEN' : 'USD', monto: num(m[3]) };
  m = /compra fue realizada con éxito en (.+?) por (\d[\d,]*(?:\.\d{1,2})?) (PEN|USD) con tarjeta de (débito|crédito) ?\*?(\d{4})/i.exec(n.texto);
  if (m) return { ...base, tipo: 'gasto', medio: /créd/i.test(m[4]) ? 'Crédito' : 'Débito', comercio: m[1].trim().slice(0, 80), cuenta: 'BBVA ' + m[5], moneda: m[3].toUpperCase(), monto: num(m[2]) };
  return null;
}
/* Pantalla de movimientos de Yape, leída por el atajo del iPhone (asunto "Aviso Yape"). Yape no avisa por correo lo que se paga a otro Yape.
 * El texto puede venir fila por fila o por columnas. Si las piezas no calzan, no se adivina: devuelve [] y se cuenta como no reconocido. */
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'se[pt]', 'oct', 'nov', 'dic'];
const esYape = id => /^yape-/.test(id || '');
const esBanco = id => /^bcp-/.test(id || ''); // fila de un estado de cuenta del BCP
function leerListaYape(n) {
  const FECHA = '(Hoy|Ayer|\\d{1,2} (?:de )?(?:' + MESES.join('|') + ')[a-z]*\\.?,?(?: (?:de )?\\d{4})?)[ ,|·-]*(\\d{1,2}):(\\d{2}) ?([ap])\\.? ?m\\b\\.?', MONTO = '([-–—−] ?)?S ?[/|Il] ?(\\d{1,3}(?:,?\\d{3})*\\.\\d{2})(?!\\d)';
  const texto = n.texto.replace(/\s+/g, ' ').replace(/^.*(?:movimientos(?: [Av^~](?= ))?|Buscar en Yape)/i, '').replace(/Escanear QR.*$/i, '');
  const piezas = [], re = new RegExp(FECHA + '|' + MONTO, 'gi');
  const nombre = t => { if (/[\p{L}\d]/u.test(t)) piezas.push({ k: 'N', t: t.replace(/^[^\p{L}\d]+|\s+$/gu, ''), persona: t.includes('*') }); };
  let i = 0, m;
  while ((m = re.exec(texto))) {
    nombre(texto.slice(i, m.index)); i = re.lastIndex;
    piezas.push(m[1] ? { k: 'D', dia: m[1].toLowerCase(), h: Number(m[2]) % 12 + (m[4].toLowerCase() === 'p' ? 12 : 0), min: m[3] } : { k: 'A', gasto: !!m[5], monto: Number(m[6].replace(/,/g, '')) });
  }
  nombre(texto.slice(i));
  const todo = piezas.map(p => p.k).join(''), corte = /^[DA]{0,2}(?=N)/.exec(todo)?.[0].length || 0, forma = todo.slice(corte), utiles = piezas.slice(corte);
  const de = k => utiles.filter(p => p.k === k), filas = [];
  const porFila = /^(?:NAD|NDA)+(?=(N?A?N?)$)/.exec(forma);
  if (porFila) for (let j = 0; j < porFila[0].length; j += 3) { const f = utiles.slice(j, j + 3); filas.push(['N', 'D', 'A'].map(k => f.find(p => p.k === k))); }
  else if (!corte && /^(?:ND)+N?A+N?$/.test(forma) && [0, 1].includes(de('A').length - de('D').length)) de('D').forEach((d, j) => filas.push([de('N')[j], d, de('A')[j]]));
  const iguales = {}, items = [];
  for (const [{ t, persona }, d, a] of filas) {
    const fecha = fechaYape(d.dia, n.fecha); if (!fecha || !(a.monto > 0) || d.h > 23) continue;
    const limpio = t.replace(/(\.{2,}|…|\*)$/, '').trim(), otro = /^(?:Plin|BCP|BBVA|Interbank|Scotiabank) ?[-–—] ?(.+)/i.exec(limpio);
    /* Mismo id en cada captura: así la lista se puede mandar las veces que sea. El asterisco del nombre marca un yapeo a persona; no va en el id porque a veces no se lee. */
    const base = `yape-${fecha}-${String(d.h).padStart(2, '0')}${d.min}-${a.gasto ? 'g' : 'i'}${Math.round(a.monto * 100)}`, vez = iguales[base] = (iguales[base] || 0) + 1;
    items.push({ id: base + (vez > 1 ? '-' + vez : ''), tipo: a.gasto ? 'gasto' : 'ingreso', medio: 'Yape/Plin', cuenta: 'BCP', moneda: 'PEN', monto: a.monto, fecha,
      comercio: ((otro && a.gasto ? 'PLIN-' : '') + (otro ? otro[1] : limpio)).slice(0, 80), ...(persona && { persona }) });
  }
  return items;
}
/* Pantalla "¡Yapeaste!" que manda el atajo al pagar. Lleva el mismo id que ese pago en la lista, así no se repite.
 * El iPhone puede leer 'S/ 1' como 'sI 1', y a veces no lee el monto: entonces devuelve { sinMonto } para pedirlo, en vez de adivinar. */
const horaYape = (h, min, ap) => String(Number(h) % 12 + (/p/i.test(ap) ? 12 : 0)).padStart(2, '0') + min;
function leerConstanciaYape(n) {
  const texto = n.texto.replace(/\s+/g, ' ').replace(/^.*?Yapeaste ?!?/i, '').replace(/M[aá]s en Yape.*$/i, '');
  const f = new RegExp('(\\d{1,2} (?:de )?(?:' + MESES.join('|') + ')[a-z]*\\.?,?(?: (?:de )?\\d{4})?)\\D{0,8}(\\d{1,2}):(\\d{2}) ?([ap])\\.? ?m\\b', 'i').exec(texto);
  if (!f) return null;
  const MONTO = /(?:^|[^\p{L}\d])(?:[S5$] ?[/|]|S ?[Il]|S1(?= )) ?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?![\d.,]*\d)/iu, m = MONTO.exec(texto.replace(f[0], ' ~ '));
  const nombre = texto.slice(0, f.index).replace(MONTO, ' ').replace(/^[^\p{L}\d]+/u, ''), limpio = nombre.replace(/[^\p{L}\d.)]+$/u, '').replace(/(\.{2,}|…)$/, '').trim();
  if (!/\p{L}{2}/u.test(limpio)) return null;
  const fecha = fechaYape(f[1].toLowerCase(), n.fecha), hora = horaYape(f[2], f[3], f[4]), monto = m ? Number(m[1].replace(/,/g, '') + (m[2] || '')) : 0;
  const x = { fecha, comercio: ((/\bPlin\b/i.test(n.texto) ? 'PLIN-' : '') + limpio).slice(0, 80), ...(nombre.includes('*') && { persona: true }) };
  return monto > 0 ? pagoYape(x, hora, monto) : { sinMonto: true, id: `sinmonto-${fecha}-${hora}`, hora, ...x };
}
/* Notificación "Confirmación de Pago" al recibir un yapeo. No trae la hora: se usa la de llegada del correo. El código de seguridad no se guarda.
 * Va desde el inicio del texto para no confundirla con una captura de pantalla que mencione la frase. La "n" final del id la distingue de la lista. */
function leerRecibidoYape(n) {
  const m = /^(?:Yape\W+)?(?:Confirmaci[oó]n de Pago\W*)?(\p{L}[^\d]{0,78}?) te envi[oó] un pago por S\/ ?(\d[\d,]*(?:\.\d{1,2})?)(?!\d)/iu.exec(n.texto.replace(/\s+/g, ' ').trim());
  const monto = m ? Number(m[2].replace(/,/g, '')) : 0, hora = horaCorreo({ fecha: n.fecha, correoId: n.id }).replace(':', '');
  if (!(monto > 0)) return null;
  return { id: hora ? `yape-${n.fecha}-${hora}-i${Math.round(monto * 100)}n` : n.id, tipo: 'ingreso', medio: 'Yape/Plin', cuenta: 'BCP', moneda: 'PEN', monto, fecha: n.fecha,
    comercio: m[1].replace(/[^\p{L}.]+$/u, ''), ...(m[1].includes('*') && { persona: true }) };
}
/* Un yapeo recibido puede llegar por la notificación y por la lista, con un par de minutos de diferencia: queda solo uno. */
function sinEcoYape(s, items) {
  const leer = id => { const m = /^yape-(\S{10})-(\d{2})(\d{2})-(i\d+)(n?)/.exec(id || ''); return m && { clave: m[1] + m[4], min: m[2] * 60 + +m[3], noti: !!m[5] }; };
  const ya = [...s.correo.ignorados, ...[...s.tx, ...(s.ajenos || [])].flatMap(t => [t.correoId, t.yapeId])].map(leer).filter(Boolean), lote = items.map(x => leer(x.id)).filter(Boolean);
  return items.filter(x => { const a = leer(x.id); return !a || !(a.noti ? [...ya, ...lote] : ya).some(b => b.noti !== a.noti && b.clave === a.clave && Math.abs(b.min - a.min) <= 3); });
}
const pagoYape = ({ fecha, comercio, persona }, hora, monto) => ({ id: `yape-${fecha}-${hora}-g${Math.round(monto * 100)}`, tipo: 'gasto', medio: 'Yape/Plin', cuenta: 'BCP', moneda: 'PEN', monto, fecha, comercio, ...(persona && { persona }) });

/* Pagos a los que todavía les falta el monto: se quitan los que ya entraron por la lista, el BCP o a mano con su monto. */
function porCompletar(s, nuevos) {
  const c = s.correo, ids = [...c.ignorados, ...[...s.tx, ...(s.ajenos || [])].flatMap(t => [t.correoId, t.yapeId])].filter(Boolean);
  const todos = [...new Map([...(c.sinMonto || []), ...nuevos].map(x => [x.id, x])).values()];
  return todos.filter(x => !ids.some(i => i === x.id || i.startsWith(`yape-${x.fecha}-${x.hora}-g`)) && !esPropio('PLIN-' + x.comercio.replace(/^PLIN-/, ''), c.nombre)
    && !parejaYape(s.tx.filter(t => t.tipo !== 'ingreso' && t.comercio), { ...x, id: 'yape-', cuenta: 'BCP', persona: true }));
}
function fechaYape(dia, hoy) {
  if (dia === 'hoy') return hoy;
  if (dia === 'ayer') return new Date(Date.parse(hoy) - DIA).toISOString().slice(0, 10);
  const [, d, mes, anio] = /^(\d+) (?:de )?([a-z]+)\D*(\d{4})?/.exec(dia), i = MESES.findIndex(x => new RegExp('^' + x).test(mes));
  const iso = a => `${a}-${String(i + 1).padStart(2, '0')}-${d.padStart(2, '0')}`, f = iso(anio || hoy.slice(0, 4));
  return !anio && f > hoy ? iso(hoy.slice(0, 4) - 1) : f;
}

/* Un mismo pago puede llegar por el aviso del BCP y por la lista de Yape, en cualquier orden. lista: movimientos o apuntes ya guardados con el mismo monto y sentido.
 * Un yapeo a persona no deja correo, así que solo se une si el nombre coincide. */
function parejaYape(lista, x) {
  if (!/^BCP/.test(x.cuenta) || x.medio === 'Crédito' || esBanco(x.id)) return; // bcp.js ya enlazó las filas del estado de cuenta
  const y = esYape(x.id), palabras = s => trozos(String(s || '').replace(/^(PLIN-|(Yape|Plin) (de|a) |Recibido de )/i, '')).filter(p => p.length >= 3);
  const lejos = t => Math.abs(Date.parse(t.fecha) - Date.parse(x.fecha)) / DIA;
  const parecido = t => { const a = palabras(t.comercio || t.desc), b = palabras(x.comercio); return a.some(p => b.some(q => p.startsWith(q) || q.startsWith(p))); };
  return lista.filter(t => t.correoId && /^BCP/.test(t.cuenta) && t.medio !== 'Crédito' && (y ? !t.yapeId && !esYape(t.correoId) : esYape(t.correoId) || esBanco(t.correoId))
      && (lejos(t) === 0 ? parecido(t) || !(t.comercio || t.propio !== undefined) || !(y ? x : t).persona : lejos(t) <= 1 && !t.comercio && !t.desc?.startsWith('Recibido')))
    .sort((a, b) => lejos(a) - lejos(b) || parecido(b) - parecido(a))[0];
}
function unirYape(t, x) {
  if (esYape(x.id)) t.yapeId = x.id;
  else if (esBanco(t.correoId)) { t.bancoId = t.correoId; t.correoId = x.id; t.cuenta = x.cuenta; }
  else { t.yapeId = t.correoId; t.correoId = x.id; t.cuenta = x.cuenta; }
}

/* El atajo de Yape a veces captura otra pantalla que menciona "Yapeaste" (un chat, las apps abiertas). No es un pago: sin los textos de la constancia, se ignora. */
const otraPantalla = n => n.asunto === 'aviso yape' && /Yapeaste/i.test(n.texto) && !/te envi[oó] un pago|seguridad|transacci[oó]n|en Yape/i.test(n.texto) && !leerConstanciaYape(n);

/* Sin contar los correos sin aviso, que salen al ejecutar el atajo a mano. */
function leerNotificaciones(notis) {
  const con = notis.filter(n => n && typeof n.texto === 'string' && !/^(Enviado desde mi iPhone)?$/i.test(n.texto.trim()) && !otraPantalla(n)), leidas = con.map(n => n.asunto === 'aviso yape' ? (/^\D{0,120}te envi[oó] un pago/i.test(n.texto.trim()) ? [leerRecibidoYape(n)].filter(Boolean) : /Yapeaste/i.test(n.texto) ? [leerConstanciaYape(n)].filter(Boolean) : leerListaYape(n)) : [interpretarNotificacion(n)].filter(Boolean));
  return { items: leidas.flat().filter(x => !x.sinMonto), sinMonto: leidas.flat().filter(x => x.sinMonto), sinLeer: leidas.filter(l => !l.length).length };
}

/* Cuántos movimientos vinieron del correo, en total y por cuenta. */
function resumenCorreo(tx) {
  const mios = tx.filter(t => t.correoId && !/^(sip|bcp)-/.test(t.correoId)), por = {};
  mios.forEach(t => { const k = t.cuenta || 'Sin cuenta'; por[k] = (por[k] || 0) + 1; });
  const fechas = mios.map(t => t.fecha).sort();
  return { total: mios.length, desde: fechas[0] || '', hasta: fechas[fechas.length - 1] || '', cuentas: Object.entries(por).sort((a, b) => b[1] - a[1]) };
}

/* Tope de lecturas por minuto de la API de Gmail. */
const esLimite = err => /quota|rate ?limit|too many/i.test(err.detalle || '');

/* Qué revisar según la falla al pedirle los avisos al script. */
function notaDeError(err) {
  const nueva = ' Si cambias algo en Apps Script, publica una versión nueva: Implementar → Administrar implementaciones → lápiz → Nueva versión.';
  if (esLimite(err)) return 'Google sigue limitando la lectura de tu correo. Espera unos minutos y toca Sincronizar ahora: sigue donde quedó si no cierras la app.';
  switch (err.message) {
    case 'sinred': return 'No hay conexión a internet.';
    case 'acceso': return 'No llegué al script después de varios intentos. Toca Sincronizar ahora en unos minutos: sigue donde quedó si no cierras la app. Si nunca te ha funcionado, revisa que la dirección sea la de la aplicación web y que el acceso sea "Cualquier usuario", no "Cualquier usuario con una cuenta de Google".' + nueva + (err.detalle ? ' Detalle: ' + err.detalle + '.' : '');
    case 'clave': return 'El script rechazó la clave. Copia el código de nuevo, pégalo en Código.gs y guarda.' + nueva;
    case 'gmail': case 'interno': return 'El script respondió, pero no pudo leer Gmail. En Apps Script, revisa que en Servicios aparezca Gmail; si no está, pega el manifiesto en appsscript.json.' + nueva +
      (err.detalle ? ' Detalle: ' + err.detalle : '');
    default: return 'No pude sincronizar: ' + err.message;
  }
}

/* Un ingreso anotado a mano (suelto) puede ser el de este aviso: no fue en efectivo ni entró a la cuenta de otro banco. */
function mismoBanco(s, t, cuenta) {
  const c = (s.cuentas || []).find(c => c.id === t.cuentaId), banco = k => String(k || '').split(' ')[0];
  return t.medio !== 'Efectivo' && (!c || c.claves.some(k => banco(k) === banco(cuenta)));
}

/* Agrega los avisos a s sin duplicar. Devuelve un resumen. */
function aplicarAvisos(s, items, nuevoId, cambioDia = 0) {
  const c = s.correo;
  const r = { nuevos: 0, enlazados: 0, propios: 0, otros: 0, anulados: 0, enDolares: 0, cobrados: 0 };
  const vistos = new Set([...c.ignorados, ...s.tx.flatMap(t => [t.correoId, t.yapeId]).filter(Boolean)]);
  const dias = (a, b) => (Date.parse(a) - Date.parse(b)) / DIA;
  const orden = x => x.fecha + (x.tipo === 'gasto' ? 0 : 1);
  for (const x of items.filter(itemValido).sort((a, b) => orden(a).localeCompare(orden(b)))) {
    if (vistos.has(x.id)) continue;
    if (x.propio || (x.tipo === 'ingreso' ? envioPropio(x.comercio, c.nombre) : esPropio(x.comercio, c.nombre))) { r.propios++; continue; }
    const tc = c.tc > 0 ? c.tc : x.servicio ? cambioDia : 0; // el banco cobra con su propio cambio: sin el anotado, solo un recibo usa el del día
    const monto = Math.round(x.monto * (x.moneda === 'USD' ? tc : 1) * 100) / 100;
    if (x.tipo === 'gasto' && claveServicio(x.comercio)) {
      const mismo = pagoDeServicio(s, { ...x, monto, usd: x.moneda === 'USD' && x.monto }, x.servicio) || (monto > 0 && pagoDeServicio(s, { ...x, monto }, x.servicio));
      if (mismo) { if (x.servicio) c.ignorados.push(x.id); else confirmarServicio(s, mismo, { ...x, monto }); vistos.add(x.id); r.enlazados++; continue; }
    }
    const par = x.tipo !== 'devolucion' && parejaYape(s.tx.filter(t => t.monto === monto && (t.tipo === 'ingreso') === (x.tipo === 'ingreso')), x);
    if (par) { unirYape(par, x); vistos.add(x.id); r.enlazados++; continue; }
    const cobro = x.tipo === 'ingreso' ? quienPaga(s, x.comercio, x.fecha, monto, (n, de) => seReconoce(n) && esPagador(n, de)) : undefined;
    /* Una venta anotada a mano que luego avisa el banco: es el mismo dinero, aunque quien paga no esté en la lista. */
    const suelto = x.tipo === 'ingreso' && !cobro && s.tx.find(t => t.suelto && !t.correoId && t.monto === monto && Math.abs(dias(t.fecha, x.fecha)) <= 1 && mismoBanco(s, t, x.cuenta));
    if (suelto) { suelto.correoId = x.id; suelto.cuenta = x.cuenta; vistos.add(x.id); r.enlazados++; continue; }
    if (x.tipo === 'ingreso' && !cobro && (x.fecha < (c.ingresosDesde || '') || !pagadoresDe(s).some(p => esPagador(p, x.comercio)))) { r.otros++; continue; }
    if (x.moneda === 'USD' && !(tc > 0)) { r.enDolares++; continue; }
    vistos.add(x.id);
    const nombre = nombreComercio(x.comercio);
    if (x.tipo === 'ingreso') {
      const deOtro = t => { const q = t.cobroId && (s.cobrar || []).find(q => q.id === t.cobroId); return q && !esPagador(q.nombre, x.comercio); };
      const previo = s.tx.find(t => !t.correoId && t.tipo === 'ingreso' && t.monto === monto && !deOtro(t)
        && Math.abs(dias(t.fecha, x.fecha)) <= (t.ingresoId || t.cobroId ? 3 : 1)); // un cobro fijo se marca con la fecha en que tocaba
      if (previo) {
        previo.correoId = x.id; previo.cuenta = x.cuenta; r.enlazados++;
        if (cobro && !previo.cobroId && !previo.ingresoId) { previo.cobroId = cobro.id; r.cobrados++; }
        continue;
      }
      const desc = (/^BBVA/.test(x.cuenta) ? 'Plin de ' : 'Yape de ') + nombre;
      s.tx.push({ id: nuevoId(), tipo: 'ingreso', fecha: x.fecha, monto, categoria: categoriaIngreso(desc, cobro ? { [desc]: cobro.categoria, ...c.reglas } : c.reglas, s.cats.ingreso), desc,
        medio: x.medio, cuenta: x.cuenta, correoId: x.id, comercio: desc, auto: true, ...(cobro && { cobroId: cobro.id }) });
      if (cobro) r.cobrados++;
      r.nuevos++; continue;
    }
    if (x.tipo === 'devolucion') {
      const g = s.tx.find(t => t.correoId && t.tipo === 'gasto' && t.comercio === nombre && t.monto === monto
        && dias(x.fecha, t.fecha) >= 0 && dias(x.fecha, t.fecha) <= 60);
      if (g) {
        s.tx = s.tx.filter(t => t !== g); c.ignorados.push(...[g.correoId, g.yapeId, g.bancoId, x.id].filter(Boolean)); r.anulados++;
        continue;
      }
      const cat = s.cats.ingreso.includes('Otros ingresos') ? 'Otros ingresos' : s.cats.ingreso[0];
      s.tx.push({ id: nuevoId(), tipo: 'ingreso', fecha: x.fecha, monto, categoria: cat, desc: 'Devolución ' + nombre, medio: x.medio, cuenta: x.cuenta, correoId: x.id });
      r.nuevos++; continue;
    }
    /* Si ya estaba anotado a mano (o como gasto fijo pagado), se enlaza en vez de duplicarlo. */
    const categoria = categoriaDe(x.comercio, c.reglas, s.cats.gasto);
    /* Un pago registrado a mano en Deudas puede llevar unos días de diferencia con el aviso. */
    const deuda = categoria === 'Deudas' && s.tx.find(t => t.deudaId && !t.correoId && t.monto === monto && Math.abs(dias(t.fecha, x.fecha)) <= 10);
    const previo = deuda || s.tx.find(t => !t.correoId && ['gasto', 'pago'].includes(t.tipo) && t.monto === monto
      && (t.fijoId ? t.fecha.slice(0, 7) === x.fecha.slice(0, 7) : Math.abs(dias(t.fecha, x.fecha)) <= 1));
    if (previo) { previo.correoId = x.id; previo.cuenta = x.cuenta; r.enlazados++; continue; }
    s.tx.push({
      id: nuevoId(), tipo: 'gasto', fecha: x.fecha, monto, categoria,
      desc: nombre + (x.moneda === 'USD' ? ` (US$ ${x.monto.toFixed(2)})` : ''), medio: x.medio, cuenta: x.cuenta, correoId: x.id, comercio: nombre, auto: true, ...(x.persona && { persona: true }), ...(x.servicio && { servicio: true }),
    });
    r.nuevos++;
  }
  return r;
}

if (typeof module !== 'undefined') module.exports = { SCRIPT_ACTUAL, leerServicios, pagoDeServicio, confirmarServicio, ultimaParaScript, mismoBanco, esYape, sinEcoYape, leerNotificaciones, ultimaParaLector, porCompletar, pagoYape, nombreComercio, esPropio, envioPropio, esPagador, parejaYape, unirYape, categoriaDe, aplicarAvisos, notaDeError, esLimite, resumenCorreo };

/* ---- Conexión con app.js ---- */
if (typeof document !== 'undefined') {
  let sincronizando = false, otraVez = false, avance = null, progreso = '';
  const PAUSA = window.PAUSA_CORREO || 65000;
  const ESPERAS = window.ESPERAS_CORREO || [3000, 8000, 20000];
  const demo = typeof DEMO !== 'undefined' && DEMO;

  /* Nombre que Luis le puso a la cuenta, o el banco con sus 4 dígitos. */
  window.correoCuenta = t => t.cuenta ? state.correo.cuentas[t.cuenta] || t.cuenta : '';

  /* Un gasto borrado no debe volver en la próxima sincronización. */
  window.correoAlBorrar = t => { if (t?.correoId) state.correo.ignorados.push(...[t.correoId, t.yapeId, t.bancoId].filter(Boolean)); };

  /* Al corregir una categoría, se recuerda para ese comercio o para quien envió el yapeo. */
  window.correoAlEditar = (t, antes) => {
    if (!t.comercio || t.tipo !== (DE_QUIEN.test(t.comercio) ? 'ingreso' : 'gasto') || t.categoria === antes) return;
    state.correo.reglas[t.comercio] = t.categoria;
    t.auto = false;
    state.tx.forEach(o => { if (o.auto && o.comercio === t.comercio) o.categoria = t.categoria; });
  };

  /* Al cambiar quién paga o desde cuándo, se vuelve a leer desde el inicio: lo omitido no se guardó. */
  window.correoReleer = () => { otraVez = sincronizando; state.correo.ultima = 0; avance = null; save(); renderCorreo(); sincronizar(false); };

  window.correoLeer = () => sincronizar(false);

  async function pedir(cuerpo) {
    /* text/plain evita la verificación previa de CORS, que Apps Script no admite. */
    let r, res;
    try {
      res = await fetch(state.correo.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(cuerpo), credentials: 'omit' });
      r = await res.json();
    } catch { throw Object.assign(new Error(navigator.onLine === false ? 'sinred' : 'acceso'), { detalle: res ? `Google respondió una página (${res.status})` : 'Google no respondió' }); } // sin acceso, Google responde con una página de inicio de sesión
    if (!r.ok) throw Object.assign(new Error(r.error || 'interno'), { detalle: r.detalle });
    return r;
  }

  /* PDF de un estado de cuenta de Sip, tal como llegó: protegido con la clave del banco. */
  window.correoPdf = async id => {
    const r = await pedir({ clave: state.correo.clave, pdf: id });
    if (!r.pdf) throw new Error('script'); // un script anterior no conoce este pedido
    return Uint8Array.from(atob(r.pdf), c => c.charCodeAt(0));
  };

  /* Google permite leer unos 300 correos por minuto; al llegar al límite se espera y se sigue en la misma página. */
  async function pedirConPausas(cuerpo) {
    let fallas = 0;
    for (let intento = 1; ; intento++) {
      try { return await pedir(cuerpo); } catch (err) {
        /* Google a veces falla un pedido suelto aunque la dirección esté bien. */
        if (err.message === 'acceso' && fallas < ESPERAS.length) {
          progreso = `Google no respondió. Reintentando (${avance.leidos} avisos leídos)...`; renderCorreo();
          await new Promise(r => setTimeout(r, ESPERAS[fallas++]));
          progreso = ''; renderCorreo(); intento--; continue;
        }
        if (!esLimite(err) || intento > 4) throw err;
        progreso = `Google pide una pausa de un minuto. Sigo solo, no cierres la app (${avance.leidos} avisos leídos).`;
        renderCorreo();
        await new Promise(r => setTimeout(r, PAUSA));
        progreso = ''; renderCorreo();
      }
    }
  }

  async function sincronizar(manual) {
    if (demo || sincronizando || !state.correo.url || !state.correo.clave) return;
    if ((state.correo.lector || 0) < LECTOR) { state.correo.ultima = ultimaParaLector(state.correo, state.tx); state.correo.lector = LECTOR; avance = null; } // la app reconoce formatos nuevos: relee sin duplicar
    const { url, clave, ultima, desde: inicial } = state.correo;
    let releer = false;
    sincronizando = true; progreso = ''; renderCorreo();
    const igual = () => state.correo.url === url && state.correo.clave === clave && state.correo.desde === inicial;
    try {
      const desde = Math.floor((ultima ? ultima - 7 * DIA : Date.parse(inicial + 'T00:00:00-05:00')) / 1000);
      const lectura = [url, clave, desde].join('|');
      /* Si la lectura anterior se cortó, sigue donde quedó. */
      if (avance?.lectura !== lectura) avance = { lectura, inicio: Date.now(), items: [], sinMonto: [], avisos: [], deudas: [], pagina: null, leidos: 0, sinLeer: 0 };
      const av = avance;
      do {
        const r = await pedirConPausas({ clave, desde, pagina: av.pagina });
        if (!igual()) return; // se desconectó o cambió la fecha mientras tanto
        /* Un script recién actualizado lee avisos que el anterior omitía: se vuelve a leer desde el inicio, sin duplicar. */
        const version = r.version || 1;
        if (version > state.correo.script) {
          const antes = state.correo.script;
          state.correo.script = version;
          if (ultima) { state.correo.ultima = ultimaParaScript(antes, ultima); avance = null; save(); releer = true; return; }
        }
        const deudas = Array.isArray(r.deudas) ? r.deudas : [];
        const notis = leerNotificaciones(Array.isArray(r.notis) ? r.notis : []);
        const servicios = leerServicios(Array.isArray(r.servicios) ? r.servicios : []);
        av.avisos.push(...servicios.avisos);
        r.items = [...r.items, ...notis.items, ...servicios.items]; r.sinLeer = (r.sinLeer || 0) + notis.sinLeer; av.sinMonto.push(...notis.sinMonto);
        av.items.push(...r.items); av.deudas.push(...deudas); av.avisos.push(...(r.avisos || [])); av.sinLeer += r.sinLeer || 0; av.leidos += r.items.length + deudas.length + (r.sinLeer || 0); av.pagina = r.siguiente;
        renderCorreo();
      } while (av.pagina);
      avance = null;
      const r = agregar(av.items), deudas = window.deudasDelCorreo?.(av.deudas) || '';
      const faltaban = (state.correo.sinMonto || []).length;
      state.correo.sinMonto = porCompletar(state, av.sinMonto);
      window.suscripcionesAvisos?.(av.avisos);
      state.correo.ultima = av.inicio;
      state.correo.lectura = { leidos: av.leidos, nuevos: r.nuevos, propios: r.propios, otros: r.otros };
      state.correo.nota = [notaDolares(), av.sinLeer && `${av.sinLeer} avisos con un formato que no reconozco.`].filter(Boolean).join(' ');
      save(); render();
      const hay = [r.nuevos && `${r.nuevos} movimientos nuevos`, r.recibidos && `${r.recibidos} ${r.recibidos === 1 ? 'pago recibido' : 'pagos recibidos'}`, r.cobrados && `${r.cobrados} ${r.cobrados === 1 ? 'pago' : 'pagos'} de lo que te deben`, state.correo.sinMonto.length > faltaban && 'un yapeo al que le falta el monto', deudas].filter(Boolean).join(', ');
      if (manual || hay) toast(hay ? hay + ' desde tu correo' : 'Todo al día');
      window.sipTraer?.();
    } catch (err) {
      if (!igual()) return;
      state.correo.nota = notaDeError(err);
      save(); if (manual) toast('No se pudo sincronizar');
    } finally { sincronizando = false; progreso = ''; renderCorreo(); if (otraVez) { otraVez = false; state.correo.ultima = 0; releer = true; } if (releer) sincronizar(manual); }
  }

  /* Los consumos en dólares esperan guardados hasta que haya tipo de cambio, sin volver a leer el correo. */
  function agregar(items) {
    const c = state.correo;
    const todos = sinEcoYape(state, [...new Map([...c.pendientes, ...items].filter(itemValido).map(x => [x.id, x])).values()]);
    const r = aplicarAvisos(state, todos, uid, window.enSoles?.(10000, 'USD') / 10000 || 0);
    const antes = recibidos().length;
    window.cuentasAnotar?.(todos);
    r.recibidos = Math.max(0, recibidos().length - antes);
    const vistos = new Set([...c.ignorados, ...state.tx.map(t => t.correoId)]);
    c.pendientes = c.tc > 0 ? [] : todos.filter(x => x.moneda === 'USD' && !vistos.has(x.id) && !esPropio(x.comercio, c.nombre));
    return r;
  }
  const notaDolares = () => state.correo.pendientes.length ? `${state.correo.pendientes.length} en dólares sin agregar: indica el tipo de cambio.` : '';

  /* Yapeos cuyo monto no leyó el iPhone: se completan con un número. */
  function renderSinMonto() {
    const l = demo ? [] : state.correo.sinMonto || [];
    $('yaFalta').hidden = !l.length;
    if ($('yaLista').contains(document.activeElement) && document.activeElement.value) return;
    $('yaLista').innerHTML = l.map(x => `<li><form class="ya-form" data-id="${esc(x.id)}"><span>${esc(nombreComercio(x.comercio))}<br><span class="muted">${x.fecha.split('-').reverse().slice(0, 2).join('/')}, ${esc(x.hora.slice(0, 2))}:${esc(x.hora.slice(2))}</span></span>
      <input type="number" inputmode="decimal" step="0.01" min="0.01" required placeholder="S/" aria-label="Monto pagado a ${esc(nombreComercio(x.comercio))}"><button type="submit" class="primary">Guardar</button><button type="button" class="icon" data-ya="quitar" title="Descartar" aria-label="Descartar">✕</button></form></li>`).join('');
  }
  $('yaLista').addEventListener('submit', e => {
    e.preventDefault();
    const x = (state.correo.sinMonto || []).find(x => x.id === e.target.dataset.id), monto = Math.round(parseFloat(e.target.querySelector('input').value) * 100) / 100;
    if (!x || !(monto > 0)) return;
    document.activeElement?.blur();
    agregar([pagoYape(x, x.hora, monto)]);
    state.correo.ignorados.push(x.id); state.correo.sinMonto = porCompletar(state, []);
    save(); render(); renderCorreo(); toast('Yapeo guardado');
  });
  $('yaLista').addEventListener('click', e => {
    if (!e.target.closest('[data-ya=quitar]')) return;
    state.correo.ignorados.push(e.target.closest('form').dataset.id); state.correo.sinMonto = porCompletar(state, []);
    save(); renderCorreo();
  });

  window.renderCorreo = () => {
    renderSinMonto();
    const c = state.correo, conectado = !!c.url;
    $('coPasos').hidden = conectado; $('coEstado').hidden = !conectado;
    $('coActualizar').hidden = !conectado || !c.ultima || c.script >= SCRIPT_ACTUAL;
    $('coNota').textContent = sincronizando ? '' : c.nota || ''; // mientras lee, un error anterior confunde
    $('coUltima').textContent = sincronizando ? progreso || `Leyendo tus avisos...${avance?.leidos ? ` ${avance.leidos} leídos` : ''}` : c.ultima ? 'Última lectura: ' + new Date(c.ultima).toLocaleString('es-PE') : 'Aún sin leer';
    const s = resumenCorreo(state.tx), l = c.lectura, dia = f => f.split('-').reverse().join('/');
    $('coTotal').innerHTML = s.total
      ? `<strong>${s.total} movimientos</strong> traídos de tu correo, del ${dia(s.desde)} al ${dia(s.hasta)}. ${s.cuentas.map(([k, n]) => `${esc(c.cuentas[k] || k)}: ${n}`).join(' · ')}`
      : c.ultima ? 'Todavía no hay movimientos traídos de tu correo.' : '';
    $('coLectura').textContent = l ? `En la última lectura: ${l.leidos} avisos leídos, ${l.nuevos} movimientos nuevos${l.propios ? ` y ${l.propios} envíos entre tus cuentas que no se cuentan` : ''}${l.otros ? `; ${l.otros} pagos recibidos se ven en Movimientos pero no suman como ingreso` : ''}.` : '';
    $('coVer').hidden = !s.total;
    $('coSync').disabled = sincronizando;
    const cuentas = [...new Set(state.tx.map(t => t.cuenta).filter(Boolean))].sort();
    $('coCuentas').hidden = !cuentas.length;
    if (!$('coCuentas').contains(document.activeElement)) {
      $('coCuentas').innerHTML = cuentas.map(k => `<label>Nombre para ${esc(k)} <input type="text" maxlength="30" data-cuenta="${esc(k)}" value="${esc(c.cuentas[k] || '')}" placeholder="Ej. Personal, ADMII"></label>`).join('');
    }
    const poner = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v ?? ''; };
    poner('coNombre', c.nombre); poner('coDesde', c.desde); poner('coTc', c.tc || '');
  };

  async function copiar(archivo, preparar) {
    try {
      const res = await fetch(archivo, { cache: 'no-store' });
      if (!res.ok) throw new Error('descarga');
      await navigator.clipboard.writeText(preparar(await res.text()));
      toast('Copiado');
    } catch { toast('No se pudo copiar. Abre la app desde su dirección web.'); }
  }
  $('coCodigo').onclick = $('coCodigoNuevo').onclick = () => {
    if (!state.correo.clave) {
      state.correo.clave = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
      save();
    }
    copiar('correo/Codigo.gs', t => t.replace('__CLAVE__', state.correo.clave));
  };
  $('coManifiesto').onclick = () => copiar('correo/appsscript.json', t => t);

  $('coNombre').onchange = e => { state.correo.nombre = e.target.value.trim(); save(); };
  $('coDesde').onchange = e => { if (e.target.value) { state.correo.desde = e.target.value; state.correo.ultima = 0; save(); renderCorreo(); } };
  $('coTc').onchange = e => { state.correo.tc = parseFloat(e.target.value) || 0;
    if (state.correo.tc > 0 && state.correo.pendientes.length) { const r = agregar([]); state.correo.nota = ''; toast(`${r.nuevos} movimientos en dólares agregados`); }
    save(); render(); renderCorreo();
  };
  $('coCuentas').onchange = e => {
    const k = e.target.dataset.cuenta, v = e.target.value.trim(); if (!k) return;
    if (v) state.correo.cuentas[k] = v; else delete state.correo.cuentas[k];
    save(); render();
  };
  $('coForm').onsubmit = e => {
    e.preventDefault();
    const url = $('coUrl').value.trim();
    if (!CORREO_URL.test(url)) return toast('La dirección debe terminar en /exec');
    if (!state.correo.clave) return toast('Primero copia el código con el botón');
    if (state.correo.nombre.split(/\s+/).length < 3) return toast('Escribe tu nombre completo');
    state.correo.url = url; save(); $('coUrl').value = ''; sincronizar(true);
  };
  $('coVer').onclick = () => document.querySelector('[data-tab=movimientos]').click();
  $('coSync').onclick = () => sincronizar(true);
  $('coCambiar').onclick = () => { state.correo.url = ''; state.correo.nota = ''; save(); renderCorreo(); $('coUrl').focus(); }; // conserva la clave: el script instalado sigue sirviendo
  $('coQuitar').onclick = () => {
    if (!confirm('¿Desconectar tu correo? Los movimientos ya agregados se mantienen. Para cortar el acceso del todo, elimina también el script en script.google.com.')) return;
    Object.assign(state.correo, { url: '', clave: '', ultima: 0, nota: '', pendientes: [], lectura: null, dni: '' }); save(); renderCorreo();
  };

  const alVolver = () => { if (!document.hidden && ((state.correo.lector || 0) < LECTOR || Date.now() - (state.correo.ultima || 0) > 5 * 60000)) sincronizar(false); };
  document.addEventListener('visibilitychange', alVolver);
  window.correoAlVolver = alVolver;
  renderCorreo(); alVolver();
}
