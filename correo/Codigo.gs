/* Mis Finanzas: lector de avisos bancarios. Se instala en TU cuenta de Google (script.google.com).
 * Solo lee avisos del BCP y del BBVA, y solo devuelve fecha, monto, comercio, medio y cuenta (banco y 4 últimos dígitos) a quien envíe la clave.
 * No publiques este código con la clave puesta. */
const CLAVE = '__CLAVE__';
const VERSION = 2; // súbelo cuando el script lea avisos nuevos: la app pide actualizarlo y vuelve a leer desde el inicio
const POR_PAGINA = 50;
const REMITENTES = ['notificaciones@notificacionesbcp.com.pe', 'procesos@bbva.com.pe'];
const CONSULTA = '((from:notificaciones@notificacionesbcp.com.pe subject:(consumo OR devolución OR recepción)) OR ' +
  '(from:procesos@bbva.com.pe subject:(plin OR "pago a comercios" OR consumo OR compra)))';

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
  const items = [];
  let sinLeer = 0;
  (lista.messages || []).forEach(function (m) {
    const msg = Gmail.Users.Messages.get('me', m.id, { format: 'full' });
    const cab = {};
    (msg.payload.headers || []).forEach(function (h) { cab[h.name.toLowerCase()] = h.value; });
    const de = (/<([^>]+)>/.exec(cab.from || '') || [null, cab.from || ''])[1].trim().toLowerCase();
    if (REMITENTES.indexOf(de) < 0) return;
    const op = interpretar(aTexto(cuerpo(msg.payload)), Number(msg.internalDate));
    if (op) { op.id = m.id; items.push(op); } else sinLeer++;
  });
  return { ok: true, version: VERSION, items: items, sinLeer: sinLeer, siguiente: lista.nextPageToken || null };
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
