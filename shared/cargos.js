// Cargos e áreas predefinidos do mapa de responsáveis (Equipe). A lista cobre PMEs de comércio, serviço e
// indústria; quem tiver um cargo fora dela digita e usa o texto (a lista suspensa aceita valor próprio).
// A área gravada é o rótulo; o acesso por área usa areaIdDe (shared/catalogoAreas.js), que entende os
// rótulos abaixo (ex.: "Recursos Humanos" vale Pessoas, "Logística" vale Operações).

// Áreas: as oito do PENN primeiro, depois as que existem em muitas empresas e caem numa delas.
export const AREAS_EQUIPE = [
  { label: 'Diretoria', grupo: 'Direção' },
  { label: 'Sócios', grupo: 'Direção' },
  { label: 'Financeiro', grupo: 'Áreas do PENN' },
  { label: 'Comercial', grupo: 'Áreas do PENN' },
  { label: 'Marketing', grupo: 'Áreas do PENN' },
  { label: 'Operações', grupo: 'Áreas do PENN' },
  { label: 'Pessoas', grupo: 'Áreas do PENN' },
  { label: 'Estoque', grupo: 'Áreas do PENN' },
  { label: 'Fiscal', grupo: 'Áreas do PENN' },
  { label: 'Jurídico', grupo: 'Áreas do PENN' },
  { label: 'Administrativo', grupo: 'Outras áreas' },
  { label: 'Atendimento', grupo: 'Outras áreas' },
  { label: 'Compras', grupo: 'Outras áreas' },
  { label: 'Contabilidade', grupo: 'Outras áreas' },
  { label: 'Controladoria', grupo: 'Outras áreas' },
  { label: 'Engenharia', grupo: 'Outras áreas' },
  { label: 'Expedição', grupo: 'Outras áreas' },
  { label: 'Facilities', grupo: 'Outras áreas' },
  { label: 'Logística', grupo: 'Outras áreas' },
  { label: 'Manutenção', grupo: 'Outras áreas' },
  { label: 'Pesquisa e Desenvolvimento', grupo: 'Outras áreas' },
  { label: 'Pós-venda', grupo: 'Outras áreas' },
  { label: 'Produção', grupo: 'Outras áreas' },
  { label: 'Projetos', grupo: 'Outras áreas' },
  { label: 'Qualidade', grupo: 'Outras áreas' },
  { label: 'Recursos Humanos', grupo: 'Outras áreas' },
  { label: 'Segurança do Trabalho', grupo: 'Outras áreas' },
  { label: 'Sucesso do Cliente', grupo: 'Outras áreas' },
  { label: 'Tecnologia da Informação', grupo: 'Outras áreas' },
  { label: 'Tesouraria', grupo: 'Outras áreas' },
  { label: 'Vendas', grupo: 'Outras áreas' },
];

