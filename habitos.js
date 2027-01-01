'use strict';
/* En qué se va el dinero del día a día: gastos hormiga, snacks, salidas a comer, entretenimiento y pareja.
 * Los avisos dicen el lugar y el monto, no el producto. Lo que no se puede deducir se pregunta una vez por lugar y se recuerda.
 * Es otra forma de ver los mismos gastos: no cambia su categoría ni crea movimientos.
 * state.habitos = { tope, pareja: nombre, reglas: { lugar: destino }, grupos: [{ id, nombre }] creados por el usuario, nombres: { destino: nombre que le puso }, hormiga: { destino: si cuenta como gasto hormiga } };
 * tope: en una tienda, hasta ese monto es un snack y lo demás es mercado. en un movimiento, t.destino (anotados a mano) y t.pareja (true o false). */
(() => {
  const nodo = typeof module !== 'undefined';
  const reconoce = nodo ? require('./correo.js').esPagador : esPagador;

  const SERVICIO = nodo ? require('./suscripciones.js').SERVICIO : window.SERVICIO_SUSCRIPCION;

  const DESTINOS = {
    snacks: ['🥤', 'Agua, refrescos y snacks', '#f97316'],
    comer: ['🍔', 'Salir a comer', '#dc2626'],
    ocio: ['🎬', 'Entretenimiento', '#db2777'],
    suscripciones: ['📺', 'Suscripciones', '#7c3aed'],
    mercado: ['🛒', 'Mercado y casa', '#16a34a'],
    parqueo: ['🅿️', 'Parqueo', '#2563eb'],
    gasolina: ['⛽', 'Gasolina', '#ca8a04'],
    movil: ['🚌', 'Transporte', '#0891b2'],
    otros: ['📦', 'Otros', '#64748b'],
  };
  /* Los grupos que crea el usuario van antes de "Otros". Sus nombres se guardan con sus datos, no en el código. */
  const destinosDe = h => {
    const { otros, ...fijos } = Object.fromEntries(Object.entries(DESTINOS).map(([k, [i, n, c]]) => [k, [i, h.nombres?.[k] || n, c]]));
    return { ...fijos, ...Object.fromEntries((h.grupos || []).map(g => [g.id, ['🏷️', g.nombre, '#7c3aed']])), otros };
  };
  const esHormiga = (h, k) => h.hormiga && Object.hasOwn(h.hormiga, k) ? h.hormiga[k] : ['snacks', 'comer'].includes(k);
  const APARTE = ['Deudas', 'Publicidad', 'Vivienda', 'Servicios'];
  const POR_CATEGORIA = { 'Suscripciones': 'suscripciones', 'Transporte': 'movil', 'Entretenimiento': 'ocio', 'Salud': 'otros', 'Educación': 'otros', 'Ropa': 'otros' };
  /* Van antes que la categoría, porque el banco y la app los guardan como Transporte. */
  const AUTO = [
    [SERVICIO, 'suscripciones'],
    [/APPARKA|ESTACIONAMIENTO|\b(PARKING|PARQUEO|COCHERA|PLAYA DE EST)/, 'parqueo'],
    [/^E ?S |ESTACION DE SERV|\b(GRIFO|GASOLINA|COMBUSTIBLE|PRIMAX|REPSOL|PETROPERU)/, 'gasolina'],
  ];
  const TEXTO = [
    [/\b(CINE|CINEPLANET|CINEMARK|STEAM|PLAYSTATION|DISCOTECA|KARAOKE|CONCIERTO)/, 'ocio'],
    [/\b(AGUA|GASEOSA|REFRESCO|BEBIDA|SNACK|GALLETA|CHOCOLATE|GOLOSINA|PAPITAS|HELADO|VENDOMATICA)/, 'snacks'],
    [/\b(KFC|BEMBOS|BURGER|PIZZA|POLLER|RESTAUR|CHIFA|CEVICH|CAFE|STARBUCKS|HELADER|PARRILL|SANGUCH|RAPPI|FAST ?FOOD|PEDIDOSYA|DELIVERY|ALMUERZO|CENA\b|DESAYUNO|MENU\b)/, 'comer'],
    [/MARKET|MAXIAHORRO|\b(BODEGA|TAMBO|OXXO|PANADER|TOTTUS|PLAZA ?VEA|METRO\b|WONG|MAKRO|SUPERMERCADO)/, 'tienda'],
  ];

  /* ---- Funciones puras ---- */
  const limpio = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const suma = l => Math.round(l.reduce((a, t) => a + t.monto, 0) * 100) / 100;
  const lugar = t => t.comercio || t.desc || t.categoria;
  const esPersona = t => !!t.persona || /^Plin a /.test(t.comercio || '');

  /* Lo fijo y las deudas ya tienen su sección. Una suscripción pagada como gasto fijo sí entra: es un solo movimiento. */
  const diarios = (s, mes) => s.tx.filter(t => t.tipo === 'gasto' && t.fecha.startsWith(mes) && (!t.fijoId || t.categoria === 'Suscripciones') && !t.deudaId && !APARTE.includes(t.categoria));

  /* Meses con gastos del día a día, del más reciente al más antiguo. */
  const mesesConGastos = s => [...new Set(diarios(s, '').map(t => t.fecha.slice(0, 7)))].sort().reverse();

  /* { d: destino o null si no se sabe, probable: deducido por el tipo de tienda y el monto }. En una tienda, lo chico suele ser un antojo. */
  function destinoDe(t, h) {
    const tienda = probable => ({ d: t.monto <= h.tope ? 'snacks' : 'mercado', probable });
    const regla = t.destino || (t.comercio && Object.hasOwn(h.reglas, t.comercio) ? h.reglas[t.comercio] : null);
    if (regla === 'tienda') return tienda(false);
    if (regla && Object.hasOwn(destinosDe(h), regla)) return { d: regla, probable: false };
    const auto = !esPersona(t) && AUTO.find(([re]) => re.test(limpio(lugar(t))))?.[1];
    if (auto) return { d: auto, probable: false };
    if (Object.hasOwn(POR_CATEGORIA, t.categoria)) return { d: POR_CATEGORIA[t.categoria], probable: false };
    if (!esPersona(t)) {
      const x = TEXTO.find(([re]) => re.test(limpio(lugar(t))))?.[1];
      if (x) return x === 'tienda' ? tienda(true) : { d: x, probable: false };
    }
    return { d: ['Alimentación', 'Otros'].includes(t.categoria) ? null : 'otros', probable: false };
  }

  /* Lo enviado a la pareja se reconoce por nombre y apellido; una salida juntos se marca en esa compra. */
  function esDePareja(t, h) {
    if (typeof t.pareja === 'boolean') return t.pareja;
    return h.pareja.trim().split(/\s+/).length >= 2 && !!t.comercio && reconoce(h.pareja, t.comercio.replace(/^Plin a /, ''));
  }

  const porLugar = l => {
    const m = new Map();
    for (const t of l) m.set(lugar(t), [...(m.get(lugar(t)) || []), t]);
    return [...m].map(([nombre, tx]) => ({ nombre, tx, total: suma(tx), veces: tx.length })).sort((a, b) => b.total - a.total || b.veces - a.veces);
  };

  /* hastaDia: para comparar un mes en curso con los mismos días del anterior. */
  function analizar(s, mes, hastaDia = 31) {
    const h = s.habitos, filas = diarios(s, mes).filter(t => Number(t.fecha.slice(8)) <= hastaDia).map(t => ({ t, ...destinoDe(t, h), pareja: esDePareja(t, h) }));
    const de = f => filas.filter(f).map(x => x.t);
    /* Hormiga es lo que está en las etiquetas que el usuario eligió, sin importar el monto. Cada compra está en una sola. */
    const claveHormiga = x => x.pareja && esPersona(x.t) ? 'pareja' : x.d || 'dudas';
    const porEtiqueta = Object.fromEntries([...Object.keys(destinosDe(h)), 'dudas', 'pareja'].map(k => [k, suma(de(x => claveHormiga(x) === k))]));
    const hormiga = de(x => esHormiga(h, claveHormiga(x)));
    const grupos = Object.fromEntries(Object.keys(destinosDe(h)).map(d => {
      const tx = de(x => x.d === d && !(x.pareja && esPersona(x.t)));
      return [d, { tx, total: suma(tx), probable: suma(de(x => x.d === d && x.probable)) }];
    }));
    const pareja = de(x => x.pareja), dudas = de(x => !x.d && !x.pareja);
    return { total: suma(de(() => true)), veces: filas.length, hormiga: { tx: hormiga, total: suma(hormiga), lugares: porLugar(hormiga), porEtiqueta }, grupos,
      pareja: { tx: pareja, total: suma(pareja), enviado: suma(pareja.filter(esPersona)) }, dudas: { total: suma(dudas), lugares: porLugar(dudas) } };
  }

  /* Lo que se puede bajar, en los últimos 30 días y de mayor a menor. Cada gasto está en un solo grupo. Lo usa el plan de deudas. */
  function recortes(s, hoy) {
    const desde = new Date(Date.parse(hoy) - 29 * 86400000).toISOString().slice(0, 10);
    const l = diarios(s, '').filter(t => t.fecha >= desde && t.fecha <= hoy && !(esPersona(t) && esDePareja(t, s.habitos))).map(t => ({ t, d: destinoDe(t, s.habitos).d }));
    return ['snacks', 'comer', 'ocio'].map(k => ({ nombre: destinosDe(s.habitos)[k][1], mes: suma(l.filter(x => x.d === k).map(x => x.t)) })).filter(x => x.mes > 0).sort((a, b) => b.mes - a.mes);
  }

  if (nodo) { module.exports = { mesesConGastos, destinoDe, esDePareja, analizar, recortes }; return; }
  window.recortesPosibles = () => recortes(state, todayISO());

  /* ---- Conexión con app.js ---- */
  const abiertos = new Set();
  const dia = iso => `${iso.slice(8)}/${iso.slice(5, 7)}`;
  const nVeces = n => `${n} ${n === 1 ? 'compra' : 'compras'}`;
  const selector = (t, d) => {
    const regla = t.destino || (t.comercio && Object.hasOwn(state.habitos.reglas, t.comercio) && state.habitos.reglas[t.comercio]) || d || '';
    return `<select data-hdestino="${esc(t.id)}" aria-label="Qué es ${esc(lugar(t))}">${regla ? '' : '<option value="">¿Qué es?</option>'}${Object.entries(destinosDe(state.habitos)).map(([k, [i, n]]) => `<option value="${esc(k)}"${k === regla ? ' selected' : ''}>${i} ${esc(n)}</option>`).join('')}
      <option value="tienda"${regla === 'tienda' ? ' selected' : ''}>🏪 Tienda: según el monto</option><option value="nuevo">➕ Crear un grupo...</option></select>`;
  };
  const filaTx = (t, d) => {
    const p = esDePareja(t, state.habitos);
    return `<li><span>${dia(t.fecha)} · ${esc(t.desc || t.categoria)}</span><span class="val">${money(t.monto)}</span>${p && esPersona(t) ? '' : selector(t, d)}<button type="button" class="icon" data-hpareja="${esc(t.id)}" aria-pressed="${p}" title="Con mi pareja" aria-label="Con mi pareja">${p ? '❤️' : '🤍'}</button></li>`;
  };
  const orden = l => [...l].sort(masReciente);
  const cambio = (ahora, antes) => !antes ? '' : ahora === antes ? 'Igual que el mes pasado' : `${money(Math.abs(ahora - antes))} ${ahora > antes ? 'más' : 'menos'} que el mes pasado`;

  window.renderHabitos = () => {
    const h = state.habitos, hoy = todayISO(), enCurso = month === ym(hoy), dias = enCurso ? Number(hoy.slice(8)) : new Date(...month.split('-').map(Number), 0).getDate();
    const a = analizar(state, month), antes = analizar(state, lastMonths(2)[0], enCurso ? dias : 31), hay = a.veces > 0, aLaFecha = enCurso ? ' a esta fecha' : '';
    /* El mes actual y el elegido salen siempre, aunque no tengan gastos. */
    const meses = [...new Set([...mesesConGastos(state), ym(hoy), month])].sort().reverse();
    $('haMeses').innerHTML = meses.map(k => `<button type="button" data-hmes="${esc(k)}" aria-pressed="${k === month}"${k === month ? ' class="primary"' : ''}>${esc(monthName(k, { month: 'short', year: 'numeric' }))}</button>`).join('');
    $('haVacio').hidden = hay; $('haLleno').hidden = !hay;
    $('haVacioTexto').textContent = `Sin gastos en ${monthName(month)}.`;
    $('haResumen').hidden = !a.hormiga.total;

    const g = a.hormiga, comparar = cambio(g.total, antes.hormiga.total);
    $('haHormiga').textContent = $('haResumenTotal').textContent = money(g.total);
    const etiquetas = Object.entries({ ...destinosDe(h), dudas: ['❔', 'Sin identificar'], pareja: ['❤️', 'Enviado a mi pareja'] });
    const elegidas = etiquetas.filter(([k]) => esHormiga(h, k)).map(([, [, n]]) => n);
    $('haHormigaNota').textContent = `${nVeces(g.tx.length)} en ${elegidas.length ? elegidas.join(', ') : 'ninguna etiqueta: elige cuáles cuentan'}.` + (comparar ? ` ${comparar}${aLaFecha}.` : '')
      + (dias >= 7 && g.total ? ` A este ritmo, en un año serían unos ${money(Math.round(g.total / dias * 365))}.` : '');
    $('haResumenNota').textContent = `${nVeces(g.tx.length)} este mes.` + (g.lugares.length ? ` Donde más: ${g.lugares[0].nombre}.` : '');
    const max = g.lugares[0]?.total || 1;
    const filaLugar = l => `<div class="top-item"><div class="top-main"><b>${esc(l.nombre)}</b><small>${l.veces} ${l.veces === 1 ? 'vez' : 'veces'}</small><div class="top-bar" style="width:${l.total / max * 100}%;background:#f97316"></div></div><span class="top-amt">${money(l.total)}</span></div>`;
    const resto = g.lugares.slice(6);
    $('haLugares').innerHTML = g.lugares.slice(0, 6).map(filaLugar).join('');
    $('haResto').hidden = !resto.length;
    $('haRestoTitulo').textContent = `Ver ${resto.length === 1 ? 'otro lugar' : `otros ${resto.length} lugares`}: ${money(suma(resto.flatMap(l => l.tx)))} en ${nVeces(resto.reduce((n, l) => n + l.veces, 0))}`;
    $('haRestoLista').innerHTML = resto.map(filaLugar).join('');
    $('haCuales').innerHTML = etiquetas.map(([k, [i, n]]) => `<label><input type="checkbox" data-hcuenta="${esc(k)}"${esHormiga(h, k) ? ' checked' : ''}> ${i} ${esc(n)}${g.porEtiqueta[k] ? ` <span class="muted">${money(g.porEtiqueta[k])}</span>` : ''}</label>`).join('');
    if (document.activeElement !== $('haTope')) $('haTope').value = h.tope;

    $('haDudas').hidden = !a.dudas.lugares.length;
    $('haDudasTotal').textContent = `${money(a.dudas.total)} sin identificar. El aviso del banco no dice qué compraste: elige una vez y se recuerda para ese lugar o persona.`;
    $('haDudasLista').innerHTML = a.dudas.lugares.map(l => `<li><span>${esc(l.nombre)} <span class="muted">${l.veces > 1 ? `${l.veces} veces` : dia(l.tx[0].fecha)}</span></span><span class="val">${money(l.total)}</span>${selector(l.tx[0])}</li>`).join('');

    $('haGrupos').innerHTML = Object.entries(destinosDe(h)).filter(([k]) => a.grupos[k].tx.length).map(([k, [icono, nombre, color]]) => {
      const x = a.grupos[k], c = cambio(x.total, antes.grupos[k].total);
      return `<div class="card"><div class="row-between"><h3>${icono} ${esc(nombre)}</h3><span><button type="button" class="icon" data-hnombre="${esc(k)}" title="Cambiar nombre" aria-label="Cambiar el nombre de ${esc(nombre)}">✎</button>${Object.hasOwn(DESTINOS, k) ? '' : `<button type="button" class="icon" data-hquitar="${esc(k)}" title="Quitar grupo" aria-label="Quitar el grupo ${esc(nombre)}">✕</button>`}</span></div><p class="deuda-monto">${money(x.total)} <small>${Math.round(x.total / a.total * 100)}% de estos gastos</small></p>
        <div class="avance"><div style="width:${x.total / a.total * 100}%;background:${color}"></div></div>
        ${c || x.probable ? `<p class="kpi-note">${c ? c + aLaFecha + '. ' : ''}${x.probable ? `${money(x.probable)} es probable, por el tipo de tienda y el monto.` : ''}</p>` : ''}
        <details data-hgrupo="${esc(k)}"${abiertos.has(k) ? ' open' : ''}><summary>Ver ${nVeces(x.tx.length)}</summary><ul class="legend habito-lista">${orden(x.tx).map(t => filaTx(t, k)).join('')}</ul></details></div>`;
    }).join('');

    const p = a.pareja, salidas = Math.round((p.total - p.enviado) * 100) / 100;
    $('haParejaTotal').textContent = money(p.total);
    $('haParejaNota').textContent = p.total ? [p.enviado && `${money(p.enviado)} que le enviaste`, salidas && `${money(salidas)} en compras que marcaste con ❤️`].filter(Boolean).join(' y ') + '.' + (salidas ? ' Esas compras también suman en su propio grupo.' : '') : 'Escribe su nombre para reconocer lo que le envías, y toca 🤍 en las salidas que pagaste para los dos.';
    $('haParejaLista').innerHTML = orden(p.tx).map(t => filaTx(t, destinoDe(t, h).d)).join('');
    if (document.activeElement !== $('haPareja')) $('haPareja').value = h.pareja;
  };

  /* Devuelve el id del grupo, o '' si se cancela. Un nombre que ya existe no se repite. */
  function crearGrupo() {
    const nombre = (prompt('Nombre del grupo:') || '').trim().slice(0, 40); if (!nombre) return '';
    const ya = Object.entries(destinosDe(state.habitos)).find(([, x]) => limpio(x[1]) === limpio(nombre));
    if (ya) return ya[0];
    const id = 'g-' + uid(); state.habitos.grupos.push({ id, nombre });
    return id;
  }
  const buscar = id => state.tx.find(t => t.id === id);
  document.addEventListener('change', e => {
    const id = e.target.dataset?.hdestino, t = id && buscar(id); let v = e.target.value; if (!t || !v) return;
    if (v === 'nuevo' && !(v = crearGrupo())) return render();
    if (t.comercio) { state.habitos.reglas[t.comercio] = v; delete t.destino; } else t.destino = v;
    save(); render(); toast(t.comercio ? `Lo recordaré para ${t.comercio}` : 'Guardado');
  });
  $('haCuales').onchange = e => {
    const k = e.target.dataset.hcuenta; if (!k) return;
    state.habitos.hormiga[k] = e.target.checked;
    save(); render(); $('haCuales').querySelector(`[data-hcuenta="${CSS.escape(k)}"]`)?.focus();
  };
  document.addEventListener('click', e => {
    const t = buscar(e.target.closest('[data-hpareja]')?.dataset.hpareja); if (!t) return;
    t.pareja = !esDePareja(t, state.habitos);
    save(); render();
  });
  /* Solo cambia el nombre: el id es el mismo, así que lo ya clasificado se mantiene. */
  function renombrar(id) {
    const h = state.habitos, todos = destinosDe(h); if (!Object.hasOwn(todos, id)) return;
    const nombre = (prompt('Nuevo nombre:', todos[id][1]) || '').trim().slice(0, 40); if (!nombre || nombre === todos[id][1]) return;
    if (Object.entries(todos).some(([k, x]) => k !== id && limpio(x[1]) === limpio(nombre))) return toast('Ya hay una etiqueta con ese nombre');
    const g = h.grupos.find(x => x.id === id);
    if (g) g.nombre = nombre; else h.nombres[id] = nombre;
    save(); render(); toast('Nombre cambiado');
  }
  $('haGrupos').addEventListener('click', e => {
    const editar = e.target.closest('[data-hnombre]')?.dataset.hnombre; if (editar) return renombrar(editar);
    const id = e.target.closest('[data-hquitar]')?.dataset.hquitar, h = state.habitos, g = id && h.grupos.find(x => x.id === id);
    if (!g || !confirm(`¿Quitar el grupo "${g.nombre}"? Sus compras se mantienen y te volveré a preguntar qué son.`)) return;
    h.grupos = h.grupos.filter(x => x !== g);
    for (const k of Object.keys(h.reglas)) if (h.reglas[k] === id) delete h.reglas[k];
    state.tx.forEach(t => { if (t.destino === id) delete t.destino; });
    save(); render();
  });
  $('haGrupos').addEventListener('toggle', e => { const k = e.target.dataset?.hgrupo; if (k) abiertos[e.target.open ? 'add' : 'delete'](k); }, true);
  $('haTope').onchange = e => { const n = parseFloat(e.target.value); if (n > 0) state.habitos.tope = n; e.target.blur(); save(); render(); };
  $('haPareja').onchange = e => {
    const v = e.target.value.trim(); state.habitos.pareja = v; save(); render();
    if (v && v.split(/\s+/).length < 2) toast('Escribe nombre y apellido');
  };
  $('haVer').onclick = () => document.querySelector('[data-tab=habitos]').click();
  $('haMeses').onclick = e => { const k = e.target.closest('[data-hmes]')?.dataset.hmes; if (k) { month = k; render(); } };

  /* Ejemplos inventados para ?demo=1. */
  if (DEMO) {
    state.habitos.pareja = 'Persona Ejemplo';
    const hoy = todayISO(), atras = n => new Date(Date.parse(hoy) - n * 86400000).toISOString().slice(0, 10);
    [['Bodega Demo', 3.5, 5], ['Bodega Demo', 4.2, 4], ['Bodega Demo', 2.5, 2], ['Market Demo', 6.9, 3], ['Market Demo', 48, 6], ['Pizza Demo', 42, 2], ['Cine Demo', 36, 2], ['Kiosko Demo', 5, 1], ['Kiosko Demo', 4, 3], ['Plin a Persona Ejemplo', 30, 1]]
      .forEach(([comercio, monto, n]) => state.tx.push({ id: uid(), tipo: 'gasto', fecha: atras(n), monto, categoria: 'Otros', desc: comercio, comercio, medio: 'Yape/Plin', cuenta: 'BCP', ...(comercio === 'Pizza Demo' && { pareja: true }) }));
  }
  render();
})();
