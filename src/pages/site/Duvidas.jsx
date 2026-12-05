// Página "Dúvidas" do site do PENN App (design "PENN App · Site", página 5).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SitePage, SiteHero, Arrow, Ico, PRE_DIAGNOSTICO } from './SiteChrome.jsx';

// "Geral" com as respostas do design; os demais assuntos descrevem só o que o sistema já faz.
const TOPICS = {
  Geral: [
    ['O que é o PENN App?', 'Um sistema de gestores de IA para pequenas e médias empresas. Eles acompanham o caixa, organizam despesas, cobram tarefas e preparam o conselho, sempre com a sua aprovação.'],
    ['A IA substitui as pessoas da minha equipe?', 'Não. Os gestores preparam e acompanham; as pessoas executam e você decide. Quem executa não valida o próprio resultado.'],
    ['Onde eu converso com o PENN?', 'No chat do próprio sistema, no computador e no celular, com notificações. WhatsApp e Telegram são canais opcionais.'],
    ['Preciso contratar um consultor?', 'Não. O consultor é uma camada opcional; os fluxos principais funcionam sem ele.'],
  ],
  Segurança: [
    ['Um gestor pode pagar ou lançar algo sozinho?', 'Não sem a sua aprovação. Lançar, pagar ou publicar só acontece com a aprovação gravada. Para agir sozinho, o gestor precisa de um limite escrito por você; sem limite, a ação vai para a sua fila.'],
    ['Os dados da minha empresa ficam separados?', 'Sim. Os dados de uma empresa nunca aparecem para outra.'],
    ['Fica registrado quem fez o quê?', 'Sim. Aprovações, recusas e ações dos gestores ficam num registro de auditoria que não pode ser alterado nem apagado.'],
    ['Como fica a LGPD?', 'A sua empresa é a controladora dos dados. A EC11, operadora do PENN, só trata o que o contrato permite.'],
  ],
  'Dados e ERP': [
    ['Preciso ter um ERP?', 'Não. Os dados podem entrar pela API do ERP ou do CRM, por uma planilha padronizada ou por um PDF ou imagem de relatório. Cada número mostra por qual porta entrou.'],
    ['O PENN copia os dados do meu ERP?', 'Não. O app lê o seu ERP e não duplica os dados: ele continua sendo a fonte de verdade.'],
    ['E se dois dados não baterem?', 'Vira uma pendência para você decidir. Nada é sobrescrito e o valor antigo fica guardado.'],
    ['E se faltar informação?', 'O gestor diz que falta. Ele não estima por conta própria.'],
  ],
  Planos: [
    ['Quanto custa?', 'O Pré-Diagnóstico é grátis. Os valores dos planos ainda serão publicados; fale com a EC11 para uma proposta.'],
    ['Preciso pagar para experimentar?', 'Não. Você pode fazer o Pré-Diagnóstico gratuito e conhecer o app antes de decidir.'],
  ],
};

export default function Duvidas() {
  const [topic, setTopic] = useState('Geral');
  return (
    <SitePage title="PENN App · Dúvidas">
      <SiteHero eyebrow="Dúvidas" title="Perguntas frequentes." lede="Escolha um assunto. Se não achar a resposta, fale com a gente." />

      <section className="ss-section">
        <div className="ss-wrap ss-faq-wrap">
          <div className="ss-tabs" role="tablist" aria-label="Assuntos">
            {Object.keys(TOPICS).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={topic === t} className={topic === t ? 'on' : ''} onClick={() => setTopic(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className="ss-faq" role="tabpanel" key={topic}>
            {TOPICS[topic].map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span className="ss-faq-plus">
                    <span className="chev">
                      <Ico name="plus" size={16} />
                    </span>
                  </span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="ss-section ss-paper">
        <div className="ss-wrap ss-notfound">
          <div>
            <h2>Não achou o que procurava?</h2>
            <p>Escreva a sua pergunta e a EC11 responde por e-mail.</p>
          </div>
          <Link to={`${PRE_DIAGNOSTICO}#contato`} className="ss-more more">
            Falar com a gente <Arrow />
          </Link>
        </div>
      </section>
    </SitePage>
  );
}
