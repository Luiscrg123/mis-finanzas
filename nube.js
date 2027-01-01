'use strict';
/* Ingreso con Google. La página no contiene datos: viven en la carpeta privada de la app en el Drive de quien entra
 * (permiso drive.appdata, que no deja ver ningún otro archivo). Se carga antes que app.js.
 * Si GOOGLE_CLIENTE está vacío, la app funciona sin ingreso y guarda en este navegador. */
const GOOGLE_CLIENTE = '585282221588-djjh6ls99j1h56tov2nbtcso664t01em.apps.googleusercontent.com'; // ID de cliente OAuth de Google Cloud. Es público: solo sirve desde la dirección web autorizada.

/* ---- Funciones puras ---- */
const esObjeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function iguales(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => iguales(x, b[i]));
  if (!esObjeto(a) || !esObjeto(b)) return false;
  const claves = o => Object.keys(o).filter(k => o[k] !== undefined), ka = claves(a);
  return ka.length === claves(b).length && ka.every(k => iguales(a[k], b[k]));
}

/* Une dos versiones que salieron de base: de cada lado queda lo que cambió. Si ambos cambiaron lo mismo, gana local. */
function fusionar(base, local, remoto) {
  if (iguales(local, remoto) || iguales(base, remoto)) return local;
  if (iguales(base, local)) return remoto;
  if (esObjeto(local) && esObjeto(remoto)) {
    const b = esObjeto(base) ? base : {}, r = {};
    for (const k of new Set([...Object.keys(remoto), ...Object.keys(local)])) {
      const v = fusionar(b[k], local[k], remoto[k]);
      if (v !== undefined) r[k] = v;
    }
    return r;
  }
  if (Array.isArray(local) && Array.isArray(remoto)) {
    /* Los recibos de una tarjeta no llevan id: se reconocen por su mes de vencimiento. */
    const clave = x => esObjeto(x) ? x.id ?? x.vence?.slice(0, 7) ?? JSON.stringify(x) : JSON.stringify(x);
    const mapa = l => new Map((Array.isArray(l) ? l : []).map(x => [clave(x), x]));
    const b = mapa(base), l = mapa(local), r = mapa(remoto);
    const out = [...new Set([...r.keys(), ...l.keys()])].map(k => fusionar(b.get(k), l.get(k), r.get(k))).filter(x => x !== undefined);
    return out.length && out.every(x => esObjeto(x) && !x.id && x.vence) ? out.sort((x, y) => x.vence.localeCompare(y.vence)) : out;
  }
  return local;
}

/* Dos equipos pueden haber leído el mismo correo por separado: queda un solo movimiento, una sola tarjeta y una sola cuenta. */
function sinRepetir(s) {
  const tarjetas = new Map(), cambio = {};
  const deudas = s.deudas.filter(d => {
    if (d.tipo !== 'tarjeta') return true;
    const k = d.nombre.trim().toUpperCase(), queda = tarjetas.get(k);
    if (!queda) { tarjetas.set(k, d); return true; }
    cambio[d.id] = queda.id;
    return false;
  });
  for (const d of s.deudas) if (cambio[d.id]) {
    const queda = tarjetas.get(d.nombre.trim().toUpperCase());
    queda.recibos = fusionar([], queda.recibos, d.recibos);
    queda.comprasAnotadas ||= d.comprasAnotadas;
  }
  for (const t of s.tx) if (cambio[t.deudaId]) t.deudaId = cambio[t.deudaId];
  /* La misma cuenta puesta en dos equipos sumaría dos veces su saldo: queda la que ya estaba en Drive. */
  const porNombre = new Map(), otraCuenta = {};
  const cuentas = (s.cuentas || []).filter(c => {
    const k = c.nombre.trim().toUpperCase(), queda = porNombre.get(k);
    if (!queda) { porNombre.set(k, c); return true; }
    otraCuenta[c.id] = queda.id; return false;
  });
  for (const t of [...s.tx, ...(s.ajenos || [])]) if (otraCuenta[t.cuentaId]) t.cuentaId = otraCuenta[t.cuentaId];
  const tx = unirPorAviso(s.tx), ajenos = unirPorAviso(s.ajenos || []);
  for (const a of ajenos.lista) if (ajenos.cambio[a.par]) a.par = ajenos.cambio[a.par];
  return { ...s, deudas, cuentas, tx: tx.lista, ...(s.ajenos && { ajenos: ajenos.lista }) };
}

