// tencpopo · revisión de sitios pendientes, reseñas denunciadas y usuarios bloqueados.
//
// Esta página es pública pero no enseña nada sin entrar: todo lo da y lo decide la base de datos
// (supabase/migrations/006_revisio.sql), que solo contesta a las cuentas de Google de la tabla «moderators».
// Las tres claves de abajo son públicas (son las mismas que lleva la app).
//
// Todo lo que escribe la gente se pone con textContent, nunca como HTML.
'use strict';

const API = 'https://oxfiamlqgeeukshxxihn.supabase.co';
const CLAVE = 'sb_publishable_o4nw8GEsB6NHsQuDnxI2GQ_lEP53ejW';
const GOOGLE = '830100721019-8stllh5el9dj31g2u6bnldphnt1a672m.apps.googleusercontent.com';

const TIPO = { toilets: 'Baño público', bar: 'Bar', cafe: 'Cafetería', restaurant: 'Restaurante', fast_food: 'Comida rápida', fuel: 'Gasolinera',
  sports: 'Pabellón / polideportivo', bus_station: 'Estación de bus', ferry: 'Estación marítima', mall: 'Centro comercial', hotel: 'Hotel', other: 'Otros' };
const ACCESO = { public: 'Libre', customers: 'Solo clientes', paid: 'De pago', unknown: 'Acceso por confirmar' };
const SERVICIO = { accessible: 'Accesible', babyChange: 'Cambiador', paper: 'Papel', soap: 'Jabón', unisex: 'Unisex' };
const HECHO = { approve: 'Aprobado', reject: 'Rechazado', ok: 'Dado por bueno', take_down: 'Quitado del mapa', keep: 'Reseña aceptada', remove: 'Reseña quitada', ban: 'Bloqueado', unban: 'Desbloqueado' };

const $ = (id) => document.getElementById(id);
/** h('p', {class: 'x', onclick: f}, 'texto', nodo…): los textos entran siempre como texto. */
function h(tag, props, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...hijos.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const varios = (n, uno, muchos) => `${n} ${n === 1 ? uno : muchos}`;

// ---------------------------------------------------------------- sesión

const CAJON = 'tencpopo.revision';
const guardada = () => { try { return JSON.parse(localStorage.getItem(CAJON)); } catch { return null; } };
let sesion = guardada();
function guardar(s) {
  sesion = s;
  try { s ? localStorage.setItem(CAJON, JSON.stringify(s)) : localStorage.removeItem(CAJON); } catch { /* sin almacén: dura hasta cerrar */ }
}

async function pedirSesion(tipo, cuerpo) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=${tipo}`, {
    method: 'POST', headers: { apikey: CLAVE, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw Object.assign(new Error(d.msg || d.error_description || 'sesión'), { http: r.status });
  guardar({ token: d.access_token, renovar: d.refresh_token, hasta: Date.now() + (d.expires_in - 60) * 1000, correo: d.user?.email ?? '' });
}

let renovando = null; // el código de renovar vale una vez: si dos peticiones lo necesitan a la vez, esperan a la misma
function renovar() {
  renovando ??= pedirSesion('refresh_token', { refresh_token: sesion.renovar }).finally(() => { renovando = null; });
  return renovando;
}

class SinPermiso extends Error {}
class Fuera extends Error {}

async function rpc(nombre, datos = {}, otra = false) {
  if (!sesion) throw new Fuera();
  if (Date.now() > sesion.hasta || otra) {
    try { await renovar(); } catch (e) {
      if (e.http) { guardar(null); throw new Fuera(); } // la sesión ya no vale
      throw e; // sin conexión: se conserva
    }
  }
  const r = await fetch(`${API}/rest/v1/rpc/${nombre}`, {
    method: 'POST', headers: { apikey: CLAVE, Authorization: `Bearer ${sesion.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(datos),
  });
  if (r.status === 401) {
    if (!otra) return rpc(nombre, datos, true);
    guardar(null);
    throw new Fuera();
  }
  const d = await r.json().catch(() => null);
  if (r.ok) return d;
  if (d?.code === '42501') throw new SinPermiso();
  throw new Error(d?.message ?? `Error ${r.status}`);
}

