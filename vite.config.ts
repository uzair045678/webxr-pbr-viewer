import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const MAX_SHARED_BYTES = 80 * 1024 * 1024;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

/** Filenames arrive percent-encoded because non-ASCII is not a legal header value. */
function decodeName(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        reject(new Error(`Model exceeds ${Math.round(limit / (1024 * 1024))} MB`));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * Dev-only handoff for testing on a phone: the PC posts a picked .glb here and the phone
 * fetches it over the tunnel. One slot, in memory, gone when the server restarts.
 *
 * Deliberately not a general "load from a URL" service — the phone asks for whatever was
 * shared last, at the same origin, with no query parameter and no id.
 */
function shareModelPlugin(): Plugin {
  let shared: { bytes: Buffer; name: string } | null = null;

  return {
    name: 'share-model',
    configureServer(server) {
      server.middlewares.use('/__model', (req, res) => {
        if (req.method === 'POST') {
          readBody(req, MAX_SHARED_BYTES).then(
            (bytes) => {
              if (bytes.length === 0) {
                sendJson(res, 400, { error: 'empty body' });
                return;
              }
              const rawName = req.headers['x-model-name'];
              const name =
                typeof rawName === 'string' && rawName.length > 0
                  ? decodeName(rawName)
                  : 'shared.glb';
              shared = { bytes, name };
              sendJson(res, 200, { name, bytes: bytes.length });
            },
            (error: unknown) => {
              sendJson(res, 413, { error: error instanceof Error ? error.message : 'read failed' });
            },
          );
          return;
        }

        if (req.method === 'DELETE') {
          shared = null;
          sendJson(res, 200, { cleared: true });
          return;
        }

        if (req.method === 'GET') {
          if (!shared) {
            // 204, not 404: "nothing shared yet" is a normal state, and a 404 would log a
            // console error on every dev page load.
            res.statusCode = 204;
            res.end();
            return;
          }
          res.statusCode = 200;
          res.setHeader('content-type', 'model/gltf-binary');
          res.setHeader('content-length', String(shared.bytes.length));
          res.setHeader('cache-control', 'no-store');
          res.setHeader('x-model-name', shared.name);
          res.end(shared.bytes);
          return;
        }

        res.statusCode = 405;
        res.end();
      });
    },
  };
}

// BASE_PATH is set by the Pages workflow; the default works for dev and preview.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [shareModelPlugin()],
  server: {
    // A quick tunnel arrives with its own Host header, which Vite rejects by default.
    allowedHosts: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
