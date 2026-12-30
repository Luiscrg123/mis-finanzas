/* Mis Finanzas: lector de avisos bancarios. Se instala en TU cuenta de Google (script.google.com).
 * Solo lee avisos del BCP, del BBVA y de Sip. A quien envíe la clave le devuelve fecha, monto, comercio, medio y cuenta (banco y 4 últimos dígitos),
 * y de tus deudas, el monto y las fechas del recibo de Sip y la fecha del aviso de crédito del BCP. No abre archivos adjuntos.
 * También lee los avisos del BBVA que tu iPhone te reenvía a ti mismo con los asuntos de DEL_IPHONE.
 * De los correos de suscripciones de FUENTES devuelve servicio, fecha y monto.
 * No publiques este código con la clave puesta. */
const CLAVE = '__CLAVE__';
const VERSION = 7; // súbelo cuando el script lea avisos nuevos: la app pide actualizarlo y vuelve a leer desde el inicio
const POR_PAGINA = 50;
const REMITENTES = ['notificaciones@notificacionesbcp.com.pe', 'procesos@bbva.com.pe'];
const DE_SIP = 'no-reply@servicioalcliente.sip.pe';
const DE_CREDITO_BCP = 'estadodecuenta@notificacionesbcp.com.pe';
/* Asuntos que usa el atajo del iPhone. Solo valen en correos enviados desde esta misma cuenta. */
const DEL_IPHONE = /^(plin recibido|compra bbva)$/i;
const CONSULTA = '((from:notificaciones@notificacionesbcp.com.pe subject:(consumo OR devolución OR recepción)) OR ' +
  '(from:procesos@bbva.com.pe subject:(plin OR "pago a comercios" OR consumo OR compra)) OR ' +
  '(from:' + DE_SIP + ' subject:"estado de cuenta") OR (from:' + DE_CREDITO_BCP + ' subject:credito) OR ' +
  '(from:stripe.com subject:trial) OR (from:godaddy.com subject:pedido) OR (from:capcut.com subject:"will expire") OR ' +
  '(in:sent from:me subject:("plin recibido" OR "compra bbva")))';
/* Correos que avisan un cobro o un vencimiento de suscripción. */
const FUENTES = /@(?:[\w-]+\.)*(?:stripe|godaddy|capcut)\.com$/;

function doGet() { return ContentService.createTextOutput('Mis Finanzas: conector activo.'); }

function doPost(e) {
  let r;
  try {
    const p = JSON.parse(e.postData.contents);
    if (CLAVE.length < 32 || p.clave !== CLAVE) r = { ok: false, error: 'clave' };
    else {
      try { r = leer(p); }
      catch (err) { r = { ok: false, error: 'gmail', detalle: String((err && err.message) || err).slice(0, 200) }; } // solo lo ve quien tiene la clave
    }
  } catch (err) { r = { ok: false, error: 'interno' }; }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

function leer(p) {
  const desde = Math.max(0, Math.floor(Number(p.desde) || 0));
  const opciones = { q: CONSULTA + ' after:' + desde, maxResults: POR_PAGINA };
  if (p.pagina) opciones.pageToken = String(p.pagina);
  const lista = Gmail.Users.Messages.list('me', opciones);
  const items = [], deudas = [], avisos = [];
  let sinLeer = 0;
  (lista.messages || []).forEach(function (m) {
    const msg = Gmail.Users.Messages.get('me', m.id, { format: 'full' });
    const cab = {};
    (msg.payload.headers || []).forEach(function (h) { cab[h.name.toLowerCase()] = h.value; });
    const de = (/<([^>]+)>/.exec(cab.from || '') || [null, cab.from || ''])[1].trim().toLowerCase();
    if (DEL_IPHONE.test((cab.subject || '').trim())) {
      /* La etiqueta SENT solo la tiene lo que salió de esta cuenta: nadie más puede inventar un ingreso. */
      if ((msg.labelIds || []).indexOf('SENT') < 0) return;
      const texto = aTexto(cuerpo(msg.payload)), av = interpretarNotificacion(texto, Number(msg.internalDate));
      if (av) { av.id = m.id; items.push(av); } else if (/plin|compra/i.test(texto)) sinLeer++; // vacío: el atajo se ejecutó a mano
      return;
    }
    if (FUENTES.test(de)) {
      interpretarSuscripcion(aTexto(cuerpo(msg.payload)), Number(msg.internalDate)).forEach(function (a, i) { a.id = m.id + '-' + i; avisos.push(a); });
      return;
    }
    if (de === DE_SIP || de === DE_CREDITO_BCP) {
      const deuda = interpretarDeuda(aTexto(cuerpo(msg.payload)), de, Number(msg.internalDate));
      if (deuda) { deuda.id = m.id; deudas.push(deuda); } else sinLeer++;
      return;
    }
    if (REMITENTES.indexOf(de) < 0) return;
    const op = interpretar(aTexto(cuerpo(msg.payload)), Number(msg.internalDate));
    if (op) { op.id = m.id; items.push(op); } else sinLeer++;
  });
  return { ok: true, version: VERSION, items: items, deudas: deudas, avisos: avisos, sinLeer: sinLeer, siguiente: lista.nextPageToken || null };
}

function cuerpo(parte) {
  const partes = [];
  (function recorrer(x) { partes.push(x); (x.parts || []).forEach(recorrer); })(parte);
  const con = function (tipo) { return partes.filter(function (x) { return x.mimeType === tipo && x.body && x.body.data; })[0]; };
  const x = con('text/html') || con('text/plain');
  if (!x) return '';
  const datos = typeof x.body.data === 'string' ? Utilities.base64DecodeWebSafe(x.body.data) : x.body.data;
  const tipo = (x.headers || []).filter(function (h) { return h.name.toLowerCase() === 'content-type'; })[0];
  const juego = /charset="?([\w-]+)/i.exec(tipo ? tipo.value : '');
  return Utilities.newBlob(datos).getDataAsString(juego ? juego[1] : 'UTF-8');
}

/* ---- Funciones puras (se prueban en tests/) ---- */
function aTexto(html) {
  const ent = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', bull: '•', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
    ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ' };
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(n); })
    .replace(/&(\w+);/g, function (t, n) { return ent[n] || t; })
    .replace(/[\s\u200b]+/g, ' ').trim();
}