// ---------------------------------------------------------------- entrar

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function pantallaEntrar(mensaje) {
  $('quien').hidden = $('fichas').hidden = true;
  const boton = h('div', { id: 'google' });
  $('cuerpo').replaceChildren(h('div', { class: 'entrar' },
    h('h1', null, 'Revisión de tencpopo'),
    h('p', { class: 'nota' }, 'Solo para quien revisa los sitios y las reseñas.'),
    boton,
    mensaje && h('p', { class: 'ojo', role: 'alert' }, mensaje)));
  try {
    const secreto = hex(crypto.getRandomValues(new Uint8Array(16)));
    const huella = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secreto)));
    await cargarGoogle();
    google.accounts.id.initialize({
      client_id: GOOGLE, nonce: huella, ux_mode: 'popup', auto_select: false,
      callback: async ({ credential }) => {
        $('cuerpo').replaceChildren(h('p', { class: 'nota' }, 'Entrando…'));
        try { await pedirSesion('id_token', { provider: 'google', id_token: credential, nonce: secreto }); await cargar(); }
        catch { pantallaEntrar('No se ha podido entrar. Vuelve a probarlo.'); }
      },
    });
    google.accounts.id.renderButton(boton, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'es', width: 280 });
  } catch {
    boton.replaceChildren(h('p', { class: 'ojo', role: 'alert' }, 'No se ha podido cargar el botón de Google. Mira la conexión y actualiza la página.'));
  }
}

let google_ = null;
function cargarGoogle() {
  google_ ??= new Promise((ok, mal) => document.head.append(h('script', { src: 'https://accounts.google.com/gsi/client', onload: ok, onerror: mal })));
  return google_;
}

// ---------------------------------------------------------------- datos

let cola = null;
let ficha = 'sitios';
let ocupado = false;

async function cargar(callado = false) {
  if (!callado && !cola) $('cuerpo').replaceChildren(h('p', { class: 'nota' }, 'Cargando…'));
  try {
    cola = await rpc('mod_queue');
    pintar();
  } catch (e) {
    if (e instanceof Fuera) { cola = null; return pantallaEntrar(); }
    if (e instanceof SinPermiso) {
      const correo = sesion?.correo;
      guardar(null); cola = null;
      return pantallaEntrar(`${correo || 'Esta cuenta'} no puede entrar aquí. Prueba con otra cuenta de Google.`);
    }
    if (callado) return; // al volver a la página sin conexión, se queda lo que había
    if (cola) return avisar('No se ha podido actualizar. Mira la conexión.');
    $('quien').hidden = false;
    $('cuerpo').replaceChildren(h('div', { class: 'vacio' }, h('b', null, 'No se ha podido cargar'),
      h('p', { class: 'nota' }, 'Mira la conexión y toca «Actualizar».')));
  }
}

const TRADUCE = { 'ja revisat': 'Ya lo ha revisado otra persona.', 'ja desfet': 'Eso ya estaba deshecho.', 'ja ha canviat': 'No se puede deshacer: después ha cambiado otra vez.',
  'ressenya inexistent': 'Esa reseña ya no existe: la habrá borrado su autor.', 'lloc inexistent': 'Ese sitio ya no existe.', 'usuari inexistent': 'Esa cuenta ya no existe.',
  'no es pot bloquejar qui revisa': 'A quien revisa no se le puede bloquear.' };

/** Hace una o varias decisiones seguidas; el aviso permite deshacerlas todas. */
async function decidir(texto, ...pasos) {
  if (ocupado) return;
  ocupado = true;
  document.body.setAttribute('aria-busy', 'true');
  const hechos = [];
  try {
    for (const [fn, datos] of pasos) hechos.push(await rpc(fn, datos));
    await cargar(true);
    avisar(texto, hechos.every((x) => typeof x === 'number') && hechos.length ? () => deshacer(hechos.reverse()) : null);
  } catch (e) {
    if (e instanceof Fuera || e instanceof SinPermiso) return cargar();
    if (hechos.length || TRADUCE[e.message]) await cargar(true);
    avisar(TRADUCE[e.message] ?? 'No se ha podido hacer. Mira la conexión y vuelve a probarlo.');
  } finally {
    ocupado = false;
    document.body.removeAttribute('aria-busy');
  }
}
const deshacer = (ids) => decidir('Deshecho', ...ids.map((id) => ['mod_undo', { p_log: id }]));

let reloj = 0;
function avisar(texto, alDeshacer) {
  clearTimeout(reloj);
  const a = $('aviso');
  a.replaceChildren(h('span', null, texto), alDeshacer ? h('button', { class: 'link', type: 'button', onclick: () => { a.hidden = true; alDeshacer(); } }, 'Deshacer') : '');
  a.hidden = false;
  reloj = setTimeout(() => { a.hidden = true; }, alDeshacer ? 10000 : 5000);
}

// ---------------------------------------------------------------- pantalla

