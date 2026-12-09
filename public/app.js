// ================= Estado =================
let datos = { config: { tienda: 'Punto de venta', moneda: '$' }, productos: [], ventas: [] };
let carrito = cargarCarritoGuardado(); // [{ clave, productoId, nombre, precio, cantidad }]
let categoriaActiva = 'Todas';

const COLORES = ['#ef4444', '#f97316', '#f59e0b', '#16a34a', '#14b8a6', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#92400e', '#6b7280'];

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);
// Ícono del set (ver los <symbol> al inicio de index.html)
const ico = (nombre, clase = '') => `<svg class="ico ${clase}" aria-hidden="true"><use href="#i-${nombre}"/></svg>`;

// ================= Utilidades =================
function escapar(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function dinero(n) {
  const num = Number(n) || 0;
  const decimales = Math.round(num * 100) % 100 !== 0 ? 2 : 0;
  return datos.config.moneda + num.toLocaleString('es-MX', { minimumFractionDigits: decimales, maximumFractionDigits: 2 });
}

const redondear = (n) => Math.round(Number(n) * 100) / 100;

function fechaLocal(d = new Date()) {
  const z = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

let temporizadorAviso;
function aviso(texto, tipo = '') {
  const el = $('#aviso');
  el.innerHTML = (tipo === 'ok' ? ico('check') : tipo === 'error' ? ico('alerta') : '') + `<span>${escapar(texto)}</span>`;
  el.className = `aviso visible ${tipo}`;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => el.classList.remove('visible'), tipo === 'error' ? 6000 : 2200);
}

async function api(metodo, ruta, cuerpo) {
  const headers = { 'x-pin': localStorage.getItem('pin') || '' };
  if (cuerpo) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api/' + ruta, { method: metodo, headers, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const json = await res.json().catch(() => ({}));
  // La tienda tiene PIN y no lo tenemos (o cambió): pedirlo y reintentar
  if (res.status === 401 && json.pin) {
    await pedirPin(json.largo, localStorage.getItem('pin') ? 'PIN incorrecto' : '');
    return api(metodo, ruta, cuerpo);
  }
  if (!res.ok) throw new Error(json.error || 'Error de conexión');
  return json;
}

// ----- Pantalla de PIN (estilo teléfono): se envía solo al completar los dígitos -----
let esperaPin = null;
function pedirPin(largo = 4, mensaje = '') {
  if (esperaPin) return esperaPin; // varias peticiones a la vez: una sola pantalla
  esperaPin = new Promise((resolve) => {
    const pantalla = $('#pantalla-pin');
    let digitos = '';

    const pintar = () => {
      $('#pin-puntos').innerHTML = Array.from({ length: largo }, (_, i) => `<i class="${i < digitos.length ? 'lleno' : ''}"></i>`).join('');
    };
    const terminar = () => {
      localStorage.setItem('pin', digitos);
      pantalla.hidden = true;
      document.removeEventListener('keydown', teclado);
      esperaPin = null;
      resolve();
    };
    const escribir = (d) => {
      if (digitos.length >= largo) return;
      digitos += d;
      $('#pin-error').textContent = '';
      pintar();
      if (digitos.length === largo) setTimeout(terminar, 120); // deja ver el último punto
    };
    const borrar = () => { digitos = digitos.slice(0, -1); pintar(); };
    // En PC también se puede escribir con el teclado
    const teclado = (e) => {
      if (/^\d$/.test(e.key)) escribir(e.key);
      else if (e.key === 'Backspace') borrar();
    };

    $('#teclado').onclick = (e) => {
      const t = e.target.closest('.tecla');
      if (t) escribir(t.dataset.d);
    };
    $('#pin-borrar').onclick = borrar;
    document.addEventListener('keydown', teclado);

    $('#pin-error').textContent = mensaje;
    pintar();
    pantalla.hidden = false;
    if (mensaje) {
      // PIN equivocado: sacudir los puntos como en el teléfono
      const p = $('#pin-puntos');
      p.classList.remove('error'); void p.offsetWidth; p.classList.add('error');
      if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
    }
  });
  return esperaPin;
}

async function recargar() {
  try {
    datos = await api('GET', 'datos');
    pintarTodo();
  } catch (err) {
    aviso(err.message === 'Failed to fetch' ? 'No hay conexión con el servidor' : err.message, 'error');
  }
}

// ================= Navegación =================
function mostrarVista(nombre) {
  $$('.pestana').forEach((b) => b.classList.toggle('activa', b.dataset.vista === nombre));
  $$('.vista').forEach((v) => v.classList.toggle('activa', v.id === 'vista-' + nombre));
  cerrarCarritoMovil();
  window.scrollTo(0, 0);
  if (nombre === 'ventas') ajustarCifras();
  recargar();
}
$$('.pestana').forEach((b) => b.addEventListener('click', () => mostrarVista(b.dataset.vista)));

// Al volver a la app (otro dispositivo pudo vender), refrescar datos
document.addEventListener('visibilitychange', () => { if (!document.hidden) recargar(); });

function pintarTodo() {
  $('#nombre-tienda').textContent = datos.config.tienda;
  document.title = datos.config.tienda;
  pintarCategorias();
  pintarRejilla();
  pintarCarrito();
  pintarProductos();
  pintarVentas();
}

// ================= VENDER =================
function categorias() {
  return [...new Set(datos.productos.map((p) => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function pintarCategorias() {
  const cats = categorias();
  if (!cats.includes(categoriaActiva)) categoriaActiva = 'Todas';
  $('#categorias').style.display = cats.length ? '' : 'none';
  $('#categorias').innerHTML = ['Todas', ...cats]
    .map((c) => `<button class="chip ${c === categoriaActiva ? 'activa' : ''}" data-cat="${escapar(c)}">${escapar(c)}</button>`)
    .join('');
  $('#lista-categorias').innerHTML = cats.map((c) => `<option value="${escapar(c)}">`).join('');
}

$('#categorias').addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  categoriaActiva = chip.dataset.cat;
  pintarCategorias();
  pintarRejilla();
});

$('#buscar').addEventListener('input', pintarRejilla);

// Imagen del producto: la foto si tiene; si no (o si no carga), un ícono neutro
function respaldoImagen(icono = 'paquete') { return ico(icono); }
function imagenProducto(p, extra = '') {
  if (!p) return `<span class="imagen ${extra}">${respaldoImagen('etiqueta')}</span>`;
  return `<span class="imagen ${extra}">${
    p.foto ? `<img src="${escapar(p.foto)}" alt="" loading="lazy" draggable="false">` : respaldoImagen()
  }</span>`;
}
// Si una foto no carga (por ejemplo, sin internet), mostrar el respaldo
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG' || !img.parentElement?.classList.contains('imagen')) return;
  img.parentElement.innerHTML = respaldoImagen();
}, true);

function pintarRejilla() {
  const q = $('#buscar').value.trim().toLowerCase();
  const lista = datos.productos
    .filter((p) => categoriaActiva === 'Todas' || p.categoria === categoriaActiva)
    .filter((p) => !q || p.nombre.toLowerCase().includes(q))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));

  const enCarrito = Object.fromEntries(carrito.map((i) => [i.productoId, i.cantidad]));

  let html = lista.map((p) => {
    const cant = enCarrito[p.id] || 0;
    const restante = p.stock === null ? null : p.stock - cant;
    return `
      <button class="producto ${restante !== null && restante <= 0 ? 'agotado' : ''}" data-id="${p.id}" style="--color:${p.color}">
        ${cant ? `<span class="cuenta">${cant}</span>` : ''}
        ${restante !== null && restante <= 3 ? `<span class="poco">${restante <= 0 ? 'Agotado' : 'Quedan ' + restante}</span>` : ''}
        ${imagenProducto(p)}
        <span class="texto">
          <span class="nombre">${escapar(p.nombre)}</span>
          <span class="precio">${dinero(p.precio)}</span>
        </span>
      </button>`;
  }).join('');

  if (!lista.length) {
    html = `<p class="vacio">${datos.productos.length ? 'No se encontraron productos.' : 'Aún no hay productos. Agrégalos en la pestaña Productos.'}</p>`;
  }
  $('#rejilla-productos').innerHTML = html;
}

