'use strict';
/* Mis Finanzas: los datos se guardan en el Drive de quien entra (nube.js) o, sin ingreso con Google, en este navegador. */

const STORE_KEY = 'mis-finanzas-v1';
const DEFAULT_CATS = {
  gasto: ['Alimentación', 'Vivienda', 'Servicios', 'Transporte', 'Salud', 'Educación', 'Entretenimiento', 'Ropa', 'Suscripciones', 'Deudas', 'Otros'],
  ingreso: ['Sueldo', 'Negocio', 'Freelance', 'Inversiones', 'Otros ingresos'],
};
const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569', '#0d9488', '#a16207'];

const CAT_ICON = {
  'Alimentación': '🍽️', 'Vivienda': '🏠', 'Servicios': '💡', 'Transporte': '🚌', 'Salud': '🩺', 'Educación': '🎓',
  'Entretenimiento': '🎬', 'Ropa': '👕', 'Suscripciones': '📺', 'Deudas': '💳', 'Otros': '📦',
  'Sueldo': '💼', 'Negocio': '🏪', 'Freelance': '💻', 'Inversiones': '📈', 'Otros ingresos': '💰',
};
const CAT_COLOR = {
  'Alimentación': '#f97316', 'Vivienda': '#2563eb', 'Servicios': '#eab308', 'Transporte': '#0891b2', 'Salud': '#16a34a',
  'Educación': '#7c3aed', 'Entretenimiento': '#db2777', 'Ropa': '#0d9488', 'Suscripciones': '#dc2626', 'Deudas': '#475569', 'Otros': '#94a3b8',
};
const catIcon = c => CAT_ICON[c] || '🏷️';
function catColor(c) {
  if (CAT_COLOR[c]) return CAT_COLOR[c];
  let h = 0; for (const ch of String(c)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

const fmt = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
const money = n => fmt.format(n || 0);
const $ = id => document.getElementById(id);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ym = d => d.slice(0, 7);
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

const DEMO = new URLSearchParams(location.search).has('demo');
let state = DEMO ? demoState() : load();
let month = todayISO().slice(0, 7);

function load() {
  if (window.nube) return normalize({}); // los datos llegan al entrar con Google
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.tx)) return normalize(s);
  } catch (e) { /* datos corruptos: empezar de cero */ }
  return normalize({});
}
function normalize(s) {
  return {
    ...s, // conserva lo que haya guardado una versión más nueva de la app
    version: 1,
    tx: Array.isArray(s.tx) ? s.tx : [],
    fijos: Array.isArray(s.fijos) ? s.fijos : [],
    deudas: Array.isArray(s.deudas) ? s.deudas : [],
    ingresos: Array.isArray(s.ingresos) ? s.ingresos : [],
    cobrar: Array.isArray(s.cobrar) ? s.cobrar : [],
    suscripciones: { avisos: [], manuales: [], ajustes: {}, ...s.suscripciones },
    plan: { diario: 0, ...s.plan, esperados: Array.isArray(s.plan?.esperados) ? s.plan.esperados : [] },
    cuentas: Array.isArray(s.cuentas) ? s.cuentas : [],
    ajenos: Array.isArray(s.ajenos) ? s.ajenos : [],
    habitos: { tope: 15, pareja: '', reglas: {}, grupos: [], nombres: {}, hormiga: {}, ...s.habitos },
    cats: s.cats && s.cats.gasto && s.cats.ingreso ? s.cats : structuredClone(DEFAULT_CATS),
    correo: normalizeCorreo(s.correo),
  };
}
function normalizeCorreo(c) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5);
  const desde = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  return { url: '', clave: '', nombre: '', tc: 0, ultima: 0, nota: '', desde, ignorados: [], pendientes: [], lectura: null, script: 1, pagadores: [], ingresosDesde: '2026-12-01', reglas: {}, cuentas: {}, ...c };
}
function save() {
  if (DEMO) return;
  if (window.nube) nube.guardar(); else localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- Datos de ejemplo (?demo=1): solo en memoria, nunca se guardan ---------- */
function demoState() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const s = normalize({}); const now = new Date();
  const fijos = [['Alquiler', 900, 1, 'Vivienda'], ['Luz y agua', 140, 10, 'Servicios'], ['Internet y celular', 129, 15, 'Servicios'], ['Netflix + Spotify', 63, 20, 'Suscripciones']];
  s.fijos = fijos.map(([nombre, monto, dia, categoria]) => ({ id: uid(), nombre, monto, dia, categoria, activo: true }));
  const vars = [['Almuerzo', 'Alimentación', 12, 25], ['Supermercado', 'Alimentación', 80, 220], ['Taxi / Uber', 'Transporte', 8, 25], ['Gasolina', 'Transporte', 60, 120], ['Cine', 'Entretenimiento', 25, 60], ['Farmacia', 'Salud', 15, 90], ['Ropa', 'Ropa', 60, 200], ['Curso online', 'Educación', 40, 150], ['Salida con amigos', 'Entretenimiento', 40, 140]];
  const medios = ['Efectivo', 'Débito', 'Crédito', 'Yape/Plin', 'Yape/Plin'];
  for (let back = 5; back >= 0; back--) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const days = back ? new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() : now.getDate();
    const day = n => `${k}-${String(Math.min(n, days)).padStart(2, '0')}`;
    s.tx.push({ id: uid(), tipo: 'ingreso', fecha: day(1), monto: 3200, categoria: 'Sueldo', desc: 'Sueldo', medio: 'Transferencia' });
    if (rnd() > .4) s.tx.push({ id: uid(), tipo: 'ingreso', fecha: day(12 + Math.floor(rnd() * 10)), monto: Math.round(400 + rnd() * 1200), categoria: 'Negocio', desc: 'Ventas ADMII', medio: 'Transferencia' });
    s.fijos.forEach(f => { if (f.dia <= days && (back || rnd() > .3)) s.tx.push({ id: uid(), tipo: 'gasto', fecha: day(f.dia), monto: f.monto, categoria: f.categoria, desc: f.nombre, medio: 'Transferencia', fijoId: f.id }); });
    const n = Math.round(days * 0.6);
    for (let i = 0; i < n; i++) {
      const v = vars[Math.floor(rnd() * vars.length)];
      s.tx.push({ id: uid(), tipo: 'gasto', fecha: day(1 + Math.floor(rnd() * days)), monto: Math.round((v[2] + rnd() * (v[3] - v[2])) * 10) / 10, categoria: v[1], desc: v[0], medio: medios[Math.floor(rnd() * medios.length)] });
    }
  }
  return s;
}

