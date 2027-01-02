'use strict';
/* Estado de cuenta de la tarjeta Sip: lee el PDF en este navegador y agrega sus compras.
 * El PDF se elige a mano o lo trae el script del correo, siempre cifrado. La clave solo se guarda en el Drive privado, si el ingreso de Google está activo. */

const MONTO_SIP = /^(?:S\/\.?\s*)?(-?[\d,]+\.\d{1,2})$/;
const CARGO_BANCO = /^(SEGURO|INTERES|COMISION|MEMBRESIA|PENALIDAD|ITF|PORTES|ENVIO)\b/;
const montoSip = c => { const m = MONTO_SIP.exec(c); return m ? Number(m[1].replace(/,/g, '')) : null; };
const isoSip = f => f.split('/').reverse().join('-');
const planoSip = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const centavos = n => Math.round(n * 100);

/* Une los textos sueltos del PDF en filas de celdas, de arriba abajo y de izquierda a derecha. */
function filasDePdf(textos) {
  const filas = [];
  for (const t of textos) {
    if (!t.str.trim()) continue;
    const y = t.transform[5];
    let f = filas.find(f => Math.abs(f.y - y) < 3);
    if (!f) filas.push(f = { y, celdas: [] });
    f.celdas.push([t.transform[4], t.str.trim()]);
  }
  return filas.sort((a, b) => b.y - a.y).map(f => f.celdas.sort((a, b) => a[0] - b[0]).map(c => c[1]));
}

/* Devuelve { desde, hasta, vence, pago, linea, cuenta, movimientos }. Falla si algo falta o si la suma no cuadra con el recibo. */
function interpretarSip(filas) {
  const planas = filas.map(f => planoSip(f.join(' '))), todo = planas.join('\n');
  const tras = (re, i0 = 0) => { const i = planas.findIndex((p, n) => n >= i0 && re.test(p)); return i < 0 ? null : { i, montos: filas[i].map(montoSip).filter(n => n !== null) }; };
  const ciclo = /DEL (\d{2}\/\d{2}\/\d{4}) AL (\d{2}\/\d{2}\/\d{4})/.exec(todo);
  const vence = /FECHA LIMITE DE PAGO (\d{2}\/\d{2}\/\d{4})/.exec(todo);
  const pago = tras(/\(A\) PAGO DEL MES/)?.montos[0], previo = tras(/^SALDO MES ANTERIOR/);
  if (!/TARJETA DE CREDITO SIP/.test(todo) || !ciclo || !vence || pago === undefined || !previo?.montos.length) throw new Error('formato');
  const fin = tras(/\(A\) PAGO DEL MES/, previo.i)?.i ?? filas.length;
  const movimientos = [];
  for (const f of filas.slice(previo.i + 1, fin)) {
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(f[0])) continue;
    const m = f.findIndex((c, i) => i > 0 && montoSip(c) !== null);
    if (m < 2) throw new Error('formato');
    const textos = f.slice(1, m);
    if (textos.length > 1 && /^[TA]$/.test(textos.at(-1))) textos.pop(); // titular o adicional
    movimientos.push({ fecha: isoSip(f[0]), texto: textos.join(' ').replace(/\s+/g, ' ').replace(/\s*QPS$/, '').trim(), monto: montoSip(f[m]) });
  }
  const suma = movimientos.reduce((a, m) => a + centavos(m.monto), centavos(previo.montos[0]));
  if (suma !== centavos(pago)) throw new Error('suma');
  const tarjeta = /\*{4,}(\d{4})/.exec(todo);
  return { desde: isoSip(ciclo[1]), hasta: isoSip(ciclo[2]), vence: isoSip(vence[1]), pago, linea: tras(/^TARJETA DE CREDITO SIP /)?.montos[0] || 0, cuenta: 'Sip' + (tarjeta ? ' ' + tarjeta[1] : ''), movimientos };
}

