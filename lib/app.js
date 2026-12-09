// Lógica del punto de venta: API, fotos y archivos estáticos.
// La usan server.js (tu computadora) y api/index.js (Vercel).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { crearAlmacen } = require('./almacen');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

let almacen = null;
function obtenerAlmacen() {
  if (!almacen) almacen = crearAlmacen();
  return almacen;
}

// ---------- Utilidades ----------
const nuevoId = () => crypto.randomBytes(6).toString('hex');
const redondear = (n) => Math.round(Number(n) * 100) / 100;

class ErrorHttp extends Error {
  constructor(status, mensaje) { super(mensaje); this.status = status; }
}

function enviarJSON(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function leerCuerpo(req) {
  // En Vercel el cuerpo ya viene leído en req.body
  if ('body' in req) {
    const b = req.body;
    return Promise.resolve(typeof b === 'string' ? JSON.parse(b || '{}') : b || {});
  }
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 8e6) reject(new ErrorHttp(413, 'Cuerpo demasiado grande'));
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new ErrorHttp(400, 'JSON inválido')); }
    });
    req.on('error', reject);
  });
}

// PIN opcional: si existe la variable POS_PIN, la API lo pide
function pinValido(req) {
  const pin = process.env.POS_PIN;
  if (!pin) return true;
  const dado = Buffer.from(String(req.headers['x-pin'] || ''));
  const esperado = Buffer.from(pin);
  return dado.length === esperado.length && crypto.timingSafeEqual(dado, esperado);
}

function limpiarProducto(p) {
  const nombre = String(p.nombre || '').trim().slice(0, 60);
  const precio = redondear(p.precio);
  if (!nombre) throw new ErrorHttp(400, 'El producto necesita un nombre');
  if (!Number.isFinite(precio) || precio < 0) throw new ErrorHttp(400, 'Precio inválido');
  const stock = p.stock === null || p.stock === '' || p.stock === undefined ? null : Math.trunc(Number(p.stock));
  if (stock !== null && !Number.isFinite(stock)) throw new ErrorHttp(400, 'Stock inválido');
  return {
    nombre,
    precio,
    categoria: String(p.categoria || '').trim().slice(0, 30),
    emoji: String(p.emoji || '').trim().slice(0, 8),
    color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#6366f1',
    stock,
    // Foto: una ya guardada (/fotos/...) o un enlace web; vacío = sin foto
    foto: /^(\/fotos\/[\w.-]+|https?:\/\/\S+)$/.test(p.foto || '') ? p.foto : '',
  };
}