/* ---------- Navegación ---------- */
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.id === 'tab-' + b.dataset.tab));
}));
function shiftMonth(delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (DEMO) $('demoBanner').hidden = false;
render();
}
$('prevMonth').onclick = () => shiftMonth(-1);
$('nextMonth').onclick = () => shiftMonth(1);
$('monthPicker').onchange = e => { if (e.target.value) { month = e.target.value; render(); } };

/* ---------- Categorías ---------- */
function fillCats(select, tipo, selected) {
  select.innerHTML = state.cats[tipo].map(c => `<option${c === selected ? ' selected' : ''}>${esc(c)}</option>`).join('');
}
$('txTipo').onchange = () => fillCats($('txCategoria'), $('txTipo').value);
$('catAdd').onclick = () => {
  const tipo = confirm('¿La categoría es de GASTO? (Cancelar = ingreso)') ? 'gasto' : 'ingreso';
  const name = (prompt(`Nombre de la nueva categoría de ${tipo}:`) || '').trim();
  if (!name) return;
  if (state.cats[tipo].includes(name)) return toast('Esa categoría ya existe');
  state.cats[tipo].push(name); save(); render(); toast('Categoría agregada');
};

/* ---------- Movimientos ---------- */
$('txForm').onsubmit = e => {
  e.preventDefault();
  const id = $('txId').value;
  const data = {
    tipo: $('txTipo').value,
    fecha: $('txFecha').value,
    monto: Math.round(parseFloat($('txMonto').value) * 100) / 100,
    categoria: $('txCategoria').value,
    desc: $('txDesc').value.trim(),
    medio: $('txMedio').value,
  };
  if (!(data.monto > 0) || !data.fecha) return;
  if (id) {
    const t = state.tx.find(x => x.id === id);
    const antes = t.categoria;
    if (t.tipo === 'pago' && data.tipo === 'gasto') data.tipo = 'pago';
    Object.assign(t, data); window.cuentasDeForm?.(t);
    window.correoAlEditar?.(t, antes);
    toast('Movimiento actualizado');
  } else {
    const t = { id: uid(), ...data }; window.cuentasDeForm?.(t);
    state.tx.push(t);
    toast(data.tipo === 'ingreso' ? 'Ingreso registrado' : 'Gasto registrado');
  }
  save(); resetTxForm(); if (DEMO) $('demoBanner').hidden = false;
render();
};
$('txCancel').onclick = resetTxForm;
$('txSearch').oninput = renderTx;

