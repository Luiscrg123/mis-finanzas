'use strict';
/* Deudas: préstamos en cuotas, tarjetas de crédito y dinero que prestó una persona.
 * Un pago es siempre un movimiento de state.tx con deudaId; aquí no se guarda una copia, así que no puede contarse dos veces.
 * Préstamo: { id, tipo, nombre, cuota, ultima, total, previas, primera }. primera = vencimiento de la cuota previas + 1.
 * Tarjeta:  { id, tipo, nombre, linea, cierre, dia, comprasAnotadas, recibos: [{ vence, monto|null, correoId? }], usada? }.
 * Persona:  { id, tipo, nombre, monto, vence: AAAA-MM-DD o '', desde, comprasAnotadas }. Se devuelve en los pagos que sean; la fecha es opcional.
 * usada = { monto, fecha, vistos }: lo usado de la línea según la app del banco, y los pagos que ese monto ya descontaba. */

/* ---- Funciones puras ---- */
const redondear = n => Math.round(n * 100) / 100;
const isoDe = (y, m, d) => { // m puede salirse de 0-11; el día se recorta al último del mes
  const f = new Date(Date.UTC(y, m, 1)), fin = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, fin)).padStart(2, '0')}`;
};
const masMeses = (iso, n, dia = +iso.slice(8)) => isoDe(+iso.slice(0, 4), +iso.slice(5, 7) - 1 + n, dia);
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const pagosDe = (d, tx) => tx.filter(t => t.deudaId === d.id).sort((a, b) => a.fecha.localeCompare(b.fecha));

/* Cuotas desde que se registró la deuda; las anteriores solo cuentan para el avance. */
function cuotasDe(d, tx) {
  const pagos = pagosDe(d, tx), fin = pagos.some(t => t.deudaFin), out = [];
  for (let n = d.previas + 1; n <= d.total; n++) {
    const pago = pagos.find(t => t.deudaCuota === n);
    out.push({ n, vence: masMeses(d.primera, n - d.previas - 1), monto: n === d.total && d.ultima > 0 ? d.ultima : d.cuota, pago, pagada: !!pago || fin });
  }
  return out;
}

/* Lo que la app entiende con la fecha puesta en el formulario. */
function avisoDePago(primera, total, previas) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(primera)) return '';
  const dia = +primera.slice(8), n = total - (previas || 0);
  const larga = iso => new Date(iso + 'T12:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
  return `Se entiende que usted paga el día ${dia} de cada mes${dia > 28 ? ', o el último día si el mes es más corto' : ''}.`
    + (n === 1 ? ` Le queda 1 cuota, que vence el ${larga(primera)}.` : n > 1 && n <= 600 ? ` Le quedan ${n} cuotas; la última vence el ${larga(masMeses(primera, n - 1))}.` : '');
}

/* Último cierre anterior a la fecha límite del recibo. */
function cierreDe(d, vence) {
  const c = masMeses(vence, 0, d.cierre);
  return c < vence ? c : masMeses(vence, -1, d.cierre);
}
/* El pago de un recibo es el hecho después de su cierre y hasta el cierre siguiente. */
function recibosDe(d, tx) {
  const pagos = pagosDe(d, tx);
  return d.recibos.map((r, i) => {
    const cierra = cierreDe(d, r.vence), sig = d.recibos[i + 1];
    const hasta = sig ? cierreDe(d, sig.vence) : cierreDe(d, masMeses(r.vence, 1, d.dia));
    const suyos = pagos.filter(t => t.fecha > cierra && t.fecha <= hasta);
    const pagado = redondear(suyos.reduce((a, t) => a + t.monto, 0));
    return { ...r, cierra, hasta, pagos: suyos, pagado, falta: r.monto === null ? null : Math.max(0, redondear(r.monto - pagado)) };
  });
}

/* Todo lo que se debe en una tarjeta: el recibo y, si se anotó, también lo comprado después del cierre. */
function saldoTarjeta(d, r, tx) {
  const u = d.usada, falta = r.falta || 0;
  if (!u || u.fecha <= r.cierra) return { saldo: falta, completo: false };
  const despues = pagosDe(d, tx).filter(t => !u.vistos.includes(t.id) && t.fecha >= u.fecha).reduce((a, t) => a + t.monto, 0);
  return { saldo: redondear(Math.max(falta, u.monto - despues)), completo: true };
}

/* Situación de una deuda en la fecha hoy. pend = lo que toca pagar ahora; saldo = todo lo que falta. */
function estadoDeuda(d, tx, hoy) {
  if (d.tipo === 'persona') {
    const pagado = redondear(pagosDe(d, tx).reduce((a, t) => a + t.monto, 0)), saldo = Math.max(0, redondear(d.monto - pagado));
    return { pagado, saldo, pend: saldo, vence: d.vence || null, dias: d.vence ? diasEntre(hoy, d.vence) : null, fin: !saldo };
  }
  if (d.tipo === 'prestamo') {
    const cuotas = cuotasDe(d, tx), faltan = cuotas.filter(c => !c.pagada), sig = faltan[0];
    return { cuotas, sig, pagadas: d.total - faltan.length, saldo: redondear(faltan.reduce((a, c) => a + c.monto, 0)),
      pend: sig ? sig.monto : 0, vence: sig?.vence, dias: sig ? diasEntre(hoy, sig.vence) : null, fin: !sig };
  }
  const recibos = recibosDe(d, tx), r = recibos.at(-1);
  const proximo = masMeses(r.vence, 1, d.dia);
  return { recibo: r, proximo, ...saldoTarjeta(d, r, tx), pend: r.falta, vence: r.falta === 0 ? null : r.vence,
    dias: r.falta === 0 ? null : diasEntre(hoy, r.vence), nuevoCiclo: hoy > r.hasta, fin: false };
}

/* Lo que vence en un mes (AAAA-MM) y sigue sin pagarse. */
function pendienteEnMes(s, mes) {
  let total = 0;
  for (const d of s.deudas) {
    if (d.tipo === 'prestamo') total += cuotasDe(d, s.tx).filter(c => !c.pagada && c.vence.startsWith(mes)).reduce((a, c) => a + c.monto, 0);
    else if (d.tipo === 'persona') { if (d.vence && d.vence.startsWith(mes) && !d.comprasAnotadas) total += estadoDeuda(d, s.tx, d.vence).saldo; }
    else if (!d.comprasAnotadas) { const r = recibosDe(d, s.tx).at(-1); if (r.vence.startsWith(mes)) total += r.falta || 0; }
  }
  return redondear(total);
}

const palabras = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/);
const GENERICAS = new Set(['TARJETA', 'CREDITO', 'PRESTAMO', 'BANCO', 'DEUDA', 'CUOTA', 'PAGO', 'PLIN', 'YAPE', 'BCP', 'BBVA', 'DEL', 'LOS', 'LAS', 'CON', 'PARA', 'VISA', 'MASTERCARD']);
function nombreCoincide(d, texto) {
  const t = new Set(palabras(texto));
  return palabras(d.nombre).some(p => p.length >= 3 && !GENERICAS.has(p) && t.has(p));
}

function enlazar(d, t, cuota) {
  t.deudaId = d.id; delete t.deudaNo;
  if (cuota) t.deudaCuota = cuota;
  if (d.comprasAnotadas) t.tipo = 'pago'; // las compras ya sumaron como gasto; el pago no debe sumar otra vez
}
function desenlazar(t) {
  if (t.tipo === 'pago') t.tipo = 'gasto';
  delete t.deudaId; delete t.deudaCuota; delete t.deudaFin; delete t.deudaCreada;
  t.deudaNo = true;
}

/* Gastos ya anotados que podrían ser el pago que toca. */
function candidatos(d, tx, hoy) {
  const e = estadoDeuda(d, tx, hoy);
  if (e.fin) return [];
  const libre = tx.filter(t => t.tipo === 'gasto' && !t.deudaId);
  if (d.tipo === 'persona') return libre.filter(t => t.fecha >= d.desde && !t.fijoId && (t.categoria === 'Deudas' || t.monto === e.pend || nombreCoincide(d, `${t.desc} ${t.comercio || ''}`))).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const enPlazo = d.tipo === 'prestamo'
    ? t => Math.abs(diasEntre(t.fecha, e.vence)) <= 25
    : t => t.fecha > e.recibo.cierra && t.fecha <= e.recibo.hasta;
  return libre.filter(t => enPlazo(t) && (t.categoria === 'Deudas' || t.monto === e.pend)).sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/* Une solos los pagos reconocibles, por ejemplo los que llegan del correo. Devuelve cuántos unió. */
function vincularPagos(s, hoy) {
  let n = 0;
  for (const d of s.deudas) {
    if (d.tipo === 'persona') continue; // un nombre se repite: el pago lo elige el usuario
    for (const t of candidatos(d, s.tx, hoy)) {
      if (t.deudaNo || t.fijoId) continue;
      const conocido = t.comercio && (d.comercios || []).includes(t.comercio);
      if (!conocido && !nombreCoincide(d, `${t.desc} ${t.comercio || ''}`)) continue;
      if (d.tipo === 'prestamo') {
        const sig = estadoDeuda(d, s.tx, hoy).sig;
        if (!sig || t.monto !== sig.monto || Math.abs(diasEntre(t.fecha, sig.vence)) > 15) continue;
        enlazar(d, t, sig.n);
      } else if (t.categoria === 'Deudas') enlazar(d, t);
      else continue;
      n++;
    }
  }
  return n;
}

/* Recibos y avisos de crédito que llegan del correo. Devuelve cuántas deudas creó y cuántas actualizó.
 * recibo: { id, tipo, emisor, monto, hasta, vence }. credito: { id, tipo, emisor, fecha }, un aviso sin montos. */
const FECHA_ISO = /^[1-9]\d{3}-\d{2}-\d{2}$/;
function aplicarDeudas(s, items, nuevoId) {
  const r = { nuevas: 0, actualizadas: 0 }, validos = items.filter(x => x && /^[\w-]{1,64}$/.test(x.id) && ['Sip', 'BCP'].includes(x.emisor));
  for (const x of validos.filter(x => x.tipo === 'credito' && FECHA_ISO.test(x.fecha))) {
    const c = s.correo.creditos ||= {}, previo = c[x.emisor];
    if (!previo || x.fecha > previo.fecha) c[x.emisor] = { ...previo, fecha: x.fecha };
  }
  const recibos = validos.filter(x => x.tipo === 'recibo' && FECHA_ISO.test(x.vence) && FECHA_ISO.test(x.hasta) && Number.isFinite(x.monto) && x.monto >= 0);
  for (const x of recibos.sort((a, b) => a.vence.localeCompare(b.vence))) {
    if (s.correo.ignorados.includes(x.id)) continue;
    const d = s.deudas.find(d => d.tipo === 'tarjeta' && nombreCoincide(d, x.emisor)), nuevo = { vence: x.vence, monto: x.monto, correoId: x.id, correoMonto: x.monto, ...(x.minimo >= 0 && { minimo: x.minimo }) };
    if (!d) {
      if (!x.monto) continue;
      s.deudas.push({ id: nuevoId(), tipo: 'tarjeta', nombre: 'Tarjeta ' + x.emisor, linea: 0, cierre: +x.hasta.slice(8), dia: +x.vence.slice(8), comprasAnotadas: false, recibos: [nuevo] });
      r.nuevas++; continue;
    }
    const ya = d.recibos.find(y => y.correoId === x.id);
    if (ya) { ya.correoMonto = x.monto; if (x.minimo >= 0) ya.minimo ??= x.minimo; continue; } // ya aplicado: respeta lo que se haya corregido a mano
    const mismo = d.recibos.find(y => y.vence.slice(0, 7) === x.vence.slice(0, 7));
    if (mismo) {
      if (mismo.monto !== x.monto || mismo.vence !== x.vence) r.actualizadas++;
      Object.assign(mismo, nuevo);
    } else if (x.vence > d.recibos.at(-1).vence) { d.recibos.push(nuevo); r.actualizadas++; }
  }
  return r;
}

/* Bancos que avisan de un crédito que no está registrado. Un aviso trae como mucho un mes de atraso. */
function creditosSinRegistrar(s, hoy) {
  const suyo = (d, banco) => d.tipo === 'prestamo' && (palabras(d.nombre).some(p => p === banco || (banco === 'BCP' && p === 'YAPE')) || d.banco === banco);
  return Object.entries(s.correo.creditos || {}).filter(([banco, c]) => !c.no && diasEntre(c.fecha, hoy) <= 45 && !s.deudas.some(d => {
    if (!suyo(d, banco)) return false;
    const pagos = pagosDe(d, s.tx);
    return !estadoDeuda(d, s.tx, hoy).fin || (pagos.length > 0 && diasEntre(pagos.at(-1).fecha, c.fecha) <= 35);
  })).map(([banco, c]) => ({ banco, fecha: c.fecha }));
}

if (typeof module !== 'undefined') module.exports = { aplicarDeudas, creditosSinRegistrar, avisoDePago, masMeses, cuotasDe, cierreDe, recibosDe, estadoDeuda, pendienteEnMes, candidatos, vincularPagos, enlazar, desenlazar, nombreCoincide };

/* ---- Conexión con app.js ---- */
if (typeof document !== 'undefined') {
  let abierto = null; // { id, modo: 'pago' | 'recibo' | 'fecha' }
  const ICONO_DEUDA = { prestamo: '🏦', tarjeta: '💳', persona: '🤝' };
  const fechaCorta = iso => new Date(iso + 'T12:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: iso.slice(0, 4) === todayISO().slice(0, 4) ? undefined : 'numeric' }).replace('.', '');
  const num = id => redondear(parseFloat($(id).value));
  const deuda = id => state.deudas.find(d => d.id === id);
  const listo = msg => { abierto = null; save(); render(); toast(msg); };

  window.deudasVincular = () => { if (state.deudas.length && vincularPagos(state, todayISO())) save(); };
  window.deudasDelCorreo = items => {
    const r = aplicarDeudas(state, items, uid);
    return [r.nuevas && `${r.nuevas} ${r.nuevas === 1 ? 'deuda nueva' : 'deudas nuevas'}`, r.actualizadas && `${r.actualizadas} ${r.actualizadas === 1 ? 'recibo actualizado' : 'recibos actualizados'}`].filter(Boolean).join(' y ');
  };
  window.deudasPendientes = mes => pendienteEnMes(state, mes);

  const plazo = (dias, vence, corta) => dias < 0 ? ['mal', `Venció hace ${-dias} ${dias === -1 ? 'día' : 'días'}`] : dias === 0 ? ['mal', 'Vence hoy']
    : [dias <= 5 ? 'ojo' : 'ok', `Vence ${corta ? '' : `el ${fechaCorta(vence)}, `}${dias === 1 ? 'mañana' : `en ${dias} días`}`];
  function etiqueta(e, corta) {
    if (e.fin) return '<span class="badge ok">✓ Terminada</span>';
    if (e.dias === null && e.saldo && e.pagado !== undefined) return '<span class="badge">Sin fecha de pago</span>';
    if (e.dias === null) return `<span class="badge ok">✓ ${e.saldo ? 'Recibo pagado' : 'Al día'}</span>`;
    const [c, t] = plazo(e.dias, e.vence, corta); return `<span class="badge ${c}">${esc(t)}</span>`;
  }
  const barra = (pct, color) => `<div class="avance"><div style="width:${Math.min(100, Math.max(0, pct))}%;background:${color}"></div></div>`;

  function detalle(d, e) {
    if (d.tipo === 'prestamo') return `
      <p class="deuda-monto">${money(e.saldo)} <small>debes en total</small></p>
      ${e.fin ? '' : `<p>Próximo pago: <b>${money(e.pend)}</b>, cuota ${e.sig.n} de ${d.total}</p>`}
      ${barra(e.pagadas / d.total * 100, '#16a34a')}
      <p class="muted">${e.pagadas} de ${d.total} cuotas pagadas. ${e.fin ? 'No debes nada más.' : `Terminas el ${fechaCorta(e.cuotas.at(-1).vence)}.`}</p>`;
    if (d.tipo === 'persona') return `
      <p class="deuda-monto">${money(e.saldo)} <small>debes en total</small></p>
      ${e.pagado ? barra(e.pagado / d.monto * 100, '#16a34a') : ''}
      <p class="muted">Te prestó ${money(d.monto)}${e.pagado ? `, llevas pagado ${money(e.pagado)}` : ''}.${e.fin ? ' No debes nada más.' : ''}${d.comprasAnotadas ? ' El pago no suma como gasto porque ya anotaste en qué usaste el dinero.' : ''}</p>`;
    const r = e.recibo;
    return `
      <p class="deuda-monto">${r.falta === null && !e.completo ? 'Falta el monto' : money(e.saldo)} <small>${r.falta === null && !e.completo ? 'ingresa lo que dice tu recibo' : 'debes en total'}</small></p>
      ${r.falta ? `<p>Próximo pago: <b>${money(r.falta)}</b>, de este recibo</p>` : ''}
      ${r.monto ? barra(r.pagado / r.monto * 100, '#16a34a') : ''}
      <p class="muted">${r.monto === null ? '' : `Recibo de ${money(r.monto)}, llevas pagado ${money(r.pagado)}. `}${r.cierra > todayISO() ? 'Cierra' : 'Cerró'} el ${fechaCorta(r.cierra)}; el siguiente cierra el ${fechaCorta(r.hasta)}.${d.linea ? ` Línea de ${money(d.linea)}.` : ''}${d.comprasAnotadas ? ' El pago no suma como gasto porque ya anotas las compras.' : ''}</p>
      ${r.correoMonto === undefined ? '' : r.correoMonto === r.monto ? '<p class="muted">✓ Este recibo coincide con el correo de tu tarjeta.</p>' : `<p class="warn">El correo de tu tarjeta dice ${money(r.correoMonto)}, distinto del monto que ingresaste.</p>`}
      ${e.completo || r.falta === null || r.cierra > todayISO() ? '' : `<p class="muted">Este total no incluye lo que compraste después del ${fechaCorta(r.cierra)}. Para sumarlo, pon en Actualizar montos la línea utilizada que ves en la app de tu tarjeta.</p>`}
      ${e.nuevoCiclo ? `<p class="warn">Ya cerró otro ciclo. Ingresa el recibo que vence el ${fechaCorta(e.proximo)}${r.falta ? ', que incluye lo que no pagaste del anterior' : ''}.</p>` : ''}`;
  }

  function panel(d, e) {
    if (abierto?.id !== d.id) return '';
    if (abierto.modo === 'recibo') {
      const nuevo = e.nuevoCiclo;
      return `<form class="form-grid deuda-panel" data-form="recibo" data-id="${esc(d.id)}">
        <label>${nuevo ? 'Monto del nuevo recibo' : 'Monto del recibo'} (S/) <input type="number" id="deMonto" step="0.01" min="0" required value="${nuevo ? '' : e.recibo.monto ?? ''}"></label>
        <label>Último día de pago <input type="date" id="deFecha" required value="${nuevo ? e.proximo : e.recibo.vence}"></label>
        <label>Pago mínimo (S/) <input type="number" id="deMinimo" step="0.01" min="0" placeholder="Opcional" value="${nuevo ? '' : e.recibo.minimo ?? ''}"></label>
        <label>Línea utilizada hoy (S/) <input type="number" id="deUsada" step="0.01" min="0" placeholder="Opcional"></label>
        <div class="form-actions"><button type="submit" class="primary">Guardar</button><button type="button" data-de="cerrar">Cancelar</button></div></form>`;
    }
    if (abierto.modo === 'fecha') return `<form class="form-grid deuda-panel" data-form="fecha" data-id="${esc(d.id)}">
        <label>Fecha de pago <input type="date" id="deFecha" required value="${esc(d.vence || '')}"></label>
        <div class="form-actions"><button type="submit" class="primary">Guardar fecha</button>${d.vence ? `<button type="button" data-de="sinFecha" data-id="${esc(d.id)}">Quitar fecha</button>` : ''}<button type="button" data-de="cerrar">Cancelar</button></div></form>`;
    const cand = candidatos(d, state.tx, todayISO()).slice(0, 5);
    return `<div class="deuda-panel">
      ${cand.length ? `<p><b>¿Ya está en tus movimientos?</b> Elígelo para no contarlo dos veces:</p>
        <div class="btn-row">${cand.map(t => `<button type="button" data-de="usar" data-id="${esc(d.id)}" data-tx="${esc(t.id)}">${esc(fechaCorta(t.fecha))} · ${esc(t.desc || t.categoria)} · ${money(t.monto)}</button>`).join('')}</div>
        <p class="muted">Si no es ninguno, regístralo aquí:</p>` : ''}
      <form class="form-grid" data-form="pago" data-id="${esc(d.id)}">
        <label>Monto pagado (S/) <input type="number" id="deMonto" step="0.01" min="0.01" required value="${e.pend || ''}"></label>
        <label>Fecha <input type="date" id="deFecha" required max="${todayISO()}" value="${todayISO()}"></label>
        <label>Medio <select id="deMedio">${['Transferencia', 'Yape/Plin', 'Débito', 'Efectivo'].map(m => `<option>${m}</option>`).join('')}</select></label>
        ${d.tipo === 'prestamo' && e.cuotas.filter(c => !c.pagada).length > 1 ? '<label class="check wide"><input type="checkbox" id="deFin"> Con este pago cancelo toda la deuda</label>' : ''}
        <div class="form-actions"><button type="submit" class="primary">Guardar pago</button><button type="button" data-de="cerrar">Cancelar</button></div></form></div>`;
  }

  function tarjetaDe(d, hoy) {
    const e = estadoDeuda(d, state.tx, hoy), pagos = pagosDe(d, state.tx).reverse(), id = `data-id="${esc(d.id)}"`;
    const fijo = d.tipo !== 'persona' && state.fijos.find(f => nombreCoincide(d, f.nombre) || palabras(f.nombre).join() === palabras(d.nombre).join());
    const porPagar = !e.fin && (e.dias !== null || d.tipo === 'persona');
    return `<article class="card deuda${e.fin ? ' terminada' : ''}">
      <div class="row-between"><h3>${ICONO_DEUDA[d.tipo]} ${esc(d.nombre)}</h3>${etiqueta(e)}</div>
      ${detalle(d, e)}
      ${fijo ? `<p class="warn">"${esc(fijo.nombre)}" también está en Gastos fijos. <button type="button" data-de="quitarFijo" data-id="${esc(fijo.id)}">Quitarlo de ahí</button></p>` : ''}
      <div class="btn-row">
        ${porPagar ? `<button type="button" class="${e.nuevoCiclo || e.pend === null ? '' : 'primary'}" data-de="pago" ${id}>Registrar pago</button>` : ''}
        ${d.tipo === 'tarjeta' ? `<button type="button" class="${e.nuevoCiclo || e.pend === null ? 'primary' : ''}" data-de="recibo" ${id}>${e.nuevoCiclo ? 'Ingresar nuevo recibo' : e.pend === null ? 'Ingresar monto' : 'Actualizar montos'}</button>` : ''}
        ${d.tipo === 'persona' && !e.fin ? `<button type="button" data-de="fecha" ${id}>${d.vence ? 'Cambiar fecha' : 'Poner fecha'}</button>` : ''}
        <button type="button" data-de="editar" ${id}>Editar</button><button type="button" data-de="borrar" ${id}>Eliminar</button>
      </div>
      ${panel(d, e)}
      ${pagos.length ? `<details><summary>Pagos registrados (${pagos.length})</summary><ul class="legend">${pagos.map(t => `
        <li>${esc(fechaCorta(t.fecha))}${t.deudaCuota ? `, cuota ${t.deudaCuota}` : ''}${t.correoId ? '<span class="tag">del correo</span>' : ''}
        <span class="val">${money(t.monto)}</span><button class="icon" type="button" data-de="deshacer" data-id="${esc(t.id)}" title="Deshacer" aria-label="Deshacer este pago">↺</button></li>`).join('')}</ul></details>` : ''}
    </article>`;
  }

  window.renderDeudas = () => {
    const hoy = todayISO(), lista = $('deLista');
    const filas = state.deudas.map(d => ({ d, e: estadoDeuda(d, state.tx, hoy) }));
    const orden = x => x.e.fin ? '9' : x.e.vence || '8';
    filas.sort((a, b) => orden(a).localeCompare(orden(b)));
    /* Una lectura del correo puede redibujar mientras se escribe un pago: no borrar lo escrito. */
    if (!(abierto && lista.querySelector('form')?.contains(document.activeElement))) lista.innerHTML = filas.map(x => tarjetaDe(x.d, hoy)).join('');
    const avisos = creditosSinRegistrar(state, hoy);
    $('deAvisos').innerHTML = avisos.map(a => `<div class="card"><h3>📩 Tienes un crédito del ${esc(a.banco)} sin registrar</h3>
      <p>El banco te escribió sobre él el ${esc(fechaCorta(a.fecha))}. El correo no dice el monto, porque está en un PDF con clave. Completa los datos una vez y la app lleva la cuenta.</p>
      <div class="btn-row"><button type="button" class="primary" data-de="completar" data-id="${esc(a.banco)}">Completar datos</button><button type="button" data-de="descartar" data-id="${esc(a.banco)}">Ya no lo debo</button></div></div>`).join('');
    $('deVacio').hidden = filas.length + avisos.length > 0;

    const vivas = filas.filter(x => !x.e.fin);
    $('deTotal').hidden = !vivas.length;
    const sinMonto = vivas.some(x => x.e.pend === null);
    $('deTotal').innerHTML = $('deTotalResumen').innerHTML = `Debes en total <strong>${money(vivas.reduce((a, x) => a + x.e.saldo, 0))}</strong>`
      + (sinMonto ? ' <span class="muted">(falta el monto de un recibo)</span>' : '') + (avisos.length ? ' <span class="muted">(falta un crédito por completar en Deudas)</span>' : '');

    $('deResumen').hidden = !vivas.length;
    $('deProximas').innerHTML = vivas.map(({ d, e }) => `<div class="top-item">
      <span class="top-ico" style="background:#47556922">${ICONO_DEUDA[d.tipo]}</span>
      <div class="top-main"><b>${esc(d.nombre)}</b>${etiqueta(e, true)}${e.pend && d.tipo !== 'persona' ? `<small class="prox-pago">Próximo pago: ${money(e.pend)}</small>` : ''}</div>
      <span class="top-amt">${e.pend === null && !e.completo ? 'Falta el monto' : money(e.saldo)}</span></div>`).join('');
  };

  /* ---- Alta y edición ---- */
  function aviso() {
    const texto = $('dePrimera').disabled ? '' : avisoDePago($('dePrimera').value, parseInt($('deCuotas').value, 10), parseInt($('dePrevias').value, 10));
    $('deAviso').textContent = texto; $('deAviso').hidden = !texto;
  }
  function campos() {
    const p = $('deTipo').value === 'prestamo', ed = deuda($('deId').value);
    const conPagos = !!ed && pagosDe(ed, state.tx).length > 0;
    document.querySelectorAll('#deForm [data-de-tipo]').forEach(l => {
      const ver = l.dataset.deTipo === $('deTipo').value && !(l.dataset.alta === 'siempre' && ed) && !(l.dataset.alta === 'sinPagos' && conPagos);
      l.hidden = !ver; l.querySelectorAll('input').forEach(i => { i.disabled = !ver; });
    });
    $('deTipo').disabled = !!ed;
    const persona = $('deTipo').value === 'persona';
    $('deNombre').placeholder = persona ? 'Ej. Juan Pérez' : p ? 'Ej. Préstamo laptop' : 'Ej. Tarjeta del súper';
    $('deNombreTexto').textContent = persona ? '¿Quién te prestó?' : 'Nombre';
    $('deTitulo').textContent = ed ? `Editar "${ed.nombre}"` : 'Agregar deuda';
    $('deGuardar').textContent = ed ? 'Guardar cambios' : 'Agregar';
    $('deCancelar').hidden = !ed;
    aviso();
  }
  function limpiar() { $('deForm').reset(); $('deId').value = ''; campos(); }
  function editar(d) {
    limpiar();
    $('deId').value = d.id; $('deTipo').value = d.tipo; $('deNombre').value = d.nombre;
    if (d.tipo === 'prestamo') { $('deCuota').value = d.cuota; $('deUltima').value = d.ultima || ''; $('deCuotas').value = d.total; $('dePrevias').value = d.previas; $('dePrimera').value = d.primera; }
    else if (d.tipo === 'persona') { $('deDebo').value = d.monto; $('deHasta').value = d.vence || ''; $('deUsado').checked = !!d.comprasAnotadas; }
    else { $('deLinea').value = d.linea || ''; $('deCierre').value = d.cierre; $('deCompras').checked = !!d.comprasAnotadas; }
    campos(); $('deForm').scrollIntoView({ behavior: 'smooth' });
  }
  ['dePrimera', 'deCuotas', 'dePrevias'].forEach(id => { $(id).oninput = aviso; });
  $('deTipo').onchange = campos;
  $('deCancelar').onclick = limpiar;
  $('deForm').onsubmit = ev => {
    ev.preventDefault();
    const ed = deuda($('deId').value), d = ed || { id: uid(), tipo: $('deTipo').value };
    const n = { nombre: $('deNombre').value.trim() };
    if (!n.nombre) return toast('Escribe un nombre');
    if (d.tipo === 'prestamo') {
      Object.assign(n, { cuota: num('deCuota'), ultima: num('deUltima') || 0, total: parseInt($('deCuotas').value, 10) });
      if (!$('dePrimera').disabled) Object.assign(n, { previas: parseInt($('dePrevias').value, 10) || 0, primera: $('dePrimera').value });
      const minimo = Math.max(n.previas ?? d.previas, ...pagosDe(d, state.tx).map(t => t.deudaCuota || 0));
      if (n.total < minimo || (!ed && n.total === minimo)) return toast('Las cuotas pagadas deben ser menos que el total');
    } else if (d.tipo === 'persona') {
      Object.assign(n, { monto: num('deDebo'), vence: $('deHasta').value, desde: d.desde || todayISO(), comprasAnotadas: $('deUsado').checked });
    } else {
      Object.assign(n, { linea: num('deLinea') || 0, cierre: parseInt($('deCierre').value, 10), comprasAnotadas: $('deCompras').checked });
      if (!ed) {
        const vence = $('deVence').value, monto = num('deRecibo');
        Object.assign(n, { dia: +vence.slice(8), recibos: [{ vence, monto: monto >= 0 ? monto : null }] });
      }
    }
    Object.assign(d, n);
    if (ed) pagosDe(d, state.tx).forEach(t => { t.tipo = d.comprasAnotadas ? 'pago' : 'gasto'; });
    else state.deudas.push(d);
    limpiar(); listo(ed ? 'Deuda actualizada' : 'Deuda agregada');
  };

  /* ---- Acciones de cada deuda ---- */
  $('deLista').addEventListener('submit', ev => {
    ev.preventDefault();
    const d = deuda(ev.target.dataset.id), fecha = $('deFecha').value;
    if (d && fecha && ev.target.dataset.form === 'fecha') { d.vence = fecha; return listo('Fecha guardada'); }
    const monto = num('deMonto');
    if (!d || !fecha || !(monto >= 0)) return;
    const e = estadoDeuda(d, state.tx, todayISO());
    if (ev.target.dataset.form === 'recibo') {
      const anterior = e.nuevoCiclo ? e.recibo.vence : d.recibos.at(-2)?.vence;
      if (anterior && fecha <= anterior) return toast('La fecha debe ser posterior a la del recibo anterior');
      if (e.nuevoCiclo) d.recibos.push({ vence: fecha, monto }); else Object.assign(d.recibos.at(-1), { vence: fecha, monto });
      const minimo = num('deMinimo'), r = d.recibos.at(-1);
      if (minimo >= 0) r.minimo = minimo; else delete r.minimo;
      const usada = num('deUsada');
      if (usada >= 0) d.usada = { monto: usada, fecha: todayISO(), vistos: pagosDe(d, state.tx).map(t => t.id) };
      return listo('Montos guardados');
    }
    if (!monto) return;
    if (d.tipo === 'persona' && monto > e.saldo) return toast(`Solo debes ${money(e.saldo)}`);
    if (d.tipo === 'tarjeta' && (fecha <= e.recibo.cierra || fecha > e.recibo.hasta)) return toast('Esa fecha no corresponde a este recibo');
    const t = { id: uid(), tipo: 'gasto', fecha, monto, categoria: state.cats.gasto.includes('Deudas') ? 'Deudas' : state.cats.gasto[0],
      desc: d.tipo === 'prestamo' ? `${d.nombre}, cuota ${e.sig.n} de ${d.total}` : `Pago ${d.tipo === 'persona' ? 'a ' : ''}${d.nombre}`, medio: $('deMedio').value, deudaCreada: true };
    enlazar(d, t, e.sig?.n);
    if ($('deFin')?.checked) t.deudaFin = true;
    state.tx.push(t); listo('Pago registrado');
  });

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-de]'); if (!b) return;
    const { de, id } = b.dataset, d = deuda(id);
    if (de === 'cerrar') { abierto = null; renderDeudas(); }
    else if (de === 'pago' || de === 'recibo' || de === 'fecha') { abierto = { id, modo: de }; renderDeudas(); ($('deMonto') || $('deFecha'))?.focus(); }
    else if (de === 'sinFecha') { d.vence = ''; listo('Fecha quitada'); }
    else if (de === 'editar') editar(d);
    else if (de === 'borrar') {
      if (!confirm(`¿Eliminar "${d.nombre}"? Los pagos ya registrados siguen en tus movimientos.`)) return;
      pagosDe(d, state.tx).forEach(t => { delete t.deudaId; delete t.deudaCuota; delete t.deudaFin; });
      state.deudas = state.deudas.filter(x => x !== d);
      (d.recibos || []).forEach(r => { if (r.correoId) state.correo.ignorados.push(r.correoId); }); // que el mismo correo no la vuelva a crear
      if ($('deId').value === id) limpiar();
      listo('Deuda eliminada');
    } else if (de === 'usar') {
      const t = state.tx.find(x => x.id === b.dataset.tx); if (!t) return;
      enlazar(d, t, estadoDeuda(d, state.tx, todayISO()).sig?.n);
      if (t.comercio) d.comercios = [...new Set([...(d.comercios || []), t.comercio])];
      listo('Pago enlazado');
    } else if (de === 'deshacer') {
      const t = state.tx.find(x => x.id === id); if (!t) return;
      const dd = deuda(t.deudaId);
      if (t.deudaCreada && !t.correoId) { state.tx = state.tx.filter(x => x !== t); return listo('Pago eliminado'); }
      if (dd?.comercios) dd.comercios = dd.comercios.filter(c => c !== t.comercio);
      desenlazar(t); listo('Pago separado de la deuda; sigue en tus movimientos');
    } else if (de === 'completar') {
      limpiar(); $('deTipo').value = 'prestamo'; $('deNombre').value = 'Crédito ' + id; campos();
      $('deForm').scrollIntoView({ behavior: 'smooth' }); $('deCuota').focus({ preventScroll: true });
    } else if (de === 'descartar') { state.correo.creditos[id].no = true; listo('Aviso quitado'); }
    else if (de === 'quitarFijo') deleteFijo(id);
  });

  /* Ejemplos inventados para ?demo=1. */
  if (DEMO) {
    const mes = todayISO().slice(0, 7) + '-01';
    const p = { id: uid(), tipo: 'prestamo', nombre: 'Préstamo laptop', cuota: 250, ultima: 0, total: 12, previas: 3, primera: masMeses(mes, -4, 25) };
    const enDias = n => new Date(Date.parse(todayISO()) + n * 86400000).toISOString().slice(0, 10);
    const venceT = enDias(9);
    const t = { id: uid(), tipo: 'tarjeta', nombre: 'Tarjeta de ejemplo', linea: 2000, cierre: +enDias(-14).slice(8), dia: +venceT.slice(8), comprasAnotadas: false, recibos: [{ vence: venceT, monto: 420 }], usada: { monto: 515.5, fecha: todayISO(), vistos: [] } };
    state.deudas.push(p, t, { id: uid(), tipo: 'persona', nombre: 'Persona de ejemplo', monto: 150, vence: '', desde: mes, comprasAnotadas: false });
    cuotasDe(p, []).filter(c => c.vence < mes).forEach(c => state.tx.push({ id: uid(), tipo: 'gasto', fecha: c.vence, monto: 250, categoria: 'Deudas', desc: `Préstamo laptop, cuota ${c.n} de 12`, medio: 'Transferencia', deudaId: p.id, deudaCuota: c.n, deudaCreada: true }));
  }
  campos(); render();
}