/* Un movimiento se reconoce por el aviso del banco (correoId) o por el de la lista de Yape (yapeId, o correoId si llegó solo).
 * Dos que comparten alguno son el mismo: queda uno, de preferencia el enlazado a una deuda, con ambos avisos. */
function unirPorAviso(lista) {
  const avisos = t => [t.correoId, t.yapeId, t.bancoId].filter(Boolean), por = new Map(), fuera = new Set(), cambio = {};
  for (const t of [...lista].sort((a, b) => !!b.yapeId - !!a.yapeId)) {
    const otro = avisos(t).map(k => por.get(k)).find(Boolean);
    let queda = t;
    if (otro) {
      const sale = t.deudaId && !otro.deudaId ? otro : t;
      queda = sale === t ? otro : t;
      if (sale.yapeId && !queda.yapeId) Object.assign(queda, { correoId: sale.correoId, yapeId: sale.yapeId, cuenta: sale.cuenta });
      if (sale.bancoId && !queda.bancoId) queda.bancoId = sale.bancoId;
      if (sale.persona) queda.persona = true;
      fuera.add(sale); cambio[sale.id] = queda.id;
    }
    for (const k of [...avisos(t), ...avisos(queda)]) por.set(k, queda);
  }
  return { lista: lista.filter(t => !fuera.has(t)), cambio };
}

if (typeof module !== 'undefined') module.exports = { iguales, fusionar, sinRepetir };

