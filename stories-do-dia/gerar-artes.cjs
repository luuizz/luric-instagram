const { chromium } = require('playwright');
const fs = require('fs');
const [,, jsonPath, outDir] = process.argv;
const itens = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const CORES = { amarelo: ['#FFD300', '#000', 'rgba(0,0,0,.42)', '#000', '#FFD300'], offwhite: ['#F2F2F2', '#000', '#A3A3A3', '#000', '#FFD300'], branco: ['#FFFFFF', '#000', '#A3A3A3', '#000', '#FFD300'], preto: ['#000', '#fff', 'rgba(255,255,255,.42)', '#FFD300', '#000'] };
const ROT = { enquete: 'enquete', quiz: 'quiz', caixinha: 'pergunta pra você', slider: 'vota aí' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function figura(it, c) {
  const f = it.figurinha;
  const card = (inner) => `<div style="position:absolute;left:140px;right:140px;top:1120px;background:#fff;border-radius:28px;padding:34px;box-shadow:0 10px 40px rgba(0,0,0,.18);font-family:Inter;color:#000">${inner}</div>`;
  if (f.opcoes) return card(f.opcoes.map((o, i) => `<div style="border:2px solid #E5E5E5;border-radius:18px;padding:22px 26px;margin:${i ? 16 : 0}px 0 0;font-size:34px;font-weight:600;${f.correta === i ? 'border-color:#1F7A3A' : ''}">${esc(o)}</div>`).join(''));
  if (f.emoji) return card(`<div style="height:16px;background:linear-gradient(90deg,#ddd,#bbb);border-radius:8px;margin:40px 0;position:relative"><span style="position:absolute;left:40%;top:-36px;font-size:72px">${f.emoji}</span></div>`);
  return card(`<div style="font-size:30px;color:#666;text-align:center">${esc(f.pergunta)}</div><div style="margin-top:20px;background:#F2F2F2;border-radius:16px;padding:22px;font-size:28px;color:#999;text-align:center">toque pra responder</div>`);
}
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  for (const it of itens) {
    const [bg, tx, fade, pillBg, pillTx] = CORES[it.fundo];
    const html = (comFig) => `<html><body style="margin:0;width:1080px;height:1920px;background:${bg};font-family:Inter;position:relative;overflow:hidden">
      <div style="position:absolute;left:96px;top:250px;background:${pillBg};color:${pillTx};font-weight:700;font-size:34px;padding:14px 30px;border-radius:40px">${ROT[it.tipo]}</div>
      <div style="position:absolute;left:96px;right:96px;top:370px;font-weight:700;font-size:${(it.titulo + it.fade).length > 52 ? 92 : 108}px;line-height:.98;letter-spacing:-.045em;color:${tx};text-transform:lowercase">${esc(it.titulo)} <span style="color:${fade}">${esc(it.fade)}</span></div>
      <div style="position:absolute;left:96px;top:1010px;font-size:32px;color:${fade};font-weight:500">responde aqui ↓</div>
      <div style="position:absolute;left:96px;bottom:250px;font-size:34px;font-weight:700;color:${tx};letter-spacing:-.02em">luric.web</div>
      ${comFig ? figura(it, CORES[it.fundo]) : ''}</body></html>`;
    await p.setContent(html(false)); await p.waitForTimeout(150);
    await p.screenshot({ path: `${outDir}/${it.data}.jpg`, type: 'jpeg', quality: 90 });
    await p.setContent(html(true)); await p.waitForTimeout(150);
    await p.screenshot({ path: `${outDir}/${it.data}-previa.jpg`, type: 'jpeg', quality: 80 });
  }
  await b.close();
})();
