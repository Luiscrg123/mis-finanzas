'use strict';
/* Estado de cuenta de ahorros del BCP: lee el PDF en este navegador y agrega solo lo que no llegó por el correo.
 * El estado trae todos los movimientos del mes, así que cada aviso ya guardado de esa cuenta tiene aquí su fila: se enlaza (bancoId) en vez de repetirse. */

const avisosLib = typeof module !== 'undefined' ? require('./correo.js') : { nombreComercio, esPropio, aplicarAvisos, esYape };
const cuentasLib = typeof module !== 'undefined' ? require('./cuentas.js') : null;

/* ---- Funciones puras ---- */
const MES_BCP = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SET', 'OCT', 'NOV', 'DIC'];
const ANCHO_BCP = 7.2; // ancho de cada letra: las filas vienen en letra de ancho fijo y la columna dice si es cargo o abono
const MONTO_BCP = /[\d,]*\.\d{2}$/;
const centBcp = s => Math.round(Number(s.replace(/,/g, '')) * 100);
const planoBcp = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const isoBcp = f => f.replace(/(\d\d)\/(\d\d)\/(\d\d)/, '20$3-$2-$1');

/* paginas: los textos de cada página, como los da pdf.js. Devuelve { desde, hasta, numero, anterior, final, movimientos }.
 * Falla si no es un estado de ahorros del BCP o si las filas no suman los totales impresos. */
function interpretarBcp(paginas) {
  const lineas = paginas.flatMap((textos, pagina) => {
    const ls = [];
    for (const t of textos) {
      if (!t.str.trim()) continue;
      const y = t.transform[5];
      let l = ls.find(l => Math.abs(l.y - y) < 3);
      if (!l) ls.push(l = { y, pagina, t: [] });
      l.t.push({ x: t.transform[4] + (t.str.length - t.str.trimStart().length) * ANCHO_BCP, fin: t.transform[4] + t.width - (t.str.length - t.str.trimEnd().length) * ANCHO_BCP, s: t.str.trim() });
    }
    return ls.sort((a, b) => b.y - a.y).map(l => ({ ...l, t: l.t.sort((a, b) => a.x - b.x) })).map(l => ({ ...l, texto: l.t.map(t => t.s).join(' ') }));
  });
  const todo = planoBcp(lineas.map(l => l.texto).join('\n')).replace(/ +/g, ' ');
  const ciclo = /DEL (\d\d\/\d\d\/\d\d) AL (\d\d\/\d\d\/\d\d)/.exec(todo);
  const previo = lineas.find(l => /^SALDO ANTERIOR/.test(l.texto) && MONTO_BCP.test(l.texto));
  if (!/CUENTA DE AHORROS/.test(todo) || !/BCP/.test(todo) || !ciclo || !previo) throw new Error('formato');
  const desde = isoBcp(ciclo[1]), hasta = isoBcp(ciclo[2]), sueltos = new Set(), movimientos = [];
  for (const l of lineas) {
    const f = /^(\d\d)([A-Z]{3}) \d\d[A-Z]{3} +(.+)$/.exec(l.texto);
    if (!f) { if (l.pagina === paginas.length - 1) l.t.forEach(t => { const m = MONTO_BCP.exec(t.s); if (m) sueltos.add(centBcp(m[0])); }); continue; }
    const mes = MES_BCP.indexOf(f[2] === 'SEP' ? 'SET' : f[2]), m = MONTO_BCP.exec(f[3]);
    if (mes < 0 || !m) throw new Error('formato');
    const fin = Math.round((l.t.at(-1).fin - l.t[0].x) / ANCHO_BCP); // el cargo termina en la columna 54 y el abono en la 73
    /* pdf.js parte la fila en trozos: se rearma en sus columnas para ver la marca del banco (un * o un dígito en la 34), que no es parte del nombre. */
    const renglon = l.t.reduce((r, t) => r.padEnd(Math.round((t.x - l.t[0].x) / ANCHO_BCP)) + t.s, ''), marca = /^[*\d]$/.test(renglon.slice(31, 38).trim());
    const anio = +hasta.slice(0, 4) - (mes + 1 > +hasta.slice(5, 7) ? 1 : 0);
    movimientos.push({ fecha: `${anio}-${String(mes + 1).padStart(2, '0')}-${f[1]}`, texto: (marca ? f[3].slice(0, m.index).replace(/\s+\S\s*$/, '') : f[3].slice(0, m.index)).replace(/\s+/g, ' ').trim(), centavos: centBcp(m[0]), abono: fin > 63 });
  }
  const suma = a => movimientos.reduce((n, m) => n + (m.abono === a ? m.centavos : 0), 0);
  const anterior = centBcp(MONTO_BCP.exec(previo.texto)[0]), final = anterior + suma(true) - suma(false);
  if (!movimientos.length || [suma(true), suma(false), final].some(n => n && !sueltos.has(n))) throw new Error('suma');
  const numero = /\b\d{3}-\d{6,8}-\d-\d{2}\b/.exec(todo)?.[0].replace(/\D/g, '').slice(-4) || '';
  return { desde, hasta, numero, anterior: anterior / 100, final: final / 100, movimientos };
}