/* ---- Conexión con Google y con app.js ---- */
if (typeof document !== 'undefined' && GOOGLE_CLIENTE && !new URLSearchParams(location.search).has('demo')) {
  const PERMISO = 'https://www.googleapis.com/auth/drive.appdata';
  const DRIVE = 'https://www.googleapis.com/drive/v3', SUBIR = 'https://www.googleapis.com/upload/drive/v3/files';
  const ARCHIVO = 'mis-finanzas.json', ANTIGUO = 'mis-finanzas-v1';
  const copia = x => JSON.parse(JSON.stringify(x));
  let token = null, cliente = null, alResponder = null;
  let cuenta = null, clave = null, archivo = null, revision = null, base = null; // base: lo último que se sabe que está en Drive
  let enCurso = null, repetir = false, espera = 0, escritura = Promise.resolve();

  const el = id => document.getElementById(id);
  const estado = (texto, pideEntrar) => { el('nuEstado').textContent = texto; el('nuSeguir').hidden = !pideEntrar; el('nuBarra').classList.toggle('ojo', !!pideEntrar); };
  const puerta = texto => { el('nuNota').textContent = texto || ''; };

  /* ---- Permiso de Google ---- */
  const cargarGoogle = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => no(new Error('google'));
    document.head.append(s);
  }).then(() => {
    const fin = r => { const f = alResponder; alResponder = null; f?.(r); };
    cliente = google.accounts.oauth2.initTokenClient({ client_id: GOOGLE_CLIENTE, scope: PERMISO, callback: fin, error_callback: e => fin({ error: e.type || 'error' }) });
  });
  cargarGoogle.catch(() => {});

  /* Abre la ventana de Google; debe llamarse desde un toque para que el navegador no la bloquee. */
  function pedirPermiso() {
    if (!cliente) return Promise.reject(new Error('google'));
    return new Promise((ok, no) => {
      alResponder = r => {
        if (r.error) return no(new Error(r.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, PERMISO)) return no(new Error('permiso'));
        token = { valor: r.access_token, vence: Date.now() + (Number(r.expires_in) - 60) * 1000 };
        sessionStorage.setItem('mf-token', JSON.stringify(token));
        ok();
      };
      const pista = localStorage.getItem('mf-cuenta');
      cliente.requestAccessToken({ prompt: '', ...(pista && { login_hint: pista }) });
    });
  }
  function olvidarPermiso() { token = null; sessionStorage.removeItem('mf-token'); }

  async function api(url, opciones = {}) {
    if (!token || Date.now() >= token.vence) { olvidarPermiso(); throw new Error('vencido'); }
    let r;
    try { r = await fetch(url, { cache: 'no-store', ...opciones, headers: { ...opciones.headers, Authorization: 'Bearer ' + token.valor } }); }
    catch { throw new Error('sinred'); }
    if (r.status === 401) { olvidarPermiso(); throw new Error('vencido'); }
    if (!r.ok) throw new Error('drive ' + r.status);
    return r.json();
  }

  /* ---- Archivo en Drive: { app, v, clave, estado } ---- */
  const CAMPOS = 'id,headRevisionId';
  const quienSoy = async () => { const u = (await api(DRIVE + '/about?fields=user(emailAddress,permissionId)')).user; return { id: u.permissionId, correo: u.emailAddress }; };
  const buscar = async () => (await api(`${DRIVE}/files?spaces=appDataFolder&orderBy=createdTime&pageSize=1&fields=files(${CAMPOS})&q=${encodeURIComponent(`name='${ARCHIVO}' and trashed=false`)}`)).files[0];
  async function bajar(id) {
    const d = await api(`${DRIVE}/files/${id}?alt=media`);
    if (d?.app !== 'mis-finanzas' || !esObjeto(d.estado) || !d.clave) throw new Error('formato');
    return d;
  }
  async function enviar(s) {
    const datos = JSON.stringify({ app: 'mis-finanzas', v: 1, clave, estado: s });
    if (archivo) return api(`${SUBIR}/${archivo}?uploadType=media&fields=${CAMPOS}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: datos });
    const corte = 'corte' + crypto.randomUUID();
    const cuerpo = `--${corte}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: ARCHIVO, parents: ['appDataFolder'] })}\r\n--${corte}\r\nContent-Type: application/json\r\n\r\n${datos}\r\n--${corte}--`;
    return api(`${SUBIR}?uploadType=multipart&fields=${CAMPOS}`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + corte }, body: cuerpo });
  }

  /* ---- Cambios que aún no llegan a Drive: quedan aquí cifrados, y la clave solo está en Drive ---- */
  const pendientes = () => 'mf-pendiente-' + cuenta.id;
  const llave = () => crypto.subtle.importKey('raw', unb64(clave), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const enBase64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
  function guardarPendientes() {
    escritura = escritura.then(async () => {
      if (iguales(state, base)) return localStorage.removeItem(pendientes());
      const iv = crypto.getRandomValues(new Uint8Array(12)), datos = new TextEncoder().encode(JSON.stringify({ base, estado: state }));
      const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await llave(), datos);
      localStorage.setItem(pendientes(), JSON.stringify({ iv: b64(iv), datos: enBase64(new Uint8Array(c)) }));
    }).catch(err => console.error('No se guardó la copia local', err));
    return escritura;
  }
  async function leerPendientes() {
    const t = localStorage.getItem(pendientes());
    if (!t) return null;
    try {
      const { iv, datos } = JSON.parse(t);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await llave(), unb64(datos))));
    } catch { return null; }
  }

  /* ---- Sincronización ---- */
  async function vuelta() {
    const f = await buscar();
    if (f && (f.id !== archivo || f.headRevisionId !== revision)) {
      const remoto = await bajar(f.id);
      const junto = normalize(sinRepetir(copia(fusionar(base, state, remoto.estado))));
      archivo = f.id; revision = f.headRevisionId; clave = remoto.clave; base = remoto.estado;
      if (!iguales(junto, state)) { state = junto; render(); }
    } else if (!f) archivo = null;
    if (!f || !iguales(state, base)) {
      const enviado = copia(state), r = await enviar(enviado);
      archivo = r.id; revision = r.headRevisionId; base = enviado;
    }
    await guardarPendientes();
  }
  function sincronizar() {
    if (!cuenta) return Promise.resolve(false);
    if (enCurso) { repetir = true; return enCurso; }
    clearTimeout(espera);
    estado('Guardando en tu Drive...');
    enCurso = (async () => {
      try {
        do { repetir = false; await vuelta(); } while (repetir);
        estado('Guardado en tu Drive'); return true;
      } catch (err) {
        await guardarPendientes();
        if (err.message === 'vencido') estado('Google pide confirmar que eres tú para seguir guardando.', true);
        else estado(err.message === 'sinred' ? 'Sin conexión. Tus cambios se guardarán al volver.' : `Tu Drive no respondió (${err.message}). Lo intentaré de nuevo.`);
        if (err.message !== 'vencido') espera = setTimeout(sincronizar, 30000);
        return false;
      } finally { enCurso = null; }
    })();
    return enCurso;
  }

  /* ---- Entrar y salir ---- */
  async function abrir() {
    puerta('Abriendo tus datos...');
    const yo = await quienSoy(), vacio = normalize({}), f = await buscar(), remoto = f && await bajar(f.id);
    cuenta = yo; localStorage.setItem('mf-cuenta', yo.correo);
    clave = remoto ? remoto.clave : b64(crypto.getRandomValues(new Uint8Array(32)));
    archivo = f?.id || null; revision = f?.headRevisionId || null; base = remoto ? remoto.estado : null;
    let s = remoto ? normalize(copia(remoto.estado)) : vacio;
    const sinSubir = remoto && await leerPendientes();
    if (sinSubir) s = fusionar(sinSubir.base, sinSubir.estado, s);

    /* La primera vez, lo que este navegador guardaba sin cifrar pasa a Drive y se borra de aquí. */
    let antiguo = null;
    try { antiguo = JSON.parse(localStorage.getItem(ANTIGUO)); } catch { /* dañado: se deja como está */ }
    const pasar = esObjeto(antiguo) && Array.isArray(antiguo.tx)
      && confirm(`Este navegador tiene ${antiguo.tx.length} movimientos guardados sin protección. ¿Pasarlos a la cuenta ${yo.correo}? Después se borran de este navegador.`);
    if (pasar) s = fusionar(vacio, s, normalize(antiguo));

    state = normalize(sinRepetir(copia(s)));
    document.body.classList.remove('cerrado'); el('nuPuerta').hidden = true; puerta('');
    el('nuCuenta').textContent = yo.correo; el('nuBarra').hidden = false;
    render();
    const ok = await sincronizar();
    /* Solo se borra lo antiguo tras comprobar que Drive devuelve lo mismo que se envió. */
    if (pasar && ok && iguales((await bajar(archivo)).estado, base)) localStorage.removeItem(ANTIGUO);
    window.correoAlVolver?.();
  }

  const MENSAJES = {
    popup_closed: 'Cerraste la ventana de Google antes de terminar.', popup_failed_to_open: 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes de esta página.',
    access_denied: 'No diste el permiso, así que no puedo abrir tus datos.', permiso: 'Falta marcar el permiso para guardar los datos de esta app en tu Drive.',
    google: 'No pude cargar el ingreso de Google. Revisa tu conexión y recarga la página.', sinred: 'No hay conexión a internet.',
    vencido: 'El permiso venció. Toca Entrar con Google.', formato: 'El archivo de tu Drive no tiene el formato esperado, así que no cambié nada.',
  };
  const mensaje = err => MENSAJES[err.message] || 'No pude entrar: ' + err.message;

  async function entrar() {
    el('nuEntrar').disabled = true;
    try { await pedirPermiso(); await abrir(); } catch (err) { if (cuenta) estado(mensaje(err), true); else puerta(mensaje(err)); }
    finally { el('nuEntrar').disabled = false; }
  }
  async function seguir() {
    try {
      await pedirPermiso();
      if ((await quienSoy()).id !== cuenta.id) { olvidarPermiso(); return estado(`Esa es otra cuenta. Elige ${cuenta.correo}.`, true); }
      sincronizar();
    } catch (err) { estado(mensaje(err), true); }
  }

  window.nube = {
    guardar() { if (!cuenta) return; guardarPendientes(); clearTimeout(espera); espera = setTimeout(sincronizar, 1200); },
  };

  document.addEventListener('DOMContentLoaded', () => {
    document.body.classList.add('cerrado');
    el('nuPuerta').hidden = false;
    document.querySelectorAll('[data-sin-nube]').forEach(x => { x.hidden = true; });
    document.querySelectorAll('[data-con-nube]').forEach(x => { x.hidden = false; });
    el('nuEntrar').onclick = entrar; el('nuSeguir').onclick = seguir;
    el('nuSalir').onclick = async () => {
      if (!await sincronizar() && !confirm('Hay cambios que aún no llegan a tu Drive. Quedan cifrados en este navegador hasta que vuelvas a entrar. ¿Salir?')) return;
      olvidarPermiso(); location.reload();
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
    window.addEventListener('online', () => sincronizar());
    try { token = JSON.parse(sessionStorage.getItem('mf-token')); } catch { /* se pide de nuevo */ }
    if (token) abrir().catch(err => { olvidarPermiso(); puerta(mensaje(err)); });
  });
}
