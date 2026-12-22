// Carregado antes do publicar.mjs nos testes: manda tudo pro servidor falso, nada sai pra internet.
const real = globalThis.fetch;
globalThis.fetch = (url, opcoes) => {
  const u = new URL(url);
  return real(`${process.env.SERVIDOR_FALSO}/${u.host}${u.pathname}${u.search}`, opcoes);
};
