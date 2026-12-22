// Simula a Meta e o GitHub num servidor local e confere que o mesmo post nunca sai duas vezes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FALSO = pathToFileURL(path.join(RAIZ, 'testes/fetch-falso.mjs')).href;
const POST = '2026-12-22-seo-14h';
const LEGENDA = 'A resposta está aqui ↓\n\nTexto da legenda de teste.';

async function cenario(t, falhas = {}) {
  const e = { feed: [], publicacoes: 0, registro: {}, sha: 1, tags: new Map(), refs: new Map(), n: 0, falhas };
  const servidor = http.createServer(async (req, res) => {
    let corpo = '';
    for await (const p of req) corpo += p;
    const [, host, ...resto] = req.url.split('?')[0].split('/');
    const rota = decodeURIComponent(resto.join('/'));
    const ok = (json, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
    const erro = (status, message) => ok({ message, error: { message } }, status);

    if (host === 'graph.facebook.com') {
      if (rota.endsWith('/media') && req.method === 'GET')
        return e.falhas.listar ? erro(500, 'fora do ar') : ok({ data: [...e.feed].reverse() });
      if (rota.endsWith('/media')) {
        if (e.falhas.container) return erro(400, 'mídia recusada');
        return ok({ id: `c${++e.n}` });
      }
      if (rota.endsWith('/media_publish')) {
        await new Promise((r) => setTimeout(r, 150));
        e.publicacoes++;
        const id = `m${e.publicacoes}`;
        e.feed.push({ id, caption: LEGENDA, permalink: `https://ig/${id}`, timestamp: new Date().toISOString() });
        return e.falhas.publicarMasErro ? erro(500, 'erro depois de publicar') : ok({ id });
      }
      return ok({ status_code: 'FINISHED', permalink: `https://ig/${rota.split('/').pop()}` });
    }
    if (host === 'api.github.com') {
      const r = rota.replace('repos/dono/repo/', '');
      if (r === 'contents/publicados.json') {
        if (req.method === 'GET')
          return ok({ sha: String(e.sha), content: Buffer.from(JSON.stringify(e.registro)).toString('base64') });
        if (e.falhas.gravar > 0) {
          e.falhas.gravar--;
          return erro(409, 'main mudou');
        }
        const p = JSON.parse(corpo);
        if (p.sha !== String(e.sha)) return erro(409, 'sha antigo');
        e.sha++;
        e.registro = JSON.parse(Buffer.from(p.content, 'base64').toString());
        return ok({});
      }
      if (r === 'git/ref/heads/main') return ok({ object: { sha: 'abc' } });
      if (r.startsWith('git/matching-refs/')) {
        const base = 'refs/' + r.slice('git/matching-refs/'.length);
        return ok([...e.refs].filter(([n]) => n.startsWith(base)).map(([ref, sha]) => ({ ref, object: { sha } })));
      }
      if (r === 'git/tags') {
        const sha = `t${++e.n}`;
        e.tags.set(sha, JSON.parse(corpo));
        return ok({ sha });
      }
      if (r.startsWith('git/tags/')) return ok(e.tags.get(r.split('/').pop()));
      if (r === 'git/refs') {
        const p = JSON.parse(corpo);
        if (e.refs.has(p.ref)) return erro(422, 'Reference already exists');
        e.refs.set(p.ref, p.sha);
        return ok({}, 201);
      }
      if (req.method === 'DELETE') {
        e.refs.delete(r.replace('git/', ''));
        return res.writeHead(204).end();
      }
    }
    if (host === 'cdn.jsdelivr.net') return ok({});
    erro(404, `rota não simulada: ${req.method} ${host}/${rota}`);
  });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));

  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'robo-'));
  fs.cpSync(path.join(RAIZ, 'scripts'), path.join(pasta, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(pasta, 'posts', POST), { recursive: true });
  fs.writeFileSync(path.join(pasta, 'posts', POST, 'legenda.md'), LEGENDA);
  fs.writeFileSync(path.join(pasta, 'posts', POST, 'arte.jpg'), 'x');
  // cópia local do registro sempre velha: é o pior caso
  fs.writeFileSync(path.join(pasta, 'publicados.json'), '{}');
  t.after(() => {
    servidor.close();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  e.rodar = (...args) =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, ['--import', FALSO, 'scripts/publicar.mjs', ...args], {
        cwd: pasta,
        env: {
          PATH: process.env.PATH,
          SERVIDOR_FALSO: `http://127.0.0.1:${servidor.address().port}`,
          IG_ACCESS_TOKEN: 'teste',
          GITHUB_TOKEN: 'teste',
          GITHUB_REPOSITORY: 'dono/repo',
          JANELA_ATRASO_HORAS: '10000000',
          ESPERA_REGISTRO_MS: '1',
          ESPERA_CONFERIR_MS: '1',
        },
      });
      let saida = '';
      p.stdout.on('data', (d) => (saida += d));
      p.stderr.on('data', (d) => (saida += d));
      p.on('close', (codigo) => resolve({ codigo, saida }));
    });
  return e;
}