/* El banco corta la descripción a 18 letras: "Luis Car" puede ser el final del nombre completo. */
function propioCortado(texto, nombre, completo) {
  if (avisosLib.esPropio('PLIN-' + texto, nombre)) return true;
  const a = planoBcp(texto).split(/\s+/), b = planoBcp(nombre || '').trim().split(/\s+/);
  return !completo && a.length === 2 && b.length >= 3 && a[1].length >= 3 && a.every((p, i) => b[i].startsWith(p));
}

/* Filas del estado con la misma forma que un aviso del correo. sinNombre: el banco no dice a quién. */
function avisosDelBcp(e, nombre) {
  const veces = {}, conYape = e.movimientos.some(m => /^(YAPE|PAGO YAPE)\b/i.test(m.texto));
  const cuenta = conYape || !e.numero ? 'BCP' : 'BCP ' + e.numero; // los avisos de Yape llevan "BCP", sin número
  return e.movimientos.filter(m => m.centavos > 0).map(m => {
    const plano = planoBcp(m.texto), base = `bcp-${m.fecha}-${m.abono ? 'i' : 'g'}${m.centavos}-${plano.replace(/ \d$/, '').replace(/[^A-Z0-9]+/g, '').slice(0, 24)}`;
    const vez = veces[base] = (veces[base] || 0) + 1; // dos pagos iguales el mismo día son dos pagos
    const x = { id: `${base}-${vez}`, fecha: m.fecha, monto: m.centavos / 100, moneda: 'PEN', cuenta, tipo: m.abono ? 'ingreso' : 'gasto', medio: 'Yape/Plin', comercio: m.texto };
    const plin = /^(?:ABON |YC-)?PLIN-(.+)/i.exec(m.texto), yape = /^Yape (.+)/i.exec(m.texto), qr = /^YQ-(.+)/i.exec(m.texto), ext = /^EXT (.+)/i.exec(m.texto);
    if (plin) return propioCortado(plin[1], nombre, m.texto.length < 17) ? { ...x, propio: true, comercio: plin[1] } : { ...x, comercio: (m.abono ? '' : 'PLIN-') + plin[1], persona: true };
    if (yape) return { ...x, comercio: yape[1], persona: true };
    if (qr) return { ...x, comercio: qr[1] };
    if (/^TRAN\.? ?CTAS\.? ?PROP/.test(plano)) return { ...x, propio: true, sinNombre: true };
    if (/^(YAPE$|PAGO YAPE A)/.test(plano)) return { ...x, comercio: 'Yape sin nombre', sinNombre: true, persona: true };
    if (/^TRAN\.? ?CEL/.test(plano)) return { ...x, comercio: 'Transferencia por celular', sinNombre: true, ...(m.abono && { desc: 'Transferencia recibida por celular' }) };
    if (/^COBRO CREDITO YAPE/.test(plano)) return { ...x, medio: 'Débito', comercio: 'Cobro Credito Yape' };
    if (/^MANT\.? ?CUENTA/.test(plano)) return { ...x, medio: 'Débito', comercio: 'Mantenimiento de cuenta BCP' };
    if (ext && m.abono) return { ...x, medio: 'Débito', tipo: 'devolucion', comercio: ext[1] };
    return { ...x, medio: 'Débito', ...(m.abono && { desc: 'Abono: ' + avisosLib.nombreComercio(m.texto) }) };
  });
}

