// Menu do painel, igual em todas as páginas. É carregado logo no começo do <body>.
// Página nova = mais um item em PAGINAS.
(() => {
  const PAGINAS = [
    { href: './', arquivo: 'index.html', nome: 'Fila de posts', curto: 'Fila', icone: '<rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 2v5M16 2v5"/>' },
    { href: 'stories.html', arquivo: 'stories.html', nome: 'Stories do dia', curto: 'Stories', icone: '<rect x="6" y="2" width="12" height="20"/><path d="M12 9v6M9 12h6"/>' },
    { href: 'relatorio.html', arquivo: 'relatorio.html', nome: 'Relatório', curto: 'Relatório', icone: '<path d="M3 21h18M6 21v-7M12 21V4M18 21V10"/>' },
  ];
  const LINKS = [
    { href: 'https://www.instagram.com/luric.web/', nome: 'Abrir Instagram', icone: '<rect x="3" y="3" width="18" height="18"/><circle cx="12" cy="12" r="4"/><path d="M17 7h.01"/>' },
    { href: 'https://github.com/luuizz/luric-instagram/actions', nome: 'Execuções do robô', icone: '<path d="M3 12h4l3-8 4 16 3-8h4"/>' },
  ];
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${d}</svg>`;
  const atual = location.pathname.split('/').pop().replace(/^$/, 'index.html').replace(/^([^.]+)$/, '$1.html');

  document.body.insertAdjacentHTML('afterbegin', `
    <aside class="menu">
      <a class="logo" href="./" aria-label="Luric.web, início"><img src="icones/logo-branco.svg" alt="Luric.web" width="150" height="29"></a>
      <nav class="paginas" aria-label="Páginas">
        ${PAGINAS.map((p) => `<a href="${p.href}" title="${p.nome}"${p.arquivo === atual ? ' aria-current="page"' : ''}>${svg(p.icone)}<span class="longo">${p.nome}</span><span class="curto">${p.curto}</span></a>`).join('')}
      </nav>
      <nav class="atalhos" aria-label="Atalhos">
        ${LINKS.map((l) => `<a href="${l.href}" title="${l.nome}" target="_blank" rel="noopener">${svg(l.icone)}<span>${l.nome}</span></a>`).join('')}
      </nav>
    </aside>`);
})();
