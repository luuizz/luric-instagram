// Relatório de crescimento do @luric.web: lê os números da Meta e grava um resumo.
//
// Uso:
//   node scripts/relatorio.mjs             -> relatório dos últimos 7 dias (compara com os 7 anteriores)
//   node scripts/relatorio.mjs --dias 30   -> outra janela
//
// Grava:
//   relatorios/AAAA-MM-DD.md    resumo legível (o que funcionou, o que não, comentários sem resposta)
//   relatorios/AAAA-MM-DD.json  todos os números (usado pelo agente pra ajustar o calendário)
//   relatorios/ultimo.json      cópia do JSON mais recente
//
// Permissões do token: instagram_basic, instagram_manage_insights, instagram_manage_comments,
// pages_read_engagement (além das de publicar). Sem elas, a parte correspondente sai vazia
// com o aviso do erro, mas o relatório não quebra.

import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from './posts.mjs';

const args = process.argv.slice(2);
const SO_STORIES = args.includes('--stories');
const DIAS = Number(args.includes('--dias') ? args[args.indexOf('--dias') + 1] : 7);

const TOKEN = process.env.IG_ACCESS_TOKEN;
const HOST = process.env.GRAPH_HOST || 'graph.facebook.com';
const API = `https://${HOST}/${process.env.GRAPH_VERSION || 'v21.0'}`;
const IG = process.env.IG_USER_ID || '17841435258862236';
const USERNAME_PROPRIO = 'luric.web';

if (!TOKEN) {
  console.error('Defina IG_ACCESS_TOKEN');
  process.exit(1);
}

const avisos = [];

async function graph(caminho, params = {}) {
  const url = new URL(API + caminho);
  for (const [k, v] of Object.entries({ ...params, access_token: TOKEN })) url.searchParams.set(k, v);
  const resp = await fetch(url);
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || json.error) {
    const e = json.error || {};
    throw new Error(`${e.message || resp.status} (code ${e.code ?? '?'})`);
  }
  return json;
}

/** Tenta cada métrica separado: a Meta recusa o pedido inteiro se uma métrica não vale pro tipo. */
async function metricas(id, nomes, extra = {}) {
  const out = {};
  const tentar = async (lista) => {
    const { data } = await graph(`/${id}/insights`, { metric: lista.join(','), ...extra });
    for (const m of data || []) {
      out[m.name] = m.total_value?.value ?? m.values?.[0]?.value ?? null;
      if (m.total_value?.breakdowns) out[m.name + '_breakdown'] = m.total_value.breakdowns;
    }
  };
  try {
    await tentar(nomes);
  } catch {
    for (const n of nomes) {
      try {
        await tentar([n]);
      } catch (e) {
        out[n] = null;
        out._erros = { ...(out._erros || {}), [n]: e.message };
      }
    }
  }
  return out;
}

const agora = new Date();
const inicio = new Date(agora - DIAS * 864e5);
const inicioAnterior = new Date(agora - 2 * DIAS * 864e5);
const unix = (d) => Math.floor(d.getTime() / 1000);
const hojeSP = agora.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const fmtData = (iso) =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// ---------- Conta ----------
let perfil = {};
try {
  perfil = await graph(`/${IG}`, { fields: 'username,followers_count,follows_count,media_count' });
} catch (e) {
  avisos.push(`Perfil: ${e.message}`);
}

async function conta(desde, ate) {
  const base = { period: 'day', since: unix(desde), until: unix(ate) };
  const totais = await metricas(
    IG,
    ['reach', 'views', 'accounts_engaged', 'total_interactions', 'profile_views', 'website_clicks', 'profile_links_taps', 'likes', 'comments', 'saves', 'shares', 'follows_and_unfollows'],
    { ...base, metric_type: 'total_value' },
  );
  // alcance separado entre quem já segue e quem não segue
  try {
    const { data } = await graph(`/${IG}/insights`, { metric: 'reach', ...base, metric_type: 'total_value', breakdown: 'follow_type' });
    const res = data?.[0]?.total_value?.breakdowns?.[0]?.results || [];
    for (const r of res) totais['reach_' + String(r.dimension_values?.[0]).toLowerCase()] = r.value;
  } catch (e) {
    totais._erros = { ...(totais._erros || {}), reach_follow_type: e.message };
  }
  try {
    const { data } = await graph(`/${IG}/insights`, { metric: 'follows_and_unfollows', ...base, metric_type: 'total_value', breakdown: 'follow_type' });
    const res = data?.[0]?.total_value?.breakdowns?.[0]?.results || [];
    for (const r of res) totais['segue_' + String(r.dimension_values?.[0]).toLowerCase()] = r.value;
  } catch {}
  return totais;
}

