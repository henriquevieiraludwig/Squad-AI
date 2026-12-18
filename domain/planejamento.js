// Planejamento Estratégico proposto pela IA: missão, visão, valores, objetivos da empresa e metas.
// Cada objetivo e meta passa pelas mesmas regras do cadastro manual (domain/estrategia.js). Sem dependência de server/.
import { novoObjetivo, novaMeta, EstrategiaError } from './estrategia.js';
import { RascunhoError } from './rascunhos.js';
import { valoresDasFontes } from './numeros.js';

const t = (v, max) => String(v ?? '').trim().slice(0, max);
const MAX_OBJETIVOS = 6;
const MAX_METAS = 4;

// obj: JSON da IA (ou conteúdo de um rascunho). indicadorExiste(area, id): o indicador está no catálogo das áreas.
export function lerPlanejamento(obj, { indicadorExiste = () => true } = {}) {
  const missao = t(obj?.missao, 600);
  const visao = t(obj?.visao, 600);
  const valores = (Array.isArray(obj?.valores) ? obj.valores : []).map((v) => t(v, 200)).filter(Boolean).slice(0, 8);
  const brutos = Array.isArray(obj?.objetivos) ? obj.objetivos.slice(0, MAX_OBJETIVOS) : [];
  if (!missao || !visao) throw new RascunhoError('O planejamento precisa de missão e visão.', 422);
  if (!brutos.length) throw new RascunhoError('O planejamento precisa de ao menos um objetivo da empresa.', 422);
  const objetivos = brutos.map((b, i) => {
    try {
      const o = novoObjetivo({ title: b?.title ?? b?.titulo, why: b?.why ?? b?.porque, start: b?.start ?? b?.inicio, end: b?.end ?? b?.fim });
      const metas = (Array.isArray(b?.metas) ? b.metas : []).slice(0, MAX_METAS).map((m, j) => {
        try {
          // Ponto de partida nunca vem da IA: é dado medido, não proposta (o dono acrescenta na meta, se quiser).
          const meta = novaMeta({ ...m, title: m?.title ?? m?.titulo, baseline: null });
          if (meta.kind === 'indicador' && !indicadorExiste(meta.kpiArea, meta.kpiId)) throw new EstrategiaError('indicador fora do catálogo das áreas.');
          return meta;
        } catch (e) {
          if (e instanceof EstrategiaError) throw new EstrategiaError(`meta ${j + 1}: ${e.message}`);
          throw e;
        }
      });
      return { title: o.title, why: o.why, start: o.start, end: o.end, metas };
    } catch (e) {
      if (e instanceof EstrategiaError) throw new RascunhoError(`Objetivo ${i + 1}: ${e.message}`, 422);
      throw e;
    }
  });
  return { missao, visao, valores, objetivos };
}

// RN-01 nas metas: todo alvo de indicador, de qualquer tamanho (a barreira geral só pega reais, percentuais e valores
// a partir de 1.000), precisa aparecer nas fontes: respostas do dono, pedidos de ajuste ou dados do sistema.
// Devolve os alvos sem origem ([{ objetivo, meta, alvo }]).
export function alvosSemOrigem(plano, fontes = []) {
  const conhecidos = valoresDasFontes(fontes);
  const round2 = (n) => Math.round(n * 100) / 100;
  const out = [];
  for (const o of plano?.objetivos || []) {
    for (const m of o.metas || []) {
      if (m.kind !== 'indicador' || m.target === null || m.target === undefined) continue;
      const v = round2(Number(m.target));
      if (!conhecidos.has(v) && !conhecidos.has(-v)) out.push({ objetivo: o.title, meta: m.title, alvo: Number(m.target) });
    }
  }
  return out;
}
