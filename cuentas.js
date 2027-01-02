'use strict';
/* Cuánto dinero hay en cada cuenta. El usuario pone el saldo que ve en su banco y desde ahí cada movimiento lo sube o lo baja.
 * Cuenta: { id, nombre, claves, saldo, fecha, hora, vistos, contados }. claves: qué movimientos son suyos ('BCP 1234', 'BBVA', 'Efectivo').
 * vistos: movimientos de ese día que el saldo ya incluía; contados: los que el usuario pidió sumar. hora (de Lima) en que se puso el saldo:
 * el correo de un pago anterior puede leerse después, y ese pago ya estaba en el saldo del banco. state.ajenos guarda dinero que mueve una cuenta sin ser gasto ni ingreso:
 * traslados propios y pagos de personas fuera de la lista. { id, fecha, monto (con signo), cuenta o cuentaId, desc, propio?, par? } */

/* ---- Funciones puras ---- */
const porHora = typeof module !== 'undefined' ? require('./hora.js').masReciente : masReciente;
const horaMov = typeof module !== 'undefined' ? require('./hora.js').horaDe : horaDe;
const enCentimos = n => Math.round(n * 100) / 100;
const claveDe = t => t.cuenta || (t.medio === 'Efectivo' ? 'Efectivo' : '');
const cuentaDeMov = (s, t) => s.cuentas.find(c => c.id === t.cuentaId) || s.cuentas.find(c => c.claves.includes(claveDe(t)));

/* Todo lo que mueve dinero. Lo pagado con tarjeta de crédito no sale de una cuenta hasta que se paga el recibo. */
function movimientosDeDinero(s) {
  const enTx = new Set(s.tx.flatMap(t => [t.correoId, t.yapeId]).filter(Boolean));
  return [...s.tx.filter(t => t.medio !== 'Crédito').map(t => ({ t, id: t.id, correoId: t.correoId, fecha: t.fecha, desc: t.desc || t.categoria, monto: t.tipo === 'ingreso' ? t.monto : -t.monto })),
    ...s.ajenos.filter(a => !enTx.has(a.correoId) && !enTx.has(a.yapeId)).map(a => ({ ...a, t: a, ajeno: true }))];
}
const avisosDe = m => [m.id, m.correoId, m.t.yapeId].filter(Boolean);
function incluido(c, m) {
  if (m.fecha < c.fecha) return true;
  if (avisosDe(m).some(k => c.contados?.includes(k))) return false;
  const h = m.fecha === c.fecha && c.hora && horaMov(m.t);
  return avisosDe(m).some(k => c.vistos.includes(k)) || (!!h && h <= c.hora);
}

/* { saldo, lista }. La lista va desde el día en que se puso el saldo; cuenta = false si el saldo ya lo incluía. */
function estadoCuenta(s, c, hoy) {
  const lista = movimientosDeDinero(s).filter(m => m.fecha >= c.fecha && m.fecha <= hoy && cuentaDeMov(s, m.t) === c)
    .map(m => ({ ...m, cuenta: !incluido(c, m) })).sort((a, b) => porHora(a.t, b.t));
  return { lista, saldo: enCentimos(lista.reduce((a, m) => a + (m.cuenta ? m.monto : 0), c.saldo)) };
}

/* Movimientos posteriores al primer saldo que no se sabe de qué cuenta son. */
function sinCuenta(s, hoy) {
  if (!s.cuentas.length) return [];
  const primera = s.cuentas.reduce((a, c) => c.fecha < a.fecha ? c : a);
  return movimientosDeDinero(s).filter(m => m.fecha <= hoy && !incluido(primera, m) && !cuentaDeMov(s, m.t)).sort((a, b) => porHora(a.t, b.t));
}

/* Traslados entre cuentas propias de los que solo avisó un banco: falta saber la otra cuenta. */
function trasladosSueltos(s, hoy) {
  const propios = movimientosDeDinero(s).filter(m => m.ajeno && m.propio && m.fecha <= hoy), usados = new Set(propios.filter(m => m.par).map(m => m.par));
  const libres = propios.filter(m => !m.par && !usados.has(m.id)), sueltos = [];
  while (libres.length) {
    const m = libres.shift();
    const i = libres.findIndex(x => x.monto === -m.monto && cuentaDeMov(s, x) !== cuentaDeMov(s, m) && Math.abs(Date.parse(x.fecha) - Date.parse(m.fecha)) <= 86400000);
    if (i >= 0) libres.splice(i, 1);
    else { const c = cuentaDeMov(s, m); if (c && !incluido(c, m)) sueltos.push(m); }
  }
  return sueltos;
}

