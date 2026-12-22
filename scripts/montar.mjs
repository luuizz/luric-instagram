// Monta o painel em _site/: cada arquivo de site/paginas/ entra no site/layout.html,
// que tem o menu. É a mesma ideia do layout do Blade, só que resolvida na publicação.
// Rode "node scripts/fila.mjs && node scripts/montar.mjs".
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RAIZ } from './posts.mjs';

// Página nova = um arquivo em site/paginas/ + um item aqui.
const PAGINAS = [
  { arquivo: 'index.html', href: './', nome: 'Fila de posts', curto: 'Fila', icone: '<rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 2v5M16 2v5"/>' },
  { arquivo: 'stories.html', href: 'stories.html', nome: 'Stories do dia', curto: 'Stories', icone: '<rect x="6" y="2" width="12" height="20"/><path d="M12 9v6M9 12h6"/>' },
  { arquivo: 'relatorio.html', href: 'relatorio.html', nome: 'Relatório', curto: 'Relatório', icone: '<path d="M3 21h18M6 21v-7M12 21V4M18 21V10"/>' },
];
const ATALHOS = [
  { href: 'https://www.instagram.com/luric.web/', nome: 'Abrir Instagram', icone: '<rect x="3" y="3" width="18" height="18"/><circle cx="12" cy="12" r="4"/><path d="M17 7h.01"/>' },
  { href: 'https://github.com/luuizz/luric-instagram/actions', nome: 'Execuções do robô', icone: '<path d="M3 12h4l3-8 4 16 3-8h4"/>' },
];

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${d}</svg>`;
const menu = (atual) => `<aside class="menu">
  <a class="logo" href="./" aria-label="Luric.web, início"><img src="icones/logo-branco.svg" alt="Luric.web" width="150" height="29"></a>
  <nav class="paginas" aria-label="Páginas">
${PAGINAS.map((p) => `    <a href="${p.href}" title="${p.nome}"${p.arquivo === atual ? ' aria-current="page"' : ''}>${svg(p.icone)}<span class="longo">${p.nome}</span><span class="curto">${p.curto}</span></a>`).join('\n')}
  </nav>
  <nav class="atalhos" aria-label="Atalhos">
${ATALHOS.map((l) => `    <a href="${l.href}" title="${l.nome}" target="_blank" rel="noopener">${svg(l.icone)}<span>${l.nome}</span></a>`).join('\n')}
  </nav>
</aside>`;

const SITE = path.join(RAIZ, 'site');
const DESTINO = path.join(RAIZ, '_site');
const ler = (...p) => fs.readFileSync(path.join(SITE, ...p), 'utf8');
const layout = ler('layout.html');
const paginas = PAGINAS.map((p) => ({ ...p, fonte: ler('paginas', p.arquivo) }));

// Muda quando muda o visual; as páginas usam pra perceber que estão desatualizadas.
const versao = crypto.createHash('sha1')
  .update([layout, ler('painel.css'), menu(''), ...paginas.map((p) => p.fonte)].join('\0'))
  .digest('hex').slice(0, 8);

fs.rmSync(DESTINO, { recursive: true, force: true });
fs.cpSync(SITE, DESTINO, { recursive: true, filter: (f) => !['layout.html', 'paginas'].includes(path.relative(SITE, f)) });

for (const p of paginas) {
  const m = p.fonte.match(/^<!-- titulo: (.+?) -->\n(<style>[\s\S]*?<\/style>)\n([\s\S]*)$/);
  if (!m) throw new Error(`site/paginas/${p.arquivo}: precisa começar com <!-- titulo: ... --> e um <style>`);
  const partes = { titulo: m[1], estilos: m[2], conteudo: m[3].trim(), menu: menu(p.arquivo), versao };
  fs.writeFileSync(path.join(DESTINO, p.arquivo), layout.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in partes)) throw new Error(`layout.html: {{${k}}} não existe`);
    return partes[k];
  }));
}
fs.writeFileSync(path.join(DESTINO, 'versao.json'), JSON.stringify({ versao }));
console.log(`_site: ${paginas.length} páginas, versão ${versao}`);
