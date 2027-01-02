'use strict';
/* Ingresos fijos: pagos que se esperan cada semana o cada mes.
 * { id, nombre, monto, cada: 'semana' | 'mes', dia, medio, categoria, desde }. dia = 0 (domingo) a 6 si es semanal; 1 a 31 si es mensual.
 * Recibir un pago es un movimiento de state.tx con ingresoId e ingresoVence (la fecha en que tocaba). */

/* ---- Funciones puras ---- */
/* Fechas en que toca cobrar dentro de un mes (AAAA-MM), desde que se registró el ingreso. */
function fechasDe(f, mes) {
  const [y, m] = mes.split('-').map(Number), fin = new Date(Date.UTC(y, m, 0)).getUTCDate(), out = [];
  if (f.cada === 'mes') out.push(Math.min(f.dia, fin));
  else for (let d = 1; d <= fin; d++) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === f.dia) out.push(d);
  return out.map(d => `${mes}-${String(d).padStart(2, '0')}`).filter(x => x >= f.desde);
}

const cobroDe = (f, vence, tx) => tx.find(t => t.ingresoId === f.id && t.ingresoVence === vence);

/* Une los yapeos que llegan del correo con el cobro que tocaba: mismo nombre y hasta 3 días de diferencia (mensual: 10). Devuelve cuántos unió. */
function vincularCobros(s, coincide) {
  let n = 0;
  for (const t of s.tx) {
    if (t.tipo !== 'ingreso' || !t.correoId || !t.comercio || t.ingresoId || t.ingresoNo || t.cobroId) continue;
    let mejor = null;
    for (const f of s.ingresos) {
      if (!coincide(f, t.comercio)) continue;
      const margen = f.cada === 'mes' ? 10 : 3, base = Date.parse(t.fecha.slice(0, 7) + '-15');
      const meses = [-31, 0, 31].map(d => new Date(base + d * 86400000).toISOString().slice(0, 7));
      for (const v of meses.flatMap(m => fechasDe(f, m))) {
        const d = Math.abs(Date.parse(v) - Date.parse(t.fecha)) / 86400000;
        if (d <= margen && (!mejor || d < mejor.d) && !cobroDe(f, v, s.tx)) mejor = { f, v, d };
      }
    }
    if (mejor) { t.ingresoId = mejor.f.id; t.ingresoVence = mejor.v; n++; }
  }
  return n;
}

/* Ingreso de una sola vez, con suelto = true. Si el banco ya avisó ese dinero como recibido de otra persona, toma ese aviso para no sumarlo dos veces.
 * yaEnSaldo: el saldo de la cuenta, puesto ese mismo día, ya lo incluía. Devuelve el aviso que unió, si hubo. */
function agregarSuelto(s, t, yaEnSaldo, mismoBanco) {
  const usados = new Set(s.tx.flatMap(x => [x.correoId, x.yapeId]).filter(Boolean));
  const lejos = a => Math.abs(Date.parse(a.fecha) - Date.parse(t.fecha)) / 86400000;
  const aviso = s.ajenos.filter(a => a.correoId && !a.propio && a.monto === t.monto && lejos(a) <= 1 && !usados.has(a.correoId) && !usados.has(a.yapeId) && mismoBanco(s, t, a.cuenta))
    .sort((a, b) => lejos(a) - lejos(b))[0];
  for (const k of ['correoId', 'yapeId', 'bancoId', 'cuenta']) if (aviso?.[k]) t[k] = aviso[k];
  t.suelto = true; s.tx.push(t);
  const c = s.cuentas.find(c => c.id === t.cuentaId);
  if (yaEnSaldo && c && c.fecha === t.fecha) c.vistos.push(t.id);
  return aviso;
}

if (typeof module !== 'undefined') module.exports = { agregarSuelto, fechasDe, cobroDe, vincularCobros };