test('publica uma vez, registra e solta a reserva', async (t) => {
  const e = await cenario(t);
  const r = await e.rodar();
  assert.equal(r.codigo, 0, r.saida);
  assert.equal(e.publicacoes, 1);
  assert.equal(e.registro[POST].mediaId, 'm1');
  assert.equal(e.refs.size, 0);
  await e.rodar();
  assert.equal(e.publicacoes, 1);
});

test('cinco execuções ao mesmo tempo publicam uma vez só', async (t) => {
  const e = await cenario(t);
  await Promise.all(Array.from({ length: 5 }, () => e.rodar()));
  assert.equal(e.publicacoes, 1);
  assert.equal(e.registro[POST].mediaId, 'm1');
});

test('main mudou no mesmo minuto (caso de 22/12): tenta de novo e registra', async (t) => {
  const e = await cenario(t, { gravar: 3 });
  const r = await e.rodar();
  assert.equal(r.codigo, 0, r.saida);
  assert.equal(e.publicacoes, 1);
  assert.ok(e.registro[POST]);
});

test('registro falhou de vez: a próxima execução acha no Instagram e só anota', async (t) => {
  const e = await cenario(t, { gravar: 6 });
  assert.equal((await e.rodar()).codigo, 1);
  assert.equal(e.registro[POST], undefined);
  const r = await e.rodar();
  assert.equal(r.codigo, 0, r.saida);
  assert.equal(e.publicacoes, 1);
  assert.equal(e.registro[POST].mediaId, 'm1');
});

test('a Meta devolve erro mas o post saiu: não publica de novo', async (t) => {
  const e = await cenario(t, { publicarMasErro: true });
  const r = await e.rodar();
  assert.equal(r.codigo, 0, r.saida);
  await e.rodar();
  assert.equal(e.publicacoes, 1);
  assert.equal(e.registro[POST].mediaId, 'm1');
});

test('sem conseguir conferir o Instagram, não publica; quando volta, publica', async (t) => {
  const e = await cenario(t, { listar: true });
  assert.equal((await e.rodar()).codigo, 1);
  assert.equal(e.publicacoes, 0);
  e.falhas.listar = false;
  assert.equal((await e.rodar()).codigo, 0);
  assert.equal(e.publicacoes, 1);
});

test('mídia recusada antes de publicar: solta a reserva pra próxima tentativa', async (t) => {
  const e = await cenario(t, { container: true });
  assert.equal((await e.rodar()).codigo, 1);
  assert.equal(e.refs.size, 0);
  e.falhas.container = false;
  assert.equal((await e.rodar()).codigo, 0);
  assert.equal(e.publicacoes, 1);
});

test('reserva de execução que morreu: respeita enquanto vale, retoma depois de vencida', async (t) => {
  const e = await cenario(t);
  const ref = `refs/tags/publicando/${POST}--1`;
  e.refs.set(ref, 'velha');
  e.tags.set('velha', { tagger: { date: new Date().toISOString() } });
  assert.equal((await e.rodar()).codigo, 1);
  assert.equal(e.publicacoes, 0);
  e.tags.set('velha', { tagger: { date: new Date(Date.now() - 46 * 60000).toISOString() } });
  assert.equal((await e.rodar()).codigo, 0);
  assert.equal(e.publicacoes, 1);
});

test('simular e validar não publicam', async (t) => {
  const e = await cenario(t);
  assert.equal((await e.rodar('--simular')).codigo, 0);
  assert.equal((await e.rodar('--validar', '--post', POST)).codigo, 0);
  assert.equal(e.publicacoes, 0);
  assert.equal(e.refs.size, 0);
});