/* Guarda lo que los avisos dicen y no entró como movimiento. propio(x) reconoce los envíos entre cuentas del usuario. */
function anotarAjenos(s, items, propio, pareja = typeof parejaYape === 'function' ? parejaYape : () => null, unir = typeof unirYape === 'function' ? unirYape : null) {
  /* Lo recibido de otras personas se guarda siempre, porque se ve en Movimientos; lo demás, desde que hay un saldo. */
  const desde = s.cuentas.map(c => c.fecha).sort()[0] || '9999';
  const ya = new Set([...s.correo.ignorados, ...[...s.tx, ...s.ajenos].flatMap(t => [t.correoId, t.yapeId])].filter(Boolean));
  let n = 0;
  for (const x of items) {
    /* El mismo dinero contado por el aviso del BCP y por la lista de Yape es un solo apunte. */
    const monto = x.tipo === 'ingreso' ? x.monto : -x.monto;
    const doble = x.moneda === 'PEN' && !s.ajenos.some(a => a.correoId === x.id || a.yapeId === x.id) && !(/^yape-/.test(x.id) && ya.has(x.id)) && pareja(s.ajenos.filter(a => a.monto === monto && !!a.propio === !!propio(x)), x);
    if (doble) { unir(doble, x); ya.add(x.id); continue; }
    if (ya.has(x.id) || (x.fecha < desde && (x.tipo !== 'ingreso' || propio(x))) || x.medio === 'Crédito' || x.moneda !== 'PEN' || !['gasto', 'ingreso'].includes(x.tipo)) continue;
    const p = propio(x), signo = x.tipo === 'ingreso' ? 1 : -1;
    const a = { id: 'aj-' + x.id, correoId: x.id, fecha: x.fecha, monto: signo * x.monto, cuenta: x.cuenta, desc: x.desc || (p ? (signo > 0 ? 'Llegó de otra cuenta tuya' : 'Enviado a otra cuenta tuya') : 'Recibido de ' + nombreDe(x.comercio)) };
    if (p) {
      a.propio = true;
      /* Si ya se había indicado a mano la otra cuenta, el aviso del banco reemplaza ese apunte. */
      const c = cuentaDeMov(s, a), mano = c && s.ajenos.find(o => o.par && o.cuentaId === c.id && o.monto === a.monto && Math.abs(Date.parse(o.fecha) - Date.parse(a.fecha)) <= 86400000);
      if (mano) s.ajenos = s.ajenos.filter(o => o !== mano);
    }
    s.ajenos.push(a); ya.add(x.id); n++;
  }
  return n;
}
const nombreDe = c => typeof nombreComercio === 'function' ? nombreComercio(c) : c;

const horaLima = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(11, 16);
function ponerSaldo(s, c, saldo, hoy, hora = horaLima()) {
  const deHoy = movimientosDeDinero(s).filter(m => m.fecha >= hoy);
  Object.assign(c, { saldo: enCentimos(saldo), fecha: hoy, hora, contados: [], vistos: deHoy.filter(m => m.fecha === hoy).flatMap(avisosDe) });
}

if (typeof module !== 'undefined') module.exports = { estadoCuenta, sinCuenta, trasladosSueltos, anotarAjenos, ponerSaldo, cuentaDeMov };

