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

En Vercel no se pueden guardar archivos, así que ahí los productos, ventas y fotos se guardan en una base de datos **Upstash Redis** (tiene plan gratuito). En tu computadora sigue usando la carpeta `data/`. Los datos de la PC **no** se copian solos a Vercel.

1. Sube el proyecto a GitHub (`git push`).
2. En [vercel.com](https://vercel.com) → **Add New → Project** → importa el repositorio `tienda`. No cambies nada de la configuración de compilación (ya está en `vercel.json`) y pulsa **Deploy**.
3. En el proyecto de Vercel → pestaña **Storage** → **Create Database** → elige **Upstash** (Redis) → conéctala al proyecto. Esto crea solas las variables `KV_REST_API_URL` y `KV_REST_API_TOKEN`.
4. **Muy recomendado:** en **Settings → Environment Variables** agrega `POS_PIN` con un número que solo tú sepas (por ejemplo `4821`). Sin PIN, cualquiera con el enlace podría ver tus ventas y cambiar precios.
5. En **Deployments**, vuelve a desplegar (⋯ → **Redeploy**) para que tome las variables.

La primera vez que abras la página se cargará el catálogo de ejemplo. Si pusiste PIN, cada teléfono o iPad lo pedirá una sola vez.

### Cómo está organizado

| Archivo | Para qué sirve |
|---|---|
| `server.js` | Servidor para tu computadora (`npm start`) |
| `api/index.js` | Función de Vercel (atiende `/api/*` y `/fotos/*`) |
| `lib/app.js` | Lógica compartida: API, fotos y PIN |
| `lib/almacen.js` | Guardado: archivo local o Upstash Redis según las variables |
| `vercel.json` | Configuración de Vercel |
| `public/` | La página (HTML, CSS, JS) |

### Variables de entorno

| Variable | Dónde | Qué hace |
|---|---|---|
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Vercel (las crea Upstash) | Conexión a la base de datos. También valen `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` |
| `POS_PIN` | Opcional, Vercel o PC | PIN para entrar a la tienda |
| `PORT` | Opcional, PC | Puerto local (por defecto 3000) |