let contaAtual = {}, contaAnterior = {}, seguidoresDia = [];
try {
  contaAtual = await conta(inicio, agora);
  contaAnterior = await conta(inicioAnterior, inicio);
  const fc = await graph(`/${IG}/insights`, { metric: 'follower_count', period: 'day', since: unix(new Date(agora - Math.min(DIAS, 29) * 864e5)), until: unix(agora) });
  seguidoresDia = (fc.data?.[0]?.values || []).map((v) => ({ dia: v.end_time?.slice(0, 10), novos: v.value }));
} catch (e) {
  avisos.push(`Insights da conta: ${e.message}`);
}

// ---------- Stories no ar (a API só mostra os das últimas 24h; votos de enquete/quiz não vêm) ----------
const stories = [];
try {
  const { data } = await graph(`/${IG}/stories`, { fields: 'id,media_type,timestamp,permalink' });
  for (const st of data || []) {
    const ins = await metricas(st.id, ['reach', 'views', 'replies', 'shares', 'total_interactions', 'follows', 'profile_visits']);
    try {
      const { data: nav } = await graph(`/${st.id}/insights`, { metric: 'navigation', breakdown: 'story_navigation_action_type' });
      for (const r of nav?.[0]?.total_value?.breakdowns?.[0]?.results || []) ins['nav_' + String(r.dimension_values?.[0]).toLowerCase()] = r.value;
    } catch (e) {
      ins._erros = { ...(ins._erros || {}), navigation: e.message };
    }
    stories.push({ id: st.id, publicadoEm: st.timestamp, tipo: st.media_type, permalink: st.permalink, ...ins });
  }
} catch (e) {
  avisos.push(`Stories: ${e.message}`);
}
if (SO_STORIES) {
  const pasta = path.join(RAIZ, 'relatorios');
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(pasta, 'stories-ultimo.json'), JSON.stringify({ geradoEm: agora.toISOString(), stories, avisos }, null, 2));
  console.log(JSON.stringify(stories, null, 2));
  process.exit(0);
}

// ---------- Quem segue (dados agregados; a API não dá a lista) ----------
const publico = {};
for (const b of ['city', 'country', 'age', 'gender']) {
  for (const extra of [{}, { timeframe: 'this_month' }]) {
    try {
      const { data } = await graph(`/${IG}/insights`, { metric: 'follower_demographics', period: 'lifetime', metric_type: 'total_value', breakdown: b, ...extra });
      const res = data?.[0]?.total_value?.breakdowns?.[0]?.results || [];
      publico[b] = res.map((r) => ({ valor: r.dimension_values?.join(' / '), contas: r.value })).sort((x, y) => y.contas - x.contas);
      break;
    } catch (e) {
      publico._erros = { ...(publico._erros || {}), [b]: e.message };
    }
  }
}

// ---------- Posts ----------
const publicados = JSON.parse(fs.readFileSync(path.join(RAIZ, 'publicados.json'), 'utf8'));
const pastaPorMedia = Object.fromEntries(Object.entries(publicados).map(([pasta, v]) => [v.mediaId, pasta]));

let midias = [];
try {
  let pagina = await graph(`/${IG}/media`, { fields: 'id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count', limit: 50 });
  while (pagina) {
    midias.push(...(pagina.data || []));
    const ultima = pagina.data?.at(-1);
    if (!pagina.paging?.next || !ultima || new Date(ultima.timestamp) < new Date(agora - 60 * 864e5)) break;
    pagina = await (await fetch(pagina.paging.next)).json();
  }
} catch (e) {
  avisos.push(`Lista de posts: ${e.message}`);
}

const METRICAS_POST = ['reach', 'views', 'saved', 'shares', 'likes', 'comments', 'total_interactions', 'follows', 'profile_visits'];
const METRICAS_REEL = ['reach', 'views', 'saved', 'shares', 'likes', 'comments', 'total_interactions', 'ig_reels_avg_watch_time'];

