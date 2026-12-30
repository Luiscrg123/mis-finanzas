'use strict';
/* Mis Finanzas: todo se guarda en localStorage de este navegador. correo.js es lo único que usa la red. */

const STORE_KEY = 'mis-finanzas-v1';
const DEFAULT_CATS = {
  gasto: ['Alimentación', 'Vivienda', 'Servicios', 'Transporte', 'Salud', 'Educación', 'Entretenimiento', 'Ropa', 'Suscripciones', 'Deudas', 'Otros'],
  ingreso: ['Sueldo', 'Negocio', 'Freelance', 'Inversiones', 'Otros ingresos'],
};
const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569', '#0d9488', '#a16207'];

const fmt = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
const money = n => fmt.format(n || 0);
const $ = id => document.getElementById(id);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ym = d => d.slice(0, 7);
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

let state = load();
let month = todayISO().slice(0, 7);

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.tx)) return normalize(s);
  } catch (e) { /* datos corruptos: empezar de cero */ }
  return normalize({});
}
function normalize(s) {
  return {
    version: 1,
    tx: Array.isArray(s.tx) ? s.tx : [],
    fijos: Array.isArray(s.fijos) ? s.fijos : [],
    cats: s.cats && s.cats.gasto && s.cats.ingreso ? s.cats : structuredClone(DEFAULT_CATS),
    correo: normalizeCorreo(s.correo),
  };
}
function normalizeCorreo(c) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5);
  const desde = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  return { url: '', clave: '', nombre: '', tc: 0, ultima: 0, nota: '', desde, ignorados: [], reglas: {}, ...c };
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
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
    Object.assign(t, data);
    window.correoAlEditar?.(t, antes);
    toast('Movimiento actualizado');
  } else {
    state.tx.push({ id: uid(), ...data });
    toast(data.tipo === 'ingreso' ? 'Ingreso registrado' : 'Gasto registrado');
  }
  save(); resetTxForm(); render();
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
}
function editTx(id) {
  const t = state.tx.find(x => x.id === id); if (!t) return;
  $('txId').value = t.id; $('txTipo').value = t.tipo; fillCats($('txCategoria'), t.tipo, t.categoria);
  $('txFecha').value = t.fecha; $('txMonto').value = t.monto; $('txDesc').value = t.desc; $('txMedio').value = t.medio;
  $('txSubmit').textContent = 'Guardar cambios'; $('txCancel').hidden = false;
  $('txForm').scrollIntoView({ behavior: 'smooth' });
}
function deleteTx(id) {
  if (!confirm('¿Eliminar este movimiento?')) return;
  window.correoAlBorrar?.(state.tx.find(x => x.id === id));
  state.tx = state.tx.filter(x => x.id !== id); save(); render();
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
  state.tx = state.tx.filter(t => t !== p); save(); render();
}
function editFijo(id) {
  const f = state.fijos.find(x => x.id === id); if (!f) return;
  const v = prompt(`Nuevo monto para "${f.nombre}" (S/):`, f.monto);
  if (v === null) return;
  const n = Math.round(parseFloat(v) * 100) / 100;
  if (!(n > 0)) return toast('Monto inválido');
  f.monto = n; save(); render();
}
function deleteFijo(id) {
  if (!confirm('¿Eliminar este gasto fijo? (Los pagos ya registrados se mantienen)')) return;
  state.fijos = state.fijos.filter(x => x.id !== id); save(); render();
}

/* ---------- Delegación de clicks en tablas ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const { act, id } = b.dataset;
  ({ editTx, deleteTx, pagarFijo, desmarcarFijo, editFijo, deleteFijo })[act]?.(id);
});

/* ---------- Render ---------- */
function monthTx(m = month) { return state.tx.filter(t => ym(t.fecha) === m); }
function sum(arr) { return arr.reduce((a, t) => a + t.monto, 0); }

function render() {
  $('monthPicker').value = month;
  fillCats($('fxCategoria'), 'gasto', $('fxCategoria').value);
  if (!$('txId').value) resetTxForm();
  renderSummary(); renderTx(); renderFijos();
  window.renderCorreo?.();
}

function renderSummary() {
  const tx = monthTx();
  const ing = sum(tx.filter(t => t.tipo === 'ingreso'));
  const gastos = tx.filter(t => t.tipo === 'gasto');
  const gas = sum(gastos);
  const fijos = sum(gastos.filter(t => t.fijoId));
  const pend = state.fijos.filter(f => !fijoPago(f)).reduce((a, f) => a + f.monto, 0);
  const bal = ing - gas;
  $('kpiIngresos').textContent = money(ing);
  $('kpiGastos').textContent = money(gas);
  $('kpiBalance').textContent = money(bal);
  $('kpiBalance').className = bal >= 0 ? 'pos' : 'neg';
  $('kpiAhorro').textContent = ing > 0 ? Math.round((bal / ing) * 100) + '%' : '—';
  $('kpiFijos').textContent = money(fijos);
  $('kpiVariables').textContent = money(gas - fijos);
  $('kpiPendientes').textContent = money(pend);
  $('kpiPendientes').className = pend > 0 ? 'warn' : '';
  renderCatChart(gastos);
  renderTrend();
}

