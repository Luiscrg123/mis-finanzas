'use strict';
/* Suscripciones: se deducen de los cobros ya anotados y de los correos de prueba, renovación o vencimiento.
 * Aquí solo se avisa: nunca se crea un movimiento, así que nada se cuenta dos veces.
 * state.suscripciones = { avisos: [del correo], manuales: [anotadas a mano], ajustes: { idCobroOAviso: { estado, fecha } } } */
(() => {
  const meses = typeof module !== 'undefined' ? require('./deudas.js').masMeses : masMeses;
  const SERVICIO = /SPOTIFY|NETFLIX|ANTHROPIC|CLAUDE|OPENAI|CHATGPT|YOUTUBE|DISNEY|ICLOUD|MICROSOFT|CAPCUT|GOOGLE ONE|CANVA|ADOBE|DUALHOOK|HBO|CRUNCHYROLL|UPWORK/;
  const NOMBRES = [[/CLAUDE/, 'Claude'], [/CHATGPT|OPENAI/, 'ChatGPT / OpenAI'], [/SPOTIFY/, 'Spotify'], [/NETFLIX/, 'Netflix'], [/CAPCUT/, 'CapCut'], [/GOOGLE ONE/, 'Google One']];

  /* ---- Funciones puras ---- */
  const limpio = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const servicioDe = t => (t.comercio && NOMBRES.find(([re]) => re.test(limpio(t.comercio)))?.[1]) || t.comercio || t.desc || 'Sin nombre';
  const claves = s => limpio(s).split(/[^A-Z0-9]+/).filter(p => p.length >= 4 && !['PAGO', 'PLAN', 'PREMIUM', 'GOOGLE', 'SUSCRIPCION'].includes(p));
  const mismoServicio = (a, b) => { const y = claves(b); return claves(a).some(p => y.includes(p)); };

  const avisoValido = x => !!x && /^[\w-]{1,64}$/.test(x.id) && ['prueba', 'renueva', 'vence'].includes(x.tipo) && typeof x.servicio === 'string' && x.servicio.length > 0
    && /^\d{4}-\d{2}-\d{2}$/.test(x.fecha) && Number.isFinite(x.recibido)
    && (x.monto === null || (x.monto > 0 && Number.isFinite(x.monto))) && ['PEN', 'USD', 'EUR', 'GBP', null].includes(x.moneda) && ['mes', 'anio', null].includes(x.cada);

  /* Guarda los avisos nuevos; de cada servicio queda solo el más reciente. */
  function sumarAvisos(sus, nuevos) {
    const por = new Map();
    for (const a of [...sus.avisos, ...nuevos.filter(avisoValido)].sort((x, y) => x.recibido - y.recibido)) por.set(limpio(a.servicio), a);
    sus.avisos = [...por.values()];
  }

  /* Dos cobros son de la misma suscripción si van con un mes (o un año) de diferencia y casi el mismo monto.
   * Así, dos cuentas pagadas del mismo servicio quedan separadas. */
  function cadenas(tx, sus) {
    const conocidos = [...sus.avisos.map(a => a.servicio), ...sus.manuales.map(m => m.nombre)];
    const cobros = tx.filter(t => t.tipo === 'gasto' && (t.categoria === 'Suscripciones' || SERVICIO.test(limpio(t.comercio))
      || (t.comercio && conocidos.some(n => mismoServicio(n, t.comercio))))).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const out = [];
    for (const t of cobros) {
      const servicio = servicioDe(t);
      let mejor = null;
      for (const c of out) {
        const u = c.cobros.at(-1);
        if (c.servicio !== servicio || Math.abs(t.monto - u.monto) > u.monto * 0.1) continue;
        for (const [cada, n, margen] of [['mes', 1, 4], ['anio', 12, 10]]) {
          const lejos = Math.abs(dias(meses(u.fecha, n), t.fecha));
          if (lejos <= margen && (!mejor || lejos < mejor.lejos)) mejor = { c, cada, lejos };
        }
      }
      if (mejor) { mejor.c.cobros.push(t); mejor.c.cada = mejor.cada; } else out.push({ servicio, cada: 'mes', cobros: [t] });
    }
    return out;
  }

  /* estado: activa, confirmar (un solo cobro), prueba, renueva, anotada, termina, cancelada, cobrada (cobró tras cancelarla) o pasada. */
  function listar(s, hoy) {
    const sus = s.suscripciones, filas = [], grupos = cadenas(s.tx, sus);
    const ajuste = ids => ids.map(i => Object.hasOwn(sus.ajustes, i) ? sus.ajustes[i] : null).filter(Boolean).at(-1);
    for (const c of grupos) {
      const u = c.cobros.at(-1), aj = ajuste(c.cobros.map(t => t.id)), proximo = meses(u.fecha, c.cada === 'anio' ? 12 : 1);
      if (aj?.estado === 'oculta') continue;
      /* Si un correo ya dice cuándo y cuánto será el próximo cobro, se muestra ese aviso y no el cálculo. */
      if (!aj && sus.avisos.some(a => a.tipo !== 'vence' && ajuste([a.id])?.estado !== 'oculta' && mismoServicio(a.servicio, c.servicio) && Math.abs(dias(a.fecha, proximo)) <= 4 && dias(a.fecha, hoy) <= 7)) continue;
      const estado = aj?.estado === 'cancelada' ? (u.fecha > aj.fecha ? 'cobrada' : 'cancelada') : dias(proximo, hoy) > 7 ? 'pasada' : c.cobros.length > 1 ? 'activa' : 'confirmar';
      filas.push({ id: u.id, nombre: c.servicio, estado, monto: u.monto, moneda: 'PEN', cada: c.cada, proximo, ultimo: u.fecha, veces: c.cobros.length });
    }
    /* Si ya hay un cobro del mismo servicio en la fecha avisada o después, manda el cobro. */
    const cobrado = (nombre, fecha) => grupos.some(c => mismoServicio(nombre, c.servicio + ' ' + (c.cobros.at(-1).comercio || '')) && dias(fecha, c.cobros.at(-1).fecha) >= -3);
    for (const a of sus.avisos) {
      const aj = ajuste([a.id]);
      if (aj?.estado === 'oculta' || cobrado(a.servicio, a.fecha)) continue;
      const estado = aj?.estado === 'cancelada' ? 'cancelada' : dias(a.fecha, hoy) > (a.tipo === 'vence' ? 0 : 7) ? 'pasada' : a.tipo === 'vence' ? 'termina' : a.tipo;
      filas.push({ id: a.id, nombre: a.servicio, estado, monto: a.monto, moneda: a.moneda, cada: a.cada, proximo: a.fecha, aviso: true });
    }
    for (const m of sus.manuales) {
      if (cobrado(m.nombre, m.fecha)) continue;
      const paso = m.cada === 'anio' ? 12 : 1; let proximo = m.fecha;
      for (let n = 1; proximo < hoy; n++) proximo = meses(m.fecha, n * paso);
      filas.push({ id: m.id, nombre: m.nombre, estado: ajuste([m.id])?.estado === 'cancelada' ? 'cancelada' : 'anotada', monto: m.monto, moneda: m.moneda, cada: m.cada, proximo, manual: true });
    }
    const grupo = f => ({ cobrada: 0, cancelada: 2, pasada: 3 }[f.estado] ?? 1);
    return filas.sort((a, b) => grupo(a) - grupo(b) || a.proximo.localeCompare(b.proximo));
  }

  const PAGAN = ['activa', 'prueba', 'renueva', 'anotada', 'cobrada'];
  /* Lo que cuestan al mes, por moneda. Lo anual va aparte, en su fila. */
  function totales(filas) {
    const suma = estados => filas.filter(f => f.cada === 'mes' && f.monto > 0 && estados.includes(f.estado))
      .reduce((a, f) => { a[f.moneda] = Math.round(((a[f.moneda] || 0) + f.monto) * 100) / 100; return a; }, {});
    return { seguras: suma(PAGAN), confirmar: suma(['confirmar']) };
  }
  const porCobrar = (filas, hoy, plazo = 30) => filas.filter(f => [...PAGAN, 'confirmar'].includes(f.estado) && (f.estado === 'cobrada' || dias(hoy, f.proximo) <= plazo));

  /* Soles por unidad de cada moneda. Referencia por si la consulta diaria no responde. */
  const CAMBIO = { fecha: '2027-01-01', USD: 3.503, EUR: 3.693, GBP: 4.437 };
  /* datos = { date, pen: { usd, eur, gbp } }: cuánto vale un sol. Una cifra imposible no reemplaza a la de referencia. */
  function leerCambio(datos) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datos?.date)) return null;
    const c = { fecha: datos.date };
    for (const m of ['USD', 'EUR', 'GBP']) {
      const n = 1 / datos.pen?.[m.toLowerCase()];
      if (!(n > CAMBIO[m] / 2 && n < CAMBIO[m] * 2)) return null;
      c[m] = Math.round(n * 10000) / 10000;
    }
    return c;
  }
  const aSoles = (monto, moneda, cambio) => Math.round(monto * (moneda === 'PEN' ? 1 : cambio[moneda] || 0) * 100) / 100;
  const sumaSoles = (porMoneda, cambio) => Math.round(Object.entries(porMoneda).reduce((a, [m, n]) => a + aSoles(n, m, cambio), 0) * 100) / 100;

  if (typeof module !== 'undefined') { module.exports = { SERVICIO, sumarAvisos, cadenas, listar, totales, porCobrar, CAMBIO, leerCambio, aSoles, sumaSoles }; return; }

  /* ---- Conexión con app.js ---- */
  const SIMBOLO = { PEN: 'S/', USD: 'US$', EUR: '€', GBP: '£' };
  const precio = (m, moneda) => moneda === 'PEN' ? money(m) : `${SIMBOLO[moneda] || ''} ${m.toFixed(2)}`;
  /* Tipo de cambio del día: se consulta una vez al día y no se envía ningún dato. El que se anote en Respaldo manda para los dólares. */
  const GUARDADO = 'mis-finanzas-cambio', URL_CAMBIO = 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/pen.min.json';
  let delDia = CAMBIO;
  try { const g = JSON.parse(localStorage.getItem(GUARDADO)); if (g?.visto && ['USD', 'EUR', 'GBP'].every(m => g[m] > 0)) delDia = g; } catch {}
  const cambio = () => state.correo.tc > 0 ? { ...delDia, USD: state.correo.tc } : delDia;
  async function actualizarCambio() {
    if (delDia.visto === todayISO()) return;
    try {
      const res = await fetch(URL_CAMBIO, { credentials: 'omit', referrerPolicy: 'no-referrer' }), c = res.ok && leerCambio(await res.json());
      if (!c) return;
      delDia = { ...c, visto: todayISO() };
      try { localStorage.setItem(GUARDADO, JSON.stringify(delDia)); } catch {}
      render();
    } catch {} // sin conexión: sigue el último conocido
  }
  window.enSoles = (monto, moneda) => aSoles(monto, moneda, cambio()); // lo usa plan.js
  const corta = iso => new Date(iso + 'T12:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: iso.slice(0, 4) === todayISO().slice(0, 4) ? undefined : 'numeric' }).replace('.', '');
  const cuando = f => { const n = dias(todayISO(), f.proximo); return n < 0 ? `debió cobrar el ${corta(f.proximo)}` : n === 0 ? 'hoy' : n === 1 ? 'mañana' : `${corta(f.proximo)}, en ${n} días`; };
  const etiqueta = f => {
    const pronto = dias(todayISO(), f.proximo) <= 7 ? 'ojo' : 'ok';
    const [c, t] = { activa: [pronto, 'Activa'], confirmar: ['ojo', 'Por confirmar'], prueba: [pronto, 'Prueba: cobrará'], renueva: [pronto, 'Se renueva sola'], anotada: [pronto, 'Anotada por ti'],
      termina: ['ok', 'Termina sola'], cancelada: ['ok', '✓ Cancelada'], cobrada: ['mal', 'Te cobró después de cancelarla'], pasada: ['ok', 'Sin cobros recientes'] }[f.estado];
    return `<span class="badge ${c}">${t}</span>`;
  };
  const detalle = f => {
    if (f.estado === 'cancelada') return 'Si vuelve a cobrar, te aviso aquí.';
    if (f.estado === 'pasada') return f.ultimo ? `Último cobro: ${corta(f.ultimo)}.` : `La fecha avisada era ${corta(f.proximo)} y no vi un cobro.`;
    if (f.estado === 'termina') return `Vence: ${cuando(f)}. No se renueva sola.`;
    const base = f.manual ? '' : f.aviso ? ' Lo dice un correo del servicio.' : f.veces > 1 ? ` Calculado con ${f.veces} cobros seguidos; el último, ${corta(f.ultimo)}.` : ` Hay un solo cobro (${corta(f.ultimo)}): revisa si sigue activa.`;
    return `Próximo cobro: ${cuando(f)}.${base}`;
  };
  const fila = f => {
    const id = `data-id="${esc(f.id)}"`;
    return `<article class="sus-item"><div class="row-between"><h3>${esc(f.nombre)}</h3>${etiqueta(f)}</div>
      <p><strong>${f.monto > 0 ? precio(f.monto, f.moneda) : 'Monto no indicado'}</strong>${f.monto > 0 && f.cada ? ` <span class="muted">${f.cada === 'anio' ? 'al año' : 'al mes'}</span>` : ''}${f.monto > 0 && f.moneda !== 'PEN' ? ` <span class="muted">(aprox. ${money(enSoles(f.monto, f.moneda))})</span>` : ''}<br><span class="muted">${detalle(f)}</span></p>
      <div class="btn-row">${['cancelada', 'cobrada'].includes(f.estado) ? `<button type="button" data-su="activa" ${id}>Sigue activa</button>` : ''}
        ${['pasada', 'termina', 'cancelada'].includes(f.estado) ? '' : `<button type="button" data-su="cancelada" ${id}>${f.estado === 'cobrada' ? 'Ya la cancelé de nuevo' : 'Ya la cancelé'}</button>`}
        ${f.manual ? `<button type="button" data-su="borrar" ${id}>Eliminar</button>` : `<button type="button" data-su="oculta" ${id}>No es suscripción</button>`}</div></article>`;
  };
  /* De dónde sale la parte convertida del total. */
  const origen = (...sumas) => {
    const otras = [...new Set(sumas.flatMap(Object.keys))].filter(m => m !== 'PEN');
    if (!otras.length) return '';
    const c = cambio();
    return `Aproximado: incluye ${otras.map(m => `${precio(sumas.reduce((a, s) => a + (s[m] || 0), 0), m)} a S/ ${c[m].toFixed(2)}`).join(' y ')}. Tu banco puede usar otro tipo de cambio.`;
  };

  window.suscripcionesVivas = hoy => listar(state, hoy).filter(f => PAGAN.includes(f.estado) && f.monto > 0);
  window.SERVICIO_SUSCRIPCION = SERVICIO; // lo usa habitos.js
  window.suscripcionesAvisos = nuevos => sumarAvisos(state.suscripciones, nuevos);
  window.renderSuscripciones = () => {
    const hoy = todayISO(), filas = listar(state, hoy), viejas = filas.filter(f => ['pasada', 'cancelada'].includes(f.estado)), vivas = filas.filter(f => !viejas.includes(f));
    const t = totales(filas), seguras = sumaSoles(t.seguras, cambio()), dudas = sumaSoles(t.confirmar, cambio()), nota = origen(t.seguras, t.confirmar);
    $('suTotal').innerHTML = seguras || dudas ? `Al mes suman <strong>${money(seguras)}</strong>${dudas ? ` <span class="muted">y hasta ${money(dudas)} más por confirmar</span>` : ''}${nota ? `<br><small class="muted">${esc(nota)}</small>` : ''}` : '';
    $('suLista').innerHTML = vivas.map(fila).join('');
    $('suVacio').hidden = filas.length > 0;
    $('suViejas').hidden = !viejas.length;
    $('suViejasTitulo').textContent = `Canceladas o sin cobros recientes (${viejas.length})`;
    $('suViejasLista').innerHTML = viejas.map(fila).join('');
    const prox = porCobrar(filas, hoy);
    $('suResumen').hidden = !prox.length;
    $('suProximas').innerHTML = prox.map(f => `<div class="top-item"><span class="top-ico" style="background:#dc262622">📺</span>
      <div class="top-main"><b>${esc(f.nombre)}</b><small>${esc(cuando(f))}</small> ${etiqueta(f)}</div><span class="top-amt">${f.monto > 0 ? precio(f.monto, f.moneda) : '—'}</span></div>`).join('');
  };

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-su]'); if (!b) return;
    const { su, id } = b.dataset, sus = state.suscripciones;
    if (su === 'borrar') { if (!confirm('¿Eliminar esta suscripción anotada?')) return; sus.manuales = sus.manuales.filter(m => m.id !== id); delete sus.ajustes[id]; }
    else if (su === 'activa') { const c = cadenas(state.tx, sus).find(x => x.cobros.some(t => t.id === id)); (c ? c.cobros.map(t => t.id) : [id]).forEach(i => { delete sus.ajustes[i]; }); }
    else sus.ajustes[id] = { estado: su, fecha: todayISO() };
    save(); render();
    toast({ cancelada: 'Marcada como cancelada en la app', activa: 'Vuelve a tus activas', oculta: 'Ya no aparecerá aquí', borrar: 'Eliminada' }[su]);
  });
  $('suForm').onsubmit = ev => {
    ev.preventDefault();
    const nombre = $('suNombre').value.trim(), monto = Math.round(parseFloat($('suMonto').value) * 100) / 100, fecha = $('suFecha').value;
    if (!nombre || !fecha) return;
    state.suscripciones.manuales.push({ id: uid(), nombre, monto: monto > 0 ? monto : null, moneda: $('suMoneda').value, cada: $('suCada').value, fecha });
    ev.target.reset(); save(); render(); toast('Suscripción anotada');
  };

  /* Ejemplos inventados para ?demo=1. */
  if (DEMO) {
    const en = n => new Date(Date.parse(todayISO()) + n * 86400000).toISOString().slice(0, 10);
    const cobro = (comercio, monto, fecha) => state.tx.push({ id: uid(), tipo: 'gasto', fecha, monto, categoria: 'Suscripciones', desc: comercio, comercio, medio: 'Débito' });
    [3, 2, 1, 0].forEach(n => cobro('Musica Demo', 21.9, meses(en(-12), -n)));
    cobro('Editor Demo', 45, en(-20)); cobro('Juegos Demo', 30, en(-75));
    sumarAvisos(state.suscripciones, [{ id: 'demo1', tipo: 'prueba', servicio: 'Bot Demo', fecha: en(4), monto: 9, moneda: 'EUR', cada: 'mes', recibido: 1 },
      { id: 'demo2', tipo: 'renueva', servicio: 'midominio-demo.com', fecha: en(200), monto: 75, moneda: 'PEN', cada: 'anio', recibido: 1 }]);
  }
  render();
  actualizarCambio();
})();
