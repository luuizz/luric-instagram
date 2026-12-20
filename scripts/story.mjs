// Gera a imagem do Story (1080×1920) que divulga um post: capa do post em destaque
// sobre um fundo desfocado da própria capa, com a etiqueta "post novo".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const W = 1080, H = 1920, CW = 860, CH = Math.round((CW * 1350) / 1080), R = 32;
const AMARELO = '#FFD300';

/** Caminho de uma imagem que represente a capa do post (extrai frame se for vídeo). */
export function capaDoPost(post) {
  const primeira = post.tipo === 'reel' ? post.capa || post.midias[0] : post.midias[0];
  const arq = path.join(post.pasta, primeira);
  if (!/\.mp4$/i.test(arq)) return arq;
  const saida = path.join(os.tmpdir(), `capa-${post.id}.jpg`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1', '-i', arq, '-frames:v', '1', saida]);
  return saida;
}

export async function gerarStory(post) {
  const capa = capaDoPost(post);
  const fundo = await sharp(capa).resize(W, H, { fit: 'cover' }).blur(60).modulate({ brightness: 0.45 }).toBuffer();
  const card = await sharp(capa).resize(CW, CH, { fit: 'cover' })
    .composite([{ input: Buffer.from(`<svg width="${CW}" height="${CH}"><rect width="${CW}" height="${CH}" rx="${R}" fill="#fff"/></svg>`), blend: 'dest-in' }])
    .png().toBuffer();
  const x = (W - CW) / 2, y = 400;
  const sombra = Buffer.from(`<svg width="${W}" height="${H}"><defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="30"/></filter></defs>
    <rect x="${x}" y="${y + 24}" width="${CW}" height="${CH}" rx="${R}" fill="#000" opacity=".55" filter="url(#s)"/></svg>`);
  const textos = Buffer.from(`<svg width="${W}" height="${H}">
    <rect x="${x}" y="230" width="300" height="84" rx="42" fill="${AMARELO}"/>
    <text x="${x + 150}" y="286" text-anchor="middle" font-family="Inter" font-weight="700" font-size="40" fill="#0A0A0A">post novo</text>
    <text x="${x}" y="${y + CH + 140}" font-family="Inter" font-weight="700" font-size="64" fill="#fff" letter-spacing="-1.5">acabou de sair no perfil.</text>
    <text x="${x}" y="${y + CH + 210}" font-family="Inter" font-weight="400" font-size="40" fill="#fff" opacity=".7">@luric.web</text>
  </svg>`);
  return sharp(fundo)
    .composite([{ input: sombra }, { input: card, left: x, top: y }, { input: textos }])
    .jpeg({ quality: 88 }).toBuffer();
}
