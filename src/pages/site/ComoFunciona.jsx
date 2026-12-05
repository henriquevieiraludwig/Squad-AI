// Página "Como funciona" do site do PENN App (design "PENN App · Site", página 3).
import { Link } from 'react-router-dom';
import { SitePage, SiteHero, Ico, PRE_DIAGNOSTICO } from './SiteChrome.jsx';

const ETAPAS = [
  ['chat', 'Pré-Diagnóstico', 'Comece grátis', 'Uma conversa de 7 perguntas, de 5 a 10 minutos, pelo chat. Você recebe até 3 pontos cegos da sua gestão e no máximo uma oferta.'],
  ['flag', 'Fundação', 'Prepare a base', 'Cadastramos a empresa, aprovamos a fonte de dados (o ERP integrado ou a sua planilha) e o mapa de quem responde por cada área. Sem isso, nada começa.'],
  ['calendar', 'Rotina', 'O dia a dia anda', 'Cada pessoa recebe a sua lista da manhã. Os gestores preparam lançamentos, tarefas e relatórios, e você aprova pelo celular ou computador.'],
  ['scale', 'Ciclo do mês', 'Decida com o conselho', 'O Conselho Fiscal reúne os números do mês. As decisões viram tarefas com responsável, e o PDCA de cada área mostra se melhorou.'],
];

const PORTAS = [
  ['Grátis', 'Pré-Diagnóstico', 'Grátis e sozinho, pelo chat do site.'],
  ['Sob consulta', 'Diagnóstico PENN', 'Detalhes em breve. Fale com a EC11 para saber mais.'],
  ['Sob consulta', 'Diagnóstico Consultivo', 'Com um consultor, para dores amplas ou empresas de porte médio.'],
];

const ESCADA = [
  ['Recomendar', 'Analisa e sugere. Não escreve em sistema nenhum.', 'O Gerente Financeiro aponta que a margem caiu e propõe uma análise.'],
  ['Preparar', 'Monta o material e coloca na sua fila de aprovação.', 'Notas e Despesas monta o lançamento e envia para você aprovar.'],
  ['Executar', 'Age dentro de um limite que você já autorizou.', 'A Secretária distribui tarefas e lembra prazos na cadência combinada.'],
  ['Decidir e executar', 'Decide dentro de uma política escrita, com registro.', 'A Secretária avisa o superior quando uma tarefa atrasa três dias.'],
];

export default function ComoFunciona() {
  return (
    <SitePage title="PENN App · Como funciona">
      <SiteHero eyebrow="Como funciona" title="Do primeiro papo à rotina de gestão." lede="Quatro etapas, do Pré-Diagnóstico gratuito ao ciclo mensal com o Conselho Fiscal." />

      <section className="ss-section ss-paper">
        <div className="ss-wrap ss-timeline-wrap">
          <ol className="ss-timeline">
            {ETAPAS.map(([icon, tag, title, text], k) => (
              <li key={tag} className="rv">
                <span className="ss-timeline-n">{k + 1}</span>
                <div className="ss-timeline-card">
                  <span className="ss-timeline-tag">
                    <Ico name={icon} size={16} />
                    {tag}
                  </span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="ss-section ss-bordered">
        <div className="ss-wrap ss-stack">
          <div className="rv ss-heading">
            <span className="ss-eyebrow">Portas de entrada</span>
            <h2>Três jeitos de começar</h2>
            <p>Seja qual for a porta, tudo o que você responder já entra no sistema.</p>
          </div>
          <div className="ss-doors">
            {PORTAS.map(([tag, title, text]) => (
              <div key={title} className="rv">
                <div className="ss-door lift">
                  <span className="ss-door-tag">{tag}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                  {title === 'Pré-Diagnóstico' && (
                    <Link to={PRE_DIAGNOSTICO} className="ss-more more">
                      Começar agora
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="ss-section">
        <div className="ss-wrap ss-stack">
          <div className="rv ss-heading">
            <span className="ss-eyebrow">Escada de autonomia</span>
            <h2>Cada gestor sabe até onde pode ir</h2>
            <p>Nenhum gestor sobe de nível sem limite escrito e registro. E quem executa não valida o próprio resultado, nem a IA.</p>
          </div>
          <div className="ss-ladder">
            {ESCADA.map(([title, text, example], k) => (
              <div key={title} className="rv ss-ladder-step">
                <div className={`ss-ladder-bar ${k === 1 ? 'gold' : ''}`} style={{ height: 60 + k * 25, marginTop: 75 - k * 25 }}>
                  <b>{k + 1}</b>
                </div>
                <h3>{title}</h3>
                <p>{text}</p>
                <span className="ss-ladder-ex">{example}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </SitePage>
  );
}
