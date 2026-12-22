// Protege contra post duplicado. Tudo aqui fala direto com a main pela API do GitHub,
// sem git pull/push, então um merge no mesmo minuto não atrapalha.
//
// - lerPublicados / registrar: leem e gravam o publicados.json da main
// - reservar / liberar: reserva por post (uma tag no repo). O GitHub só deixa criar uma tag
//   com o mesmo nome uma vez, então, de duas execuções ao mesmo tempo, só uma publica.

const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const REPO = process.env.GITHUB_REPOSITORY;
const TOKEN = process.env.GITHUB_TOKEN;
const ARQUIVO = `/contents/publicados.json`;
const PREFIXO = 'publicando/';

// Maior que o timeout do job (40 min): depois disso, quem reservou com certeza já parou.
const RESERVA_VALE_MIN = 45;

export const temAcesso = () => Boolean(REPO && TOKEN);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function gh(metodo, caminho, corpo) {
  const resp = await fetch(`${API}/repos/${REPO}${caminho}`, {
    method: metodo,
    headers: {
      authorization: `Bearer ${TOKEN}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'luric-instagram',
    },
    body: corpo && JSON.stringify(corpo),
    cache: 'no-store',
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const erro = new Error(`GitHub ${metodo} ${caminho}: ${json.message || resp.status}`);
    erro.status = resp.status;
    throw erro;
  }
  return json;
}

async function lerArquivo() {
  const { content, sha } = await gh('GET', `${ARQUIVO}?ref=main`);
  return { sha, dados: JSON.parse(Buffer.from(content, 'base64').toString('utf8')) };
}

export const lerPublicados = async () => (await lerArquivo()).dados;

/** Grava a entrada do post na main. Se o arquivo mudou no meio do caminho, relê e tenta de novo. */
export async function registrar(id, entrada) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      const { sha, dados } = await lerArquivo();
      if (dados[id]) return;
      dados[id] = entrada;
      await gh('PUT', ARQUIVO, {
        branch: 'main',
        sha,
        message: `Publicado no Instagram: ${id}`,
        content: Buffer.from(JSON.stringify(dados, null, 2) + '\n').toString('base64'),
        committer: { name: 'luric-bot', email: '41898282+github-actions[bot]@users.noreply.github.com' },
      });
      return;
    } catch (e) {
      if (tentativa >= 6) throw e;
      await esperar(Number(process.env.ESPERA_REGISTRO_MS || 2000) * tentativa);
    }
  }
}

/** Reserva o post. Devolve o nome da reserva, ou null se outra execução já está com ele. */
export async function reservar(id) {
  const base = `${PREFIXO}${id}--`;
  const refs = await gh('GET', `/git/matching-refs/tags/${encodeURI(base)}`);
  const numero = (r) => Number(r.ref.split('--').pop());
  const ultima = refs.sort((a, b) => numero(a) - numero(b)).at(-1);
  if (ultima) {
    const { tagger } = await gh('GET', `/git/tags/${ultima.object.sha}`);
    if (Date.now() - new Date(tagger.date) < RESERVA_VALE_MIN * 60 * 1000) return null;
  }

  const nome = `${base}${ultima ? numero(ultima) + 1 : 1}`;
  const { object } = await gh('GET', '/git/ref/heads/main');
  const tag = await gh('POST', '/git/tags', {
    tag: nome,
    message: `Reserva de publicação: ${id}`,
    object: object.sha,
    type: 'commit',
    tagger: {
      name: 'luric-bot',
      email: '41898282+github-actions[bot]@users.noreply.github.com',
      date: new Date().toISOString(),
    },
  });
  try {
    await gh('POST', '/git/refs', { ref: `refs/tags/${nome}`, sha: tag.sha });
  } catch (e) {
    if (e.status === 422) return null; // outra execução criou primeiro
    throw e;
  }
  return nome;
}

/** Solta a reserva. Se falhar, ela vence sozinha. */
export async function liberar(nome) {
  try {
    await gh('DELETE', `/git/refs/tags/${encodeURI(nome)}`);
  } catch (e) {
    console.log(`Aviso: reserva não foi solta (${e.message})`);
  }
}