function haceTiempo(cuando) {
  const min = Math.max(0, Math.round((new Date(cola.now) - new Date(cuando)) / 60000));
  if (min < 60) return min < 2 ? 'ahora mismo' : `hace ${min} min`;
  const horas = Math.floor(min / 60);
  return horas < 48 ? `hace ${varios(horas, 'hora', 'horas')}` : `hace ${Math.floor(horas / 24)} días`;
}
const horasDe = (cuando) => (new Date(cola.now) - new Date(cuando)) / 3600000;
/** «hace 3 horas», y en naranja cuando ya lleva más de un día esperando. */
const espera = (cuando, pre) => h('span', { class: horasDe(cuando) >= 24 ? 'tarde' : null }, pre + haceTiempo(cuando));

function persona(p, verbo) {
  if (!p) return h('p', { class: 'sub' }, `${verbo} alguien que ha borrado su cuenta`);
  const cosas = [varios(p.points, 'punto', 'puntos'), varios(p.reviews, 'reseña', 'reseñas'), varios(p.places, 'sitio en el mapa', 'sitios en el mapa')];
  if (p.removed) cosas.push(varios(p.removed, 'reseña quitada', 'reseñas quitadas'));
  return h('p', { class: 'sub' }, `${verbo} `, h('b', null, p.alias ?? 'sin alias'), p.banned ? ' (bloqueado)' : '', ` · ${cosas.join(' · ')}`);
}