/* ---- Conexión con app.js ---- */
if (typeof document !== 'undefined') {
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const corta = iso => `${iso.slice(8)}/${iso.slice(5, 7)}`;
  const fijo = id => state.ingresos.find(f => f.id === id);

  window.ingresosVincular = () => { if (state.ingresos.length && vincularCobros(state, (f, de) => esPagador(f.nombre, de))) save(); };

  window.renderIngresos = () => {
    fillCats($('inCategoria'), 'ingreso', $('inCategoria').value);
    const hoy = todayISO(), ing = monthTx().filter(t => t.tipo === 'ingreso');
    const cobros = state.ingresos.flatMap(f => fechasDe(f, month).map(vence => ({ f, vence, t: cobroDe(f, vence, state.tx) }))).sort((a, b) => a.vence.localeCompare(b.vence));
    const falta = cobros.filter(c => !c.t).reduce((a, c) => a + c.f.monto, 0);
    pintarSuelto(ing);
    $('inTotal').innerHTML = `Recibiste este mes <strong>${money(sum(ing))}</strong>${falta ? ` <span class="muted">y tienes ${money(falta)} sin marcar como recibido</span>` : ''}`;
    $('inBody').innerHTML = cobros.map(({ f, vence, t }) => `
      <tr>
        <td>${corta(vence)}</td>
        <td class="desc">${esc(f.nombre)}</td>
        <td class="num pos">${money(t ? t.monto : f.monto)}</td>
        <td>${t ? `<span class="badge ok">✓ Recibido${t.fecha === vence ? '' : ` el ${corta(t.fecha)}`}</span>${t.correoId ? '<span class="tag">del correo</span>' : '<span class="tag">sin correo</span>'}`
          : vence <= hoy ? `<button class="primary" data-in="recibir" data-id="${esc(f.id)}" data-vence="${vence}">Lo recibí</button>` : '<span class="muted">Aún no toca</span>'}${t ? `<button class="icon" data-in="deshacer" data-id="${esc(t.id)}" title="Deshacer" aria-label="Deshacer">↺</button>` : ''}</td>
      </tr>`).join('');
    if (document.activeElement !== $('inPagadores')) $('inPagadores').value = state.correo.pagadores.join(', ');
    if (document.activeElement !== $('inDesdeCorreo')) $('inDesdeCorreo').value = state.correo.ingresosDesde;
    $('inTabla').hidden = !cobros.length;
    $('inVacio').hidden = cobros.length > 0;
    $('inLista').innerHTML = state.ingresos.map(f => `<li>${catIcon(f.categoria)} ${esc(f.nombre)}: ${f.cada === 'mes' ? `cada mes, el día ${f.dia}` : `cada ${DIAS[f.dia]}`}
      <span class="val">${money(f.monto)}</span><button class="icon" data-in="monto" data-id="${esc(f.id)}" title="Cambiar monto" aria-label="Cambiar monto">✎</button><button class="icon" data-in="borrar" data-id="${esc(f.id)}" title="Eliminar" aria-label="Eliminar">✕</button></li>`).join('');
  };

  /* Ingreso de una sola vez. */
  const EFECTIVO = 'efectivo', enEfectivo = c => c.claves.includes('Efectivo');
  const cuentaSuelto = () => state.cuentas.find(c => c.id === $('unicCuenta').value);
  function preguntarSaldo() {
    const c = cuentaSuelto(), mismo = !!c && c.fecha === $('unicFecha').value;
    $('unicYaCampo').hidden = !mismo; if (!mismo) $('unicYa').checked = false;
    else $('unicYaTexto').textContent = `El saldo que pusiste en ${c.nombre} ese día${c.hora ? ` a las ${c.hora}` : ''} ya incluía este dinero`;
  }
  function pintarSuelto(ing) {
    const antes = $('unicCuenta').value, cats = $('unicCategoria');
    $('unicCuenta').innerHTML = '<option value="">Elige</option>' + state.cuentas.map(c => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('')
      + (state.cuentas.some(enEfectivo) ? '' : `<option value="${EFECTIVO}">Efectivo</option>`) + '<option value="otra">Otra cuenta</option>';
    $('unicCuenta').value = antes; if ($('unicCuenta').selectedIndex < 0) $('unicCuenta').value = '';
    fillCats(cats, 'ingreso', cats.value || (state.cats.ingreso.includes('Otros ingresos') ? 'Otros ingresos' : ''));
    preguntarSaldo();
    const otros = ing.filter(t => !t.ingresoId && !t.cobroId).sort(masReciente);
    $('unicDelMes').hidden = !otros.length;
    $('unicLista').innerHTML = otros.map(t => `<li>${catIcon(t.categoria)} ${corta(t.fecha)} · ${esc(t.desc || t.categoria)}<span class="val">${money(t.monto)}</span><button class="icon" data-act="deleteTx" data-id="${esc(t.id)}" title="Eliminar" aria-label="Eliminar">✕</button></li>`).join('');
  }
  $('unicCuenta').onchange = $('unicFecha').onchange = preguntarSaldo;
  $('unicForm').onsubmit = e => {
    e.preventDefault();
    const monto = Math.round(parseFloat($('unicMonto').value) * 100) / 100, desc = $('unicDesc').value.trim(), fecha = $('unicFecha').value, c = cuentaSuelto();
    if (!desc || !fecha || !(monto > 0) || !$('unicCuenta').value) return;
    const t = { id: uid(), tipo: 'ingreso', fecha, monto, categoria: $('unicCategoria').value, desc, medio: $('unicCuenta').value === EFECTIVO || (c && enEfectivo(c)) ? 'Efectivo' : 'Transferencia', ...(c && { cuentaId: c.id }) };
    const aviso = agregarSuelto(state, t, $('unicYa').checked, mismoBanco);
    save(); e.target.reset(); $('unicFecha').value = todayISO(); render();
    toast(aviso ? `Ingreso registrado. Es el que el banco avisó: ${aviso.desc}` : c && fecha < c.fecha ? `Ingreso registrado. El saldo de ${c.nombre} no cambia: lo pusiste después de esa fecha` : 'Ingreso registrado');
  };

  function campos() {
    const mes = $('inCada').value === 'mes';
    $('inDiaMes').hidden = !mes; $('inDiaMes').querySelector('input').disabled = !mes;
    $('inDiaSemana').hidden = mes;
  }
  $('inPagadores').onchange = e => { state.correo.pagadores = e.target.value.split(',').map(x => x.trim()).filter(Boolean); correoReleer(); toast('Lista guardada'); };
  $('inDesdeCorreo').onchange = e => { if (e.target.value) { state.correo.ingresosDesde = e.target.value; correoReleer(); toast('Fecha guardada'); } };
  $('inCada').onchange = campos;
  $('inForm').onsubmit = e => {
    e.preventDefault();
    const cada = $('inCada').value, monto = Math.round(parseFloat($('inMonto').value) * 100) / 100, nombre = $('inNombre').value.trim();
    if (!nombre || !(monto > 0) || !$('inDesde').value) return;
    state.ingresos.push({ id: uid(), nombre, monto, cada, dia: cada === 'mes' ? Math.min(31, Math.max(1, parseInt($('inDia').value, 10) || 1)) : +$('inSemana').value,
      medio: $('inMedio').value, categoria: $('inCategoria').value, desde: $('inDesde').value });
    save(); e.target.reset(); $('inDesde').value = todayISO(); campos(); render(); correoReleer(); toast('Ingreso fijo guardado');
  };

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-in]'); if (!b) return;
    const { in: accion, id, vence } = b.dataset, f = fijo(id);
    if (accion === 'recibir') {
      if (!f || cobroDe(f, vence, state.tx)) return;
      const v = prompt(`¿Cuánto recibiste de "${f.nombre}"? Si hubo un extra, súmalo (S/):`, f.monto); if (v === null) return;
      const monto = Math.round(parseFloat(v) * 100) / 100; if (!(monto > 0)) return toast('Monto inválido');
      state.tx.push({ id: uid(), tipo: 'ingreso', fecha: vence, monto, categoria: f.categoria, desc: f.nombre, medio: f.medio, ingresoId: f.id, ingresoVence: vence });
      toast('Ingreso registrado');
    } else if (accion === 'deshacer') {
      const t = state.tx.find(x => x.id === id); if (!t) return;
      if (t.correoId) { delete t.ingresoId; delete t.ingresoVence; t.ingresoNo = true; toast('Separado; sigue en tus movimientos'); }
      else { state.tx = state.tx.filter(x => x !== t); toast('Ingreso quitado'); }
    } else if (accion === 'monto') {
      const v = prompt(`Nuevo monto para "${f.nombre}" (S/):`, f.monto); if (v === null) return;
      const n = Math.round(parseFloat(v) * 100) / 100; if (!(n > 0)) return toast('Monto inválido');
      f.monto = n;
    } else if (accion === 'borrar') {
      if (!confirm(`¿Eliminar "${f.nombre}"? Lo que ya recibiste sigue en tus movimientos.`)) return;
      state.ingresos = state.ingresos.filter(x => x !== f);
      state.tx.forEach(t => { if (t.ingresoId === id) { delete t.ingresoId; delete t.ingresoVence; } });
    }
    save(); render();
  });

  /* Ejemplo inventado para ?demo=1. */
  if (DEMO) state.ingresos.push({ id: uid(), nombre: 'Clases particulares', monto: 80, cada: 'semana', dia: 5, medio: 'Yape/Plin', categoria: 'Freelance', desde: todayISO().slice(0, 7) + '-01' });
  $('inDesde').value = $('unicFecha').value = todayISO(); campos(); render();
}