/* Agrega el estado a s. Devuelve { nuevos, recibidos, enlazados, repetidos, propios, saldo }. */
function aplicarBcp(s, e, nuevoId, anotar) {
  const c = s.correo, todos = [...s.tx, ...s.ajenos];
  const vistos = new Set([...c.ignorados, ...todos.flatMap(t => [t.correoId, t.yapeId, t.bancoId])].filter(Boolean));
  const r = { nuevos: 0, recibidos: 0, enlazados: 0, repetidos: 0, propios: 0, saldo: null };
  let filas = avisosDelBcp(e, c.nombre).filter(x => !vistos.has(x.id) || (r.repetidos++, false));
  const dias = (a, b) => Math.abs(Date.parse(a.fecha) - Date.parse(b.fecha)) / 86400000;
  const palabras = t => planoBcp(String(t || '').replace(/^(PLIN-|(Yape|Plin) (de|a) |Recibido de |Devolución )/i, '')).split(/[^A-Z0-9]+/).filter(p => p.length >= 3);
  const parecido = (t, x) => { const b = palabras(avisosLib.nombreComercio(x.comercio)); return !x.sinNombre && palabras(t.comercio || t.desc).some(p => b.some(q => p.startsWith(q) || q.startsWith(p))); };
  const enTx = new Set(s.tx.map(t => t.correoId).filter(Boolean)); // lo recibido que ya se anotó como ingreso cuenta una vez
  const libres = new Set(todos.filter(t => !(s.ajenos.includes(t) && enTx.has(t.correoId)) && t.correoId && !t.bancoId && !/^bcp-/.test(t.correoId) && (/^BCP/.test(t.cuenta) || t.servicio) && t.medio !== 'Crédito'));
  const esAjeno = new Set(s.ajenos), deYape = t => avisosLib.esYape(t.correoId) || avisosLib.esYape(t.yapeId);
  const signo = t => esAjeno.has(t) ? t.monto > 0 : t.tipo === 'ingreso', igual = (t, x) => signo(t) === (x.tipo !== 'gasto') && Math.round(Math.abs(t.monto) * 100) === Math.round(x.monto * 100)
    && (!esAjeno.has(t) || x.sinNombre || !!t.propio === !!x.propio);
  const dolares = (t, x) => /US\$/.test(t.desc || '') && !signo(t) && x.tipo === 'gasto' && Math.abs(t.monto / x.monto - 1) <= 0.1;
  /* De lo más seguro a lo menos: mismo nombre, y al final lo que sobra con el mismo monto y día. */
  const pasadas = [
    (t, x) => igual(t, x) && dias(t, x) === 0 && parecido(t, x),
    (t, x) => igual(t, x) && dias(t, x) <= (x.medio === 'Débito' ? 5 : 1) && parecido(t, x),
    (t, x) => dolares(t, x) && dias(t, x) <= 5 && parecido(t, x),
    (t, x) => igual(t, x) && dias(t, x) === 0 && (deYape(t) || x.sinNombre || esAjeno.has(t) || t.medio === x.medio),
    (t, x) => igual(t, x) && dias(t, x) <= 1 && deYape(t),
  ];
  for (const calza of pasadas) filas = filas.filter(x => {
    const t = [...libres].filter(t => calza(t, x)).sort((a, b) => dias(a, x) - dias(b, x))[0];
    if (!t) return true;
    t.bancoId = x.id; libres.delete(t); r.enlazados++; return false;
  });
  /* Yapeos que se borraron a mano: no vuelven. */
  const borrados = c.ignorados.map(id => /^yape-(\S{10})-\d{4}-([gi]\d+)/.exec(id)).filter(Boolean).map(m => m[1] + m[2]);
  filas = filas.filter(x => {
    const i = borrados.indexOf(x.fecha + (x.tipo === 'gasto' ? 'g' : 'i') + Math.round(x.monto * 100));
    if (i < 0) return true;
    borrados.splice(i, 1); c.ignorados.push(x.id); r.repetidos++; return false;
  });
  /* Compras en dólares que esperaban el tipo de cambio: el estado ya trae los soles cobrados. */
  for (const x of filas.filter(x => x.tipo === 'gasto' && x.medio === 'Débito')) {
    const p = (c.pendientes || []).find(p => /^BCP/.test(p.cuenta) && p.medio !== 'Crédito' && p.tipo === 'gasto' && dias(p, x) <= 5 && parecido({ comercio: avisosLib.nombreComercio(p.comercio) }, x) && x.monto / p.monto > 2.5 && x.monto / p.monto < 5);
    if (p) { c.pendientes = c.pendientes.filter(o => o !== p); c.ignorados.push(p.id); }
  }
  const a = avisosLib.aplicarAvisos(s, filas, nuevoId);
  r.nuevos = a.nuevos; r.enlazados += a.enlazados; r.propios = filas.filter(x => x.propio).length;
  const antes = s.ajenos.filter(x => !x.propio).length;
  anotar(s, filas);
  r.recibidos = s.ajenos.filter(x => !x.propio).length - antes;
  /* El saldo final del estado es exacto: reemplaza al que se puso antes de ese día. */
  const etiqueta = filas[0]?.cuenta || avisosDelBcp(e, c.nombre)[0].cuenta;
  const { cuentaDeMov: buscar, ponerSaldo: poner } = cuentasLib || { cuentaDeMov, ponerSaldo };
  const cuenta = buscar(s, { cuenta: etiqueta });
  if (cuenta && cuenta.fecha <= e.hasta) { poner(s, cuenta, e.final, e.hasta, '23:59'); r.saldo = cuenta.nombre; }
  return r;
}

