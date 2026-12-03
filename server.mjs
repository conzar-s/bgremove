import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';

const runtime = 'node_modules/onnxruntime-web/dist/';
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/bootstrap.css', ['node_modules/bootstrap/dist/css/bootstrap.min.css', 'text/css']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/segment.mjs', ['segment.mjs', 'text/javascript']],
  ['/u2netp.onnx', ['u2netp.onnx', 'application/octet-stream']],
  ['/ort.wasm.min.mjs', [runtime + 'ort.wasm.min.mjs', 'text/javascript']],
  ['/ort-wasm-simd-threaded.mjs', [runtime + 'ort-wasm-simd-threaded.mjs', 'text/javascript']],
  ['/ort-wasm-simd-threaded.wasm', [runtime + 'ort-wasm-simd-threaded.wasm', 'application/wasm']],
]);

const preferredPort = Number(process.env.PORT || 4173);
const host = '127.0.0.1';
const server = createServer((request, response) => {
  const asset = assets.get(request.url.split('?')[0]);
  if (!asset || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  const [path, type] = asset;
  const stream = createReadStream(join(import.meta.dirname, path));
  stream.on('error', () => {
    if (!response.headersSent) response.writeHead(500).end();
    else response.destroy();
  });
  stream.on('open', () => {
    response.writeHead(200, {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'",
    });
    if (request.method === 'HEAD') {
      stream.destroy();
      response.end();
    } else {
      stream.pipe(response);
    }
  });
});

let port = preferredPort;
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE' && port !== 0) {
    port = port < Math.min(preferredPort + 9, 65535) ? port + 1 : 0;
    server.listen(port, host);
    return;
  }
  console.error(`Could not start the local server: ${error.message}`);
  process.exitCode = 1;
});
server.once('listening', () => console.log(`http://${host}:${server.address().port}`));
server.listen(port, host);
