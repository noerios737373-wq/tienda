// Punto de venta - servidor Node sin dependencias
// Uso: node server.js   (luego abrir http://localhost:3000)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

// ---------- Base de datos en archivo JSON ----------
const FOTOS_DIR = path.join(DATA_DIR, 'fotos');

// Catálogo de ejemplo (semilla.json) que se usa solo la primera vez
const DB_INICIAL = {
  config: { tienda: 'Tienda de Eli', moneda: '$' },
  productos: JSON.parse(fs.readFileSync(path.join(__dirname, 'semilla.json'), 'utf8')),
  ventas: [],
};

function cargarDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    guardarDB(DB_INICIAL);
    return structuredClone(DB_INICIAL);
  }
}

function guardarDB(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DB_FILE); // escritura atómica: nunca queda un archivo a medias
}

let db = cargarDB();

// ---------- Utilidades ----------
const nuevoId = () => crypto.randomBytes(6).toString('hex');
const redondear = (n) => Math.round(Number(n) * 100) / 100;

function enviarJSON(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function leerCuerpo(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 8e6) reject(new Error('Cuerpo demasiado grande'));
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

function limpiarProducto(p) {
  const nombre = String(p.nombre || '').trim().slice(0, 60);
  const precio = redondear(p.precio);
  if (!nombre) throw new Error('El producto necesita un nombre');
  if (!Number.isFinite(precio) || precio < 0) throw new Error('Precio inválido');
  const stock = p.stock === null || p.stock === '' || p.stock === undefined ? null : Math.trunc(Number(p.stock));
  if (stock !== null && !Number.isFinite(stock)) throw new Error('Stock inválido');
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

// Guarda una foto enviada como dataURL (el navegador ya la reduce a ~600px)
function guardarFoto(dataURL) {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataURL || '');
  if (!m) throw new Error('Foto inválida');
  const datos = Buffer.from(m[2], 'base64');
  if (datos.length > 5e6) throw new Error('La foto es demasiado grande');
  fs.mkdirSync(FOTOS_DIR, { recursive: true });
  const nombre = `${nuevoId()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(FOTOS_DIR, nombre), datos);
  return '/fotos/' + nombre;
}

function borrarFotoLocal(foto) {
  if (foto && foto.startsWith('/fotos/')) fs.rm(path.join(FOTOS_DIR, path.basename(foto)), () => {});
}

async function leerProducto(req) {
  const b = await leerCuerpo(req);
  const p = limpiarProducto(b);
  if (b.fotoNueva) p.foto = guardarFoto(b.fotoNueva);
  return p;
}

// ---------- API ----------
async function api(req, res, url) {
  const partes = url.pathname.split('/').filter(Boolean); // ['api', recurso, id?]
  const [, recurso, id] = partes;
  const m = req.method;

  if (recurso === 'datos' && m === 'GET') return enviarJSON(res, 200, db);

  if (recurso === 'config' && m === 'PUT') {
    const b = await leerCuerpo(req);
    db.config = {
      tienda: String(b.tienda || 'Mi tienda').trim().slice(0, 40),
      moneda: String(b.moneda || '$').trim().slice(0, 4) || '$',
    };
    guardarDB(db);
    return enviarJSON(res, 200, db.config);
  }

  if (recurso === 'productos') {
    if (m === 'POST') {
      const p = { id: nuevoId(), ...(await leerProducto(req)) };
      db.productos.push(p);
      guardarDB(db);
      return enviarJSON(res, 201, p);
    }
    const idx = db.productos.findIndex((p) => p.id === id);
    if (idx === -1) return enviarJSON(res, 404, { error: 'Producto no encontrado' });
    if (m === 'PUT') {
      const anterior = db.productos[idx];
      db.productos[idx] = { id, ...(await leerProducto(req)) };
      if (anterior.foto !== db.productos[idx].foto) borrarFotoLocal(anterior.foto);
      guardarDB(db);
      return enviarJSON(res, 200, db.productos[idx]);
    }
    if (m === 'DELETE') {
      const [borrado] = db.productos.splice(idx, 1);
      borrarFotoLocal(borrado.foto);
      guardarDB(db);
      return enviarJSON(res, 200, { ok: true });
    }
  }

  if (recurso === 'ventas') {
    if (m === 'POST') {
      const b = await leerCuerpo(req);
      const items = (Array.isArray(b.items) ? b.items : []).map((it) => {
        const cantidad = Math.trunc(Number(it.cantidad));
        const precio = redondear(it.precio);
        if (!(cantidad > 0) || !Number.isFinite(precio) || precio < 0) throw new Error('Artículo inválido');
        return { productoId: it.productoId || null, nombre: String(it.nombre || 'Artículo').slice(0, 60), precio, cantidad };
      });
      if (!items.length) throw new Error('La venta no tiene artículos');
      const total = redondear(items.reduce((s, it) => s + it.precio * it.cantidad, 0));
      const metodo = ['efectivo', 'tarjeta', 'transferencia'].includes(b.metodo) ? b.metodo : 'efectivo';
      const recibido = metodo === 'efectivo' ? redondear(b.recibido || total) : total;
      if (recibido < total) throw new Error('El monto recibido es menor al total');

      // Descontar inventario (solo productos con stock controlado)
      for (const it of items) {
        const p = db.productos.find((x) => x.id === it.productoId);
        if (p && p.stock !== null) p.stock -= it.cantidad;
      }
      const venta = {
        id: nuevoId(), fecha: new Date().toISOString(), items, total, metodo, recibido,
        cambio: redondear(recibido - total), anulada: false,
      };
      db.ventas.push(venta);
      guardarDB(db);
      return enviarJSON(res, 201, venta);
    }
    const venta = db.ventas.find((v) => v.id === id);
    if (!venta) return enviarJSON(res, 404, { error: 'Venta no encontrada' });
    if (m === 'DELETE') {
      // Anular: se conserva en el historial y se devuelve el inventario
      if (!venta.anulada) {
        venta.anulada = true;
        for (const it of venta.items) {
          const p = db.productos.find((x) => x.id === it.productoId);
          if (p && p.stock !== null) p.stock += it.cantidad;
        }
        guardarDB(db);
      }
      return enviarJSON(res, 200, venta);
    }
  }

  return enviarJSON(res, 404, { error: 'Ruta no encontrada' });
}

// ---------- Archivos estáticos ----------
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

function estatico(req, res, url) {
  let ruta = decodeURIComponent(url.pathname);
  if (ruta === '/') ruta = '/index.html';
  // Las fotos subidas viven en data/fotos; el resto en public/
  const base = ruta.startsWith('/fotos/') ? FOTOS_DIR : PUBLIC_DIR;
  if (base === FOTOS_DIR) ruta = ruta.slice('/fotos'.length);
  const archivo = path.normalize(path.join(base, ruta));
  if (!archivo.startsWith(base + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(archivo, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream', 'Cache-Control': base === FOTOS_DIR ? 'max-age=31536000, immutable' : 'no-cache' });
    res.end(data);
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else estatico(req, res, url);
  } catch (e) {
    enviarJSON(res, 400, { error: e.message || 'Error' });
  }
}).listen(PORT, '0.0.0.0', () => {
  console.log('\n  🛒 Punto de venta funcionando\n');
  console.log(`  En esta computadora:  http://localhost:${PORT}`);
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const red of lista || []) {
      if (red.family === 'IPv4' && !red.internal) console.log(`  En teléfono / iPad:   http://${red.address}:${PORT}`);
    }
  }
  console.log('\n  (Los dispositivos deben estar en la misma red Wi-Fi)\n');
});