function fechaDe(texto, ms) {
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const m = /(?:Fecha y hora|Fecha de la operación):? (\d{1,2}) de ([a-z]+)(?: de|,) (\d{4})/i.exec(texto);
  if (m) {
    const i = meses.indexOf(m[2].toLowerCase().slice(0, 3).replace('sep', 'set'));
    if (i >= 0) return m[3] + '-' + ('0' + (i + 1)).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  }
  return new Date(ms - 5 * 3600 * 1000).toISOString().slice(0, 10); // hora de Lima (UTC-5)
}

/* Banco y últimos 4 dígitos de la tarjeta. Los Plin del BBVA no traen la cuenta de origen. */
function cuentaDe(texto) {
  const banco = /BCP/.test(texto) ? 'BCP' : 'BBVA';
  const m = /Número de Tarjeta(?: de (?:Débito|Crédito))? [*•\s]*(\d{4})\b/i.exec(texto);
  return m ? banco + ' ' + m[1] : banco;
}

/* El recibo de Sip trae sus montos en el correo. El aviso de crédito del BCP solo dice que existe: el detalle va en un PDF con clave. */
function interpretarDeuda(texto, de, ms) {
  if (de === DE_CREDITO_BCP) return /informaci[oó]n de tu cr[eé]dito/i.test(texto) ? { tipo: 'credito', emisor: 'BCP', fecha: fechaDe('', ms) } : null;
  if (!/Tarjeta de Crédito/i.test(texto)) return null;
  const F = '(\\d{2})/(\\d{2})/(\\d{4})';
  const ciclo = new RegExp(F + ' al ' + F).exec(texto);
  const vence = new RegExp('Último día de pago:? ' + F, 'i').exec(texto);
  const pago = /Pago del mes:? S\/ ?(\d[\d,]*(?:\.\d{1,2})?)/i.exec(texto);
  if (!ciclo || !vence || !pago) return null;
  return { tipo: 'recibo', emisor: 'Sip', monto: Number(pago[1].replace(/,/g, '')), hasta: ciclo[6] + '-' + ciclo[5] + '-' + ciclo[4], vence: vence[3] + '-' + vence[2] + '-' + vence[1] };
}

