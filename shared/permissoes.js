// Permissões por empresa cliente. A EC11 (empresa mãe) define, para cada cliente, o que cada perfil pode fazer:
// é a matriz de permissionamento do console. Sem matriz gravada, vale o padrão abaixo (PADRAO).
// Na EC11: o proprietário (perfil 'owner' da EC11, user.isProprietario) pode tudo, inclusive "configurar" e a
// manutenção da plataforma (console, clientes, pessoas, matriz, criar e treinar gestores). Os demais perfis da EC11
// (superior, responsável, colaborador) recebem exatamente o mesmo que o perfil num cliente sem matriz: a coluna
// PADRAO e, para o superior, "configurar" (dashboards da empresa). "configurar" não é manutenção da plataforma: o
// treino dos gestores passa por requireStudio e o console por isPlatformAdmin, os dois só do proprietário. Mesmo
// recorte por área de um cliente (domain/acesso.js). A empresa pode ter vários donos (sócios).

export const CAPACIDADES = [
  { id: 'conversar', label: 'Conversar com os gestores liberados' },
  { id: 'aprovar', label: 'Aprovar pedidos, cargas de dados e pendências' },
  { id: 'tarefas', label: 'Criar, agendar e validar tarefas do plano' },
  { id: 'financeiro', label: 'Ver os números do financeiro' },
  { id: 'dados', label: 'Enviar planilhas e cadastrar fontes de dados' },
  { id: 'conselho', label: 'Conselhos (Fiscal, Consultivo Menor e Maior) e atas' },
  { id: 'planejamento', label: 'Planejamento estratégico e rascunhos da IA (ver; só o dono aprova)' },
  { id: 'diretrizes', label: 'Diretrizes, PENN informal e horário comercial' },
  { id: 'agendadas', label: 'Tarefas agendadas dos gestores' },
  { id: 'integracoes', label: 'Integrações e canais' },
  { id: 'atender', label: 'Assumir conversas de atendimento e operar leads do Comercial IA' },
  { id: 'leads_ver', label: 'Comercial IA: ver leads, conversas e relatórios (leitor)' },
  { id: 'leads_configurar', label: 'Comercial IA: configurar o agente, a base e os canais (administrador)' },
  { id: 'equipe', label: 'Equipe: convidar, mudar perfil e remover pessoas' },
  { id: 'auditoria', label: 'Auditoria, exportação de dados e LGPD' },
];
export const IDS = CAPACIDADES.map((c) => c.id);

// Perfis do cliente por posição na empresa (arquitetura dos três andares, 07/12/2026):
// Dono (owner) vê e decide tudo; Superior age nas áreas abaixo dele; Responsável age na própria área e consulta
// só indicadores das outras; Colaborador age nas próprias tarefas. O Dono segue a coluna Superior na matriz.
export const PERFIS_CLIENTE = [
  { id: 'superior', label: 'Superior' },
  { id: 'responsavel', label: 'Responsável de área' },
  { id: 'colaborador', label: 'Colaborador' },
];
export const PERFIS = ['owner', ...PERFIS_CLIENTE.map((p) => p.id)];

// Nomes antigos (antes de 07/12/2026) continuam aceitos: convites já enviados e matrizes gravadas.
const ANTIGOS = { admin: 'superior', approver: 'responsavel', member: 'colaborador' };
export const normalizarPerfil = (role) => ANTIGOS[role] || role;

export const PADRAO = {
  superior: [...IDS],
  responsavel: ['conversar', 'aprovar', 'tarefas', 'financeiro', 'atender', 'leads_ver'],
  colaborador: ['conversar'],
};

export const colunaDo = (role) => (role === 'owner' ? 'superior' : normalizarPerfil(role));

// Normaliza a matriz recebida: só perfis e capacidades conhecidos.
export function limparMatriz(m) {
  const out = {};
  const velho = Object.fromEntries(Object.entries(ANTIGOS).map(([a, n]) => [n, a]));
  for (const { id } of PERFIS_CLIENTE) {
    const gravada = m?.[id] ?? m?.[velho[id]];
    const lista = Array.isArray(gravada) ? gravada : PADRAO[id];
    out[id] = IDS.filter((c) => lista.includes(c));
  }
  return out;
}

export function matrizEfetiva(gravada) {
  return gravada ? limparMatriz(gravada) : limparMatriz(PADRAO);
}

// Rótulos dos perfis: na EC11 o owner é o Proprietário (dono da plataforma); no cliente, o Dono da empresa.
const ROTULOS = { owner: 'Dono', superior: 'Superior', responsavel: 'Responsável de área', colaborador: 'Colaborador' };
export function rotuloPerfil(role, isStudio) {
  if (isStudio && role === 'owner') return 'Proprietário';
  return ROTULOS[normalizarPerfil(role)];
}