$('#rejilla-productos').addEventListener('click', (e) => {
  const tarjeta = e.target.closest('.producto');
  if (!tarjeta) return;
  const p = datos.productos.find((x) => x.id === tarjeta.dataset.id);
  if (p) agregar({ clave: p.id, productoId: p.id, nombre: p.nombre, precio: p.precio });
});

function agregar(item) {
  const existente = carrito.find((i) => i.clave === item.clave);
  if (existente) existente.cantidad++;
  else carrito.push({ ...item, cantidad: 1 });
  if (navigator.vibrate) navigator.vibrate(15);
  guardarCarrito();
  pintarRejilla();
  pintarCarrito();
  const barra = $('#barra-cobro');
  barra.classList.remove('salto');
  void barra.offsetWidth; // reinicia la animación
  barra.classList.add('salto');
}

// ----- Carrito -----
function guardarCarrito() { localStorage.setItem('carrito', JSON.stringify(carrito)); }
function cargarCarritoGuardado() {
  try { return JSON.parse(localStorage.getItem('carrito')) || []; } catch { return []; }
}
const totalCarrito = () => redondear(carrito.reduce((s, i) => s + i.precio * i.cantidad, 0));
const piezasCarrito = () => carrito.reduce((s, i) => s + i.cantidad, 0);