function resetTxForm() {
  $('txId').value = '';
  $('txMonto').value = ''; $('txDesc').value = '';
  $('txFecha').value = ym(todayISO()) === month ? todayISO() : month + '-01';
  $('txSubmit').textContent = 'Agregar';
  $('txCancel').hidden = true;
  fillCats($('txCategoria'), $('txTipo').value);
  window.cuentasCampo?.();
}
function editTx(id) {
  const t = state.tx.find(x => x.id === id); if (!t) return;
  const tipo = t.tipo === 'pago' ? 'gasto' : t.tipo; // pago de tarjeta cuyas compras ya se anotaron: ver deudas.js
  $('txId').value = t.id; $('txTipo').value = tipo; fillCats($('txCategoria'), tipo, t.categoria);
  $('txFecha').value = t.fecha; $('txMonto').value = t.monto; $('txDesc').value = t.desc; $('txMedio').value = t.medio;
  window.cuentasCampo?.(t);
  $('txSubmit').textContent = 'Guardar cambios'; $('txCancel').hidden = false;
  $('txForm').scrollIntoView({ behavior: 'smooth' });
}
function deleteTx(id) {
  if (!confirm('¿Eliminar este movimiento?')) return;
  window.correoAlBorrar?.([...state.tx, ...state.ajenos].find(x => x.id === id));
  state.tx = state.tx.filter(x => x.id !== id); state.ajenos = state.ajenos.filter(x => x.id !== id); save(); if (DEMO) $('demoBanner').hidden = false;
render();
}

/* ---------- Gastos fijos ---------- */
$('fxForm').onsubmit = e => {
  e.preventDefault();
  state.fijos.push({
    id: uid(),
    nombre: $('fxNombre').value.trim(),
    monto: Math.round(parseFloat($('fxMonto').value) * 100) / 100,
    dia: Math.min(31, Math.max(1, parseInt($('fxDia').value, 10) || 1)),
    categoria: $('fxCategoria').value,
    activo: true,
  });
  save(); e.target.reset(); $('fxDia').value = 1; render(); toast('Gasto fijo guardado');
};
function fijoPago(f) { return state.tx.find(t => t.fijoId === f.id && ym(t.fecha) === month); }
function pagarFijo(id) {
  const f = state.fijos.find(x => x.id === id); if (!f || fijoPago(f)) return;
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const fecha = `${month}-${String(Math.min(f.dia, last)).padStart(2, '0')}`;
  state.tx.push({ id: uid(), tipo: 'gasto', fecha, monto: f.monto, categoria: f.categoria, desc: f.nombre, medio: 'Transferencia', fijoId: f.id });
  save(); render(); toast('Marcado como pagado');
}
function desmarcarFijo(id) {
  const f = state.fijos.find(x => x.id === id); const p = f && fijoPago(f); if (!p) return;
  window.correoAlBorrar?.(p);
  state.tx = state.tx.filter(t => t !== p); save(); if (DEMO) $('demoBanner').hidden = false;
render();
}
function editFijo(id) {
  const f = state.fijos.find(x => x.id === id); if (!f) return;
  const v = prompt(`Nuevo monto para "${f.nombre}" (S/):`, f.monto);
  if (v === null) return;
  const n = Math.round(parseFloat(v) * 100) / 100;
  if (!(n > 0)) return toast('Monto inválido');
  f.monto = n; save(); if (DEMO) $('demoBanner').hidden = false;
render();
}
function deleteFijo(id) {
  if (!confirm('¿Eliminar este gasto fijo? (Los pagos ya registrados se mantienen)')) return;
  state.fijos = state.fijos.filter(x => x.id !== id); save(); if (DEMO) $('demoBanner').hidden = false;
render();
}

/* ---------- Delegación de clicks en tablas ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const { act, id } = b.dataset;
  ({ editTx, deleteTx, pagarFijo, desmarcarFijo, editFijo, deleteFijo })[act]?.(id);
});

/* ---------- Render ---------- */
function monthTx(m = month) { return state.tx.filter(t => ym(t.fecha) === m); }
/* Yapeos y Plin de personas fuera de la lista de Ingresos: cambio de efectivo, su parte de una cuenta. Se ven y suben el saldo, pero no son ingreso. */
function recibidos() {
  const enTx = new Set(state.tx.flatMap(t => [t.correoId, t.yapeId]).filter(Boolean));
  return state.ajenos.filter(a => a.correoId && !a.propio && a.monto > 0 && !enTx.has(a.correoId) && !enTx.has(a.yapeId))
    .map(a => ({ ...a, tipo: 'recibido', categoria: 'Dinero recibido', medio: 'Yape/Plin' }));
}
function sum(arr) { return arr.reduce((a, t) => a + t.monto, 0); }
function lastMonths(n) {
  const [y, m] = month.split('-').map(Number);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}
