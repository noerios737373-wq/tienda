// Dónde se guardan los datos de la tienda.
// - En tu computadora: archivo data/db.json y fotos en data/fotos/
// - Con la variable MONGODB_URI: MongoDB (por ejemplo MongoDB Atlas, ideal para Vercel)
// - Con las variables de Upstash: Redis de Upstash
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

// ================= MongoDB (Atlas) =================
// La conexión se reutiliza entre peticiones (en Vercel, mientras la función siga "caliente").
function almacenMongo(uri, nombreDb) {
  const { MongoClient, Binary } = require('mongodb');
  const cliente = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 });
  let listo = null;

  function db() {
    if (!listo) {
      listo = (async () => {
        await cliente.connect();
        const d = cliente.db(nombreDb);
        // La primera vez carga la configuración y el catálogo de ejemplo
        const r = await d.collection('config').updateOne(
          { _id: 'config' }, { $setOnInsert: { ...CONFIG_INICIAL } }, { upsert: true },
        );
        if (r.upsertedCount) {
          await d.collection('productos').insertMany(SEMILLA.map((p) => ({ _id: p.id, ...p })));
        }
        return d;
      })().catch((e) => {
        listo = null; // reintentar en la siguiente petición
        throw new Error('No se pudo conectar con MongoDB: ' + e.message);
      });
    }
    return listo;
  }
  const col = async (n) => (await db()).collection(n);
  const sinId = ({ _id, ...resto }) => resto;

  return {
    tipo: 'mongo',
    async todo() {
      const d = await db();
      const [config, productos, ventas] = await Promise.all([
        d.collection('config').findOne({ _id: 'config' }),
        d.collection('productos').find().toArray(),
        d.collection('ventas').find().sort({ fecha: 1 }).toArray(),
      ]);
      return {
        config: config ? sinId(config) : { ...CONFIG_INICIAL },
        productos: productos.map(sinId),
        ventas: ventas.map(sinId),
      };
    },
    async guardarConfig(c) {
      await (await col('config')).replaceOne({ _id: 'config' }, c, { upsert: true });
    },
    async guardarProducto(p) {
      await (await col('productos')).replaceOne({ _id: p.id }, { _id: p.id, ...p }, { upsert: true });
    },
    async borrarProducto(id) { await (await col('productos')).deleteOne({ _id: id }); },
    async guardarVenta(v) {
      await (await col('ventas')).replaceOne({ _id: v.id }, { _id: v.id, ...v }, { upsert: true });
    },
    // $inc es atómico: dos dispositivos vendiendo a la vez no se pisan
    async ajustarStock(cambios) {
      if (!cambios.length) return;
      await (await col('productos')).bulkWrite(cambios.map(({ id, delta }) => ({
        updateOne: { filter: { _id: id, stock: { $ne: null } }, update: { $inc: { stock: delta } } },
      })));
    },
    async guardarFoto(nombre, datos) {
      await (await col('fotos')).replaceOne({ _id: nombre }, { _id: nombre, datos: new Binary(datos) }, { upsert: true });
    },
    async leerFoto(nombre) {
      const f = await (await col('fotos')).findOne({ _id: nombre });
      return f ? Buffer.from(f.datos.buffer) : null;
    },
    async borrarFoto(nombre) { await (await col('fotos')).deleteOne({ _id: nombre }); },
  };
}

// Busca las variables de Upstash. Vercel puede ponerles un prefijo
// (por ejemplo STORAGE_KV_REST_API_URL), así que se aceptan con o sin él.
function buscarCredenciales(env = process.env) {
  const nombres = Object.keys(env);
  for (const [sufUrl, sufToken] of [['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'], ['KV_REST_API_URL', 'KV_REST_API_TOKEN']]) {
    for (const n of nombres.filter((x) => x.endsWith(sufUrl) && env[x])) {
      const prefijo = n.slice(0, -sufUrl.length);
      const token = env[prefijo + sufToken];
      if (token) return { url: env[n], token };
    }
  }
  return null;
}

function crearAlmacen() {
  if (process.env.MONGODB_URI) return almacenMongo(process.env.MONGODB_URI, process.env.MONGODB_DB || 'tienda');
  const cred = buscarCredenciales();
  if (cred) return almacenRedis(cred.url, cred.token);
  if (process.env.VERCEL) {
    // Solo nombres (nunca valores) para ayudar a diagnosticar
    const parecidas = Object.keys(process.env).filter((n) => /MONGO|KV|REDIS|UPSTASH/i.test(n));
    throw new Error(
      'Falta la base de datos: agrega la variable MONGODB_URI en Vercel (Settings → Environment Variables) y vuelve a desplegar. ' +
      (parecidas.length ? `Variables encontradas: ${parecidas.join(', ')}.` : 'No hay ninguna variable de base de datos en este despliegue.')
    );
  }
  return almacenArchivo(path.join(__dirname, '..', 'data'));
}

module.exports = { crearAlmacen };