function pintarCarrito() {
  const total = totalCarrito();
  const piezas = piezasCarrito();

  $('#carrito-lista').innerHTML = carrito.length
    ? carrito.map((i) => `
        <li data-clave="${escapar(i.clave)}">
          ${imagenProducto(datos.productos.find((p) => p.id === i.productoId), 'chica')}
          <div class="info"><b>${escapar(i.nombre)}</b><small>${dinero(i.precio)} c/u</small></div>
          <div class="cantidad">
            <button data-acc="menos" aria-label="Quitar uno">−</button>
            <span>${i.cantidad}</span>
            <button data-acc="mas" aria-label="Agregar uno">+</button>
          </div>
          <div class="subtotal">${dinero(i.precio * i.cantidad)}</div>
        </li>`).join('')
    : `<li class="vacio carrito-vacio" style="border:none">${ico('carrito')}<span>Toca un producto para agregarlo</span></li>`;

  $('#carrito-total').textContent = dinero(total);
  $('#btn-cobrar').disabled = !carrito.length;
  $('#btn-cobrar').textContent = carrito.length ? `Cobrar ${dinero(total)}` : 'Cobrar';
  $('#btn-vaciar').style.visibility = carrito.length ? 'visible' : 'hidden';

  $('#barra-cantidad').textContent = piezas === 1 ? '1 artículo' : `${piezas} artículos`;
  $('#barra-total').textContent = dinero(total);
  $('#barra-cobro').classList.toggle('vacia', !carrito.length);
  $('#barra-cobro small').textContent = carrito.length ? 'Toca para cobrar' : 'Agrega productos';
  actualizarPago();
  if (!carrito.length) cerrarCarritoMovil();
}

$('#carrito-lista').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-acc]');
  if (!btn) return;
  const item = carrito.find((i) => i.clave === btn.closest('li').dataset.clave);
  if (!item) return;
  item.cantidad += btn.dataset.acc === 'mas' ? 1 : -1;
  if (item.cantidad <= 0) carrito = carrito.filter((i) => i !== item);
  guardarCarrito();
  pintarCarrito();
  pintarRejilla();
});