const posts = [];
for (const m of midias) {
  const ehReel = m.media_product_type === 'REELS';
  const ins = await metricas(m.id, ehReel ? METRICAS_REEL : METRICAS_POST);
  const pasta = pastaPorMedia[m.id] || null;
  const tipo = ehReel ? 'reel' : m.media_type === 'CAROUSEL_ALBUM' ? 'carrossel' : 'estatico';
  const reach = ins.reach || 0;
  const hora = Number(new Date(m.timestamp).toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false }));
  posts.push({
    mediaId: m.id,
    pasta,
    tipo,
    publicadoEm: m.timestamp,
    faixaHorario: hora < 12 ? 'manha' : 'tarde',
    diaSemana: new Date(m.timestamp).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long' }),
    gancho: (m.caption || '').split('\n')[0].slice(0, 120),
    permalink: m.permalink,
    ...ins,
    taxaSalvamento: reach ? (ins.saved || 0) / reach : null,
    taxaCompartilhamento: reach ? (ins.shares || 0) / reach : null,
    // nota simples de "potencial de crescimento": compartilhar e seguir pesam mais que curtir
    nota: reach ? ((ins.shares || 0) * 3 + (ins.saved || 0) * 2 + (ins.follows || 0) * 5 + (ins.comments || 0) * 2 + (ins.likes || 0)) / reach * 100 : 0,
    comentarios: m.comments_count || 0,
  });
}

// ---------- Comentários sem resposta ----------
const semResposta = [];
for (const m of midias.filter((x) => new Date(x.timestamp) > new Date(agora - 30 * 864e5) && x.comments_count > 0)) {
  try {
    const { data } = await graph(`/${m.id}/comments`, { fields: 'id,text,username,timestamp,replies{username}', limit: 50 });
    for (const c of data || []) {
      if (c.username === USERNAME_PROPRIO) continue;
      const respondido = (c.replies?.data || []).some((r) => r.username === USERNAME_PROPRIO);
      if (!respondido) semResposta.push({ post: m.permalink, comentarioId: c.id, de: c.username, texto: c.text, em: c.timestamp });
    }
  } catch (e) {
    avisos.push(`Comentários: ${e.message}`);
    break;
  }
}