/* Agrega las compras sin duplicar y deja la tarjeta al día en Deudas, donde el pago del recibo ya no suma como gasto. */
function aplicarSip(s, e, nuevoId) {
  const r = { nuevos: 0, repetidos: 0, enlazados: 0, pagos: 0 }, veces = {};
  const vistos = new Set([...s.correo.ignorados, ...s.tx.map(t => t.correoId).filter(Boolean)]);
  const cerca = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= 86400000;
  for (const m of e.movimientos) {
    const plano = planoSip(m.texto);
    if (m.monto === 0 || (m.monto < 0 && /^PAGO/.test(plano))) continue;
    const base = `sip-${m.fecha}-${centavos(m.monto)}-${plano.replace(/[^A-Z0-9]+/g, '')}`;
    const id = `${base}-${veces[base] = (veces[base] || 0) + 1}`; // dos compras iguales el mismo día son dos gastos
    if (vistos.has(id)) { r.repetidos++; continue; }
    const banco = CARGO_BANCO.test(plano), nombre = nombreComercio(m.texto.replace(/^MP\*/i, ''));
    const comun = { id: nuevoId(), fecha: m.fecha, monto: Math.abs(m.monto), medio: 'Crédito', cuenta: e.cuenta, correoId: id };
    if (m.monto < 0) {
      s.tx.push({ ...comun, tipo: 'ingreso', categoria: s.cats.ingreso.includes('Otros ingresos') ? 'Otros ingresos' : s.cats.ingreso[0], desc: 'Devolución ' + nombre });
      r.nuevos++; continue;
    }
    const previo = s.tx.find(t => !t.correoId && !t.deudaId && !t.fijoId && t.tipo === 'gasto' && t.medio === 'Crédito' && t.monto === m.monto && cerca(t.fecha, m.fecha));
    if (previo) { Object.assign(previo, { correoId: id, cuenta: e.cuenta }); r.enlazados++; continue; }
    const recibo = pagoDeServicio(s, { comercio: m.texto, fecha: m.fecha, monto: m.monto });
    if (recibo) { confirmarServicio(s, recibo, { id, cuenta: e.cuenta, medio: 'Crédito', monto: m.monto }); r.enlazados++; continue; }
    s.tx.push({ ...comun, tipo: 'gasto', desc: nombre, comercio: nombre, auto: true,
      categoria: banco && s.cats.gasto.includes('Otros') ? 'Otros' : categoriaDe(m.texto, s.correo.reglas, s.cats.gasto) });
    r.nuevos++;
  }

  let d = s.deudas.find(d => d.tipo === 'tarjeta' && nombreCoincide(d, 'Sip'));
  if (!d) s.deudas.push(d = { id: nuevoId(), tipo: 'tarjeta', nombre: 'Tarjeta Sip', linea: e.linea, cierre: +e.hasta.slice(8), dia: +e.vence.slice(8), recibos: [{ vence: e.vence, monto: e.pago }] });
  else {
    if (e.linea) d.linea = e.linea;
    const ultimo = d.recibos.at(-1), mismo = d.recibos.find(x => x.vence.slice(0, 7) === e.vence.slice(0, 7));
    if (mismo) Object.assign(mismo, { vence: e.vence, monto: e.pago });
    else if (e.vence > ultimo.vence) d.recibos.push({ vence: e.vence, monto: e.pago });
  }
  d.comprasAnotadas = true;
  /* El pago de este recibo, hecho entre su cierre y el siguiente, ya está contado en las compras. */
  const hasta = masMeses(e.hasta, 1);
  for (const t of s.tx) {
    if (t.tipo !== 'gasto' || t.fecha <= e.hasta || t.fecha > hasta) continue;
    if (t.deudaId === d.id || (!t.deudaId && !t.deudaNo && t.comercio === 'Pago Tarjeta Sip')) { t.tipo = 'pago'; t.deudaId = d.id; r.pagos++; }
  }
  return r;
}

if (typeof module !== 'undefined') module.exports = { filasDePdf, interpretarSip, aplicarSip };