/** El punto en el mapa: una imagen quieta (no estorba al deslizar con el dedo); al tocarla se abre Google Maps. */
function mapa(p) {
  const Z = 17, LADO = 256, MEDIO = [400, 130]; // píxeles que se cubren a cada lado del punto
  const n = 2 ** Z * LADO, lat = (p.lat * Math.PI) / 180;
  const x = ((p.lng + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n;
  const trozos = [];
  for (let i = Math.floor((x - MEDIO[0]) / LADO); i * LADO < x + MEDIO[0]; i++) {
    for (let j = Math.floor((y - MEDIO[1]) / LADO); j * LADO < y + MEDIO[1]; j++) {
      const t = h('img', { alt: '', loading: 'lazy', width: LADO, height: LADO, draggable: 'false', src: `https://tile.openstreetmap.org/${Z}/${i}/${j}.png` });
      t.style.transform = `translate(${Math.round(i * LADO - x)}px, ${Math.round(j * LADO - y)}px)`;
      trozos.push(t);
    }
  }
  return h('div', { class: 'mapa' },
    h('a', { href: enGoogle(p), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Ver ${p.name} en Google Maps` }, h('span', { class: 'trozos' }, trozos), h('span', { class: 'punto' })),
    h('a', { class: 'osm', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener noreferrer' }, '© OpenStreetMap'));
}
const enGoogle = (p) => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

function servicios(f) {
  const s = Object.keys(SERVICIO).filter((k) => f?.[k]).map((k) => SERVICIO[k]);
  if (f?.lock !== undefined) s.push(f.lock ? 'Con pestillo' : 'Sin pestillo');
  if (f?.fullDoor !== undefined) s.push(f.fullDoor ? 'Puerta de arriba abajo' : 'Puerta abierta por arriba o por abajo');
  return s;
}

const boton = (clase, texto, hacer) => h('button', { class: `boton ${clase}`, type: 'button', onclick: hacer }, texto);
const opciones = (lista, elegida) => Object.entries(lista).map(([v, t]) => h('option', { value: v, selected: v === elegida }, t));

function sitio(p, pendiente) {
  const nombre = h('input', { value: p.name, maxlength: 80, autocomplete: 'off' });
  const tipo = h('select', null, opciones(TIPO, p.category));
  const acceso = h('select', null, opciones(ACCESO, p.access));
  const corregir = h('div', { hidden: true },
    h('label', { class: 'campo' }, 'Nombre', nombre), h('label', { class: 'campo' }, 'Tipo', tipo), h('label', { class: 'campo' }, 'Acceso', acceso));
  const datos = (accion) => (corregir.hidden ? { p_id: p.id, p_action: accion }
    : { p_id: p.id, p_action: accion, p_name: nombre.value, p_category: tipo.value, p_access: acceso.value });
  const si = (accion, texto) => () => {
    if (!corregir.hidden && !nombre.value.trim()) return avisar('Ponle un nombre.');
    decidir(`${texto}: ${corregir.hidden ? p.name : nombre.value.trim()}`, ['mod_place', datos(accion)]);
  };
  const lista = servicios(p.features);
  const bCorregir = h('button', { class: 'link', type: 'button', onclick: () => { corregir.hidden = false; bCorregir.hidden = true; nombre.focus(); } }, 'Corregir nombre, tipo o acceso');
  return h('article', { class: 'ficha' }, mapa(p), h('div', { class: 'dentro' },
    h('h2', null, p.name),
    h('p', { class: 'sub' }, `${TIPO[p.category] ?? p.category} · ${ACCESO[p.access] ?? p.access} · `, pendiente ? espera(p.at, '') : haceTiempo(p.at)),
    lista.length > 0 && h('p', { class: 'sub' }, lista.join(' · ')),
    p.hours && h('p', { class: 'sub' }, `Horario: ${p.hours}`),
    p.near.length > 0 && h('p', { class: 'ojo' }, h('b', null, 'Muy cerca ya hay: '), p.near.map((n) => `${n.name} (${TIPO[n.category] ?? n.category}, a ${n.m} m)`).join(', ')),
    persona(p.by, 'Lo añade'),
    h('p', null, h('a', { href: enGoogle(p), target: '_blank', rel: 'noopener noreferrer' }, 'Ver el punto en Google Maps')),
    corregir, bCorregir,
    pendiente
      ? h('div', { class: 'botones' }, boton('si', 'Aprobar', si('approve', 'Aprobado')), boton('no', 'Rechazar', () => decidir(`Rechazado: ${p.name}`, ['mod_place', { p_id: p.id, p_action: 'reject' }])))
      : h('div', { class: 'botones' }, boton('si', 'Está bien', si('ok', 'Dado por bueno')), boton('no', 'Quitar del mapa', () => decidir(`Quitado del mapa: ${p.name}`, ['mod_place', { p_id: p.id, p_action: 'take_down' }])))));
}

function resena(r) {
  const quien = r.by.alias ?? 'sin alias';
  const estado = r.edited ? 'Se quitó y su autor la ha cambiado. No se ve hasta que decidas.'
    : r.hidden ? `Oculta: ${varios(r.flags, 'denuncia', 'denuncias')}.` : `A la vista: ${varios(r.flags, 'denuncia', 'denuncias')}. Con 3 se oculta sola.`;
  return h('article', { class: 'ficha' }, h('div', { class: 'dentro' },
    h('h2', null, r.place),
    h('p', { class: 'sub' }, `${varios(r.rating, 'caquita', 'caquitas')} de 5 · `, espera(r.since, r.edited ? 'cambiada ' : 'denunciada ')),
    r.comment ? h('p', { class: 'texto' }, r.comment) : h('p', { class: 'sintexto' }, 'Sin comentario: solo la puntuación.'),
    h('p', { class: 'ojo' }, estado, r.reasons.length > 0 ? ` Motivo: ${r.reasons.join(', ')}.` : ''),
    persona(r.by, 'La escribe'),
    h('div', { class: 'botones' },
      boton('si', 'Dejarla', () => decidir('Reseña aceptada', ['mod_review', { p_id: r.id, p_action: 'keep' }])),
      boton('no', 'Quitarla', () => decidir('Reseña quitada', ['mod_review', { p_id: r.id, p_action: 'remove' }])),
      !r.by.banned && boton('no todo', `Quitarla y bloquear a ${quien}`, () => preguntarBloqueo(r)))));
}

function preguntarBloqueo(r) {
  const quien = r.by.alias ?? 'sin alias';
  const otras = r.by.reviews - r.by.removed - (r.edited ? 0 : 1);
  const todas = h('input', { type: 'checkbox' });
  const antes = document.activeElement;
  const cerrar = () => { $('hoja').hidden = true; $('hoja').replaceChildren(); document.removeEventListener('keydown', tecla); antes?.focus?.(); };
  const tecla = (e) => { if (e.key === 'Escape') cerrar(); };
  const no = boton('', 'Cancelar', cerrar);
  $('hoja').replaceChildren(h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'hoja-t' },
    h('h2', { id: 'hoja-t' }, `¿Bloquear a ${quien}?`),
    h('p', null, 'No podrá puntuar, comentar ni añadir sitios. Se quita esta reseña. Lo puedes deshacer cuando quieras.'),
    otras > 0 && h('label', { class: 'casilla' }, todas, otras === 1 ? 'Quitar también su otra reseña' : `Quitar también sus otras ${otras} reseñas`),
    h('div', { class: 'botones' }, no, boton('no', 'Bloquear', () => {
      cerrar();
      decidir(`Bloqueado: ${quien}`, ['mod_review', { p_id: r.id, p_action: 'remove' }], ['mod_user', { p_user: r.by.id, p_banned: true, p_reviews: todas.checked }]);
    }))));
  $('hoja').onclick = (e) => { if (e.target === $('hoja')) cerrar(); };
  document.addEventListener('keydown', tecla);
  $('hoja').hidden = false;
  no.focus();
}

const vacio = (texto) => h('div', { class: 'vacio' }, h('b', null, 'Nada por revisar'), h('p', { class: 'nota' }, texto));

function verSitios() {
  const s = cola.places.length ? cola.places.map((p) => sitio(p, true)) : [vacio('Cuando alguien nuevo añada un sitio, saldrá aquí.')];
  if (cola.published.length) {
    s.push(h('h2', { class: 'grupo' }, 'Ya publicados, sin mirar'),
      h('p', { class: 'nota' }, 'Quien tiene 20 puntos o más publica sin esperar. Échales un vistazo.'), ...cola.published.map((p) => sitio(p, false)));
  }
  return s;
}
const verResenas = () => (cola.reviews.length ? cola.reviews.map(resena) : [vacio('Aquí salen las reseñas que alguien denuncia.')]);

function verMas() {
  const fila = (texto, sub, b) => h('div', { class: 'fila' }, h('div', { class: 'q' }, texto, sub && h('div', { class: 'sub' }, sub)), b);
  return [
    h('h2', { class: 'grupo' }, 'Usuarios bloqueados'),
    cola.banned.length ? h('div', { class: 'ficha' }, h('div', { class: 'dentro' }, cola.banned.map((p) => fila(h('b', null, p.alias ?? 'sin alias'),
      varios(p.reviews, 'reseña', 'reseñas') + (p.removed ? `, ${varios(p.removed, 'quitada', 'quitadas')}` : ''),
      h('button', { class: 'link', type: 'button', onclick: () => decidir(`Desbloqueado: ${p.alias ?? 'sin alias'}`, ['mod_user', { p_user: p.id, p_banned: false }]) }, 'Desbloquear')))))
      : h('p', { class: 'nota' }, 'No hay nadie bloqueado.'),
    h('h2', { class: 'grupo' }, 'Últimas decisiones'),
    cola.history.length ? h('div', { class: 'ficha' }, h('div', { class: 'dentro' }, cola.history.map((l) => {
      const que = l.action === 'ban' || l.action === 'unban' ? l.alias ?? 'cuenta borrada'
        : l.action === 'keep' || l.action === 'remove' ? [l.place, l.alias && `de ${l.alias}`].filter(Boolean).join(', ') : l.place;
      return fila(`${HECHO[l.action]}: ${que ?? '—'}`, haceTiempo(l.at), l.undone ? h('span', { class: 'sub' }, 'Deshecho')
        : h('button', { class: 'link', type: 'button', onclick: () => deshacer([l.id]) }, 'Deshacer'));
    }))) : h('p', { class: 'nota' }, 'Todavía no has decidido nada.'),
    h('p', { class: 'nota' }, `Has entrado como ${sesion?.correo || 'revisor'}.`),
  ];
}

const FICHAS = [
  ['sitios', 'Sitios', () => cola.places.length, verSitios],
  ['resenas', 'Reseñas', () => cola.reviews.length, verResenas],
  ['mas', 'Más', () => 0, verMas],
];

function pintar() {
  $('quien').hidden = $('fichas').hidden = false;
  $('fichas').setAttribute('role', 'tablist');
  $('fichas').replaceChildren(...FICHAS.map(([id, texto, cuantos]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === ficha),
    onclick: () => { ficha = id; pintar(); scrollTo(0, 0); } }, texto, cuantos() ? h('span', { class: 'n' }, String(cuantos())) : '')));
  $('cuerpo').replaceChildren(...FICHAS.find(([id]) => id === ficha)[3]());
  const n = cola.places.length + cola.reviews.length;
  document.title = `${n ? `(${n}) ` : ''}Revisión · tencpopo`;
}

// ---------------------------------------------------------------- empezar

$('recargar').addEventListener('click', () => cargar());
$('salir').addEventListener('click', () => {
  if (sesion) fetch(`${API}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: CLAVE, Authorization: `Bearer ${sesion.token}` } }).catch(() => {});
  guardar(null); cola = null; ficha = 'sitios'; document.title = 'Revisión · tencpopo';
  pantallaEntrar();
});
// Al volver a la página (desde el correo o desde otra app) se ponen los datos al momento, si no se está corrigiendo nada.
document.addEventListener('visibilitychange', () => {
  const corrigiendo = document.querySelector('.ficha div:not([hidden]) > .campo');
  if (document.visibilityState === 'visible' && sesion && cola && !ocupado && !corrigiendo && $('hoja').hidden) cargar(true);
});
if (sesion) cargar(); else pantallaEntrar();
