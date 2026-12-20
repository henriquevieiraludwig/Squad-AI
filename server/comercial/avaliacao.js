// Avaliação da busca da base de conhecimento: roda os casos da empresa (pergunta e resposta esperada, ou "sem
// resposta"), mede acerto no 1º e nos 3 primeiros, MRR e se a busca reconheceu quando não há evidência, e grava a
// rodada. A rodada não cria lacunas. Cálculo das métricas em domain/conhecimento.js.
import { comOrg } from './banco.js';
import { buscarConhecimento } from './busca.js';
import { metricasAvaliacao, posicaoEsperada } from '../../domain/conhecimento.js';

export const MAX_CASOS = 100;

export async function executarAvaliacao(orgId, userId) {
  const casos = await comOrg(orgId, (t) => t.all('SELECT id, pergunta, documento_id, trecho_esperado, sem_resposta FROM com_kb_avaliacao_casos WHERE org_id = $1 ORDER BY id LIMIT $2', [orgId, MAX_CASOS]));
  if (!casos.length) return null;
  const linhas = [];
  const modos = new Set();
  for (const c of casos) {
    const r = await buscarConhecimento(orgId, c.pergunta, { limite: 5 });
    modos.add(r.modo);
    const caso = { documentoId: c.documento_id, trechoEsperado: c.trecho_esperado };
    linhas.push({
      casoId: c.id,
      pergunta: c.pergunta,
      semResposta: c.sem_resposta,
      posicao: c.sem_resposta ? null : posicaoEsperada(caso, r.resultados),
      evidencia: r.evidencia,
      encontrados: r.resultados.slice(0, 3).map((x) => ({ documentoId: x.documentoId, titulo: x.titulo, trechoId: x.trechoId })),
    });
  }
  const m = metricasAvaliacao(linhas);
  // "hibrida" só se todas as perguntas usaram significado; se alguma caiu para palavras, a rodada é "mista".
  const modo = modos.size === 1 ? [...modos][0] : 'mista';
  const id = await comOrg(orgId, async (t) =>
    (
      await t.get(
        `INSERT INTO com_kb_avaliacoes (org_id, modo, total, acertos_top1, acertos_top3, mrr, evidencia_certa, com_resposta, sem_resposta, detalhes, executada_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [orgId, modo, m.total, m.acertosTop1, m.acertosTop3, m.mrr, m.evidenciaCerta, m.comResposta, m.semResposta, JSON.stringify(linhas), userId],
      )
    ).id,
  );
  return { id, modo, ...m, detalhes: linhas };
}