export const CARGOS = {
  'Direção e sociedade': [
    'Sócio(a)', 'Sócio(a)-administrador(a)', 'Proprietário(a)', 'Presidente', 'Vice-presidente', 'CEO', 'Diretor(a) geral',
    'Diretor(a) executivo(a)', 'Diretor(a) de operações (COO)', 'Diretor(a) financeiro(a) (CFO)', 'Diretor(a) comercial',
    'Diretor(a) de marketing (CMO)', 'Diretor(a) de tecnologia (CTO)', 'Diretor(a) de pessoas', 'Diretor(a) industrial',
    'Superintendente', 'Conselheiro(a)', 'Gerente geral', 'Assessor(a) da diretoria', 'Secretário(a) executivo(a)',
  ],
  Financeiro: [
    'Gerente financeiro(a)', 'Coordenador(a) financeiro(a)', 'Supervisor(a) financeiro(a)', 'Controller', 'Tesoureiro(a)',
    'Analista financeiro(a)', 'Analista de contas a pagar', 'Analista de contas a receber', 'Analista de cobrança',
    'Analista de crédito', 'Analista de custos', 'Analista de planejamento financeiro (FP&A)', 'Assistente financeiro(a)',
    'Auxiliar financeiro(a)', 'Auxiliar de cobrança', 'Caixa', 'Operador(a) de caixa', 'Faturista',
  ],
  'Contábil e fiscal': [
    'Contador(a)', 'Gerente contábil', 'Coordenador(a) fiscal', 'Analista contábil', 'Analista fiscal', 'Analista tributário(a)',
    'Assistente contábil', 'Assistente fiscal', 'Auxiliar contábil', 'Auxiliar fiscal', 'Auditor(a) interno(a)',
  ],
  'Comercial e vendas': [
    'Gerente comercial', 'Gerente de vendas', 'Gerente de contas', 'Gerente de loja', 'Coordenador(a) comercial',
    'Supervisor(a) de vendas', 'Executivo(a) de vendas', 'Consultor(a) de vendas', 'Vendedor(a)', 'Vendedor(a) interno(a)',
    'Vendedor(a) externo(a)', 'Representante comercial', 'Promotor(a) de vendas', 'Pré-vendedor(a) (SDR)', 'Closer',
    'Key account', 'Analista comercial', 'Analista de inteligência comercial', 'Assistente comercial', 'Orçamentista',
    'Balconista', 'Atendente de loja', 'Repositor(a)',
  ],
  'Marketing e comunicação': [
    'Gerente de marketing', 'Coordenador(a) de marketing', 'Analista de marketing', 'Analista de marketing digital',
    'Analista de mídia paga', 'Analista de SEO', 'Analista de CRM', 'Social media', 'Produtor(a) de conteúdo', 'Redator(a)',
    'Designer gráfico(a)', 'Designer', 'Editor(a) de vídeo', 'Fotógrafo(a)', 'Assessor(a) de imprensa', 'Analista de comunicação',
    'Assistente de marketing', 'Trade marketing', 'Gerente de produto', 'Analista de e-commerce',
  ],
  'Atendimento e sucesso do cliente': [
    'Gerente de atendimento', 'Coordenador(a) de atendimento', 'Supervisor(a) de atendimento', 'Gerente de sucesso do cliente',
    'Analista de sucesso do cliente', 'Analista de atendimento', 'Atendente', 'Recepcionista', 'Operador(a) de telemarketing',
    'Analista de pós-venda', 'Analista de SAC', 'Ouvidor(a)',
  ],
  'Operações e produção': [
    'Gerente de operações', 'Gerente de produção', 'Gerente industrial', 'Coordenador(a) de operações', 'Coordenador(a) de produção',
    'Supervisor(a) de produção', 'Encarregado(a) de produção', 'Líder de produção', 'Planejador(a) de produção (PCP)',
    'Analista de processos', 'Analista de operações', 'Engenheiro(a) de produção', 'Técnico(a) de produção', 'Operador(a) de máquina',
    'Operador(a) de produção', 'Auxiliar de produção', 'Montador(a)', 'Costureiro(a)', 'Cozinheiro(a)', 'Chef de cozinha',
    'Auxiliar de cozinha', 'Garçom/Garçonete', 'Barista',
  ],
  Qualidade: [
    'Gerente de qualidade', 'Coordenador(a) de qualidade', 'Analista de qualidade', 'Inspetor(a) de qualidade',
    'Técnico(a) de qualidade', 'Auditor(a) de qualidade',
  ],
  'Logística, compras e estoque': [
    'Gerente de logística', 'Gerente de suprimentos', 'Gerente de compras', 'Coordenador(a) de logística', 'Comprador(a)',
    'Analista de compras', 'Analista de suprimentos', 'Analista de logística', 'Analista de estoque', 'Almoxarife',
    'Estoquista', 'Conferente', 'Expedidor(a)', 'Separador(a)', 'Auxiliar de logística', 'Auxiliar de almoxarifado',
    'Motorista', 'Entregador(a)', 'Operador(a) de empilhadeira',
  ],
  'Pessoas e RH': [
    'Gerente de RH', 'Gerente de pessoas', 'Coordenador(a) de RH', 'Business partner de RH', 'Analista de RH',
    'Analista de departamento pessoal', 'Analista de recrutamento e seleção', 'Analista de treinamento e desenvolvimento',
    'Analista de remuneração', 'Assistente de RH', 'Assistente de departamento pessoal', 'Auxiliar de RH',
    'Técnico(a) de segurança do trabalho', 'Engenheiro(a) de segurança do trabalho',
  ],
  'Administrativo e jurídico': [
    'Gerente administrativo(a)', 'Coordenador(a) administrativo(a)', 'Analista administrativo(a)', 'Assistente administrativo(a)',
    'Auxiliar administrativo(a)', 'Secretário(a)', 'Office manager', 'Advogado(a)', 'Gerente jurídico(a)', 'Analista jurídico(a)',
    'Assistente jurídico(a)', 'Paralegal', 'Analista de compliance', 'Encarregado(a) de dados (DPO)',
  ],
  'Tecnologia': [
    'Gerente de TI', 'Coordenador(a) de TI', 'Analista de sistemas', 'Analista de suporte', 'Técnico(a) de suporte',
    'Desenvolvedor(a)', 'Desenvolvedor(a) front-end', 'Desenvolvedor(a) back-end', 'Analista de dados', 'Cientista de dados',
    'Analista de BI', 'Administrador(a) de redes', 'Analista de segurança da informação', 'Product owner', 'Scrum master',
    'Designer de UX/UI',
  ],
  'Projetos e engenharia': [
    'Gerente de projetos', 'Coordenador(a) de projetos', 'Analista de projetos', 'PMO', 'Engenheiro(a)', 'Engenheiro(a) civil',
    'Engenheiro(a) mecânico(a)', 'Engenheiro(a) eletricista', 'Arquiteto(a)', 'Projetista', 'Desenhista técnico(a)',
  ],
  'Manutenção e facilities': [
    'Gerente de manutenção', 'Supervisor(a) de manutenção', 'Técnico(a) de manutenção', 'Eletricista', 'Mecânico(a)',
    'Encanador(a)', 'Zelador(a)', 'Porteiro(a)', 'Vigilante', 'Auxiliar de limpeza', 'Copeiro(a)', 'Jardineiro(a)',
  ],
  'Saúde e serviços': [
    'Médico(a)', 'Dentista', 'Enfermeiro(a)', 'Técnico(a) de enfermagem', 'Fisioterapeuta', 'Nutricionista', 'Psicólogo(a)',
    'Farmacêutico(a)', 'Esteticista', 'Cabeleireiro(a)', 'Personal trainer', 'Professor(a)', 'Instrutor(a)', 'Coordenador(a) pedagógico(a)',
    'Consultor(a)',
  ],
  'Início de carreira': ['Trainee', 'Estagiário(a)', 'Jovem aprendiz', 'Assistente', 'Auxiliar', 'Freelancer'],
};

export const TODOS_CARGOS = Object.values(CARGOS).flat();
