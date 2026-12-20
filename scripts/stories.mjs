// Publica um Story divulgando cada post que acabou de sair no feed.
// Roda depois do publicar.mjs, no mesmo workflow. Só age se STORIES_AUTOMATICOS=sim.
//
//   node scripts/stories.mjs            -> gera, sobe a imagem e publica o Story dos posts recém-publicados
//   node scripts/stories.mjs --simular  -> só gera as imagens em stories/ (não publica nem faz commit)
//
// Pra um post não ter Story: post.json com {"story": false}.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { lerPost, RAIZ } from './posts.mjs';
import { gerarStory } from './story.mjs';

const SIMULAR = process.argv.includes('--simular');
const JANELA_HORAS = 12;
const TOKEN = process.env.IG_ACCESS_TOKEN;
const API = `https://${process.env.GRAPH_HOST || 'graph.facebook.com'}/${process.env.GRAPH_VERSION || 'v21.0'}`;
const IG = process.env.IG_USER_ID || '17841435258862236';
const REPO = process.env.GITHUB_REPOSITORY || 'luuizz/luric-instagram';

const ARQ = path.join(RAIZ, 'publicados.json');
const publicados = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
const PASTA = path.join(RAIZ, 'stories');

const pendentes = Object.entries(publicados)
  .filter(([id, v]) => !v.story && Date.now() - new Date(v.publicadoEm) < JANELA_HORAS * 36e5)
  .map(([id]) => id)
  .filter((id) => fs.existsSync(path.join(RAIZ, 'posts', id)))
  .filter((id) => {
    const cfg = path.join(RAIZ, 'posts', id, 'post.json');
    return !(fs.existsSync(cfg) && JSON.parse(fs.readFileSync(cfg, 'utf8')).story === false);
  });

if (!pendentes.length) {
  console.log('Nenhum post novo pra divulgar no Story.');
  process.exit(0);
}

fs.mkdirSync(PASTA, { recursive: true });
for (const id of pendentes) {
  fs.writeFileSync(path.join(PASTA, `${id}.jpg`), await gerarStory(lerPost(id)));
  console.log(`Imagem do Story gerada: stories/${id}.jpg`);
}
if (SIMULAR) process.exit(0);

// A API precisa de um endereço público: sobe as imagens e usa o arquivo do commit.
const git = (...a) => execFileSync('git', a, { cwd: RAIZ, encoding: 'utf8' }).trim();
git('config', 'user.name', 'luric-bot');
git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
git('add', 'stories');
git('commit', '-m', `Stories: ${pendentes.join(', ')}`);
git('pull', '--rebase');
git('push');
const sha = git('rev-parse', 'HEAD');

async function graph(metodo, caminho, params = {}) {
  const url = new URL(API + caminho);
  const corpo = new URLSearchParams({ ...params, access_token: TOKEN });
  const resp = metodo === 'GET'
    ? await fetch(`${url}?${corpo}`)
    : await fetch(url, { method: 'POST', body: corpo });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || json.error) throw new Error(`${caminho}: ${json.error?.message || resp.status}`);
  return json;
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

let falhas = 0;
for (const id of pendentes) {
  try {
    const image_url = `https://raw.githubusercontent.com/${REPO}/${sha}/stories/${encodeURIComponent(id)}.jpg`;
    const { id: container } = await graph('POST', `/${IG}/media`, { media_type: 'STORIES', image_url });
    for (let i = 0; i < 30; i++) {
      const { status_code } = await graph('GET', `/${container}`, { fields: 'status_code' });
      if (status_code === 'FINISHED') break;
      if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`container ${status_code}`);
      await esperar(5000);
    }
    const { id: mediaId } = await graph('POST', `/${IG}/media_publish`, { creation_id: container });
    publicados[id].story = { mediaId, publicadoEm: new Date().toISOString() };
    console.log(`✔ Story publicado: ${id}`);
  } catch (e) {
    falhas++;
    // marca pra não tentar de novo a cada execução e soltar Story atrasado
    publicados[id].story = { erro: e.message, em: new Date().toISOString() };
    console.log(`✖ Story de ${id}: ${e.message}`);
  }
}
// relê antes de gravar: o pull acima pode ter trazido um publicados.json mais novo
const atual = JSON.parse(fs.readFileSync(ARQ, 'utf8'));
for (const id of pendentes) if (atual[id]) atual[id].story = publicados[id].story;
fs.writeFileSync(ARQ, JSON.stringify(atual, null, 2) + '\n');
process.exit(falhas ? 1 : 0);
