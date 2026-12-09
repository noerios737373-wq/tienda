// Punto de venta - servidor para tu computadora (sin dependencias)
// Uso: npm start   (luego abrir http://localhost:3000)
const http = require('http');
const os = require('os');
const manejar = require('./lib/app');

const PORT = process.env.PORT || 3000;

const servidor = http.createServer(manejar);

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\n  ⚠️  El puerto ${PORT} ya está en uso: probablemente la tienda ya está abierta en otra terminal.`);
    console.error(`  Ciérrala (Ctrl+C) o usa otro puerto, por ejemplo:  PORT=3001 npm start\n`);
    process.exit(1);
  }
  throw e;
});

servidor.listen(PORT, '0.0.0.0', () => {
  console.log('\n  🛒 Punto de venta funcionando\n');
  console.log(`  Datos guardados en:   ${process.env.MONGODB_URI ? 'MongoDB' : 'carpeta data/ (esta computadora)'}`);
  console.log(`  En esta computadora:  http://localhost:${PORT}`);
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const red of lista || []) {
      if (red.family === 'IPv4' && !red.internal) console.log(`  En teléfono / iPad:   http://${red.address}:${PORT}`);
    }
  }
  console.log('\n  (Los dispositivos deben estar en la misma red Wi-Fi)\n');
});
