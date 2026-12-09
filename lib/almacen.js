// Dónde se guardan los datos de la tienda.
// - En tu computadora: archivo data/db.json y fotos en data/fotos/
// - En Vercel (o donde existan las variables de Upstash): Redis de Upstash
const fs = require('fs');
const path = require('path');
const SEMILLA = require('../semilla.json');

const CONFIG_INICIAL = { tienda: 'Tienda de Eli', moneda: '$' };

// ================= Archivo local =================
function almacenArchivo(dataDir) {
  const DB_FILE = path.join(dataDir, 'db.json');
  const FOTOS_DIR = path.join(dataDir, 'fotos');

  function guardar() {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE); // escritura atómica: nunca queda un archivo a medias
  }

  let db;
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    db = { config: { ...CONFIG_INICIAL }, productos: structuredClone(SEMILLA), ventas: [] };
    guardar();
  }

  const rutaFoto = (nombre) => path.join(FOTOS_DIR, path.basename(nombre));

  return {
    tipo: 'archivo',
    async todo() { return db; },
    async guardarConfig(c) { db.config = c; guardar(); },
    async guardarProducto(p) {
      const i = db.productos.findIndex((x) => x.id === p.id);
      if (i === -1) db.productos.push(p); else db.productos[i] = p;
      guardar();
    },
    async borrarProducto(id) { db.productos = db.productos.filter((p) => p.id !== id); guardar(); },
    async guardarVenta(v) {
      const i = db.ventas.findIndex((x) => x.id === v.id);
      if (i === -1) db.ventas.push(v); else db.ventas[i] = v;
      guardar();
    },
    // cambios: [{ id, delta }] solo de productos con inventario controlado
    async ajustarStock(cambios) {
      for (const { id, delta } of cambios) {
        const p = db.productos.find((x) => x.id === id);
        if (p && p.stock !== null) p.stock += delta;
      }
      guardar();
    },
    async guardarFoto(nombre, datos) {
      fs.mkdirSync(FOTOS_DIR, { recursive: true });
      fs.writeFileSync(rutaFoto(nombre), datos);
    },
    async leerFoto(nombre) {
      try { return fs.readFileSync(rutaFoto(nombre)); } catch { return null; }
    },
    async borrarFoto(nombre) { fs.rm(rutaFoto(nombre), () => {}); },
  };
}

// ================= Upstash Redis (API REST, sin dependencias) =================
function almacenRedis(url, token) {
  const K = { config: 'pos:config', productos: 'pos:productos', stock: 'pos:stock', ventas: 'pos:ventas', foto: 'pos:foto:' };

  async function llamar(ruta, cuerpo) {
    const res = await fetch(url.replace(/\/$/, '') + ruta, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) throw new Error('No se pudo conectar con la base de datos');
    return json;
  }
  async function cmd(...args) {
    const r = await llamar('', args);
    if (r.error) throw new Error(r.error);
    return r.result;
  }
  async function varios(cmds) {
    if (!cmds.length) return [];
    const r = await llamar('/pipeline', cmds);
    const fallo = r.find((x) => x.error);
    if (fallo) throw new Error(fallo.error);
    return r.map((x) => x.result);
  }
  // HGETALL por REST devuelve [campo, valor, campo, valor, ...]
  const pares = (lista) => {
    const o = {};
    for (let i = 0; i < (lista || []).length; i += 2) o[lista[i]] = lista[i + 1];
    return o;
  };

  // La primera vez carga el catálogo de ejemplo
  let sembrado = false;
  async function asegurarSemilla() {
    if (sembrado) return;
    const nuevo = await cmd('SET', K.config, JSON.stringify(CONFIG_INICIAL), 'NX');
    if (nuevo === 'OK') {
      await varios(SEMILLA.map(({ stock, ...p }) => ['HSET', K.productos, p.id, JSON.stringify(p)])
        .concat(SEMILLA.filter((p) => p.stock !== null).map((p) => ['HSET', K.stock, p.id, String(p.stock)])));
    }
    sembrado = true;
  }

  return {
    tipo: 'redis',
    async todo() {
      await asegurarSemilla();
      const [config, productos, stock, ventas] = await varios([
        ['GET', K.config], ['HGETALL', K.productos], ['HGETALL', K.stock], ['HGETALL', K.ventas],
      ]);
      const st = pares(stock);
      return {
        config: config ? JSON.parse(config) : { ...CONFIG_INICIAL },
        productos: Object.values(pares(productos)).map((j) => {
          const p = JSON.parse(j);
          return { ...p, stock: p.id in st ? Number(st[p.id]) : null };
        }),
        ventas: Object.values(pares(ventas)).map((j) => JSON.parse(j)).sort((a, b) => a.fecha.localeCompare(b.fecha)),
      };
    },
    async guardarConfig(c) { await cmd('SET', K.config, JSON.stringify(c)); },
    async guardarProducto({ stock, ...p }) {
      await varios([
        ['HSET', K.productos, p.id, JSON.stringify(p)],
        stock === null ? ['HDEL', K.stock, p.id] : ['HSET', K.stock, p.id, String(stock)],
      ]);
    },
    async borrarProducto(id) { await varios([['HDEL', K.productos, id], ['HDEL', K.stock, id]]); },
    async guardarVenta(v) { await cmd('HSET', K.ventas, v.id, JSON.stringify(v)); },
    // HINCRBY es atómico: dos dispositivos vendiendo a la vez no se pisan
    async ajustarStock(cambios) { await varios(cambios.map(({ id, delta }) => ['HINCRBY', K.stock, id, String(delta)])); },
    async guardarFoto(nombre, datos) { await cmd('SET', K.foto + nombre, datos.toString('base64')); },
    async leerFoto(nombre) {
      const b64 = await cmd('GET', K.foto + nombre);
      return b64 ? Buffer.from(b64, 'base64') : null;
    },
    async borrarFoto(nombre) { await cmd('DEL', K.foto + nombre); },
  };
}

function crearAlmacen() {
  // Nombres que crea la integración de Upstash en Vercel (ambas variantes)
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) return almacenRedis(url, token);
  if (process.env.VERCEL) {
    throw new Error('Falta conectar una base de datos Upstash Redis al proyecto en Vercel (ver README).');
  }
  return almacenArchivo(path.join(__dirname, '..', 'data'));
}

module.exports = { crearAlmacen };