if (typeof module !== 'undefined') module.exports = { interpretarBcp, avisosDelBcp, aplicarBcp };

/* ---- Conexión con app.js ---- */
if (typeof document !== 'undefined') {
  const ERRORES_BCP = {
    formato: 'no lo reconozco como un estado de cuenta de ahorros del BCP.',
    suma: 'sus movimientos no suman los totales del banco, así que no agregué nada de este archivo.',
  };
  const dia = f => f.split('-').reverse().join('/');
  let ocupado = false;
  window.renderBcp = () => { const hay = !!clavePdf.leer(); $('bcClaveCampo').hidden = hay; $('bcClave').required = !hay; };
  const plural = (n, uno, varios) => n && `${n} ${n === 1 ? uno : varios}`;

  $('bcForm').onsubmit = async ev => {
    ev.preventDefault();
    const archivos = [...$('bcPdf').files], clave = clavePdf.leer() || $('bcClave').value.trim();
    if (!archivos.length || ocupado) return;
    ocupado = $('bcLeer').disabled = true;
    const notas = [], leidos = [];
    try {
      $('bcNota').textContent = 'Leyendo el PDF...';
      for (const a of archivos) {
        try { leidos.push(interpretarBcp(await pdfPaginas(new Uint8Array(await a.arrayBuffer()), clave))); clavePdf.guardar(clave); }
        catch (err) {
          if (err.name === 'PasswordException') clavePdf.olvidar();
          notas.push(`${a.name}: ${ERRORES_BCP[err.message] || clavePdf.falla(err)}`);
        }
      }
      if (leidos.length) {
        /* Primero lo que falte del correo, que trae la hora y el nombre completo. */
        $('bcNota').textContent = 'Revisando tu correo para no repetir movimientos...';
        await Promise.race([Promise.resolve(window.correoLeer?.()).catch(() => {}), new Promise(f => setTimeout(f, 30000))]);
      }
      for (const e of leidos.sort((a, b) => a.hasta.localeCompare(b.hasta))) {
        const r = aplicarBcp(state, e, uid, (s, filas) => cuentasAnotar(filas));
        notas.push(`Del ${dia(e.desde)} al ${dia(e.hasta)}: ` + ([plural(r.nuevos, 'movimiento agregado', 'movimientos agregados'), plural(r.recibidos, 'pago recibido', 'pagos recibidos'),
          plural(r.enlazados, 'ya lo tenías', 'ya los tenías'), plural(r.repetidos, 'ya estaba cargado', 'ya estaban cargados'), plural(r.propios, 'traslado entre tus cuentas, que no cuenta como gasto ni ingreso', 'traslados entre tus cuentas, que no cuentan como gasto ni ingreso')].filter(Boolean).join(', ') || 'nada nuevo')
          + `. El banco cerró en ${money(e.final)}.` + (r.saldo ? ` Puse ese saldo en ${r.saldo} y sumé lo que vino después.` : ''));
      }
      if (leidos.length) { save(); render(); $('bcForm').reset(); }
    } catch (err) { notas.push('No pude cargarlo: ' + err.message); }
    finally {
      ocupado = $('bcLeer').disabled = false; $('bcClave').value = ''; renderBcp();
      $('bcNota').innerHTML = notas.map(n => `<span class="bc-linea">${esc(n)}</span>`).join('');
    }
  };
  renderBcp();
}