/* ---- Conexión con app.js ---- */
if (typeof document !== 'undefined') {
  const BANCOS = ['BCP', 'BBVA', 'Interbank', 'Sip débito', 'Efectivo'];
  const abiertas = new Set();
  const dia = iso => `${iso.slice(8)}/${iso.slice(5, 7)}`;
  const cuenta = id => state.cuentas.find(c => c.id === id);
  const opciones = (vacio, sel, menos) => `<option value="">${vacio}</option>` + state.cuentas.filter(c => c.id !== menos).map(c => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.nombre)}</option>`).join('');
  const signo = n => `<span class="val ${n < 0 ? 'neg' : 'pos'}">${n < 0 ? '−' : '+'}${money(Math.abs(n))}</span>`;
  const icono = n => /efectivo/i.test(n) ? '💵' : '🏦';

  const nombreBanco = window.correoCuenta;
  window.correoCuenta = t => (t.medio !== 'Crédito' && cuentaDeMov(state, t)?.nombre) || nombreBanco?.(t) || '';
  window.cuentasAnotar = items => anotarAjenos(state, items, x => x.propio || (x.tipo === 'ingreso' ? envioPropio(x.comercio, state.correo.nombre) : esPropio(x.comercio, state.correo.nombre)));

  /* Campo Cuenta del formulario de movimientos. */
  window.cuentasCampo = t => {
    $('txCuentaCampo').hidden = !state.cuentas.length;
    $('txCuenta').innerHTML = opciones('Sin indicar', t && cuentaDeMov(state, t)?.id);
  };
  window.cuentasDeForm = t => {
    const id = $('txCuenta').value;
    if (id && cuentaDeMov(state, { ...t, cuentaId: undefined })?.id !== id) t.cuentaId = id; else delete t.cuentaId;
  };

  /* Etiquetas que traen los avisos, además de las básicas de cada banco. */
  const etiquetas = () => [...new Set(['BCP', 'BBVA', 'Efectivo', ...[...state.tx, ...state.ajenos].filter(t => t.cuenta && t.medio !== 'Crédito').map(t => t.cuenta), ...state.cuentas.flatMap(c => c.claves)])].sort();
  function pintarClaves(marcadas) {
    $('cuClaves').innerHTML = etiquetas().map(k => {
      const otra = state.cuentas.find(c => c.claves.includes(k) && c.id !== $('cuId').value);
      const texto = k === 'Efectivo' ? 'Lo que pagas en efectivo' : /\d{4}$/.test(k) ? `Tarjeta ${k}` : `${k}, avisos sin número de tarjeta`;
      return `<label class="check"><input type="checkbox" value="${esc(k)}"${marcadas.includes(k) ? ' checked' : ''}> ${esc(texto)}${otra ? ` <span class="muted">(ahora en ${esc(otra.nombre)})</span>` : ''}</label>`;
    }).join('');
  }
  function abrirForm(c, nombre = '') {
    $('cuId').value = c?.id || ''; $('cuNombre').value = c?.nombre || nombre; $('cuSaldo').value = '';
    const libres = etiquetas().filter(k => !state.cuentas.some(x => x.claves.includes(k)));
    pintarClaves(c ? c.claves : libres.filter(k => nombre && k.split(' ')[0] === nombre));
    $('cuTitulo').textContent = c ? `Actualizar ${c.nombre}` : 'Agregar cuenta';
    $('cuSaldo').required = !c; $('cuSaldo').placeholder = c ? `Ahora: ${estadoCuenta(state, c, todayISO()).saldo.toFixed(2)}` : '';
    $('cuGuardar').textContent = c ? 'Guardar' : 'Agregar'; $('cuCancelar').hidden = !c && !nombre; $('cuBorrar').hidden = !c;
    if (c || nombre) { $('cuForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('cuSaldo').focus({ preventScroll: true }); window.correoLeer?.(); }
  }

  window.renderCuentas = () => {
    const hoy = todayISO(), filas = state.cuentas.map(c => ({ c, ...estadoCuenta(state, c, hoy) })), hay = filas.length > 0;
    const total = money(enCentimos(filas.reduce((a, f) => a + f.saldo, 0)));
    const sueltos = sinCuenta(state, hoy), traslados = trasladosSueltos(state, hoy);
    $('cuTotal').textContent = $('cuResumenTotal').textContent = total;
    $('cuTotalCard').hidden = !hay; $('cuResumenLleno').hidden = !hay; $('cuResumenVacio').hidden = hay; $('cuMoverCard').hidden = filas.length < 2;
    $('cuResumenLista').innerHTML = filas.map(f => `<li>${icono(f.c.nombre)} ${esc(f.c.nombre)}<span class="val">${money(f.saldo)}</span></li>`).join('');
    $('cuLista').innerHTML = filas.map(({ c, saldo, lista }) => {
      const n = lista.filter(m => m.cuenta).length;
      return `<div class="card">
        <div class="row-between"><h3>${icono(c.nombre)} ${esc(c.nombre)}</h3><button type="button" data-cu="editar" data-id="${esc(c.id)}">Actualizar saldo</button></div>
        <p class="deuda-monto${saldo < 0 ? ' neg' : ''}">${money(saldo)}</p>
        <details data-cuenta="${esc(c.id)}"${abiertas.has(c.id) ? ' open' : ''}><summary>${n ? `${n} ${n === 1 ? 'movimiento' : 'movimientos'} desde el ${dia(c.fecha)}` : `Sin cambios desde el ${dia(c.fecha)}`}</summary>
          <ul class="legend cuenta-movs"><li>Saldo que pusiste el ${dia(c.fecha)}${c.hora ? ` a las ${esc(c.hora)}` : ''}<span class="val">${money(c.saldo)}</span></li>
          ${lista.map(m => `<li class="${m.cuenta ? '' : 'muted'}"><span>${dia(m.fecha)}${horaCorta(m.t) && ', ' + horaCorta(m.t)} · ${esc(m.desc)}${m.cuenta ? '' : ' <span class="tag">ya estaba en tu saldo</span>'}</span>${signo(m.monto)}<button class="icon" data-cu="${m.cuenta ? 'excluir' : 'contar'}" data-id="${esc(c.id)}" data-mov="${esc(m.id)}" title="${m.cuenta ? 'Ya estaba en mi saldo' : 'Contarlo'}" aria-label="${m.cuenta ? 'Ya estaba en mi saldo' : 'Contarlo'}">${m.cuenta ? '✕' : '↺'}</button></li>`).join('')}</ul>${n ? '<p class="kpi-note">Toca ✕ si un movimiento ya estaba en el saldo que pusiste. No se borra.</p>' : ''}</details>
      </div>`;
    }).join('');
    $('cuSueltos').hidden = !sueltos.length && !traslados.length;
    $('cuSueltosLista').innerHTML = [
      ...traslados.map(m => `<li><span>${dia(m.fecha)}${horaCorta(m.t) && ', ' + horaCorta(m.t)} · ${esc(m.desc)}</span>${signo(m.monto)}<select data-cutraslado="${esc(m.id)}" aria-label="Otra cuenta">${opciones(m.monto < 0 ? '¿A cuál llegó?' : '¿De cuál salió?', '', cuentaDeMov(state, m)?.id)}</select></li>`),
      ...sueltos.map(m => `<li><span>${dia(m.fecha)}${horaCorta(m.t) && ', ' + horaCorta(m.t)} · ${esc(m.desc)}</span>${signo(m.monto)}<select data-cumov="${esc(m.id)}" aria-label="Cuenta">${opciones(m.t.servicio ? '¿Con qué pagaste?' : '¿Qué cuenta?')}${m.t.servicio ? '<option value="credito">Tarjeta de crédito</option>' : ''}</select></li>`)].join('');
    const faltan = BANCOS.filter(b => !state.cuentas.some(c => c.nombre.toLowerCase().startsWith(b.toLowerCase())));
    $('cuSugeridas').innerHTML = faltan.map(b => `<button type="button" data-cu="nueva" data-nombre="${b}">+ ${b}</button>`).join('');
    for (const id of ['cuDe', 'cuA']) { const v = $(id).value; $(id).innerHTML = opciones('Elige', v); }
    if (!$('txId').value) { const v = $('txCuenta').value; window.cuentasCampo(); if (cuenta(v)) $('txCuenta').value = v; }
  };

  $('cuForm').onsubmit = e => {
    e.preventDefault();
    const nombre = $('cuNombre').value.trim(), v = $('cuSaldo').value, hoy = todayISO();
    if (!nombre || (v !== '' && !Number.isFinite(parseFloat(v)))) return;
    let c = cuenta($('cuId').value);
    if (!c && v === '') return;
    if (!c) state.cuentas.push(c = { id: uid(), claves: [], vistos: [] });
    c.nombre = nombre; c.claves = [...$('cuClaves').querySelectorAll('input:checked')].map(x => x.value);
    state.cuentas.forEach(o => { if (o !== c) o.claves = o.claves.filter(k => !c.claves.includes(k)); });
    if (v !== '') ponerSaldo(state, c, parseFloat(v), hoy);
    save(); render(); abrirForm(null); toast('Cuenta guardada'); window.correoLeer?.();
  };
  $('cuCancelar').onclick = () => abrirForm(null);
  $('cuBorrar').onclick = () => {
    const c = cuenta($('cuId').value);
    if (!c || !confirm(`¿Quitar "${c.nombre}"? Tus movimientos se mantienen.`)) return;
    state.cuentas = state.cuentas.filter(x => x !== c);
    state.tx.forEach(t => { if (t.cuentaId === c.id) delete t.cuentaId; });
    state.ajenos.forEach(a => { if (a.cuentaId === c.id && a.correoId && !a.propio) delete a.cuentaId; }); // sigue en Movimientos
    state.ajenos = state.ajenos.filter(a => a.cuentaId !== c.id);
    save(); render(); abrirForm(null);
  };
  $('cuMover').onsubmit = e => {
    e.preventDefault();
    const de = cuenta($('cuDe').value), a = cuenta($('cuA').value), monto = enCentimos(parseFloat($('cuMonto').value)), fecha = todayISO();
    if (!de || !a || de === a) return toast('Elige dos cuentas distintas');
    if (!(monto > 0)) return;
    const id = uid();
    state.ajenos.push({ id, fecha, monto: -monto, cuentaId: de.id, desc: `Pasaste a ${a.nombre}` }, { id: id + '-b', fecha, monto, cuentaId: a.id, desc: `Vino de ${de.nombre}` });
    save(); e.target.reset(); render(); toast('Dinero movido');
  };
  $('cuVer').onclick = $('cuEmpezar').onclick = () => document.querySelector('[data-tab=cuentas]').click();
  $('cuLista').addEventListener('toggle', e => { const id = e.target.dataset?.cuenta; if (id) abiertas[e.target.open ? 'add' : 'delete'](id); }, true);

  document.addEventListener('change', e => {
    const { cumov, cutraslado } = e.target.dataset || {}, c = cuenta(e.target.value);
    const conCredito = cumov && e.target.value === 'credito' && state.tx.find(t => t.id === cumov);
    if (conCredito) { conCredito.medio = 'Crédito'; save(); render(); return; } // sale de la cuenta al pagar el recibo de la tarjeta
    if (!c || !(cumov || cutraslado)) return;
    if (cumov) { const m = state.tx.find(t => t.id === cumov) || state.ajenos.find(a => a.id === cumov); if (m) m.cuentaId = c.id; }
    else {
      const m = state.ajenos.find(a => a.id === cutraslado); if (!m) return;
      state.ajenos.push({ id: 'par-' + m.id, par: m.id, propio: true, fecha: m.fecha, monto: -m.monto, cuentaId: c.id, desc: m.monto < 0 ? 'Llegó de otra cuenta tuya' : 'Enviado a otra cuenta tuya' });
    }
    save(); render();
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cu]'); if (!b) return;
    const { cu, id, mov, nombre } = b.dataset, c = cuenta(id);
    if (cu === 'nueva') return abrirForm(null, nombre);
    if (!c) return;
    if (cu === 'editar') return abrirForm(c);
    const m = estadoCuenta(state, c, todayISO()).lista.find(x => x.id === mov); if (!m) return;
    const suyos = avisosDe(m), sin = l => (l || []).filter(v => !suyos.includes(v));
    if (cu === 'excluir') { c.vistos.push(...suyos); c.contados = sin(c.contados); } else { c.vistos = sin(c.vistos); c.contados = [...sin(c.contados), ...suyos]; }
    save(); render();
  });

  /* Ejemplo inventado para ?demo=1. */
  if (DEMO) {
    const hoy = todayISO(), poner = (nombre, claves, saldo) => { const c = { id: uid(), nombre, claves, vistos: [] }; state.cuentas.push(c); ponerSaldo(state, c, saldo, hoy); return c; };
    poner('BCP', ['BCP'], 1240.5); poner('BBVA', ['BBVA'], 385); poner('Efectivo', ['Efectivo'], 90);
    state.tx.push({ id: uid(), tipo: 'gasto', fecha: hoy, monto: 4, categoria: 'Alimentación', desc: 'Bodega', medio: 'Yape/Plin', cuenta: 'BCP' }, { id: uid(), tipo: 'ingreso', fecha: hoy, monto: 80, categoria: 'Freelance', desc: 'Plin de Clases', medio: 'Yape/Plin', cuenta: 'BBVA' });
  }
  abrirForm(null); render();
}