$('#btn-vaciar').addEventListener('click', () => {
  if (!confirm('¿Vaciar la venta actual?')) return;
  carrito = [];
  guardarCarrito();
  pintarCarrito();
  pintarRejilla();
});

// Hoja del carrito en teléfono
$('#barra-cobro').addEventListener('click', () => { if (carrito.length) $('#carrito').classList.add('abierto'); });
$('#btn-cerrar-carrito').addEventListener('click', cerrarCarritoMovil);
function cerrarCarritoMovil() { $('#carrito').classList.remove('abierto'); }

// ----- Monto libre -----
$('#btn-libre').addEventListener('click', abrirMontoLibre);
function abrirMontoLibre() {
  $('#libre-precio').value = '';
  $('#libre-nombre').value = '';
  $('#dlg-libre').showModal();
  $('#libre-precio').focus();
}
alEnviar('#dlg-libre', () => {
  const precio = redondear($('#libre-precio').value);
  if (!(precio > 0)) return aviso('Escribe un importe', 'error');
  const nombre = $('#libre-nombre').value.trim() || 'Varios';
  agregar({ clave: 'libre-' + Date.now(), productoId: null, nombre, precio });
  return true;
});

// ----- Cobrar (dentro del panel "Venta actual") -----
function metodoElegido() { return $('#zona-pago input[name="metodo"]:checked').value; }

// Muestra los métodos de pago solo cuando hay algo que cobrar
function actualizarPago() {
  $('#zona-pago .pago').style.display = carrito.length ? '' : 'none';
}

let cobrando = false;
$('#btn-cobrar').addEventListener('click', cobrar);

async function cobrar() {
  if (!carrito.length || cobrando) return;
  const metodo = metodoElegido();

  cobrando = true;
  $('#btn-cobrar').disabled = true;
  try {
    const venta = await api('POST', 'ventas', {
      metodo,
      items: carrito.map(({ productoId, nombre, precio, cantidad }) => ({ productoId, nombre, precio, cantidad })),
    });
    carrito = [];
    guardarCarrito();
    $('#zona-pago input[value="efectivo"]').checked = true;
    cerrarCarritoMovil();
    await recargar();
    aviso('Venta registrada', 'ok');
  } catch (err) {
    aviso(err.message, 'error');
  } finally {
    cobrando = false;
    pintarCarrito();
  }
}

// ================= PRODUCTOS =================
$('#buscar-productos').addEventListener('input', pintarProductos);

function pintarProductos() {
  const q = $('#buscar-productos').value.trim().toLowerCase();
  const lista = datos.productos
    .filter((p) => !q || p.nombre.toLowerCase().includes(q) || (p.categoria || '').toLowerCase().includes(q))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));

  $('#lista-productos').innerHTML = lista.length
    ? lista.map((p) => `
        <li data-id="${p.id}">
          ${imagenProducto(p, 'mediana')}
          <div class="info"><b>${escapar(p.nombre)}</b><small>${escapar(p.categoria || 'Sin categoría')}</small></div>
          <div class="derecha">
            <b>${dinero(p.precio)}</b>
            <small class="${p.stock !== null && p.stock <= 3 ? 'stock-bajo' : ''}">${p.stock === null ? '' : 'Inventario: ' + p.stock}</small>
          </div>
        </li>`).join('')
    : `<li class="vacio" style="display:block;box-shadow:none;background:none">${datos.productos.length ? 'Sin resultados' : 'Aún no hay productos'}</li>`;
}

let productoEditando = null;

function abrirProducto(p) {
  productoEditando = p || null;
  const f = $('#form-producto');
  f.reset();
  $('#producto-titulo').textContent = p ? 'Editar producto' : 'Nuevo producto';
  $('#btn-borrar-producto').style.display = p ? '' : 'none';
  if (p) {
    f.nombre.value = p.nombre;
    f.precio.value = p.precio;
    f.stock.value = p.stock ?? '';
    f.categoria.value = p.categoria || '';
  }
  fotoActual = p?.foto || '';
  fotoNueva = null;
  pintarFotoForm();
  if (!p && categoriaActiva !== 'Todas') {
    f.categoria.value = categoriaActiva;
  }
  $('#dlg-producto').showModal();
  $('#dlg-producto .pantalla-cuerpo').scrollTop = 0;
  if (!p) f.nombre.focus();
}