/* ---- Conexión con app.js ---- */
if (typeof document !== 'undefined') {
  const ERRORES = {
    PasswordException: 'La clave no abre este PDF. Es tu número de DNI, sin espacios.',
    InvalidPDFException: 'Este archivo no es un PDF válido.',
    formato: 'No reconozco este PDF como un estado de cuenta de tu tarjeta de crédito Sip.',
    lector: 'No pude cargar el lector de PDF. Revisa tu conexión.',
    pdf: 'Ese correo ya no está en tu Gmail o no trae el PDF. Puedes elegir el archivo abajo.',
    acceso: 'No llegué al script de tu correo. Revisa la conexión en Respaldo.', sinred: 'No hay conexión a internet.',
    script: 'Falta actualizar el script de tu correo. Los pasos están en Respaldo.',
    suma: 'Los movimientos del PDF no suman lo que dice el recibo, así que no agregué nada.',
  };
  async function paginas(datos, password) {
    const pdfjs = await import('./lib/pdfjs/pdf.min.mjs').catch(() => { throw new Error('lector'); });
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('lib/pdfjs/pdf.worker.min.mjs', location.href).href;
    const tarea = pdfjs.getDocument({ data: datos, password, isEvalSupported: false, verbosity: 0 });
    try {
      const pdf = await tarea.promise, lista = [];
      for (let p = 1; p <= pdf.numPages; p++) lista.push((await (await pdf.getPage(p)).getTextContent()).items);
      return lista;
    } finally { tarea.destroy(); }
  }
  const leerPdf = async (datos, password) => (await paginas(datos, password)).flatMap(filasDePdf);
  const dia = f => f.split('-').reverse().join('/');
  /* Estados que llegaron al correo y cuyas compras aún no se cargan, del más antiguo al más nuevo. */
  const porCargar = () => state.correo.url && state.correo.script >= 6
    ? state.deudas.filter(d => d.tipo === 'tarjeta' && nombreCoincide(d, 'Sip')).flatMap(d => d.recibos)
      .filter(x => x.correoId && !(state.correo.pdfs || []).includes(x.correoId)).sort((a, b) => a.vence.localeCompare(b.vence)) : [];

  /* La clave solo se recuerda con el ingreso de Google activo: viaja con los datos al Drive privado. */
  const guardada = () => window.nube ? state.correo.dni || '' : '';
  let ocupado = false;
  /* Lo usa también bcp.js: la clave de ambos bancos es el DNI. */
  window.pdfPaginas = paginas;
  window.clavePdf = { leer: guardada, guardar: k => { if (window.nube) state.correo.dni = k; }, olvidar: () => { if (guardada()) { state.correo.dni = ''; save(); } }, falla: err => falla(err) };

  window.renderSip = () => {
    const faltan = porCargar(), clave = guardada();
    $('siCorreo').hidden = !faltan.length || !!clave;
    if (faltan.length) $('siCorreoTexto').textContent = `Llegó a tu correo ${faltan.length === 1 ? 'el estado que vence el ' : 'los estados que vencen el '}${faltan.map(x => dia(x.vence)).join(' y el ')}. Pon la clave y la app trae el PDF sola.`;
    $('siClaveCampo').hidden = !!clave; $('siClave').required = !clave;
    $('siRecordada').hidden = !clave;
  };

  async function cargar(bytes, clave, correoId) {
    const e = interpretarSip(await leerPdf(bytes, clave)), r = aplicarSip(state, e, uid);
    const recibo = state.deudas.flatMap(d => d.recibos || []).find(x => x.correoId && x.vence === e.vence);
    const hechos = [correoId, recibo?.correoId].filter(Boolean);
    if (hechos.length) state.correo.pdfs = [...new Set([...(state.correo.pdfs || []), ...hechos])];
    if (window.nube) state.correo.dni = clave;
    save(); render();
    return [`Recibo del ${dia(e.desde)} al ${dia(e.hasta)}: ${r.nuevos} ${r.nuevos === 1 ? 'movimiento agregado' : 'movimientos agregados'}`,
      r.enlazados && `${r.enlazados} ya los habías anotado`, r.repetidos && `${r.repetidos} ya estaban cargados`].filter(Boolean).join(', ')
      + `. Debes pagar ${money(e.pago)} hasta el ${dia(e.vence)}.` + (r.pagos ? ' El pago de este recibo ya no suma como gasto.' : '');
  }
  const falla = err => ERRORES[err.name] || ERRORES[err.message] || 'No pude leer el PDF: ' + err.message;
  const leyendo = si => { ocupado = $('siLeer').disabled = $('siTraer').disabled = si; if (si) $('siNota').textContent = 'Leyendo el PDF...'; };

  async function traer(clave) {
    const notas = [];
    leyendo(true);
    try { for (const x of porCargar()) notas.push(await cargar(await correoPdf(x.correoId), clave, x.correoId)); }
    catch (err) {
      if (err.name === 'PasswordException' && guardada()) { state.correo.dni = ''; save(); renderSip(); } // que la vuelva a escribir
      notas.push(falla(err));
    } finally { leyendo(false); $('siNota').textContent = notas.join(' '); }
  }
  /* Tras leer el correo: con la clave guardada, las compras entran solas. */
  window.sipTraer = () => { if (!ocupado && guardada() && porCargar().length) return traer(guardada()); };

  $('siForm').onsubmit = async ev => {
    ev.preventDefault();
    const archivo = $('siPdf').files[0]; if (!archivo || ocupado) return;
    leyendo(true);
    try { $('siNota').textContent = await cargar(new Uint8Array(await archivo.arrayBuffer()), guardada() || $('siClave').value.trim()); $('siForm').reset(); }
    catch (err) { $('siNota').textContent = falla(err); }
    finally { leyendo(false); $('siClave').value = ''; }
    window.sipTraer();
  };
  $('siCorreo').onsubmit = async ev => {
    ev.preventDefault(); if (ocupado) return;
    const clave = $('siClaveCorreo').value.trim(); $('siClaveCorreo').value = '';
    await traer(clave);
  };
  $('siOlvidar').onclick = () => { state.correo.dni = ''; save(); renderSip(); toast('Clave borrada'); };
  renderSip();
}