function interpretar(texto, ms) {
  const IMPORTE = '(S\\/|US\\$|USD|\\$) ?(\\d[\\d,]*(?:\\.\\d{1,2})?)';
  const op = function (m, tipo, medio, comercio) {
    return { tipo: tipo, medio: medio, comercio: comercio.trim().replace(/\.$/, '').slice(0, 80),
      cuenta: cuentaDe(texto),
      moneda: m[1] === 'S/' ? 'PEN' : 'USD', monto: Number(m[2].replace(/,/g, '')), fecha: fechaDe(texto, ms) };
  };
  let m = new RegExp('Realizaste un consumo de ' + IMPORTE + ' con tu (Tarjeta de (?:Débito|Crédito)).*? en (.+?) ?\\.? Por tu seguridad', 'i').exec(texto);
  if (m) {
    const empresa = /Empresa (.+?) Número de operación/i.exec(texto);
    const nombre = empresa ? empresa[1] : m[4];
    const billetera = /^(PLIN-|YAPE\b)/i.test(nombre);
    return op(m, 'gasto', billetera ? 'Yape/Plin' : /créd/i.test(m[3]) ? 'Crédito' : 'Débito', nombre);
  }
  m = new RegExp('Recibiste un yapeo de ' + IMPORTE + ' de (.+?) ?\\.? Por tu seguridad', 'i').exec(texto);
  if (m) return op(m, 'ingreso', 'Yape/Plin', m[3]);
  m = new RegExp('Se ha devuelto el monto de ' + IMPORTE, 'i').exec(texto);
  if (m) {
    const c = /Nombre del Comercio (.+?) Número de operación/i.exec(texto);
    return op(m, 'devolucion', 'Débito', c ? c[1] : 'Comercio');
  }
  m = new RegExp('Plineaste ' + IMPORTE + ' a (.+?) Detalles de tu plineo', 'i').exec(texto);
  if (m) return op(m, 'gasto', 'Yape/Plin', 'PLIN-' + m[3]);
  m = new RegExp('Importe pagado ' + IMPORTE, 'i').exec(texto);
  if (m) {
    const c = /Comercio (.+?) Forma de pago (.{0,40})/i.exec(texto);
    return op(m, 'gasto', c && /créd/i.test(c[2]) ? 'Crédito' : 'Débito', c ? c[1] : 'Pago con QR');
  }
  return null;
}

/* Notificaciones de la app del BBVA: "¡Recibiste un Plin!" y "COMPRA ACEPTADA". */
function interpretarNotificacion(texto, ms) {
  const num = function (s) { return Number(s.replace(/,/g, '')); };
  let m = /(?:^|Plin\s*!?[^\p{L}\d]*)([\p{L}][\p{L} .'’-]*?) te plineó (S\/|US\$|\$) ?(\d[\d,]*(?:\.\d{1,2})?)/iu.exec(texto);
  if (m) return { tipo: 'ingreso', medio: 'Yape/Plin', comercio: m[1].trim().slice(0, 80), cuenta: 'BBVA', moneda: m[2] === 'S/' ? 'PEN' : 'USD', monto: num(m[3]), fecha: fechaDe('', ms) };
  m = /compra fue realizada con éxito en (.+?) por (\d[\d,]*(?:\.\d{1,2})?) (PEN|USD) con tarjeta de (débito|crédito) ?\*?(\d{4})/i.exec(texto);
  if (m) return { tipo: 'gasto', medio: /créd/i.test(m[4]) ? 'Crédito' : 'Débito', comercio: m[1].trim().slice(0, 80), cuenta: 'BBVA ' + m[5], moneda: m[3].toUpperCase(), monto: num(m[2]), fecha: fechaDe('', ms) };
  return null;
}

/* Prueba por terminar (Stripe), renovación automática (GoDaddy) o suscripción por vencer (CapCut). */
function interpretarSuscripcion(texto, ms) {
  const monedas = { 'S/': 'PEN', 'US$': 'USD', '$': 'USD', '€': 'EUR', '£': 'GBP' };
  const num = function (s) { return Number(s.replace(/,/g, '')); };
  const iso = function (a, m, d) { return a + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2); };
  let m = /free trial for (.+?) with .+? will end soon\.? You have an upcoming payment on ([A-Z][a-z]+) (\d{1,2}), (\d{4})/.exec(texto);
  if (m) {
    const mes = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[2].slice(0, 3)) + 1;
    const p = /will be charged (S\/|US\$|\$|€|£) ?(\d[\d,]*(?:\.\d{1,2})?) every (month|year)\b/.exec(texto);
    return mes ? [{ tipo: 'prueba', servicio: m[1].slice(0, 60), fecha: iso(m[4], mes, m[3]), monto: p ? num(p[2]) : null, moneda: p ? monedas[p[1]] : null,
      cada: p ? (p[3] === 'year' ? 'anio' : 'mes') : null, recibido: ms }] : [];
  }
  const out = [], re = /([a-z0-9-]+(?:\.[a-z]{2,})+) (\d+) años? Se renueva automáticamente el (\d{2})\/(\d{2})\/(\d{4}) por (S\/|US\$|\$) ?(\d[\d,]*(?:\.\d{1,2})?)/gi;
  while ((m = re.exec(texto))) out.push({ tipo: 'renueva', servicio: m[1].toLowerCase().slice(0, 60), fecha: iso(m[5], m[4], m[3]), monto: num(m[7]), moneda: monedas[m[6]], cada: m[2] === '1' ? 'anio' : null, recibido: ms });
  if (out.length) return out;
  m = /Your (.{2,40}?) subscription will expire (?:tomorrow|in (\d+) days?)/i.exec(texto);
  if (m) return [{ tipo: 'vence', servicio: m[1], fecha: new Date(ms + (Number(m[2] || 1) * 24 - 5) * 3600 * 1000).toISOString().slice(0, 10), monto: null, moneda: null, cada: null, recibido: ms }];
  return [];
}