function renderCatChart(gastos) {
  const el = $('catChart');
  const by = {};
  gastos.forEach(t => { by[t.categoria] = (by[t.categoria] || 0) + t.monto; });
  const items = Object.entries(by).sort((a, b) => b[1] - a[1]);
  const total = items.reduce((a, [, v]) => a + v, 0);
  if (!total) { el.innerHTML = '<p class="muted">Sin gastos registrados este mes.</p>'; return; }
  const R = 70, r = 44, C = 90;
  let ang = -Math.PI / 2, paths = '';
  items.forEach(([, v], i) => {
    const a = (v / total) * Math.PI * 2;
    const color = PALETTE[i % PALETTE.length];
    if (items.length === 1) {
      paths += `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="${color}" stroke-width="${R - r}"/>`;
    } else {
      const p = (rad, ang) => `${(C + rad * Math.cos(ang)).toFixed(2)} ${(C + rad * Math.sin(ang)).toFixed(2)}`;
      const large = a > Math.PI ? 1 : 0, end = ang + a;
      paths += `<path d="M${p(R, ang)} A${R} ${R} 0 ${large} 1 ${p(R, end)} L${p(r, end)} A${r} ${r} 0 ${large} 0 ${p(r, ang)}Z" fill="${color}" stroke="var(--card)" stroke-width="1.5"/>`;
    }
    ang += a;
  });
  el.innerHTML = `
    <svg viewBox="0 0 180 180" width="180" height="180" style="display:block;margin:0 auto" role="img" aria-label="Gastos por categoría">
      ${paths}
      <text x="${C}" y="${C - 4}" text-anchor="middle" font-size="11" fill="var(--muted)">Total</text>
      <text x="${C}" y="${C + 14}" text-anchor="middle" font-size="14" font-weight="600" fill="var(--text)">${esc(money(total))}</text>
    </svg>
    <ul class="legend">${items.map(([k, v], i) => `
      <li><span class="sw" style="background:${PALETTE[i % PALETTE.length]}"></span>${esc(k)}
      <span class="val">${money(v)}</span><span class="pct">${Math.round(v / total * 100)}%</span></li>`).join('')}
    </ul>`;
}

function renderTrend() {
  const [y, m] = month.split('-').map(Number);
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const data = months.map(k => {
    const tx = monthTx(k);
    return { k, in: sum(tx.filter(t => t.tipo === 'ingreso')), out: sum(tx.filter(t => t.tipo === 'gasto')) };
  });
  const max = Math.max(1, ...data.flatMap(d => [d.in, d.out]));
  const label = k => new Date(k + '-15').toLocaleDateString('es-PE', { month: 'short' }).replace('.', '');
  $('trendChart').innerHTML = `
    <div class="bars">${data.map(d => `
      <div class="bar-group">
        <div class="bar-pair">
          <div class="bar in" style="height:${(d.in / max) * 100}%" title="Ingresos ${esc(money(d.in))}"></div>
          <div class="bar out" style="height:${(d.out / max) * 100}%" title="Gastos ${esc(money(d.out))}"></div>
        </div>
        <span class="bar-label">${label(d.k)}</span>
      </div>`).join('')}
    </div>
    <div class="chart-legend"><span><i style="background:var(--pos)"></i>Ingresos</span><span><i style="background:var(--neg)"></i>Gastos</span></div>`;
}

function renderTx() {
  const q = $('txSearch').value.trim().toLowerCase();
  const tx = monthTx()
    .filter(t => !q || [t.desc, t.categoria, t.medio].join(' ').toLowerCase().includes(q))
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  $('txBody').innerHTML = tx.map(t => `
    <tr>
      <td>${esc(t.fecha.slice(8))}/${esc(t.fecha.slice(5, 7))}</td>
      <td class="desc">${esc(t.desc || '—')}${t.fijoId ? '<span class="tag">fijo</span>' : ''}</td>
      <td>${esc(t.categoria)}</td>
      <td>${esc(t.medio)}</td>
      <td class="num ${t.tipo === 'ingreso' ? 'pos' : 'neg'}">${t.tipo === 'ingreso' ? '+' : '−'}${money(t.monto)}</td>
      <td class="num"><button class="icon" data-act="editTx" data-id="${t.id}" title="Editar">✎</button><button class="icon" data-act="deleteTx" data-id="${t.id}" title="Eliminar">✕</button></td>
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
      <td>${esc(f.categoria)}</td>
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
    if (!confirm(`El respaldo tiene ${data.tx.length} movimientos y ${data.fijos.length} gastos fijos. ¿Reemplazar los datos actuales?`)) return;
    state = data; save(); render(); toast('Respaldo restaurado');
  } catch (err) {
    toast(err.message === 'formato' ? 'Archivo no válido' : 'Contraseña incorrecta o archivo dañado');
  }
};
$('csvExport').onclick = () => {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Fecha', 'Tipo', 'Categoría', 'Descripción', 'Medio', 'Monto', 'Fijo']]
    .concat([...state.tx].sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map(t => [t.fecha, t.tipo, t.categoria, t.desc, t.medio, (t.tipo === 'gasto' ? -t.monto : t.monto).toFixed(2), t.fijoId ? 'sí' : '']));
  download(`movimientos-${todayISO()}.csv`, '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
};
$('wipe').onclick = () => {
  if (!confirm('Esto borra TODOS tus datos de este navegador. ¿Exportaste un respaldo?')) return;
  if (prompt('Escribe BORRAR para confirmar') !== 'BORRAR') return;
  localStorage.removeItem(STORE_KEY); state = load(); render(); toast('Datos borrados');
};

render();
