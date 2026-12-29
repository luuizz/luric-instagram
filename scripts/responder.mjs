// Responde um comentário do Instagram como @luric.web.
// Uso: COMENTARIO_ID=... TEXTO="..." node scripts/responder.mjs
const TOKEN = process.env.IG_ACCESS_TOKEN;
const API = `https://${process.env.GRAPH_HOST || 'graph.facebook.com'}/${process.env.GRAPH_VERSION || 'v21.0'}`;
const { COMENTARIO_ID: id, TEXTO: texto } = process.env;
if (!TOKEN || !id || !texto) {
  console.error('Defina IG_ACCESS_TOKEN, COMENTARIO_ID e TEXTO');
  process.exit(1);
}
const resp = await fetch(`${API}/${id}/replies`, { method: 'POST', body: new URLSearchParams({ message: texto, access_token: TOKEN }) });
const json = await resp.json().catch(() => ({}));
if (!resp.ok || json.error) {
  console.error(`Falhou: ${json.error?.message || resp.status}`);
  process.exit(1);
}
console.log(`Resposta publicada (id ${json.id}).`);