const monthName = (k, opts = { month: 'long', year: 'numeric' }) => new Date(k + '-15T12:00').toLocaleDateString('es-PE', opts).replace('.', '');
const shortMoney = n => Math.abs(n) >= 1000 ? 'S/ ' + (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.0', '') + 'k' : 'S/ ' + Math.round(n);
const chartEmpty = (icon, text) => `<div class="chart-empty"><div class="big">${icon}</div>${esc(text)}</div>`;

function render() {
  $('monthPicker').value = month;
  fillCats($('fxCategoria'), 'gasto', $('fxCategoria').value);
  if (!$('txId').value) resetTxForm();
  window.deudasVincular?.();
  window.ingresosVincular?.();
  renderSummary(); renderTx(); renderFijos();
  window.renderDeudas?.();
  window.renderSip?.();
  window.renderBcp?.();
  window.renderIngresos?.();
  window.renderCobrar?.();
  window.renderSuscripciones?.();
  window.renderCorreo?.();
  window.renderCuentas?.();
  window.renderPlan?.();
  window.renderHabitos?.();
}

function renderSummary() {
  const tx = monthTx();
  const ing = sum(tx.filter(t => t.tipo === 'ingreso'));
  const gastos = tx.filter(t => t.tipo === 'gasto');
  const gas = sum(gastos);
  const fijos = sum(gastos.filter(t => t.fijoId || t.deudaId));
  const pend = state.fijos.filter(f => !fijoPago(f)).reduce((a, f) => a + f.monto, 0) + (window.deudasPendientes?.(month) || 0);
  const bal = ing - gas;
  const rate = ing > 0 ? Math.round((bal / ing) * 100) : null;

  { const mn = monthName(month).replace(' de ', ' '); $('heroMonth').textContent = mn.charAt(0).toUpperCase() + mn.slice(1); }
  $('heroTitle').textContent = !tx.length ? 'Tu dinero este mes' : bal >= 0 ? `Este mes te quedan ${money(bal)} 🎉` : `Gastaste ${money(-bal)} más de lo que ingresó`;
  $('heroSub').textContent = !tx.length
    ? 'Registra tus ingresos y gastos en la pestaña Movimientos para ver tus gráficos.'
    : `Ingresaste ${money(ing)} y gastaste ${money(gas)} en ${gastos.length} movimientos.` + (pend > 0 ? ` Te faltan pagar ${money(pend)} de gastos fijos${state.deudas.length ? ' y deudas' : ''}.` : '');

  $('kpiIngresos').textContent = money(ing);
  $('kpiGastos').textContent = money(gas);
  $('kpiBalance').textContent = money(bal);
  $('kpiBalance').className = bal >= 0 ? 'pos' : 'neg';
  $('kpiAhorro').textContent = rate === null ? '—' : rate + '%';
  $('kpiAhorroNote').textContent = rate === null ? 'Sin ingresos este mes' : rate >= 20 ? '¡Excelente! Meta 20% cumplida' : rate >= 0 ? 'Meta recomendada: 20%' : 'Estás gastando más de lo que ganas';

  const hist = lastMonths(6).map(k => { const t = monthTx(k); const i = sum(t.filter(x => x.tipo === 'ingreso')); const o = sum(t.filter(x => x.tipo === 'gasto')); return { k, in: i, out: o, bal: i - o }; });
  $('sparkIn').innerHTML = sparkline(hist.map(h => h.in), '#16a34a');
  $('sparkOut').innerHTML = sparkline(hist.map(h => h.out), '#dc2626');
  $('sparkBal').innerHTML = sparkline(hist.map(h => h.bal), '#2563eb');

  renderGauge(rate);
  renderFixed(fijos, gas - fijos, pend);
  renderMethods(gastos);
  renderCatChart(gastos);
  renderCumulative(tx, ing);
  renderTrend(hist);
  renderHeat(gastos);
  renderTop(gastos);
}

function sparkline(vals, color) {
  if (!vals.some(v => v)) return '';
  const w = 160, h = 28, max = Math.max(...vals), min = Math.min(0, ...vals), span = max - min || 1;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)]);
  const line = pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <polygon points="0,${h} ${line} ${w},${h}" fill="${color}" opacity=".12"/>
    <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
  </svg>`;
}

function renderGauge(rate) {
  const el = $('savingsGauge');
  if (rate === null) { el.innerHTML = chartEmpty('🐷', 'Registra un ingreso para ver tu ahorro'); return; }
  const v = Math.max(-100, Math.min(100, rate));
  const color = v >= 20 ? '#16a34a' : v >= 0 ? '#d97706' : '#dc2626';
  const R = 62, C = 80, cy = 82;
  const arc = (a0, a1) => { const p = a => `${(C + R * Math.cos(a)).toFixed(2)} ${(cy + R * Math.sin(a)).toFixed(2)}`; return `M${p(a0)} A${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}`; };
  const end = Math.PI + (Math.max(0, v) / 100) * Math.PI;
  const goal = Math.PI + 0.2 * Math.PI;
  el.innerHTML = `<svg viewBox="0 0 160 110" width="100%" height="150" role="img" aria-label="Tasa de ahorro ${rate}%">
      <path d="${arc(Math.PI, 2 * Math.PI - 0.0001)}" fill="none" stroke="#f1f5f9" stroke-width="16" stroke-linecap="round"/>
      ${v > 0 ? `<path d="${arc(Math.PI, end)}" fill="none" stroke="${color}" stroke-width="16" stroke-linecap="round"/>` : ''}
      <line x1="${C + (R - 12) * Math.cos(goal)}" y1="${cy + (R - 12) * Math.sin(goal)}" x2="${C + (R + 12) * Math.cos(goal)}" y2="${cy + (R + 12) * Math.sin(goal)}" stroke="#0f172a" stroke-width="2"/>
      <text x="${C + (R + 18) * Math.cos(goal) - 4}" y="${cy + (R + 18) * Math.sin(goal)}" font-size="9" fill="#64748b">meta</text>
      <text x="${C}" y="${cy - 8}" text-anchor="middle" font-size="26" font-weight="700" fill="${color}">${rate}%</text>
      <text x="${C}" y="${cy + 10}" text-anchor="middle" font-size="10" fill="#64748b">de tus ingresos</text>
    </svg>`;
}

function renderFixed(fijos, variables, pend) {
  const el = $('fixedChart');
  const total = fijos + variables + pend;
  if (!total) { el.innerHTML = chartEmpty('📌', 'Sin gastos este mes'); return; }
  const seg = [['Fijos pagados', fijos, '#2563eb'], ['Variables', variables, '#f59e0b'], ['Fijos por pagar', pend, '#cbd5e1']].filter(s => s[1] > 0);
  const paidPct = (fijos + pend) ? Math.round(fijos / (fijos + pend) * 100) : 100;
  el.innerHTML = `
    <div style="display:flex;height:22px;border-radius:999px;overflow:hidden;margin:8px 0 14px">
      ${seg.map(s => `<div title="${esc(s[0])}: ${esc(money(s[1]))}" style="width:${s[1] / total * 100}%;background:${s[2]}"></div>`).join('')}
    </div>
    <ul class="legend" style="margin:0">${seg.map(s => `<li><span class="sw" style="background:${s[2]}"></span>${s[0]}<span class="val">${money(s[1])}</span><span class="pct">${Math.round(s[1] / total * 100)}%</span></li>`).join('')}</ul>
    <p class="kpi-note" style="margin-top:12px">✅ Llevas pagado el <b>${paidPct}%</b> de tus gastos fijos${state.deudas.length ? ' y deudas' : ''}.</p>`;
}

const METHOD_ICON = { 'Efectivo': '💵', 'Débito': '💳', 'Crédito': '🏦', 'Yape/Plin': '📱', 'Transferencia': '🔁' };
function renderMethods(gastos) {
  const el = $('methodChart');
  const by = {};
  gastos.forEach(t => { by[t.medio] = (by[t.medio] || 0) + t.monto; });
  const items = Object.entries(by).sort((a, b) => b[1] - a[1]);
  if (!items.length) { el.innerHTML = chartEmpty('💳', 'Sin gastos este mes'); return; }
  const max = items[0][1];
  el.innerHTML = items.map(([k, v], i) => `
    <div class="hbar"><span>${METHOD_ICON[k] || '💳'} ${esc(k)}</span>
      <div class="track"><div class="fill" style="width:${v / max * 100}%;background:${PALETTE[(i + 5) % PALETTE.length]}"></div></div>
      <span class="v">${shortMoney(v)}</span></div>`).join('');
}

function renderCatChart(gastos) {
  const el = $('catChart');
  const by = {};
  gastos.forEach(t => { by[t.categoria] = (by[t.categoria] || 0) + t.monto; });
  const items = Object.entries(by).sort((a, b) => b[1] - a[1]);
  const total = items.reduce((a, [, v]) => a + v, 0);
  if (!total) { el.innerHTML = chartEmpty('🍩', 'Aquí verás en qué se va tu dinero'); return; }
  const R = 78, r = 50, C = 90;
  let ang = -Math.PI / 2, paths = '';
  items.forEach(([k, v]) => {
    const a = (v / total) * Math.PI * 2;
    const color = catColor(k);
    if (items.length === 1) {
      paths += `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="${color}" stroke-width="${R - r}"/>`;
    } else {
      const p = (rad, an) => `${(C + rad * Math.cos(an)).toFixed(2)} ${(C + rad * Math.sin(an)).toFixed(2)}`;
      const large = a > Math.PI ? 1 : 0, end = ang + a;
      paths += `<path d="M${p(R, ang)} A${R} ${R} 0 ${large} 1 ${p(R, end)} L${p(r, end)} A${r} ${r} 0 ${large} 0 ${p(r, ang)}Z" fill="${color}" stroke="#fff" stroke-width="2"><title>${esc(k)}: ${esc(money(v))}</title></path>`;
      if (a > 0.45) { const mid = ang + a / 2, rm = (R + r) / 2; paths += `<text x="${C + rm * Math.cos(mid)}" y="${C + rm * Math.sin(mid) + 5}" text-anchor="middle" font-size="14">${catIcon(k)}</text>`; }
    }
    ang += a;
  });
  el.innerHTML = `
    <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap;justify-content:center">
      <svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label="Gastos por categoría">
        ${paths}
        <text x="${C}" y="${C - 4}" text-anchor="middle" font-size="11" fill="#64748b">Total</text>
        <text x="${C}" y="${C + 14}" text-anchor="middle" font-size="14" font-weight="700" fill="#0f172a">${esc(money(total))}</text>
      </svg>
      <ul class="legend" style="flex:1;min-width:200px;margin:0">${items.map(([k, v]) => `
        <li><span class="sw" style="background:${catColor(k)}"></span><span class="em">${catIcon(k)}</span>${esc(k)}
        <span class="val">${money(v)}</span><span class="pct">${Math.round(v / total * 100)}%</span></li>`).join('')}
      </ul>
    </div>`;
}

function renderCumulative(tx, ing) {
  const el = $('cumChart');
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const daily = Array(days).fill(0);
  tx.filter(t => t.tipo === 'gasto').forEach(t => { daily[+t.fecha.slice(8) - 1] += t.monto; });
  if (!daily.some(Boolean)) { el.innerHTML = chartEmpty('📈', 'Verás cómo crece tu gasto día a día'); return; }
  const isCur = month === todayISO().slice(0, 7);
  const lastDay = isCur ? +todayISO().slice(8) : days;
  let acc = 0; const cum = daily.map(v => (acc += v));
  const W = 360, H = 190, pl = 44, pr = 10, pt = 12, pb = 24;
  const max = Math.max(cum[days - 1], ing) * 1.08 || 1;
  const x = d => pl + (d / (days - 1)) * (W - pl - pr);
  const yv = v => pt + (1 - v / max) * (H - pt - pb);
  const pts = cum.slice(0, lastDay).map((v, i) => `${x(i).toFixed(1)},${yv(v).toFixed(1)}`).join(' ');
  const ticks = [0, .25, .5, .75, 1].map(f => max * f);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Gasto acumulado del mes">
      <defs><linearGradient id="gCum" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dc2626" stop-opacity=".28"/><stop offset="1" stop-color="#dc2626" stop-opacity="0"/></linearGradient></defs>
      ${ticks.map(v => `<line x1="${pl}" x2="${W - pr}" y1="${yv(v)}" y2="${yv(v)}" stroke="#f1f5f9"/><text x="${pl - 6}" y="${yv(v) + 3}" text-anchor="end" font-size="9" fill="#94a3b8">${shortMoney(v)}</text>`).join('')}
      ${ing ? `<line x1="${pl}" x2="${W - pr}" y1="${yv(ing)}" y2="${yv(ing)}" stroke="#16a34a" stroke-dasharray="5 4" stroke-width="1.5"/><text x="${W - pr}" y="${yv(ing) - 5}" text-anchor="end" font-size="10" fill="#16a34a">Ingresos ${esc(shortMoney(ing))}</text>` : ''}
      <polygon points="${x(0)},${yv(0)} ${pts} ${x(lastDay - 1)},${yv(0)}" fill="url(#gCum)"/>
      <polyline points="${pts}" fill="none" stroke="#dc2626" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="${x(lastDay - 1)}" cy="${yv(cum[lastDay - 1])}" r="4" fill="#dc2626"/>
      ${[1, 8, 15, 22, days].map(d => `<text x="${x(d - 1)}" y="${H - 6}" text-anchor="middle" font-size="9" fill="#94a3b8">${d}</text>`).join('')}
    </svg>
    <div class="chart-legend"><span><i style="background:#dc2626"></i>Gasto acumulado: ${esc(money(cum[lastDay - 1]))}</span>${ing ? '<span><i style="background:#16a34a"></i>Tope: tus ingresos</span>' : ''}</div>`;
}