// ---------- Análise ----------
const daJanela = posts.filter((p) => new Date(p.publicadoEm) >= inicio);
const media = (lista, campo) => {
  const v = lista.map((p) => p[campo]).filter((x) => typeof x === 'number');
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
function agrupar(lista, chave) {
  const g = {};
  for (const p of lista) (g[p[chave]] ||= []).push(p);
  return Object.fromEntries(
    Object.entries(g).map(([k, l]) => [k, { posts: l.length, alcanceMedio: media(l, 'reach'), notaMedia: media(l, 'nota'), salvamentos: media(l, 'saved'), compartilhamentos: media(l, 'shares') }]),
  );
}
const base30 = posts.filter((p) => new Date(p.publicadoEm) >= new Date(agora - 30 * 864e5));
const porFormato = agrupar(base30, 'tipo');
const porHorario = agrupar(base30, 'faixaHorario');
const ranking = [...daJanela].sort((a, b) => (b.reach || 0) - (a.reach || 0));
const porNota = [...base30].filter((p) => (p.reach || 0) >= 20).sort((a, b) => b.nota - a.nota);

const dados = {
  geradoEm: agora.toISOString(),
  janelaDias: DIAS,
  perfil,
  conta: { atual: contaAtual, anterior: contaAnterior, seguidoresPorDia: seguidoresDia },
  publico,
  stories,
  porFormato30d: porFormato,
  porHorario30d: porHorario,
  posts,
  comentariosSemResposta: semResposta,
  avisos,
};

// ---------- Markdown ----------
const n = (x) => (typeof x === 'number' ? Math.round(x).toLocaleString('pt-BR') : '–');
const pct = (x) => (typeof x === 'number' ? (x * 100).toFixed(1).replace('.', ',') + '%' : '–');
const delta = (a, b) => (typeof a === 'number' && typeof b === 'number' && b ? ` (${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}% vs semana anterior)` : '');
const L = [];
L.push(`# Relatório @${perfil.username || USERNAME_PROPRIO} — ${hojeSP}`, '');
L.push(`Últimos ${DIAS} dias. Seguidores hoje: **${n(perfil.followers_count)}**.`, '');
L.push('## Conta', '');
L.push(`- Alcance: ${n(contaAtual.reach)}${delta(contaAtual.reach, contaAnterior.reach)}`);
if (contaAtual.reach_non_follower != null) L.push(`- Alcance em quem **não** segue: ${n(contaAtual.reach_non_follower)} (${pct(contaAtual.reach_non_follower / (contaAtual.reach || 1))} do total)`);
L.push(`- Contas que interagiram: ${n(contaAtual.accounts_engaged)}${delta(contaAtual.accounts_engaged, contaAnterior.accounts_engaged)}`);
L.push(`- Visitas ao perfil: ${n(contaAtual.profile_views)} · cliques no link: ${n(contaAtual.profile_links_taps ?? contaAtual.website_clicks)}`);
if (contaAtual.segue_follower != null || contaAtual.segue_non_follower != null)
  L.push(`- Novos seguidores: ${n(contaAtual.segue_follower)} · deixaram de seguir: ${n(contaAtual.segue_non_follower)}`);
L.push('');
if (publico.city || publico.age) {
  const top = (l, n = 5) => (l || []).slice(0, n).map((r) => `${r.valor} (${r.contas})`).join(' · ') || '–';
  L.push('## Quem segue', '');
  L.push(`- Cidades: ${top(publico.city)}`);
  L.push(`- Idade: ${top(publico.age, 7)}`);
  L.push(`- Gênero: ${top(publico.gender)}`);
  L.push('');
}
L.push(`## Posts da semana (${daJanela.length})`, '');
L.push('| Post | Formato | Alcance | Salv. | Compart. | Seguiram | Nota |', '|---|---|---|---|---|---|---|');
for (const p of ranking)
  L.push(`| [${fmtData(p.publicadoEm)}](${p.permalink}) ${p.gancho.replace(/\|/g, '/').slice(0, 50)} | ${p.tipo} | ${n(p.reach)} | ${n(p.saved)} | ${n(p.shares)} | ${n(p.follows)} | ${p.nota.toFixed(1)} |`);
L.push('', '_Nota = (compartilhamentos×3 + salvamentos×2 + seguiram×5 + comentários×2 + curtidas) por 100 pessoas alcançadas. É o que mais indica post que faz o perfil crescer._', '');
L.push('## O que está funcionando (últimos 30 dias)', '');
for (const [k, v] of Object.entries(porFormato)) L.push(`- **${k}**: ${v.posts} posts, alcance médio ${n(v.alcanceMedio)}, nota ${v.notaMedia?.toFixed(1)}`);
for (const [k, v] of Object.entries(porHorario)) L.push(`- **${k === 'manha' ? '10h' : '14h'}**: ${v.posts} posts, alcance médio ${n(v.alcanceMedio)}, nota ${v.notaMedia?.toFixed(1)}`);
if (porNota.length) {
  L.push('', 'Melhores (nota):');
  for (const p of porNota.slice(0, 3)) L.push(`- ${p.tipo} · [${p.gancho.slice(0, 70)}](${p.permalink}) · nota ${p.nota.toFixed(1)}`);
}
if (porNota.length >= 6) {
  L.push('', 'Mais fracos (nota):');
  for (const p of porNota.slice(-3).reverse()) L.push(`- ${p.tipo} · [${p.gancho.slice(0, 70)}](${p.permalink}) · nota ${p.nota.toFixed(1)}`);
}
L.push('', `## Comentários sem resposta (${semResposta.length})`, '');
for (const c of semResposta) L.push(`- @${c.de}: "${c.texto.replace(/\n/g, ' ')}" — [ver post](${c.post})`);
if (!semResposta.length) L.push('Nenhum. 👍');
if (avisos.length || posts.some((p) => p._erros)) {
  L.push('', '## Avisos', '');
  for (const a of avisos) L.push(`- ${a}`);
  const errosMetricas = new Set(posts.flatMap((p) => Object.entries(p._erros || {}).map(([k, v]) => `${k}: ${v}`)));
  for (const e of [...errosMetricas].slice(0, 10)) L.push(`- métrica ${e}`);
}
const md = L.join('\n') + '\n';

const pasta = path.join(RAIZ, 'relatorios');
fs.mkdirSync(pasta, { recursive: true });
fs.writeFileSync(path.join(pasta, `${hojeSP}.md`), md);
fs.writeFileSync(path.join(pasta, `${hojeSP}.json`), JSON.stringify(dados, null, 2));
fs.writeFileSync(path.join(pasta, 'ultimo.json'), JSON.stringify(dados, null, 2));

// histórico semanal (uma linha por relatório) pro gráfico do painel
const arqHist = path.join(pasta, 'historico.json');
const hist = fs.existsSync(arqHist) ? JSON.parse(fs.readFileSync(arqHist, 'utf8')) : [];
const linha = {
  data: hojeSP,
  seguidores: perfil.followers_count ?? null,
  alcance: contaAtual.reach ?? null,
  alcanceNaoSeguidores: contaAtual.reach_non_follower ?? null,
  engajadas: contaAtual.accounts_engaged ?? null,
  visitasPerfil: contaAtual.profile_views ?? null,
  novosSeguidores: contaAtual.segue_follower ?? null,
  posts: daJanela.length,
};
const semDia = hist.filter((h) => h.data !== hojeSP);
semDia.push(linha);
fs.writeFileSync(arqHist, JSON.stringify(semDia.sort((a, b) => (a.data < b.data ? -1 : 1)), null, 2));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
console.log(md);