// ----- Foto del producto -----
let fotoActual = '';   // la que ya tiene el producto
let fotoNueva = null;  // dataURL recién tomada / elegida

function pintarFotoForm() {
  const src = fotoNueva || fotoActual;
  $('#foto-vista').innerHTML = src ? `<img src="${escapar(src)}" alt="">` : ico('camara');
  $('#btn-quitar-foto').style.display = src ? '' : 'none';
  $('#txt-foto').textContent = src ? 'Cambiar foto' : 'Tomar o elegir foto';
}

// Reduce la foto en el navegador para que suba rápido y ocupe poco
function reducirFoto(archivo, max = 700) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * escala);
      c.height = Math.round(img.height * escala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen')); };
    img.src = url;
  });
}

$('#input-foto').addEventListener('change', async (e) => {
  const archivo = e.target.files[0];
  e.target.value = '';
  if (!archivo) return;
  try {
    fotoNueva = await reducirFoto(archivo);
    pintarFotoForm();
  } catch (err) { aviso(err.message, 'error'); }
});
$('#btn-quitar-foto').addEventListener('click', () => {
  fotoActual = '';
  fotoNueva = null;
  pintarFotoForm();
});

$('#btn-nuevo-producto').addEventListener('click', () => abrirProducto());
$('#lista-productos').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (li) abrirProducto(datos.productos.find((p) => p.id === li.dataset.id));
});

alEnviar('#dlg-producto', async () => {
  const f = $('#form-producto');
  const cuerpo = {
    nombre: f.nombre.value, precio: f.precio.value, stock: f.stock.value === '' ? null : f.stock.value,
    categoria: f.categoria.value,
    emoji: productoEditando?.emoji || '',
    color: productoEditando?.color || COLORES[Math.floor(Math.random() * COLORES.length)],
    foto: fotoActual, fotoNueva,
  };
  if (productoEditando) await api('PUT', 'productos/' + productoEditando.id, cuerpo);
  else await api('POST', 'productos', cuerpo);
  await recargar();
  aviso('Producto guardado', 'ok');
  return true;
});

$('#btn-borrar-producto').addEventListener('click', async () => {
  if (!productoEditando || !confirm(`¿Borrar "${productoEditando.nombre}"?`)) return;
  try {
    await api('DELETE', 'productos/' + productoEditando.id);
    $('#dlg-producto').close();
    await recargar();
    aviso('Producto borrado');
  } catch (err) { aviso(err.message, 'error'); }
});

// ================= VENTAS =================
$('#fecha-ventas').value = fechaLocal();
$('#fecha-ventas').addEventListener('change', pintarVentas);
function moverDia(delta) {
  const d = new Date(($('#fecha-ventas').value || fechaLocal()) + 'T12:00:00');
  d.setDate(d.getDate() + delta);
  $('#fecha-ventas').value = fechaLocal(d);
  pintarVentas();
}
$('#dia-anterior').addEventListener('click', () => moverDia(-1));
$('#dia-siguiente').addEventListener('click', () => moverDia(1));

const NOMBRE_METODO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
const ICONO_METODO = { efectivo: 'billete', tarjeta: 'tarjeta', transferencia: 'transferencia' };

