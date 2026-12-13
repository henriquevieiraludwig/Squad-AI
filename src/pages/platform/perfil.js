// Quem é quem na tela (a regra de verdade fica no servidor; aqui só decide o que aparece).
// - Proprietário: dono da EC11, a empresa proprietária da plataforma (user.isProprietario, vindo do servidor).
//   Só ele mantém a plataforma (clientes, pessoas entre empresas, criar e treinar gestores, processos, contexto).
// - Dono: perfil 'owner' da empresa (proprietário na EC11, dono/sócio no cliente). Só ele tem a Sala do Dono.
// - Visão ampla: dono ou superior. Os demais (responsável, colaborador) veem a tela simplificada da própria área.
// Sem JSX: os testes (test/mvp/menu.test.js) importam este arquivo direto no node.
import { normalizarPerfil } from '../../../shared/permissoes.js';

export const can = (user, perm) => Boolean(user?.permissions?.includes(perm));
export const ehProprietario = (user) => Boolean(user?.isProprietario ?? false);
export const ehDono = (user) => user?.role === 'owner';
export const visaoAmpla = (user) => ehDono(user) || normalizarPerfil(user?.role) === 'superior';

// Visão ampla preferindo a posição calculada pelo servidor (/api/areas → posicao), quando já chegou.
export const amplo = (user, ctx) => (ctx?.posicao ? ['dono', 'superior'].includes(ctx.posicao) : visaoAmpla(user));

// Níveis de acesso que /api/areas devolve por área: 'nada' | 'indicadores' | 'registros' | 'agir'.
export const ATUA = ['agir', 'registros'];
