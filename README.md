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
