'use strict';
/* Plan para pagar las deudas: cruza el saldo de Cuentas con lo que vence y lo que se espera recibir, y dice cuánto pagar y cuánto se puede gastar por día.
 * Solo aconseja: nunca crea movimientos. state.plan = { diario, esperados: [{ id, nombre, monto, fecha }] }. */
(() => {
  const nodo = typeof module !== 'undefined';
  const otros = nodo ? { ...require('./deudas.js'), ...require('./cuentas.js'), ...require('./ingresos.js'), ...require('./cobrar.js') }
    : { estadoDeuda, cuotasDe, nombreCoincide, estadoCuenta, fechasDe, cobroDe, saldoDe };

  /* ---- Funciones puras ---- */
  const r2 = n => Math.round(n * 100) / 100;
  const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const sumar = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
  const finDeMes = iso => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).toISOString().slice(0, 10);
  const total = l => r2(l.reduce((a, x) => a + x.monto, 0));
  const palabras = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(p => p.length >= 4);
  const parecidos = (a, b) => palabras(a).some(p => palabras(b).includes(p));

  /* Hasta fin de mes; si faltan menos de 10 días, hasta el fin del siguiente. */
  function limitePlan(hoy) {
    const fin = finDeMes(hoy);
    return dias(hoy, fin) >= 10 ? fin : finDeMes(sumar(fin, 1));
  }
  const mesesEntre = (a, b) => { const out = []; for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = sumar(finDeMes(m + '-01'), 1).slice(0, 7)) out.push(m); return out; };

  /* Todo lo que vence hasta fin. minimo: lo menos que acepta una tarjeta, null si no se sabe. faltan: recibos sin monto. */
  function porPagar(s, hoy, fin, subs) {
    const out = [], faltan = [], sinFecha = [], poner = x => { if (x.monto > 0 && x.vence <= fin) out.push({ ...x, fecha: x.vence < hoy ? hoy : x.vence }); };
    for (const d of s.deudas) {
      const e = otros.estadoDeuda(d, s.tx, hoy);
      if (d.tipo === 'prestamo') { otros.cuotasDe(d, s.tx).filter(c => !c.pagada).forEach(c => poner({ tipo: 'prestamo', nombre: d.nombre, monto: c.monto, vence: c.vence })); continue; }
      if (d.tipo === 'persona') { if (d.vence) poner({ tipo: 'persona', nombre: d.nombre, monto: e.saldo, vence: d.vence }); else if (e.saldo) sinFecha.push({ nombre: d.nombre, monto: e.saldo }); continue; }
      const r = e.recibo;
      if (r.monto === null || e.nuevoCiclo) faltan.push(d.nombre);
      poner({ tipo: 'tarjeta', nombre: d.nombre, monto: r.falta || 0, vence: r.vence, minimo: r.minimo === undefined ? null : Math.min(r.falta || 0, Math.max(0, r2(r.minimo - r.pagado))) });
      if (e.completo) poner({ tipo: 'estimado', nombre: d.nombre, monto: r2(e.saldo - (r.falta || 0)), vence: e.proximo }); // comprado después del cierre
    }
    const fijos = s.fijos.filter(f => !s.deudas.some(d => d.tipo !== 'persona' && otros.nombreCoincide(d, f.nombre)));
    for (const f of fijos) for (const m of mesesEntre(hoy, fin)) {
      if (!s.tx.some(t => t.fijoId === f.id && t.fecha.startsWith(m))) poner({ tipo: 'fijo', nombre: f.nombre, monto: f.monto, vence: `${m}-${String(Math.min(f.dia, +finDeMes(m + '-01').slice(8))).padStart(2, '0')}` });
    }
    for (const x of subs) if (x.vence >= hoy && !fijos.some(f => parecidos(f.nombre, x.nombre))) poner({ tipo: 'suscripcion', ...x });
    return { lista: out.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.vence.localeCompare(b.vence)), faltan, sinFecha };
  }

  /* Ingresos fijos que aún no llegan y los anotados para el plan. Lo que tocaba antes de hoy no se da por seguro. */
  const porRecibir = (s, hoy, fin) => [
    ...s.ingresos.flatMap(f => mesesEntre(hoy, fin).flatMap(m => otros.fechasDe(f, m)).filter(v => v >= hoy && v <= fin && !otros.cobroDe(f, v, s.tx)).map(fecha => ({ nombre: f.nombre, monto: f.monto, fecha }))),
    ...(s.plan?.esperados || []).filter(x => x.fecha > hoy && x.fecha <= fin),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));

  /* Gasto diario del último mes que sale de las cuentas, sin gastos fijos, deudas ni suscripciones. */
  function gastoDiario(s, hoy) {
    const desde = sumar(hoy, -30), tx = s.tx.filter(t => t.tipo === 'gasto' && t.fecha >= desde && t.fecha < hoy);
    if (!tx.length) return 0;
    const n = dias(tx.reduce((a, t) => t.fecha < a ? t.fecha : a, hoy), hoy);
    return r2(total(tx.filter(t => t.medio !== 'Crédito' && !t.fijoId && !t.deudaId && !['Deudas', 'Suscripciones'].includes(t.categoria))) / n);
  }

  /* estado: 'sinSaldo', 'libre' (no vence nada), 'alcanza', 'tarde' (el dinero llega después de un vencimiento) o 'falta'. */
  function planDeudas(s, hoy, subs = []) {
    const fin = limitePlan(hoy), { lista: pagos, faltan, sinFecha } = porPagar(s, hoy, fin, subs), ingresos = porRecibir(s, hoy, fin);
    const saldo = r2(s.cuentas.reduce((a, c) => a + otros.estadoCuenta(s, c, hoy).saldo, 0)), diario = s.plan?.diario || 0;
    const base = { hoy, fin, saldo, diario, pagos, ingresos, faltan, sinFecha, totalPagos: total(pagos), totalIngresos: total(ingresos), habitual: gastoDiario(s, hoy), teDeben: r2(s.cobrar.reduce((a, c) => a + otros.saldoDe(c, s.tx), 0)) };
    if (!s.cuentas.length) return { ...base, estado: 'sinSaldo' };
    const entra = f => total(ingresos.filter(x => x.fecha <= f)), vence = f => total(pagos.filter(x => x.fecha <= f));
    const fechas = [...new Set(pagos.map(p => p.fecha))], libre = f => saldo + entra(f) - vence(f);
    /* Cuánto se puede gastar por día sin quedar corto en ninguna fecha: manda la más apretada. */
    const topes = [...new Set([...fechas, fin])].map(f => ({ hasta: f, monto: Math.floor(libre(f) / (dias(hoy, f) + 1) * 100) / 100 }));
    const porDia = topes.reduce((a, t) => t.monto < a.monto ? t : a);
    const sobra = f => r2(libre(f) - diario * (dias(hoy, f) + 1));
    const peor = Math.min(0, ...fechas.map(sobra)), estado = !pagos.length ? 'libre' : peor >= 0 ? 'alcanza' : sobra(fin) >= 0 ? 'tarde' : 'falta';
    /* Si no alcanza: primero lo que no acepta pagos parciales y el mínimo de las tarjetas; a la tarjeta va el resto,
     * guardando lo del día a día hasta el próximo ingreso (o una semana, si no hay ninguno). */
    const esencial = p => p.tipo === 'tarjeta' ? p.minimo ?? 0 : p.monto;
    for (const p of pagos) p.pagar = estado === 'alcanza' ? p.monto : esencial(p);
    if (estado !== 'alcanza') for (const p of pagos.filter(p => p.tipo === 'tarjeta')) {
      const entrada = ingresos.find(x => x.fecha > p.fecha), prox = entrada ? sumar(entrada.fecha, -1) : sumar(p.fecha, 7);
      const queda = f => saldo + entra(f) - r2(pagos.filter(x => x.fecha <= f).reduce((a, x) => a + x.pagar, 0)) - diario * (Math.min(dias(hoy, f), dias(hoy, prox)) + 1);
      const tope = Math.min(...[prox, ...fechas.filter(f => f >= p.fecha)].map(queda));
      p.pagar = r2(p.pagar + Math.max(0, Math.min(p.monto - p.pagar, tope)));
    }
    for (const p of pagos) p.cubierto = r2(saldo + entra(p.fecha) - pagos.filter(x => x.fecha <= p.fecha).reduce((a, x) => a + x.pagar, 0)) >= 0;
    return { ...base, estado, falta: r2(0 - peor), faltaEl: fechas.find(f => sobra(f) === peor), porDia: { ...porDia, monto: Math.max(0, porDia.monto) }, alFinal: r2(libre(fin)) };
  }

  if (nodo) { module.exports = { planDeudas, limitePlan, gastoDiario }; return; }

  /* ---- Conexión con app.js ---- */
  const corta = iso => new Date(iso + 'T12:00').toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').replace(',', '');
  const ICONO = { persona: '🤝', prestamo: '🏦', tarjeta: '💳', estimado: '💳', fijo: '📌', suscripcion: '📺' };
  /* Suscripciones que se cobran de una cuenta. Las de la tarjeta de crédito ya llegan en su recibo. */
  const suscripciones = hoy => (window.suscripcionesVivas?.(hoy) || []).filter(f => state.tx.find(t => t.id === f.id)?.medio !== 'Crédito')
    .map(f => ({ nombre: f.nombre, vence: f.proximo, monto: f.moneda === 'PEN' ? f.monto : f.moneda === 'USD' && state.correo.tc > 0 ? r2(f.monto * state.correo.tc) : 0 }));

  function consejos(p) {
    const out = [], pon = t => out.push(t), tarjetas = p.pagos.filter(x => x.tipo === 'tarjeta' && x.pagar < x.monto), vencidas = p.pagos.filter(x => x.vence < p.hoy && x.tipo !== 'fijo');
    if (vencidas.length) pon(`Ponte al día primero con ${vencidas.map(x => `<b>${esc(x.nombre)}</b>`).join(' y ')}: ya venció.`);
    const atrasos = p.pagos.filter(x => x.vence < p.hoy && x.tipo === 'fijo');
    if (atrasos.length) pon(`${atrasos.map(x => esc(x.nombre)).join(' y ')} figura sin pagar este mes. Si ya lo pagaste, márcalo en Gastos fijos.`);
    for (const x of tarjetas) {
      const despues = p.ingresos.find(i => i.fecha > x.fecha), minimo = x.minimo === null ? 'nunca menos del pago mínimo de tu recibo' : `el mínimo es ${money(x.minimo)}`;
      pon(`A <b>${esc(x.nombre)}</b> págale ${x.pagar > 0 ? money(x.pagar) : 'lo que puedas'} hasta el ${corta(x.fecha)} (${minimo}). Quedarían ${money(r2(x.monto - x.pagar))}, que pueden generar intereses${despues ? `: abónalos apenas recibas lo del ${corta(despues.fecha)}` : ''}. No compres con esa tarjeta hasta ponerte al día.`);
    }
    if (p.teDeben > 0 && p.falta > 0) pon(`Te deben ${money(p.teDeben)}. Cobrarlo ${p.teDeben >= p.falta ? 'cubre lo que te falta' : 'reduce lo que te falta'}.`);
    const recortes = (window.recortesPosibles?.() || []).filter(x => x.mes > 0).slice(0, 3);
    if (recortes.length && p.estado !== 'libre') pon(`En los últimos 30 días se fueron ${recortes.map(x => `${money(x.mes)} en ${esc(x.nombre)}`).join(', ')}. Con la mitad ahorrarías unos ${money(r2(recortes.reduce((a, x) => a + x.mes, 0) / 2))} al mes.`);
    if (p.estado === 'alcanza') pon(`Gasta como máximo <b>${money(p.porDia.monto)} por día</b> hasta el ${corta(p.porDia.hasta)}${p.habitual > p.porDia.monto ? `. Vienes gastando ${money(p.habitual)}, así que tendrías que bajar` : p.habitual ? `. Vienes gastando ${money(p.habitual)}, vas bien` : ''}.`);
    else if (p.falta > 0 && p.habitual) pon(`Vienes gastando unos ${money(p.habitual)} por día. Cada sol que no gastes antes de la fecha de pago reduce lo que falta.`);
    if (!p.ingresos.length && p.estado !== 'libre') pon('No hay ingresos previstos en este plan. Si esperas uno, agrégalo abajo y se recalcula.');
    for (const x of p.sinFecha) pon(`A <b>${esc(x.nombre)}</b> le debes ${money(x.monto)} sin fecha de pago, así que no entra en este cálculo. ${p.estado === 'falta' || p.estado === 'tarde' ? 'Paga primero lo que vence' : 'Cuando acuerden un día, ponlo abajo en Poner fecha'}.`);
    if (p.faltan.length) pon(`Falta el recibo actual de ${p.faltan.map(esc).join(' y ')}: ponlo en su tarjeta, más abajo.`);
    return out;
  }
  const titular = p => ({
    libre: ['ok', 'Sin pagos pendientes', `No vence nada hasta el ${corta(p.fin)}.`],
    alcanza: ['ok', 'Te alcanza', `Tienes ${money(p.saldo)}${p.totalIngresos ? `, esperas ${money(p.totalIngresos)}` : ''} y hasta el ${corta(p.fin)} debes pagar ${money(p.totalPagos)}.`],
    tarde: ['ojo', 'El dinero llega tarde', `El ${corta(p.faltaEl)} te faltarían ${money(p.falta)}, aunque después alcanza con lo que esperas recibir.`],
    falta: ['mal', `Te faltan ${money(p.falta)}`, `Es lo que falta para pagar todo lo que vence hasta el ${corta(p.faltaEl)}${p.diario ? `, guardando ${money(p.diario)} por día para vivir` : ''}. Hoy tienes ${money(p.saldo)}${p.totalIngresos ? ` y esperas recibir ${money(p.totalIngresos)} hasta el ${corta(p.fin)}` : ''}.`],
  })[p.estado];

  window.renderPlan = () => {
    const hoy = todayISO(), hay = state.deudas.some(d => { const e = otros.estadoDeuda(d, state.tx, hoy); return !e.fin && (d.tipo !== 'tarjeta' || e.saldo > 0 || e.recibo.monto === null); });
    $('plCard').hidden = !hay; $('plResumen').hidden = true;
    if (!hay) return;
    const p = planDeudas(state, hoy, suscripciones(hoy)), sin = p.estado === 'sinSaldo';
    $('plSinSaldo').hidden = !sin; $('plLleno').hidden = sin;
    if (sin) return;
    const [clase, etiqueta, texto] = titular(p);
    $('plEstado').className = 'badge ' + clase; $('plEstado').textContent = etiqueta; $('plTexto').textContent = texto;
    $('plResumen').hidden = false; $('plResumen').innerHTML = `<span class="badge ${clase}">${esc(etiqueta)}</span> <button type="button" id="plVer">Ver mi plan</button>`;
    const filas = [...p.ingresos.map(x => ({ ...x, entra: true })), ...p.pagos].sort((a, b) => a.fecha.localeCompare(b.fecha) || !!b.entra - !!a.entra);
    $('plFechas').innerHTML = filas.map(x => `<li><span>${x.entra ? '💰' : ICONO[x.tipo]} <b>${corta(x.entra ? x.fecha : x.vence)}</b> · ${esc(x.nombre)}${x.tipo === 'estimado' ? ' <span class="tag">aprox., siguiente recibo</span>' : ''}${x.entra || x.pagar === x.monto ? '' : ` <span class="tag">recibo de ${money(x.monto)}</span>`}${x.entra || x.cubierto ? '' : ' <span class="tag">no alcanza</span>'}</span><span class="val ${x.entra ? 'pos' : ''}">${x.entra ? '+' + money(x.monto) : x.pagar > 0 ? money(x.pagar) : 'lo que puedas'}</span></li>`).join('');
    $('plConsejos').innerHTML = consejos(p).map(c => `<li>${c}</li>`).join('');
    if (document.activeElement !== $('plDiario')) $('plDiario').value = p.diario || '';
    $('plDiario').placeholder = p.habitual ? `Vienes gastando ${p.habitual.toFixed(2)}` : 'Ej. 15';
    $('plEsperados').innerHTML = state.plan.esperados.filter(x => x.fecha > hoy).map(x => `<li><span>${corta(x.fecha)} · ${esc(x.nombre)}</span><span class="val">${money(x.monto)}</span><button class="icon" type="button" data-pl="${esc(x.id)}" title="Quitar" aria-label="Quitar">✕</button></li>`).join('');
  };

  const ir = tab => document.querySelector(`.tabs [data-tab=${tab}]`).click();
  $('plCuentas').onclick = () => ir('cuentas');
  $('plResumen').addEventListener('click', e => { if (e.target.id === 'plVer') { ir('deudas'); $('plCard').scrollIntoView({ block: 'start' }); } });
  $('plDiario').onchange = e => { const n = r2(parseFloat(e.target.value)); state.plan.diario = n > 0 ? n : 0; save(); render(); };
  $('plForm').onsubmit = e => {
    e.preventDefault();
    const nombre = $('plNombre').value.trim(), monto = r2(parseFloat($('plMonto').value)), fecha = $('plFecha').value;
    if (!nombre || !(monto > 0) || !fecha) return;
    if (fecha <= todayISO()) return toast('Pon una fecha futura. Lo que ya recibiste va en tu saldo');
    state.plan.esperados = state.plan.esperados.filter(x => x.fecha > todayISO());
    state.plan.esperados.push({ id: uid(), nombre, monto, fecha });
    save(); e.target.reset(); render(); toast(fecha > limitePlan(todayISO()) ? 'Guardado. Entrará en el plan de ese mes' : 'Plan actualizado');
  };
  $('plEsperados').addEventListener('click', e => {
    const id = e.target.closest('[data-pl]')?.dataset.pl; if (!id) return;
    state.plan.esperados = state.plan.esperados.filter(x => x.id !== id); save(); render();
  });
  render();
})();
