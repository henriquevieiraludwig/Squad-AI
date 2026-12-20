// Base de conhecimento do Comercial IA: grava documentos e trechos (sempre dentro de comOrg) e busca links com
// proteção contra endereço interno (SSRF). O texto vindo de arquivo, página ou digitação é dado não confiável:
// é limpo, dividido e sinalizado, nunca executado.
import { createHash } from 'node:crypto';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { extractText, ExtractError } from '../knowledge.js';
import { htmlParaTexto, limparTextoEntrada } from '../../domain/comercial.js';
import {
  conferirUrl,
  dividirEmTrechos,
  ehIp,
  ipPrivado,
  normalizarBusca,
  sinaisDeInstrucao,
  textoDaFaq,
  MAX_TEXTO_DOCUMENTO,
  MAX_TEXTO_EMPRESA,
} from '../../domain/conhecimento.js';

export class ConhecimentoError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

export const hashDe = (tipo, titulo, texto) => createHash('sha256').update(`${tipo}\n${normalizarBusca(titulo).trim()}\n${texto}`).digest('hex');

// Conteúdo de um documento a partir da entrada da tela. Não toca no banco.
export async function prepararConteudo(b) {
  const tipo = String(b.tipo || '');
  if (tipo === 'faq') {
    const pergunta = limparTextoEntrada(b.pergunta, 500);
    const resposta = limparTextoEntrada(b.resposta, 8000);
    if (!pergunta || !resposta) throw new ConhecimentoError('Escreva a pergunta e a resposta.');
    return { tipo, titulo: pergunta, origem: null, texto: resposta, alertas: [] };
  }
  if (tipo === 'texto') {
    const titulo = limparTextoEntrada(b.titulo, 160);
    const texto = limparTextoEntrada(b.texto, MAX_TEXTO_DOCUMENTO + 1);
    if (!titulo) throw new ConhecimentoError('Dê um título ao texto.');
    if (!texto) throw new ConhecimentoError('O texto está vazio.');
    if (texto.length > MAX_TEXTO_DOCUMENTO) throw new ConhecimentoError(`O texto passa de ${MAX_TEXTO_DOCUMENTO.toLocaleString('pt-BR')} caracteres.`);
    return { tipo, titulo, origem: null, texto, alertas: [] };
  }
  if (tipo === 'arquivo') {
    const nome = limparTextoEntrada(b.fileName, 200).replace(/[\\/]/g, '_');
    if (!nome || !b.data) throw new ConhecimentoError('Envie um arquivo.');
    let texto;
    try {
      texto = await extractText(nome, Buffer.from(String(b.data), 'base64'));
    } catch (e) {
      if (e instanceof ExtractError) throw new ConhecimentoError(e.message);
      throw new ConhecimentoError('Não foi possível ler este arquivo. Confira se ele não está corrompido ou protegido por senha.');
    }
    const titulo = limparTextoEntrada(b.titulo, 160) || nome.replace(/\.[^.]+$/, '');
    return { tipo, titulo, origem: nome, texto: limparTextoEntrada(texto, MAX_TEXTO_DOCUMENTO), alertas: [] };
  }
  if (tipo === 'link') {
    const pagina = await buscarLink(b.url);
    const titulo = limparTextoEntrada(b.titulo, 160) || pagina.titulo || pagina.url;
    return { tipo, titulo, origem: pagina.url, texto: pagina.texto, alertas: pagina.oculto ? ['conteudo_oculto'] : [] };
  }
  throw new ConhecimentoError('Tipo de conteúdo desconhecido.');
}

// Grava (ou regrava) os trechos de um documento e devolve os alertas do conjunto.
export async function recortar(t, orgId, doc) {
  const base = doc.tipo === 'faq' ? [{ ordem: 1, secao: null, texto: textoDaFaq(doc.titulo, doc.texto) }] : dividirEmTrechos(doc.texto);
  if (!base.length) throw new ConhecimentoError('Não há texto aproveitável neste conteúdo.');
  await t.run('DELETE FROM com_kb_trechos WHERE documento_id = $1', [doc.id]);
  const alertas = new Set(doc.alertasBase || []);
  for (const tr of base) {
    const sinais = sinaisDeInstrucao(tr.texto);
    sinais.forEach((s) => alertas.add(s));
    const contexto = doc.tipo === 'faq' ? '' : `${doc.titulo}${tr.secao ? ` > ${tr.secao}` : ''}\n`;
    await t.run(
      'INSERT INTO com_kb_trechos (org_id, documento_id, ordem, secao, texto, texto_busca, alertas) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [orgId, doc.id, tr.ordem, tr.secao, tr.texto, normalizarBusca(contexto + tr.texto), JSON.stringify(sinais)],
    );
  }
  sinaisDeInstrucao(doc.titulo).forEach((s) => alertas.add(s));
  return { trechos: base.length, alertas: [...alertas] };
}

