// Quem é quem na tela (a regra de verdade fica no servidor; aqui só decide o que aparece).
// - Proprietário: dono da EC11, a empresa proprietária da plataforma. Só ele mantém a plataforma
//   (clientes, pessoas entre empresas, criar e treinar gestores, processos, contexto de treino).
// - Dono: perfil 'owner' da empresa (proprietário na EC11, dono/sócio no cliente). Só ele tem a Sala do Dono.
// - Visão ampla: dono ou superior. Os demais (responsável, colaborador) veem a tela simplificada da própria área.
import { normalizarPerfil } from '../../../shared/permissoes.js';

export const ehProprietario = (user) => Boolean(user?.isProprietario ?? (user?.isStudio && user?.role === 'owner'));
export const ehDono = (user) => user?.role === 'owner';
export const visaoAmpla = (user) => ehDono(user) || normalizarPerfil(user?.role) === 'superior';

// Níveis de acesso que /api/areas devolve por área: 'nada' | 'indicadores' | 'registros' | 'agir'.
export const ATUA = ['agir', 'registros'];
