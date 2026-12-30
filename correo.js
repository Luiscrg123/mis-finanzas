'use strict';
/* Gastos desde el correo: pide los avisos bancarios al script que Luis instala en su propia cuenta de Google.
 * La dirección y la clave del script se guardan solo en este navegador, dentro de state.correo. */

const CORREO_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const DIA = 86400000;

const REGLAS = [
  [/FACEB(OO)?K|GOOGLE ?\*? ?ADS|TIKTOK ADS/, 'Publicidad'],
  [/SPOTIFY|NETFLIX|ANTHROPIC|OPENAI|YOUTUBE|DISNEY|ICLOUD|MICROSOFT/, 'Suscripciones'],
  [/BOTICA|FARMA|CLINICA|HOSPITAL/, 'Salud'],
  [/GRIFO|ESTACION|APPARKA|UBER|CABIFY|INDRIVE|PRIMAX|REPSOL|PETROPERU/, 'Transporte'],
  [/CINE|STEAM|PLAYSTATION/, 'Entretenimiento'],
  [/FINANCIERA|CREDITO|PRESTAMO/, 'Deudas'],
  [/MARKET|MAXIAHORRO|TOTTUS|PLAZA ?VEA|METRO|TAMBO|KFC|CAFE|RESTAUR|POLLER|PIZZA|BEMBOS|PANADER|CHIFA/, 'Alimentación'],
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

function categoriaDe(comercio, reglas, cats) {
  const nombre = nombreComercio(comercio);
  const auto = REGLAS.find(([re]) => re.test(sinTildes(comercio)));
  const c = (Object.hasOwn(reglas, nombre) && reglas[nombre]) || (auto && !/^PLIN-/i.test(comercio) ? auto[1] : 'Otros');
  if (c === 'Publicidad' && !cats.includes(c)) cats.push(c);
  return cats.includes(c) ? c : cats.includes('Otros') ? 'Otros' : cats[cats.length - 1];
}

const itemValido = x => x && /^[\w-]{1,64}$/.test(x.id) && /^\d{4}-\d{2}-\d{2}$/.test(x.fecha) && x.monto > 0 && Number.isFinite(x.monto)
  && typeof x.comercio === 'string' && ['gasto', 'devolucion'].includes(x.tipo) && ['PEN', 'USD'].includes(x.moneda)
  && ['Débito', 'Crédito', 'Yape/Plin'].includes(x.medio) && /^(BCP|BBVA)( \d{4})?$/.test(x.cuenta);

/* Qué revisar según la falla al pedirle los avisos al script. */
function notaDeError(err) {
  const nueva = ' Si cambias algo en Apps Script, publica una versión nueva: Implementar → Administrar implementaciones → lápiz → Nueva versión.';
  switch (err.message) {
    case 'sinred': return 'No hay conexión a internet.';
    case 'acceso': return 'No llegué al script. Revisa que la dirección sea la de la aplicación web y que el acceso sea "Cualquier usuario", no "Cualquier usuario con una cuenta de Google".' + nueva;
    case 'clave': return 'El script rechazó la clave. Copia el código de nuevo, pégalo en Código.gs y guarda.' + nueva;
    case 'gmail': case 'interno': return 'El script respondió, pero no pudo leer Gmail. En Apps Script, revisa que en Servicios aparezca Gmail; si no está, pega el manifiesto en appsscript.json.' + nueva +
      (err.detalle ? ' Detalle: ' + err.detalle : '');
    default: return 'No pude sincronizar: ' + err.message;
  }
}

/* Agrega los avisos a s sin duplicar. Devuelve un resumen. */
function aplicarAvisos(s, items, nuevoId) {
  const c = s.correo;
  const r = { nuevos: 0, enlazados: 0, propios: 0, anulados: 0, enDolares: 0 };
  const vistos = new Set([...c.ignorados, ...s.tx.map(t => t.correoId).filter(Boolean)]);
  const dias = (a, b) => (Date.parse(a) - Date.parse(b)) / DIA;
  const orden = x => x.fecha + (x.tipo === 'gasto' ? 0 : 1);
  for (const x of items.filter(itemValido).sort((a, b) => orden(a).localeCompare(orden(b)))) {
    if (vistos.has(x.id)) continue;
    if (esPropio(x.comercio, c.nombre)) { r.propios++; continue; }
    if (x.moneda === 'USD' && !(c.tc > 0)) { r.enDolares++; continue; }
    vistos.add(x.id);
    const monto = Math.round(x.monto * (x.moneda === 'USD' ? c.tc : 1) * 100) / 100;
    const nombre = nombreComercio(x.comercio);
    if (x.tipo === 'devolucion') {
      const g = s.tx.find(t => t.correoId && t.tipo === 'gasto' && t.comercio === nombre && t.monto === monto
        && dias(x.fecha, t.fecha) >= 0 && dias(x.fecha, t.fecha) <= 60);
      if (g) {
        s.tx = s.tx.filter(t => t !== g); c.ignorados.push(g.correoId, x.id); r.anulados++;
        continue;
      }
      const cat = s.cats.ingreso.includes('Otros ingresos') ? 'Otros ingresos' : s.cats.ingreso[0];
      s.tx.push({ id: nuevoId(), tipo: 'ingreso', fecha: x.fecha, monto, categoria: cat, desc: 'Devolución ' + nombre, medio: x.medio, cuenta: x.cuenta, correoId: x.id });
      r.nuevos++; continue;
    }
    /* Si ya estaba anotado a mano (o como gasto fijo pagado), se enlaza en vez de duplicarlo. */
    const previo = s.tx.find(t => !t.correoId && t.tipo === 'gasto' && t.monto === monto
      && (t.fijoId ? t.fecha.slice(0, 7) === x.fecha.slice(0, 7) : Math.abs(dias(t.fecha, x.fecha)) <= 1));
    if (previo) { previo.correoId = x.id; previo.cuenta = x.cuenta; r.enlazados++; continue; }
    s.tx.push({
      id: nuevoId(), tipo: 'gasto', fecha: x.fecha, monto, categoria: categoriaDe(x.comercio, c.reglas, s.cats.gasto),
      desc: nombre + (x.moneda === 'USD' ? ` (US$ ${x.monto.toFixed(2)})` : ''), medio: x.medio, cuenta: x.cuenta, correoId: x.id, comercio: nombre, auto: true,
    });
    r.nuevos++;
  }
  return r;
}

if (typeof module !== 'undefined') module.exports = { nombreComercio, esPropio, categoriaDe, aplicarAvisos, notaDeError };

/* ---- Conexión con app.js ---- */
if (typeof document !== 'undefined') {
  let sincronizando = false;
  const demo = typeof DEMO !== 'undefined' && DEMO;

  /* Nombre que Luis le puso a la cuenta, o el banco con sus 4 dígitos. */
  window.correoCuenta = t => t.cuenta ? state.correo.cuentas[t.cuenta] || t.cuenta : '';

  /* Un gasto borrado no debe volver en la próxima sincronización. */
  window.correoAlBorrar = t => { if (t?.correoId) state.correo.ignorados.push(t.correoId); };

  /* Al corregir una categoría, se recuerda para ese comercio. */
  window.correoAlEditar = (t, antes) => {
    if (!t.comercio || t.tipo !== 'gasto' || t.categoria === antes) return;
    state.correo.reglas[t.comercio] = t.categoria;
    t.auto = false;
    state.tx.forEach(o => { if (o.auto && o.comercio === t.comercio) o.categoria = t.categoria; });
  };

  async function pedir(cuerpo) {
    /* text/plain evita la verificación previa de CORS, que Apps Script no admite. */
    let r;
    try {
      const res = await fetch(state.correo.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(cuerpo), credentials: 'omit' });
      r = await res.json();
    } catch { throw new Error(navigator.onLine === false ? 'sinred' : 'acceso'); } // sin acceso, Google responde con una página de inicio de sesión
    if (!r.ok) throw Object.assign(new Error(r.error || 'interno'), { detalle: r.detalle });
    return r;
  }

  async function sincronizar(manual) {
    const c = state.correo;
    if (demo || sincronizando || !c.url || !c.clave) return;
    sincronizando = true; renderCorreo();
    try {
      const inicio = Date.now();
      const desde = Math.floor((c.ultima ? c.ultima - 7 * DIA : Date.parse(c.desde + 'T00:00:00-05:00')) / 1000);
      const items = []; let pagina = null, sinLeer = 0;
      do {
        const r = await pedir({ clave: c.clave, desde, pagina });
        items.push(...r.items); sinLeer += r.sinLeer || 0; pagina = r.siguiente;
      } while (pagina);
      if (state.correo.url !== c.url || state.correo.clave !== c.clave) return; // se desconectó mientras tanto
      const r = aplicarAvisos(state, items, uid);
      if (!r.enDolares) state.correo.ultima = inicio;
      state.correo.nota = [
        r.enDolares && `${r.enDolares} en dólares sin agregar: indica el tipo de cambio.`,
        sinLeer && `${sinLeer} avisos con un formato que no reconozco.`,
      ].filter(Boolean).join(' ');
      save(); render();
      if (manual || r.nuevos) toast(r.nuevos ? `${r.nuevos} movimientos nuevos desde tu correo` : 'Todo al día');
    } catch (err) {
      state.correo.nota = notaDeError(err);
      save(); if (manual) toast('No se pudo sincronizar');
    } finally { sincronizando = false; renderCorreo(); }
  }

  window.renderCorreo = () => {
    const c = state.correo, conectado = !!c.url;
    $('coPasos').hidden = conectado; $('coEstado').hidden = !conectado;
    $('coNota').textContent = c.nota || '';
    $('coUltima').textContent = sincronizando ? 'Leyendo tus avisos...' : c.ultima ? 'Última lectura: ' + new Date(c.ultima).toLocaleString('es-PE') : 'Aún sin leer';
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
  $('coCodigo').onclick = () => {
    if (!state.correo.clave) {
      state.correo.clave = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
      save();
    }
    copiar('correo/Codigo.gs', t => t.replace('__CLAVE__', state.correo.clave));
  };
  $('coManifiesto').onclick = () => copiar('correo/appsscript.json', t => t);

  $('coNombre').onchange = e => { state.correo.nombre = e.target.value.trim(); save(); };
  $('coDesde').onchange = e => { if (e.target.value) { state.correo.desde = e.target.value; state.correo.ultima = 0; save(); renderCorreo(); } };
  $('coTc').onchange = e => { state.correo.tc = parseFloat(e.target.value) || 0; save(); };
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
  $('coSync').onclick = () => sincronizar(true);
  $('coCambiar').onclick = () => { state.correo.url = ''; state.correo.nota = ''; save(); renderCorreo(); $('coUrl').focus(); }; // conserva la clave: el script instalado sigue sirviendo
  $('coQuitar').onclick = () => {
    if (!confirm('¿Desconectar tu correo? Los movimientos ya agregados se mantienen. Para cortar el acceso del todo, elimina también el script en script.google.com.')) return;
    Object.assign(state.correo, { url: '', clave: '', ultima: 0, nota: '' }); save(); renderCorreo();
  };

  const alVolver = () => { if (!document.hidden && Date.now() - (state.correo.ultima || 0) > 5 * 60000) sincronizar(false); };
  document.addEventListener('visibilitychange', alVolver);
  renderCorreo(); alVolver();
}