function renderTrend(hist) {
  const el = $('trendChart');
  if (!hist.some(h => h.in || h.out)) { el.innerHTML = chartEmpty('📊', 'Aún no hay historial'); return; }
  const W = 360, H = 200, pl = 44, pr = 8, pt = 12, pb = 26;
  const max = Math.max(1, ...hist.flatMap(d => [d.in, d.out])) * 1.1;
  const gw = (W - pl - pr) / hist.length, bw = Math.min(18, gw / 3);
  const yv = v => pt + (1 - v / max) * (H - pt - pb);
  const ticks = [0, .5, 1].map(f => max * f);
  const balPts = hist.map((d, i) => `${pl + gw * i + gw / 2},${yv(Math.max(0, d.bal))}`).join(' ');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Ingresos y gastos por mes">
      ${ticks.map(v => `<line x1="${pl}" x2="${W - pr}" y1="${yv(v)}" y2="${yv(v)}" stroke="#f1f5f9"/><text x="${pl - 6}" y="${yv(v) + 3}" text-anchor="end" font-size="9" fill="#94a3b8">${shortMoney(v)}</text>`).join('')}
      ${hist.map((d, i) => { const cx = pl + gw * i + gw / 2; return `
        <rect x="${cx - bw - 1}" y="${yv(d.in)}" width="${bw}" height="${yv(0) - yv(d.in)}" rx="4" fill="#16a34a"><title>Ingresos ${esc(money(d.in))}</title></rect>
        <rect x="${cx + 1}" y="${yv(d.out)}" width="${bw}" height="${yv(0) - yv(d.out)}" rx="4" fill="#f87171"><title>Gastos ${esc(money(d.out))}</title></rect>
        <text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="10" fill="${d.k === month ? '#0f172a' : '#94a3b8'}" font-weight="${d.k === month ? 700 : 400}">${monthName(d.k, { month: 'short' })}</text>`; }).join('')}
      <polyline points="${balPts}" fill="none" stroke="#2563eb" stroke-width="2" stroke-dasharray="4 3"/>
      ${hist.map((d, i) => `<circle cx="${pl + gw * i + gw / 2}" cy="${yv(Math.max(0, d.bal))}" r="3" fill="#2563eb"><title>Ahorro ${esc(money(d.bal))}</title></circle>`).join('')}
    </svg>
    <div class="chart-legend"><span><i style="background:#16a34a"></i>Ingresos</span><span><i style="background:#f87171"></i>Gastos</span><span><i style="background:#2563eb"></i>Lo que ahorraste</span></div>`;
}

function renderHeat(gastos) {
  const el = $('heatChart');
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const daily = Array(days).fill(0);
  gastos.forEach(t => { daily[+t.fecha.slice(8) - 1] += t.monto; });
  const max = Math.max(...daily);
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7; // lunes = 0
  const today = todayISO();
  const lvl = v => !v ? '' : v / max > .75 ? 'lvl4' : v / max > .5 ? 'lvl3' : v / max > .25 ? 'lvl2' : 'lvl1';
  const maxDay = daily.indexOf(max) + 1;
  el.innerHTML = `<div class="heat">
      ${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<div class="dow">${d}</div>`).join('')}
      ${'<div></div>'.repeat(offset)}
      ${daily.map((v, i) => { const iso = `${month}-${String(i + 1).padStart(2, '0')}`; return `<div class="day ${lvl(v)}${iso === today ? ' today' : ''}" title="${i + 1}: ${esc(money(v))}">${i + 1}</div>`; }).join('')}
    </div>
    <div class="heat-scale">Menos <span style="background:#f8fafc"></span><span style="background:#fee2e2"></span><span style="background:#fca5a5"></span><span style="background:#f87171"></span><span style="background:#dc2626"></span> Más</div>
    ${max ? `<p class="kpi-note">🔺 Tu día de más gasto fue el <b>${maxDay}</b> con ${money(max)}.</p>` : ''}`;
}

function renderTop(gastos) {
  const el = $('topList');
  const top = [...gastos].sort((a, b) => b.monto - a.monto).slice(0, 5);
  if (!top.length) { el.innerHTML = `<div class="empty"><div class="empty-art">🔥</div><p>Cuando registres gastos verás aquí los más grandes.</p></div>`; return; }
  const max = top[0].monto;
  el.innerHTML = top.map((t, i) => `
    <div class="top-item">
      <span class="top-rank">${i + 1}</span>
      <span class="top-ico" style="background:${catColor(t.categoria)}22">${catIcon(t.categoria)}</span>
      <div class="top-main"><b>${esc(t.desc || t.categoria)}</b><small>${esc(t.categoria)} · ${esc(t.fecha.slice(8))}/${esc(t.fecha.slice(5, 7))} · ${esc(t.medio)}</small>
        <div class="top-bar" style="width:${t.monto / max * 100}%;background:${catColor(t.categoria)}"></div></div>
      <span class="top-amt">${money(t.monto)}</span>
    </div>`).join('');
}

function chip(cat) {
  return `<span class="chip" style="background:${catColor(cat)}1a"><span class="ci">${catIcon(cat)}</span>${esc(cat)}</span>`;
}

function renderTx() {
  const q = $('txSearch').value.trim().toLowerCase();
  const tx = [...monthTx(), ...recibidos().filter(t => ym(t.fecha) === month)]
    .filter(t => !q || [t.desc, t.categoria, t.medio, window.correoCuenta?.(t)].join(' ').toLowerCase().includes(q))
    .sort(masReciente);
  $('txBody').innerHTML = tx.map(t => `
    <tr>
      <td>${esc(t.fecha.slice(8))}/${esc(t.fecha.slice(5, 7))}${horaCorta(t) ? `<br><small class="muted">${horaCorta(t)}</small>` : ''}</td>
      <td class="desc">${esc(t.desc || '—')}${t.fijoId || t.ingresoId ? '<span class="tag">fijo</span>' : ''}${t.deudaId ? '<span class="tag">deuda</span>' : ''}${t.cobroId ? '<span class="tag">te debía</span>' : ''}${t.tipo === 'pago' ? '<span class="tag">no suma como gasto</span>' : t.tipo === 'recibido' ? '<span class="tag">no es ingreso</span>' : ''}</td>
      <td>${chip(t.categoria)}</td>
      <td>${METHOD_ICON[t.medio] || ''} ${esc(t.medio)}${t.cuenta || t.cuentaId ? `<br><small class="muted">${esc(window.correoCuenta?.(t) || t.cuenta)}</small>` : ''}</td>
      <td class="num ${t.tipo === 'ingreso' ? 'pos' : ['pago', 'recibido'].includes(t.tipo) ? 'muted' : 'neg'}">${['ingreso', 'recibido'].includes(t.tipo) ? '+' : '−'}${money(t.monto)}</td>
      <td class="num">${t.tipo === 'recibido' ? '' : `<button class="icon" data-act="editTx" data-id="${t.id}" title="Editar">✎</button>`}<button class="icon" data-act="deleteTx" data-id="${t.id}" title="Eliminar">✕</button></td>
    </tr>`).join('');
  $('txEmpty').hidden = tx.length > 0;
}

function renderFijos() {
  const list = [...state.fijos].sort((a, b) => a.dia - b.dia);
  $('fxBody').innerHTML = list.map(f => {
    const paid = fijoPago(f);
    return `
    <tr>
      <td>${f.dia}</td>
      <td class="desc">${esc(f.nombre)}</td>
      <td>${chip(f.categoria)}</td>
      <td class="num">${money(f.monto)}</td>
      <td>${paid
        ? `<span class="status pos">✓ Pagado</span> <button class="icon" data-act="desmarcarFijo" data-id="${f.id}" title="Deshacer">↺</button>`
        : `<button data-act="pagarFijo" data-id="${f.id}">Marcar pagado</button>`}</td>
      <td class="num"><button class="icon" data-act="editFijo" data-id="${f.id}" title="Cambiar monto">✎</button><button class="icon" data-act="deleteFijo" data-id="${f.id}" title="Eliminar">✕</button></td>
    </tr>`;
  }).join('');
  $('fxEmpty').hidden = list.length > 0;
  $('fxTotal').textContent = money(list.reduce((a, f) => a + f.monto, 0));
}

/* ---------- Respaldo cifrado (Web Crypto: PBKDF2 + AES-GCM) ---------- */
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function deriveKey(pass, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('bkExport').onclick = async () => {
  const pass = $('bkPass').value;
  if (pass.length < 8) return toast('Usa una contraseña de al menos 8 caracteres');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iter = 250000;
  const key = await deriveKey(pass, salt, iter);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(state)));
  const file = { app: 'mis-finanzas', v: 1, kdf: 'PBKDF2-SHA256', iter, salt: b64(salt), iv: b64(iv), data: b64(ct) };
  download(`finanzas-respaldo-${todayISO()}.json`, JSON.stringify(file), 'application/json');
  toast('Respaldo cifrado descargado');
};
$('bkImport').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const file = JSON.parse(await f.text());
    if (file.app !== 'mis-finanzas') throw new Error('formato');
    const pass = $('bkPass').value || prompt('Contraseña del respaldo:') || '';
    const key = await deriveKey(pass, unb64(file.salt), file.iter);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, key, unb64(file.data));
    const data = normalize(JSON.parse(new TextDecoder().decode(pt)));
    if (!confirm(`El respaldo tiene ${data.tx.length} movimientos, ${data.fijos.length} gastos fijos y ${data.deudas.length} deudas. ¿Reemplazar los datos actuales?`)) return;
    state = data; save(); render(); toast('Respaldo restaurado');
  } catch (err) {
    toast(err.message === 'formato' ? 'Archivo no válido' : 'Contraseña incorrecta o archivo dañado');
  }
};
$('csvExport').onclick = () => {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Fecha', 'Tipo', 'Categoría', 'Descripción', 'Medio', 'Cuenta', 'Monto', 'Fijo', 'Hora']]
    .concat([...state.tx, ...recibidos()].sort((a, b) => masReciente(b, a))
      .map(t => [t.fecha, t.tipo, t.categoria, t.desc, t.medio, window.correoCuenta?.(t) || '', (['ingreso', 'recibido'].includes(t.tipo) ? t.monto : -t.monto).toFixed(2), t.fijoId ? 'sí' : '', horaDe(t)]));
  download(`movimientos-${todayISO()}.csv`, '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
};
$('wipe').onclick = () => {
  if (!confirm('Esto borra TODOS tus datos de la app' + (window.nube ? ', en todos tus equipos' : '') + '. ¿Exportaste un respaldo?')) return;
  if (prompt('Escribe BORRAR para confirmar') !== 'BORRAR') return;
  localStorage.removeItem(STORE_KEY); state = normalize({}); save(); render(); toast('Datos borrados');
};

if (DEMO) $('demoBanner').hidden = false;
render();