// Cria um documento em rascunho com os trechos. Duplicado (mesmo tipo, título e texto) responde 409.
export async function criarDocumento(t, orgId, userId, c) {
  const usado = await t.get('SELECT COALESCE(SUM(chars), 0)::int AS n FROM com_kb_documentos WHERE org_id = $1', [orgId]);
  if (usado.n + c.texto.length > MAX_TEXTO_EMPRESA) throw new ConhecimentoError('A base de conhecimento da empresa chegou ao limite de tamanho. Remova conteúdos que não são mais usados.', 413);
  const hash = hashDe(c.tipo, c.titulo, c.texto);
  const doc = await t.get(
    `INSERT INTO com_kb_documentos (org_id, tipo, titulo, origem, texto, hash, chars, criado_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (org_id, hash) DO NOTHING RETURNING id, tipo, titulo, texto`,
    [orgId, c.tipo, c.titulo, c.origem, c.texto, hash, c.texto.length, userId],
  );
  if (!doc) {
    const existente = await t.get('SELECT id FROM com_kb_documentos WHERE org_id = $1 AND hash = $2', [orgId, hash]);
    throw new ConhecimentoError('Este conteúdo já está na base.', 409, { existenteId: existente?.id });
  }
  const r = await recortar(t, orgId, { ...doc, alertasBase: c.alertas });
  await t.run('UPDATE com_kb_documentos SET alertas = $2 WHERE id = $1', [doc.id, JSON.stringify(r.alertas)]);
  return { id: doc.id, trechos: r.trechos, alertas: r.alertas };
}

// ---------- Links ----------

const LINK_TIMEOUT_MS = 10_000;
const LINK_MAX_BYTES = 3 * 1024 * 1024;
const LINK_REDIRECTS = 3;

// Só para testes: resolver nomes e permitir a rede local do servidor falso. Fora de NODE_ENV=test, recusa.
let rede = null;
export function _redeParaTestes(cfg) {
  if (process.env.NODE_ENV !== 'test') throw new Error('Somente em teste.');
  rede = cfg;
}

const recusado = () => new ConhecimentoError('Este endereço aponta para uma rede interna e não pode ser lido.');

// Resolve o nome e recusa se qualquer endereço for interno. Usado na hora de conectar (sem janela para troca de DNS).
function lookupSeguro(host, opts, cb) {
  const fim = (err, lista) => {
    if (err) return cb(err);
    if (!lista.length) return cb(new ConhecimentoError('Não encontramos este endereço.'));
    if (!rede?.permitirPrivado && lista.some((a) => ipPrivado(a.address))) return cb(recusado());
    if (opts.all) return cb(null, lista);
    return cb(null, lista[0].address, lista[0].family);
  };
  if (rede?.resolver) {
    try {
      return fim(null, rede.resolver(host));
    } catch (e) {
      return fim(e);
    }
  }
  return dns.lookup(host, { all: true }, fim);
}

function pedir(url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      u,
      { method: 'GET', lookup: lookupSeguro, timeout: LINK_TIMEOUT_MS, headers: { 'User-Agent': 'PENN-App-Conhecimento/1.0', Accept: 'text/html,text/plain,application/pdf;q=0.9,*/*;q=0.1' } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return resolve({ redirect: new URL(res.headers.location, u).toString() });
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new ConhecimentoError(`A página respondeu com erro (${res.statusCode}).`));
        }
        const partes = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total > LINK_MAX_BYTES) {
            req.destroy();
            reject(new ConhecimentoError('A página é grande demais (mais de 3 MB).'));
          } else partes.push(c);
        });
        res.on('end', () => resolve({ tipo: String(res.headers['content-type'] || ''), corpo: Buffer.concat(partes) }));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new ConhecimentoError('A página demorou demais para responder.')));
    req.on('error', (e) => reject(e instanceof ConhecimentoError ? e : new ConhecimentoError('Não foi possível abrir esta página.')));
    req.end();
  });
}

export async function buscarLink(entrada) {
  let alvo = entrada;
  for (let i = 0; i <= LINK_REDIRECTS; i++) {
    const c = conferirUrl(alvo, { qualquerPorta: Boolean(rede?.permitirPrivado) });
    if (c.erro) throw new ConhecimentoError(c.erro);
    if (ehIp(c.host) && !rede?.permitirPrivado && ipPrivado(c.host)) throw recusado();
    const r = await pedir(c.url);
    if (r.redirect) {
      alvo = r.redirect;
      continue;
    }
    if (/application\/pdf/i.test(r.tipo)) {
      const texto = await extractText('pagina.pdf', r.corpo).catch((e) => {
        throw new ConhecimentoError(e.message || 'Não foi possível ler o PDF.');
      });
      return { url: c.url, titulo: '', texto: limparTextoEntrada(texto, MAX_TEXTO_DOCUMENTO), oculto: false };
    }
    if (!/text\/(html|plain)|application\/xhtml/i.test(r.tipo)) throw new ConhecimentoError('Este endereço não é uma página de texto nem um PDF.');
    const bruto = r.corpo.toString('utf8');
    if (/text\/plain/i.test(r.tipo)) return { url: c.url, titulo: '', texto: limparTextoEntrada(bruto, MAX_TEXTO_DOCUMENTO), oculto: false };
    const titulo = limparTextoEntrada((bruto.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '', 160).replace(/\s+/g, ' ');
    const { texto, oculto } = htmlParaTexto(bruto, MAX_TEXTO_DOCUMENTO);
    if (!texto) throw new ConhecimentoError('Não encontramos texto nesta página.');
    return { url: c.url, titulo, texto, oculto };
  }
  throw new ConhecimentoError('A página redireciona vezes demais.');
}
