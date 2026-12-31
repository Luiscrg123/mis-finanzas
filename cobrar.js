'use strict';
/* Por cobrar: lo que otras personas le deben al usuario. Se carga antes que correo.js, que descuenta los pagos que llegan solos.
 * Cuenta: { id, nombre, categoria, cargos: [{ id, fecha, monto, concepto }] }. Una por persona; cada cargo es algo que quedó debiendo.
 * Un pago es siempre un único movimiento de state.tx, de tipo ingreso, con cobroId. Lo que deben no suma como ingreso hasta entonces. */

/* ---- Funciones puras ---- */
const centimos = n => Math.round(n * 100) / 100;

/* Historial de una cuenta con lo que descontó cada pago. Si alguien paga de más, lo que sobra no queda a favor de deudas futuras. */
function movimientosDe(c, tx) {
  const cargos = c.cargos || [], inicio = cargos.map(x => x.fecha).sort()[0] || '';
  const pagos = tx.filter(t => t.cobroId === c.id && t.tipo === 'ingreso');
  const lista = [...cargos.map(cargo => ({ cargo, fecha: cargo.fecha, orden: 0 })),
    ...pagos.map(pago => ({ pago, fecha: pago.fecha > inicio ? pago.fecha : inicio, orden: 1 }))]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden - b.orden);
  let saldo = 0;
  for (const m of lista) {
    m.descuenta = m.pago ? Math.min(saldo, m.pago.monto) : 0;
    saldo = centimos(saldo + (m.cargo ? m.cargo.monto : -m.descuenta));
  }
  return { lista, saldo, total: centimos(cargos.reduce((a, x) => a + x.monto, 0)), inicio };
}
const saldoDe = (c, tx) => movimientosDe(c, tx).saldo;

/* Cuenta de la que se descuenta un pago que llega del correo, o undefined. coincide(nombre, remitente) reconoce a la persona.
 * Si esa persona también tiene un ingreso fijo, el pago es del ingreso fijo, salvo que sea justo lo que debe. */
function cuentaQuePaga(s, remitente, fecha, monto, coincide) {
  const c = (s.cobrar || []).filter(c => coincide(c.nombre, remitente)).map(c => ({ c, ...movimientosDe(c, s.tx) }))
    .filter(x => x.saldo > 0 && fecha >= x.inicio).sort((a, b) => b.c.nombre.length - a.c.nombre.length)[0];
  if (!c) return undefined;
  const fijos = (s.ingresos || []).filter(f => coincide(f.nombre, remitente));
  return !fijos.length || (monto === c.saldo && fijos.every(f => f.monto !== monto)) ? c.c : undefined;
}

if (typeof module !== 'undefined') module.exports = { movimientosDe, saldoDe, cuentaQuePaga };