// Guarda una foto enviada como dataURL (el navegador ya la reduce a ~700px)
async function guardarFoto(dataURL) {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataURL || '');
  if (!m) throw new ErrorHttp(400, 'Foto inválida');
  const datos = Buffer.from(m[2], 'base64');
  if (datos.length > 3e6) throw new ErrorHttp(413, 'La foto es demasiado grande');
  const nombre = `${nuevoId()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  await obtenerAlmacen().guardarFoto(nombre, datos);
  return '/fotos/' + nombre;
}

async function borrarFotoPropia(foto) {
  if (foto && foto.startsWith('/fotos/')) await obtenerAlmacen().borrarFoto(path.basename(foto));
}

async function leerProducto(req) {
  const b = await leerCuerpo(req);
  const p = limpiarProducto(b);
  if (b.fotoNueva) p.foto = await guardarFoto(b.fotoNueva);
  return p;
}

// ---------- API ----------
async function api(req, res, ruta) {
  if (!pinValido(req)) {
    // Pequeña espera para frenar a quien intente adivinar el PIN probando muchos
    await new Promise((r) => setTimeout(r, 400));
    return enviarJSON(res, 401, { error: 'PIN incorrecto', pin: true, largo: String(process.env.POS_PIN).length });
  }

  const [, recurso, id] = ruta.split('/').filter(Boolean); // ['api', recurso, id?]
  const m = req.method;
  const al = obtenerAlmacen();

  if (recurso === 'datos' && m === 'GET') return enviarJSON(res, 200, await al.todo());

  if (recurso === 'config' && m === 'PUT') {
    const b = await leerCuerpo(req);
    const config = {
      tienda: String(b.tienda || 'Mi tienda').trim().slice(0, 40),
      moneda: String(b.moneda || '$').trim().slice(0, 4) || '$',
    };
    await al.guardarConfig(config);
    return enviarJSON(res, 200, config);
  }

  if (recurso === 'productos') {
    if (m === 'POST' && !id) {
      const p = { id: nuevoId(), ...(await leerProducto(req)) };
      await al.guardarProducto(p);
      return enviarJSON(res, 201, p);
    }
    const anterior = (await al.todo()).productos.find((p) => p.id === id);
    if (!anterior) return enviarJSON(res, 404, { error: 'Producto no encontrado' });
    if (m === 'PUT') {
      const p = { id, ...(await leerProducto(req)) };
      await al.guardarProducto(p);
      if (anterior.foto !== p.foto) await borrarFotoPropia(anterior.foto);
      return enviarJSON(res, 200, p);
    }
    if (m === 'DELETE') {
      await al.borrarProducto(id);
      await borrarFotoPropia(anterior.foto);
      return enviarJSON(res, 200, { ok: true });
    }
  }

  if (recurso === 'ventas') {
    if (m === 'POST' && !id) {
      const b = await leerCuerpo(req);
      const items = (Array.isArray(b.items) ? b.items : []).map((it) => {
        const cantidad = Math.trunc(Number(it.cantidad));
        const precio = redondear(it.precio);
        if (!(cantidad > 0) || !Number.isFinite(precio) || precio < 0) throw new ErrorHttp(400, 'Artículo inválido');
        return { productoId: it.productoId || null, nombre: String(it.nombre || 'Artículo').slice(0, 60), precio, cantidad };
      });
      if (!items.length) throw new ErrorHttp(400, 'La venta no tiene artículos');
      const total = redondear(items.reduce((s, it) => s + it.precio * it.cantidad, 0));
      const metodo = ['efectivo', 'tarjeta', 'transferencia'].includes(b.metodo) ? b.metodo : 'efectivo';
      const recibido = metodo === 'efectivo' ? redondear(b.recibido || total) : total;
      if (recibido < total) throw new ErrorHttp(400, 'El monto recibido es menor al total');

      const venta = {
        id: nuevoId(), fecha: new Date().toISOString(), items, total, metodo, recibido,
        cambio: redondear(recibido - total), anulada: false,
      };
      await al.guardarVenta(venta);
      await al.ajustarStock(await cambiosDeStock(items, -1));
      return enviarJSON(res, 201, venta);
    }
    const venta = (await al.todo()).ventas.find((v) => v.id === id);
    if (!venta) return enviarJSON(res, 404, { error: 'Venta no encontrada' });
    if (m === 'DELETE') {
      // Anular: se conserva en el historial y se devuelve el inventario
      if (!venta.anulada) {
        venta.anulada = true;
        await al.guardarVenta(venta);
        await al.ajustarStock(await cambiosDeStock(venta.items, +1));
      }
      return enviarJSON(res, 200, venta);
    }
  }

  return enviarJSON(res, 404, { error: 'Ruta no encontrada' });
}

// Solo los productos que llevan control de inventario
async function cambiosDeStock(items, signo) {
  const conStock = new Set((await obtenerAlmacen().todo()).productos.filter((p) => p.stock !== null).map((p) => p.id));
  return items.filter((it) => conStock.has(it.productoId)).map((it) => ({ id: it.productoId, delta: signo * it.cantidad }));
}

// ---------- Fotos subidas ----------
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
};

async function foto(res, ruta) {
  const nombre = path.basename(ruta);
  const datos = /^[\w-]+\.(jpg|png|webp)$/.test(nombre) ? await obtenerAlmacen().leerFoto(nombre) : null;
  if (!datos) { res.writeHead(404); return res.end('No encontrado'); }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(nombre)], 'Cache-Control': 'public, max-age=31536000, immutable' });
  res.end(datos);
}

// ---------- Archivos estáticos (en Vercel los sirve la propia plataforma) ----------
function estatico(res, ruta) {
  if (ruta === '/') ruta = '/index.html';
  const archivo = path.normalize(path.join(PUBLIC_DIR, ruta));
  if (!archivo.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(archivo, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

// ---------- Punto de entrada ----------
async function manejar(req, res) {
  try {
    const url = new URL(req.url, 'http://x');
    // En Vercel, vercel.json reenvía /api/* y /fotos/* aquí con la ruta original en ?__ruta=
    const ruta = decodeURIComponent(url.searchParams.get('__ruta') || url.pathname);
    if (ruta.startsWith('/api/')) await api(req, res, ruta);
    else if (ruta.startsWith('/fotos/')) await foto(res, ruta);
    else estatico(res, ruta);
  } catch (e) {
    if (!res.headersSent) enviarJSON(res, e.status || 500, { error: e.message || 'Error' });
  }
}

module.exports = manejar;
