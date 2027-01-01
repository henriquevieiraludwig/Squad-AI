// Instagram da empresa pela Zernio. Não há token por empresa: a plataforma usa ZERNIO_API_KEY (só no servidor) e o
// vínculo empresa -> profile -> conta fica no banco (server/zernio/contas.js). As ações recebem no máximo o @usuário;
// o accountId da Zernio nunca vem do gestor de IA.
import { publicar, conferirPostDaEmpresa, contasDaEmpresa, contaView } from '../zernio/contas.js';

// Pronta para conectar quando a chave da Zernio está no ambiente do servidor.
export const plataforma = { env: ['ZERNIO_API_KEY'] };

export const actions = {
  instagram_listar_contas: async ({ orgId }) => ({ contas: (await contasDaEmpresa(orgId)).map(contaView) }),
  instagram_publicar: ({ orgId }, input) =>
    publicar(orgId, { conta: input.conta, legenda: input.legenda, midias: input.midias, agendarPara: input.agendarPara || null }),
  instagram_conferir_post: ({ orgId }, input) => conferirPostDaEmpresa(orgId, Number(String(input.postId).replace(/\D/g, ''))),
};