function pintarVentas() {
  const dia = $('#fecha-ventas').value;
  const delDia = datos.ventas.filter((v) => fechaLocal(new Date(v.fecha)) === dia).reverse();
  const validas = delDia.filter((v) => !v.anulada);
  const suma = (lista) => redondear(lista.reduce((s, v) => s + v.total, 0));
  const porMetodo = (m) => suma(validas.filter((v) => v.metodo === m));

  // Etiqueta larga para pantallas anchas y corta para teléfono
  const cifra = (icono, largo, corto, valor, clase = '') =>
    `<div class="cifra ${clase}"><small>${icono ? ico(icono) : ''}<span class="largo">${largo}</span><span class="corto">${corto}</span></small><b>${valor}</b></div>`;
  $('#resumen').innerHTML =
    cifra('', 'Total vendido', 'Total', dinero(suma(validas)), 'destacada') +
    cifra('billete', 'Efectivo', 'Efect.', dinero(porMetodo('efectivo'))) +
    cifra('tarjeta', 'Tarjeta', 'Tarj.', dinero(porMetodo('tarjeta'))) +
    cifra('transferencia', 'Transferencia', 'Transf.', dinero(porMetodo('transferencia')));
  ajustarCifras();

  $('#lista-ventas').innerHTML = delDia.length
    ? delDia.map((v) => {
        const hora = new Date(v.fecha).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
        const resumen = v.items.map((i) => `${i.cantidad}× ${i.nombre}`).join(', ');
        return `
          <li class="${v.anulada ? 'anulada' : ''}">
            <details>
              <summary>
                <span class="hora">${hora}</span>
                <span class="detalle">${escapar(resumen)}</span>
                <span class="monto">${dinero(v.total)}</span>
              </summary>
              <div class="venta-cuerpo">
                <table>${v.items.map((i) => `<tr><td>${i.cantidad}× ${escapar(i.nombre)}</td><td>${dinero(i.precio * i.cantidad)}</td></tr>`).join('')}</table>
                <p>
                  <span class="etiqueta">${ico(ICONO_METODO[v.metodo] || 'billete')}${NOMBRE_METODO[v.metodo] || v.metodo}</span>
                  ${v.metodo === 'efectivo' && v.cambio > 0 ? ` Recibido ${dinero(v.recibido)} · Cambio ${dinero(v.cambio)}` : ''}
                  ${v.anulada ? ' <span class="etiqueta roja">Anulada</span>' : ''}
                </p>
                ${v.anulada ? '' : `<button class="btn btn-peligro" data-anular="${v.id}">Anular venta</button>`}
              </div>
            </details>
          </li>`;
      }).join('')
    : '<li class="vacio" style="display:block;box-shadow:none;background:none">No hay ventas este día</li>';
}

// Reduce la letra de cada cifra hasta que el monto quepa completo en su recuadro
function ajustarCifras() {
  for (const b of $$('#resumen .cifra b')) {
    b.style.fontSize = '';
    let tam = parseFloat(getComputedStyle(b).fontSize);
    while (b.scrollWidth > b.clientWidth && tam > 9) {
      tam -= 0.5;
      b.style.fontSize = tam + 'px';
    }
  }
}
window.addEventListener('resize', () => { if ($('#vista-ventas').classList.contains('activa')) ajustarCifras(); });

$('#lista-ventas').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-anular]');
  if (!b || !confirm('¿Anular esta venta? El inventario se devolverá.')) return;
  try {
    await api('DELETE', 'ventas/' + b.dataset.anular);
    await recargar();
    aviso('Venta anulada');
  } catch (err) { aviso(err.message, 'error'); }
});

// ================= Diálogos =================
// Maneja el envío de un diálogo: "Cancelar" cierra; el botón principal ejecuta la acción
// y cierra solo si la acción devuelve true.
function alEnviar(selector, accion) {
  const dlg = $(selector);
  const form = dlg.querySelector('form');
  let ocupado = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (e.submitter?.value === 'cancelar') return dlg.close();
    if (ocupado) return;
    ocupado = true;
    try {
      if (await accion()) dlg.close();
    } catch (err) {
      aviso(err.message, 'error');
    } finally {
      ocupado = false;
    }
  });
  // Tocar fuera del cuadro lo cierra
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

// ================= Inicio =================
pintarTodo();
recargar();
