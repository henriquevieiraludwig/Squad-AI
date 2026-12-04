// Telas das próximas ondas: já no menu, explicando o que fazem e do que dependem. Sem números inventados.
import { NextWave } from './ui.jsx';

const Head = ({ title, lede }) => (
  <div className="page-head">
    <div className="page-head-text">
      <h1>{title}</h1>
      <p>{lede}</p>
    </div>
  </div>
);

export function Financeiro() {
  return (
    <>
      <Head title="Painel financeiro" lede="Faturamento, margem, CMV, resultado e caixa, com a origem de cada número" />
      <NextWave
        wave={3}
        title="Gerente Financeiro"
        lede="Painel, DRE vertical e horizontal, tesouraria de 12 semanas, ponto de equilíbrio, resultado por setor, orçado × realizado e cenários. Nunca lança nem paga."
        items={[
          'Cálculos oficiais já prontos e testados no núcleo do PENN: margem de contribuição (com reserva de 6% e 2%), ponto de equilíbrio e CMV.',
          'Alerta de caixa quando a projeção semanal fica abaixo do mínimo.',
          'Modo degradado: se o ERP sai do ar, o painel avisa e opera com a última carga, sem estimar (RN-02).',
          'Exportar DRE em PDF.',
        ]}
        depends="Onda 2: fonte de dados aprovada (ERP VHSYS/STI3, planilha padronizada ou PDF) e auditoria da primeira carga."
      />
    </>
  );
}

export function Metas() {
  return (
    <>
      <Head title="Metas e OKRs" lede="Objetivos do trimestre, resultados-chave e o ritmo esperado hoje" />
      <NextWave
        wave={4}
        title="Metas e OKRs"
        lede="Tela proposta nas telas hipotéticas: OKRs ainda não constam da especificação funcional. Se aprovada, pede modelo de dados próprio."
        items={[
          'Cor de desempenho julga o resultado: verde no ritmo ou acima, âmbar até 10 pontos atrás, vermelho além disso (regra já testada no núcleo).',
          'Percentual do objetivo = média dos resultados-chave.',
          'Metas de manutenção (como caixa mínimo): qualquer semana abaixo pede atenção.',
        ]}
        depends="Decisão do Comitê de Produto sobre OKRs e a fonte de dados aprovada."
      />
    </>
  );
}

export function Conselho() {
  return (
    <>
      <Head title="Conselho Fiscal" lede="Pauta, causa raiz, ata e decisões que viram tarefa" />
      <NextWave
        wave={4}
        title="Conselho Fiscal"
        lede="Reunião mensal com relatório, Ishikawa e 5 Porquês. Cada decisão da ata vira tarefa no plano de ação depois que a ata é validada."
        items={[
          'Ação corretiva sem causa raiz é recusada (RN-07).',
          'Decisão vira tarefa com responsável, prazo e nível (o plano de ação de 6 estados já está pronto).',
          'Capa de relatório formal com a assinatura EC11 e aviso de LGPD.',
        ]}
        depends="Painel financeiro (onda 3) para o relatório mensal."
      />
    </>
  );
}

export function Marketing() {
  return (
    <>
      <Head title="Marketing" lede="Nada é publicado sem aprovação" />
      <NextWave
        wave={5}
        title="Gerente de Marketing, Social Media e Site"
        lede="Calendário editorial, posts para aprovar, desempenho por publicação e páginas de campanha."
        items={['Publicação só depois de aprovada; nunca inventar dado de mercado.', 'Desempenho com origem: dado importado das redes sociais.', 'Autonomia dos gestores de marketing em nível 2 até haver limite escrito.']}
        depends="Lista final de agentes do MVP e conexão com as redes sociais."
      />
    </>
  );
}

export function Interessados() {
  return (
    <>
      <Head title="Interessados" lede="Origem, interesse, estágio e próximo passo de cada contato" />
      <NextWave
        wave={5}
        title="Atendimento de Interessados (CRM)"
        lede="O atendimento responde por roteiro, qualifica e registra; reclamação grave vai para uma pessoa."
        items={['Consentimento obrigatório na captação (LGPD): lead sem consentimento não recebe contato.', 'Uma oferta por mês por contato (RN-11).', 'Exportar a lista de interessados.']}
        depends="Ficha própria do atendimento (decisão D14) e o canal de entrada (site, WhatsApp, Instagram)."
      />
    </>
  );
}
