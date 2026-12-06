// Permissões por empresa cliente. A EC11 (empresa mãe) define, para cada cliente, o que cada perfil pode fazer:
// é a matriz de permissionamento do console. Na EC11 todos são proprietários e podem tudo.
// Sem matriz gravada, vale o padrão abaixo (o mesmo comportamento que os perfis sempre tiveram).

export const CAPACIDADES = [
  { id: 'conversar', label: 'Conversar com os gestores liberados' },
  { id: 'aprovar', label: 'Aprovar pedidos, cargas de dados e pendências' },
  { id: 'tarefas', label: 'Criar, agendar e validar tarefas do plano' },
  { id: 'financeiro', label: 'Ver os números do financeiro' },
  { id: 'dados', label: 'Enviar planilhas e cadastrar fontes de dados' },
  { id: 'conselho', label: 'Conselho Fiscal e atas' },
  { id: 'diretrizes', label: 'Diretrizes, PENN informal e horário comercial' },
  { id: 'agendadas', label: 'Tarefas agendadas dos gestores' },
  { id: 'integracoes', label: 'Integrações e canais' },
  { id: 'atender', label: 'Assumir conversas de atendimento' },
  { id: 'equipe', label: 'Equipe: convidar, mudar perfil e remover pessoas' },
  { id: 'auditoria', label: 'Auditoria, exportação de dados e LGPD' },
];
export const IDS = CAPACIDADES.map((c) => c.id);

// Colunas da matriz: os perfis do cliente. O administrador principal (owner) segue a coluna Administrador.
export const PERFIS_CLIENTE = [
  { id: 'admin', label: 'Administrador' },
  { id: 'approver', label: 'Aprovador' },
  { id: 'member', label: 'Membro' },
];

export const PADRAO = {
  admin: [...IDS],
  approver: ['conversar', 'aprovar', 'tarefas', 'financeiro', 'atender'],
  member: ['conversar'],
};

export const colunaDo = (role) => (role === 'owner' ? 'admin' : role);

// Normaliza a matriz recebida: só perfis e capacidades conhecidos.
export function limparMatriz(m) {
  const out = {};
  for (const { id } of PERFIS_CLIENTE) {
    const lista = Array.isArray(m?.[id]) ? m[id] : PADRAO[id];
    out[id] = IDS.filter((c) => lista.includes(c));
  }
  return out;
}

export function matrizEfetiva(gravada) {
  return gravada ? limparMatriz(gravada) : limparMatriz(PADRAO);
}

// Rótulos dos perfis: na EC11 só há proprietários; no cliente, o dono aparece como administrador principal.
export function rotuloPerfil(role, isStudio) {
  if (isStudio) return { owner: 'Proprietário', admin: 'Administrador', approver: 'Aprovador', member: 'Membro' }[role];
  return { owner: 'Administrador principal', admin: 'Administrador', approver: 'Aprovador', member: 'Membro' }[role];
}
