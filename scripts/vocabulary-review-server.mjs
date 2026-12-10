import { createServer } from 'node:http';
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  existsSync,
  openSync,
  closeSync,
  fsyncSync,
} from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  initialReview,
  changeReview,
  exportReview,
  reviewValidation,
} from './lib/vocabulary-review.mjs';
import { upgradeReview, refreshGuidance } from './lib/vocabulary-review-scopes.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
export function loadReviewFiles({
  manifestPath,
  guidancePath,
  grammarPath,
  guidanceRefreshPath,
} = {}) {
  const manifest = json(
    resolve(manifestPath || join(root, 'tools/vocabulary-review/sample.manifest.json')),
  );
  const guidance = json(
    resolve(guidancePath || join(root, 'tools/vocabulary-review/sample.guidance.json')),
  );
  if (manifest.schema_version !== 2)
    throw Error('Use the current schema_version 2 manifest format.');
  const grammar = grammarPath
    ? json(resolve(grammarPath))
    : {
        schema_version: 2,
        forms: {
          ...Object.fromEntries(
            Object.entries(json(join(root, 'data/vocabulary/french-grammar.v1.json')).forms).map(
              ([lemma, metadata]) => [lemma, { ...metadata, part_of_speech: 'noun' }],
            ),
          ),
          ...json(join(root, 'data/vocabulary/french-grammar.v2.json')).forms,
        },
      };
  const options = {
    seedSql: readFileSync(join(root, 'supabase/seed.sql'), 'utf8'),
    baseline: json(join(root, 'data/vocabulary/seed-baseline.v1.json')),
  };
  return {
    manifest,
    guidance,
    grammar,
    options,
    refresh: guidanceRefreshPath ? json(resolve(guidanceRefreshPath)) : null,
  };
}
export function createReviewServer({
  files = loadReviewFiles(),
  dataDir = join(root, '.local/vocabulary-review'),
  port = 4318,
  activePath = join(root, 'data/vocabulary/pilot.v0.2.0.json'),
} = {}) {
  const active = () => json(activePath).concepts;
  let state = initialReview(files.manifest, files.guidance, files.grammar);
  const initialErrors = reviewValidation(state, files.options, active()).errors;
  if (initialErrors.length) throw Error(initialErrors.join('\n'));
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const statePath = join(dataDir, state.source_sha256 + '.json'),
    lockPath = statePath + '.lock';
  if (existsSync(lockPath)) {
    const pid = Number(readFileSync(lockPath, 'utf8'));
    if (!Number.isSafeInteger(pid) || pid < 1)
      throw Error('Invalid review lock; inspect it before removing.');
    let live = true;
    try {
      process.kill(pid, 0);
    } catch (e) {
      if (e.code === 'ESRCH') live = false;
    }
    if (live)
      throw Error('This review already has a running server. Use its existing browser URL.');
    unlinkSync(lockPath);
  }
  writeFileSync(lockPath, String(process.pid), { flag: 'wx', mode: 0o600 });
  const cleanup = () => {
    if (existsSync(lockPath) && readFileSync(lockPath, 'utf8') === String(process.pid))
      unlinkSync(lockPath);
  };
  function save(next) {
    const tmp = statePath + '.' + randomBytes(6).toString('hex') + '.tmp';
    const fd = openSync(tmp, 'wx', 0o600);
    try {
      writeFileSync(fd, JSON.stringify(next, null, 2) + '\n');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    try {
      renameSync(tmp, statePath);
    } finally {
      if (existsSync(tmp)) unlinkSync(tmp);
    }
    state = next;
  }
  try {
    const existed = existsSync(statePath);
    if (existed) {
      const saved = json(statePath);
      if (
        saved.source_sha256 !== state.source_sha256 ||
        !Number.isInteger(saved.revision) ||
        !saved.decisions ||
        !Array.isArray(saved.history)
      )
        throw Error('Stored review is invalid; progress was not overwritten.');
      const errors = reviewValidation(saved, files.options, active()).errors;
      if (errors.length)
        throw Error('Stored review failed validation; progress was not overwritten.');
      state = saved;
    }
    let updated = upgradeReview(state);
    if (files.refresh) updated = refreshGuidance(updated, files, files.refresh);
    const updatedErrors = reviewValidation(updated, files.options, active()).errors;
    if (updatedErrors.length)
      throw Error('Updated guidance failed validation; progress was not overwritten.');
    if (!existed || updated !== state) {
      if (existed)
        writeFileSync(
          statePath + '.before-guidance-' + randomBytes(6).toString('hex') + '.bak',
          readFileSync(statePath),
          { flag: 'wx', mode: 0o600 },
        );
      save(updated);
    }
  } catch (e) {
    cleanup();
    throw e;
  }
  const token = randomBytes(32).toString('hex');
  const assets = {
    '/': ['index.html', 'text/html'],
    '/app.js': ['app.js', 'text/javascript'],
    '/style.css': ['style.css', 'text/css'],
  };
  const server = createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    const send = (code, value) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    if (
      req.headers.host !== new URL(origin).host ||
      (req.headers.origin && req.headers.origin !== origin)
    )
      return send(403, { error: 'Local same-origin access only.' });
    try {
      if (req.method === 'GET' && assets[req.url]) {
        const [name, type] = assets[req.url];
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
        res.end(readFileSync(join(root, 'tools/vocabulary-review', name)));
        return;
      }
      const view = () => ({
        ...state,
        validation: reviewValidation(state, files.options, active()),
        token,
        progressFile: statePath,
      });
      if (req.method === 'GET' && req.url === '/api/state') return send(200, view());
      if (req.method !== 'POST' || !['/api/change', '/api/export'].includes(req.url))
        return send(404, { error: 'Not found.' });
      if (
        req.headers.origin !== origin ||
        req.headers['x-review-token'] !== token ||
        req.headers['content-type'] !== 'application/json'
      )
        return send(403, { error: 'Request verification failed. Reload this local page.' });
      const chunks = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 2 * 1024 * 1024) {
          send(413, { error: 'Request too large.' });
          return;
        }
        chunks.push(part);
      }
      const request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (req.url === '/api/export') {
        if (request.revision !== state.revision)
          return send(409, { error: 'Review changed in another tab. Reload before exporting.' });
        return send(200, exportReview(state, files.options, active()));
      }
      const next = changeReview(state, request, files.options, active());
      save(next);
      return send(200, view());
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Local operation failed.';
      if (e.code)
        return send(500, {
          error:
            'Local file operation failed. Review was not confirmed saved; check disk access and reload.',
        });
      send(message.startsWith('STALE:') ? 409 : 400, { error: message });
    }
  });
  server.once('close', cleanup);
  server.once('error', cleanup);
  return {
    server,
    statePath,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => resolve(server.address().port));
      }),
  };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const args = process.argv.slice(2),
      flags = {};
    for (let i = 0; i < args.length; i += 2) {
      if (
        ![
          '--manifest',
          '--guidance',
          '--grammar',
          '--guidance-refresh',
          '--port',
          '--data-dir',
        ].includes(args[i]) ||
        !args[i + 1] ||
        flags[args[i]]
      )
        throw Error(
          'Use --manifest path --guidance path [--grammar path] [--port number] [--data-dir path].',
        );
      flags[args[i]] = args[i + 1];
    }
    if (Boolean(flags['--manifest']) !== Boolean(flags['--guidance']))
      throw Error('Provide both --manifest and --guidance.');
    const port = Number(flags['--port'] || 4318);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid local port.');
    const app = createReviewServer({
      files: loadReviewFiles({
        manifestPath: flags['--manifest'],
        guidancePath: flags['--guidance'],
        grammarPath: flags['--grammar'],
        guidanceRefreshPath: flags['--guidance-refresh'],
      }),
      port,
      ...(flags['--data-dir'] ? { dataDir: resolve(flags['--data-dir']) } : {}),
    });
    await app.listen();
    console.log(
      `Vocabulary review: http://127.0.0.1:${port}\nProgress: ${app.statePath}\nLocal only. Ctrl+C stops the server; saved progress is retained.`,
    );
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, () => {
        app.server.close();
        app.server.closeAllConnections();
      });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