/* ---- Conexión con app.js ---- */
if (typeof document !== 'undefined') {
  let abierto = null; // { id, modo: 'pago' | 'sumar' }
  const dia = iso => `${iso.slice(8)}/${iso.slice(5, 7)}${iso.slice(0, 4) === todayISO().slice(0, 4) ? '' : '/' + iso.slice(0, 4)}`;
  const cuenta = id => state.cobrar.find(c => c.id === id);
  const leerMonto = v => centimos(parseFloat(v));
  const listo = msg => { abierto = null; save(); render(); toast(msg); };
  const soltar = t => { delete t.cobroId; delete t.cobroCreado; };
  const igual = (a, b) => sinTildes(a).replace(/\s+/g, ' ') === sinTildes(b).replace(/\s+/g, ' ');

  /* Ingresos de esa persona que ya están anotados y no se descontaron. */
  const sinDescontar = (c, inicio) => state.tx.filter(t => t.tipo === 'ingreso' && !t.cobroId && t.fecha >= inicio && esPagador(c.nombre, t.comercio || t.desc || ''))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));

  function panel(c, m) {
    if (abierto?.id !== c.id) return '';
    const cerrar = '<button type="button" data-cb="cerrar">Cancelar</button>';
    if (abierto.modo === 'sumar') return `<form class="form-grid deuda-panel" data-cbform="sumar" data-id="${esc(c.id)}">
        <label>Cuánto más te debe (S/) <input type="number" name="monto" step="0.01" min="0.01" required></label>
        <label>Por qué <input type="text" name="concepto" maxlength="60" placeholder="Opcional"></label>
        <div class="form-actions"><button type="submit" class="primary">Sumar</button>${cerrar}</div></form>`;
    const ya = sinDescontar(c, m.inicio);
    return `${ya.length ? `<div class="deuda-panel"><p class="muted">Ya tienes anotado este ingreso. Si es el pago, descuéntalo para no contarlo dos veces:</p>
        ${ya.slice(0, 5).map(t => `<p class="cobro-linea"><span>${dia(t.fecha)} · ${esc(t.desc)} · <b>${money(t.monto)}</b></span><button type="button" data-cb="usar" data-id="${esc(c.id)}" data-tx="${esc(t.id)}">Descontar</button></p>`).join('')}</div>` : ''}
      <form class="form-grid deuda-panel" data-cbform="pago" data-id="${esc(c.id)}">
        <label>Cuánto te pagó (S/) <input type="number" name="monto" step="0.01" min="0.01" value="${m.saldo}" required></label>
        <label>Fecha <input type="date" name="fecha" value="${todayISO()}" min="${m.inicio}" max="${todayISO()}" required></label>
        <label>Medio <select name="medio"><option>Efectivo</option><option>Yape/Plin</option><option>Transferencia</option></select></label>
        <div class="form-actions"><button type="submit" class="primary">Guardar pago</button>${cerrar}</div></form>`;
  }

  const historial = (c, m) => `<ul class="legend">${m.lista.map(({ cargo, pago, descuenta }) => cargo
    ? `<li>${dia(cargo.fecha)} · ${esc(cargo.concepto || 'Te quedó debiendo')}<span class="val">${money(cargo.monto)}</span><button class="icon" data-cb="corregir" data-id="${esc(c.id)}" data-cargo="${esc(cargo.id)}" title="Corregir monto" aria-label="Corregir monto">✎</button><button class="icon" data-cb="quitarCargo" data-id="${esc(c.id)}" data-cargo="${esc(cargo.id)}" title="Quitar" aria-label="Quitar">✕</button></li>`
    : `<li>${dia(pago.fecha)} · Te pagó${pago.correoId ? '<span class="tag">del correo</span>' : ''}${descuenta < pago.monto ? `<span class="tag">recibiste ${money(pago.monto)}</span>` : ''}<span class="val pos">−${money(descuenta)}</span><button class="icon" data-cb="deshacer" data-id="${esc(c.id)}" data-tx="${esc(pago.id)}" title="Deshacer" aria-label="Deshacer">↺</button></li>`).join('')}</ul>`;

  function tarjeta({ c, m }) {
    const pagado = centimos(m.total - m.saldo);
    return `<div class="sus-item">
      <div class="row-between"><h3>${esc(c.nombre)}</h3>${m.saldo ? '' : '<span class="badge ok">✓ Te pagó todo</span>'}</div>
      ${m.saldo ? `<p class="deuda-monto">${money(m.saldo)} <small>te debe</small></p>` : ''}
      ${m.saldo && pagado ? `<div class="avance"><div style="width:${pagado / m.total * 100}%;background:#16a34a"></div></div><p class="muted">Te pagó ${money(pagado)} de ${money(m.total)}</p>` : ''}
      ${m.saldo && !seReconoce(c.nombre) ? '<p class="warn small-print">Sin apellido no puedo reconocer sus pagos. Anótalos con "Me pagó".</p>' : ''}
      <div class="btn-row">${m.saldo ? `<button class="primary" data-cb="pago" data-id="${esc(c.id)}">Me pagó</button>` : ''}<button data-cb="sumar" data-id="${esc(c.id)}">Me debe más</button><button class="icon" data-cb="borrar" data-id="${esc(c.id)}" title="Eliminar" aria-label="Eliminar a ${esc(c.nombre)}">✕</button></div>
      ${panel(c, m)}
      <details class="cobro-historial" data-id="${esc(c.id)}"${historiales.has(c.id) ? ' open' : ''}><summary>Historial</summary>${historial(c, m)}</details>
    </div>`;
  }
  const historiales = new Set();
  document.addEventListener('toggle', e => { if (e.target.classList?.contains('cobro-historial')) historiales[e.target.open ? 'add' : 'delete'](e.target.dataset.id); }, true);

  window.renderCobrar = () => {
    fillCats($('cbCategoria'), 'ingreso', $('cbCategoria').value || (state.cats.ingreso.includes('Freelance') ? 'Freelance' : ''));
    const todas = state.cobrar.map(c => ({ c, m: movimientosDe(c, state.tx) })), deben = todas.filter(x => x.m.saldo > 0).sort((a, b) => b.m.saldo - a.m.saldo), listas = todas.filter(x => !(x.m.saldo > 0));
    const total = centimos(deben.reduce((a, x) => a + x.m.saldo, 0));
    $('cbTotal').innerHTML = deben.length ? `Te deben <strong>${money(total)}</strong> <span class="muted">y aún no cuenta como ingreso</span>` : '';
    $('cbTotal').hidden = $('cbLista').hidden = !deben.length;
    $('cbLista').innerHTML = deben.map(tarjeta).join('');
    $('cbVacio').hidden = deben.length > 0;
    $('cbPagadas').hidden = !listas.length;
    $('cbPagadasTitulo').textContent = `Ya te pagaron (${listas.length})`;
    $('cbPagadasLista').innerHTML = listas.map(tarjeta).join('');
    $('cbNombres').innerHTML = state.cobrar.map(c => `<option value="${esc(c.nombre)}">`).join('');
    $('cbResumen').hidden = !deben.length;
    $('cbResumenTotal').innerHTML = `<strong>${money(total)}</strong> <span class="muted">no cuenta como ingreso hasta que te paguen</span>`;
    $('cbResumenLista').innerHTML = deben.map(({ c, m }) => `<div class="top-item"><div class="top-ico" style="background:#dcfce7">🤝</div>
      <div class="top-main"><b>${esc(c.nombre)}</b><small>${esc(c.cargos.at(-1).concepto || `Desde el ${dia(m.inicio)}`)}</small></div><div class="top-amt pos">${money(m.saldo)}</div></div>`).join('');
  };

  $('cbForm').onsubmit = e => {
    e.preventDefault();
    const nombre = $('cbNombre').value.trim().replace(/\s+/g, ' '), monto = leerMonto($('cbMonto').value);
    if (!nombre || !(monto > 0)) return;
    const cargo = { id: uid(), fecha: todayISO(), monto, concepto: $('cbConcepto').value.trim() };
    const c = state.cobrar.find(c => igual(c.nombre, nombre));
    if (c) { c.cargos.push(cargo); c.categoria = $('cbCategoria').value; }
    else state.cobrar.push({ id: uid(), nombre, categoria: $('cbCategoria').value, cargos: [cargo] });
    e.target.reset(); listo(c ? `Sumado a lo que te debe ${c.nombre}` : 'Anotado en Por cobrar');
  };

  document.addEventListener('submit', e => {
    const modo = e.target.dataset?.cbform; if (!modo) return;
    e.preventDefault();
    const c = cuenta(e.target.dataset.id), v = Object.fromEntries(new FormData(e.target)), monto = leerMonto(v.monto);
    if (!c || !(monto > 0)) return;
    if (modo === 'sumar') { c.cargos.push({ id: uid(), fecha: todayISO(), monto, concepto: v.concepto.trim() }); return listo('Sumado a lo que te debe'); }
    state.tx.push({ id: uid(), tipo: 'ingreso', fecha: v.fecha, monto, categoria: state.cats.ingreso.includes(c.categoria) ? c.categoria : state.cats.ingreso[0],
      desc: `Pago de ${c.nombre}`, medio: v.medio, cobroId: c.id, cobroCreado: true });
    const falta = saldoDe(c, state.tx);
    listo(falta ? `Pago anotado. Aún te debe ${money(falta)}` : 'Pago anotado. Ya no te debe nada');
  });

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cb]'); if (!b) return;
    const { cb: accion, id } = b.dataset;
    if (accion === 'cerrar') { abierto = null; return renderCobrar(); }
    const c = cuenta(id); if (!c) return;
    const cargo = c.cargos.find(x => x.id === b.dataset.cargo), t = state.tx.find(x => x.id === b.dataset.tx);
    if (accion === 'pago' || accion === 'sumar') { abierto = { id, modo: accion }; renderCobrar(); document.querySelector('[data-cbform] input')?.focus(); }
    else if (accion === 'usar' && t) { t.cobroId = id; listo('Descontado de lo que te debe'); }
    else if (accion === 'deshacer' && t) {
      if (t.cobroCreado && !t.correoId) { state.tx = state.tx.filter(x => x !== t); listo('Pago quitado'); }
      else { soltar(t); listo('Ya no descuenta; sigue en tus movimientos'); }
    } else if (accion === 'corregir' && cargo) {
      const v = prompt('Monto correcto (S/):', cargo.monto); if (v === null) return;
      const n = leerMonto(v); if (!(n > 0)) return toast('Monto inválido');
      cargo.monto = n; listo('Monto corregido');
    } else if (accion === 'borrar' || (accion === 'quitarCargo' && c.cargos.length === 1)) {
      if (!confirm(`¿Eliminar a ${c.nombre} de Por cobrar? Lo que ya te pagó sigue en tus movimientos.`)) return;
      state.cobrar = state.cobrar.filter(x => x !== c);
      state.tx.forEach(x => { if (x.cobroId === id) soltar(x); });
      listo('Eliminado de Por cobrar');
    } else if (accion === 'quitarCargo' && cargo) { c.cargos = c.cargos.filter(x => x !== cargo); listo('Quitado'); }
  });

  /* Ejemplo inventado para ?demo=1. */
  if (DEMO) {
    const id = uid(), hoy = todayISO();
    state.cobrar.push({ id, nombre: 'Carla Ríos Vega', categoria: 'Freelance', cargos: [{ id: uid(), fecha: hoy, monto: 150, concepto: 'Planos de su casa' }] },
      { id: uid(), nombre: 'Marco Díaz', categoria: 'Otros ingresos', cargos: [{ id: uid(), fecha: hoy, monto: 35, concepto: 'Almuerzo' }] });
    state.tx.push({ id: uid(), tipo: 'ingreso', fecha: hoy, monto: 60, categoria: 'Freelance', desc: 'Plin de Carla Rios Vega', comercio: 'Plin de Carla Rios Vega', medio: 'Yape/Plin', cuenta: 'BBVA', correoId: 'demo-cobro', cobroId: id });
  }
}
