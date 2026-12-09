# Punto de venta

Punto de venta sencillo hecho con HTML, CSS, JavaScript y Node.js (sin dependencias).

## Cómo iniciarlo

```bash
npm start
```

La terminal muestra dos direcciones:

- **En esta computadora:** `http://localhost:3000`
- **En teléfono / iPad:** `http://192.168.x.x:3000` (el dispositivo debe estar en la misma red Wi-Fi)

Para usarlo como app en iPhone/iPad: ábrelo en Safari → Compartir → **Agregar a pantalla de inicio**.

## Cómo se usa

- **🛒 Vender:** toca los productos para agregarlos, ajusta cantidades con − / +, y pulsa **Cobrar**. Elige efectivo, tarjeta o transferencia; en efectivo te calcula el cambio. "Monto libre" sirve para cobrar algo que no está en la lista.
- **📦 Productos:** agrega, edita o borra productos (foto, nombre, precio, categoría, inventario opcional). En el teléfono o iPad, el botón **Tomar o elegir foto** abre la cámara o la galería; la foto se reduce automáticamente antes de guardarse.
- **📊 Ventas:** resumen del día (total, por método de pago, más vendido) y el detalle de cada venta. Una venta se puede anular y el inventario se devuelve.
- **⚙️ Ajustes:** nombre de la tienda y símbolo de moneda.

Los datos se guardan en `data/db.json` y las fotos que subas en `data/fotos/`. Para respaldar, copia la carpeta `data`.

## Catálogo de ejemplo

La primera vez se cargan 22 productos de ejemplo (`semilla.json`) con fotos de Wikimedia Commons que se cargan desde internet. Si no hay conexión, en su lugar se ve el emoji o la inicial del producto. Los créditos de esas fotos están en [CREDITOS.md](CREDITOS.md).

## Publicarlo en internet con Vercel

En Vercel no se pueden guardar archivos, así que ahí los productos, ventas y fotos se guardan en **MongoDB Atlas**. En tu computadora sigue usando la carpeta `data/`, salvo que también le pongas `MONGODB_URI`. Los datos de la PC **no** se copian solos a MongoDB.

1. Sube el proyecto a GitHub (`git push`).
2. En **MongoDB Atlas** → **Network Access** → **Add IP Address** → **Allow access from anywhere** (`0.0.0.0/0`). Vercel no tiene una IP fija, así que sin esto no podrá conectarse.
3. En Vercel → tu proyecto → **Settings → Environment Variables**, agrega:
   - `MONGODB_URI`: la cadena de conexión de Atlas (`mongodb+srv://usuario:contraseña@...mongodb.net`).
   - `POS_PIN` (**muy recomendado**): un número que solo tú sepas. Sin PIN, cualquiera con el enlace podría ver tus ventas y cambiar precios.
4. En **Deployments**, vuelve a desplegar (⋯ → **Redeploy**) para que tome las variables.

La primera vez se crea la base de datos `tienda` con el catálogo de ejemplo. Si pusiste PIN, cada teléfono o iPad lo pedirá una sola vez.

Nunca pongas la cadena de conexión en el código ni la subas a GitHub: va solo en las variables de Vercel o en un archivo `.env` local (que está en `.gitignore`).

### Usar MongoDB también en la PC (opcional)

Crea un archivo `.env` copiando `.env.example`, pon tu `MONGODB_URI` y arranca con:

```bash
npm run start:env
```

Así la PC y Vercel comparten los mismos productos y ventas.

### Cómo está organizado

| Archivo | Para qué sirve |
|---|---|
| `server.js` | Servidor para tu computadora (`npm start`) |
| `api/index.js` | Función de Vercel (atiende `/api/*` y `/fotos/*`) |
| `lib/app.js` | Lógica compartida: API, fotos y PIN |
| `lib/almacen.js` | Guardado: archivo local, MongoDB o Upstash Redis según las variables |
| `vercel.json` | Configuración de Vercel |
| `public/` | La página (HTML, CSS, JS) |

### Variables de entorno

| Variable | Qué hace |
|---|---|
| `MONGODB_URI` | Conexión a MongoDB Atlas. Si existe, se usa MongoDB |
| `MONGODB_DB` | Opcional: nombre de la base de datos (por defecto `tienda`) |
| `POS_PIN` | Opcional: PIN para entrar a la tienda |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Alternativa: Upstash Redis en lugar de MongoDB |
| `PORT` | Opcional, solo en la PC: puerto local (por defecto 3000) |
