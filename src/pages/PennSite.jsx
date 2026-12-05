// Site do PENN App (empresa mãe: EC11). Claro e minimalista, como o design system.
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { PennLogo, ContactForm } from '../components/Penn.jsx';
import { SiteHeader, SiteFooter, useHashScroll } from './site/SiteChrome.jsx';
import GestorIcon from '../components/GestorIcon.jsx';
import { GESTORES, INTERLOCUTOR, AUTONOMY_LEVELS } from '../../shared/gestores.js';
import './penn-site.css';

const QUESTIONS = ['O que precisa ser feito', 'Quem faz', 'Com que prova', 'O resultado melhorou?'];

const STEPS = [
  ['Entrada', 'O Gestor de Projetos cria a ação aprovada.'],
  ['Agenda', 'A Secretária põe no ToDo da pessoa, com data.'],
  ['Lembrete', 'Na hora definida pela cadência do nível.'],
  ['Confirmação', 'Quem executou diz que fez e anexa a evidência.'],
  ['Validação', 'O Gestor de Projetos confere a evidência.'],
  ['Fechamento', 'Tarefa validada, indicador atualizado.'],
];

const FAQ = [
  ['Preciso ter um ERP com API?', 'Não. Os dados entram por três portas: a API do ERP ou do CRM, uma planilha padronizada ou um PDF ou imagem de relatório. Cada número mostra por qual porta entrou.'],
  ['Os gestores fazem coisas sozinhos?', 'Só até o nível de autonomia que você definir para cada um. Lançar, pagar ou publicar em modo automático exige um limite escrito; sem limite, a ação vai para a sua fila de aprovação.'],
  ['E se faltar informação?', 'O gestor diz que falta e de onde precisa do dado. Ele não estima por conta própria nem inventa número.'],
  ['Os dados da minha empresa ficam separados?', 'Sim. Cada empresa tem o seu ambiente e os dados de uma nunca aparecem para outra. A sua empresa é a controladora dos dados e a EC11 é a operadora, conforme a LGPD.'],
  ['Posso falar com os gestores pelo WhatsApp?', 'Sim, depois de conectar o WhatsApp da empresa em Integrações. As mesmas regras de aprovação valem no WhatsApp e no app.'],
];

const PORTS = [
  ['Dado nativo', 'API do ERP ou do CRM', 'Confirma informação e execução automaticamente.'],
  ['Dado importado', 'Planilha padronizada', 'Confirma informação depois da auditoria de período e totais.'],
  ['Dado extraído, sujeito a conferência', 'PDF ou imagem de relatório', 'Vale depois da extração e da sua confirmação. O original fica como evidência.'],
];

export default function PennSite() {
  useHashScroll();
  useEffect(() => {
    document.title = 'PENN App | Gestão executada';
  }, []);

  return (
    <div className="psite">
      <a href="#conteudo" className="skip-link">
        Pular para o conteúdo
      </a>
      <SiteHeader />

      <main id="conteudo">
        <section className="pwrap phero">
          <div className="phero-text">
            <p className="peyebrow">Gestores de IA para a sua empresa</p>
            <h1>
              Gestão
              <br />
              executada.
            </h1>
            <span className="pgold-rule" aria-hidden="true" />
            <p className="plede">Um único interlocutor que atravessa as áreas, confronta as versões e devolve ao dono uma leitura só, com a origem de cada número.</p>
            <div className="phero-ctas">
              <a href="#contato" className="pbtn pbtn-ink pbtn-lg">
                Falar com a EC11
              </a>
              <Link to="/entrar" className="pbtn pbtn-line pbtn-lg">
                Entrar no PENN App
              </Link>
            </div>
          </div>
          <aside className="phero-card" aria-label="Exemplo: lista da manhã">
            <div className="pmorning">
              <PennLogo size={22} />
              <div className="pmorning-body">
                <strong>Bom dia, Ana.</strong>
                <div>
                  <b>Hoje</b>
                  <span>1. Revisar preço de 4 itens</span>
                </div>
                <div>
                  <b>Atrasadas</b>
                  <span>Nenhuma</span>
                </div>
                <div>
                  <b>Aguardando validação</b>
                  <span>1. Extrato conciliado</span>
                </div>
                <div>
                  <b>Próximos dias</b>
                  <span>Conselho Fiscal, 10/12</span>
                </div>
              </div>
              <small>Dados de exemplo</small>
            </div>
          </aside>
        </section>

        <section className="pwrap pquestions" aria-label="As quatro perguntas">
          <ol>
            {QUESTIONS.map((q, i) => (
              <li key={q}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                {q}
              </li>
            ))}
          </ol>
        </section>

        <section className="pwrap psection" id="gestores" aria-labelledby="g-title">
          <p className="pnum">01</p>
          <h2 id="g-title">A equipe: um interlocutor, vários gestores</h2>
          <span className="pgold-rule pgold-rule-sm" aria-hidden="true" />
          <div className="pinterlocutor">
            <GestorIcon gestor="orquestrador" size={52} />
            <div>
              <h3>{INTERLOCUTOR.title}</h3>
              <p>{INTERLOCUTOR.summary}</p>
            </div>
          </div>
          <ul className="pgestores">
            {GESTORES.map((g) => (
              <li key={g.id}>
                <GestorIcon gestor={g.id} size={40} />
                <h3>{g.role}</h3>
                <p>{g.summary}</p>
                <span className="pauto">{g.maxLevel ? `Autonomia máx. ${g.maxLevel}${g.levelNote ? `, ${g.levelNote}` : ''}` : 'Autonomia a definir'}</span>
              </li>
            ))}
          </ul>
          <div className="pladder" aria-label="Escada de autonomia">
            {AUTONOMY_LEVELS.map((l) => (
              <div key={l.level}>
                <span className="pdashes" aria-hidden="true">
                  {[1, 2, 3, 4].map((i) => (
                    <i key={i} className={i <= l.level ? 'on' : ''} />
                  ))}
                </span>
                Nível {l.level} · {l.label}
              </div>
            ))}
          </div>
          <p className="pnote">Níveis 3 e 4 exigem limite numérico escrito e registro. Nenhum gestor valida o próprio resultado.</p>
        </section>

        <section className="psection-band" id="prova" aria-labelledby="p-title">
          <div className="pwrap">
            <p className="pnum">02</p>
            <h2 id="p-title">A tarefa só fecha com prova</h2>
            <span className="pgold-rule pgold-rule-sm" aria-hidden="true" />
            <ol className="psteps">
              {STEPS.map(([t, d], i) => (
                <li key={t} className={i === 4 ? 'is-key' : ''}>
                  <span className="pstep-dot" aria-hidden="true" />
                  <strong>
                    {i + 1} · {t}
                  </strong>
                  <span>{d}</span>
                </li>
              ))}
            </ol>
            <p className="pnote">Confirmar não é validar: quem executa confirma; o Gestor de Projetos confere a evidência. Sem evidência suficiente, a tarefa volta e a cobrança continua.</p>
          </div>
        </section>

        <section className="pwrap psection" id="numeros" aria-labelledby="n-title">
          <p className="pnum">03</p>
          <h2 id="n-title">Cada número carrega de onde veio</h2>
          <span className="pgold-rule pgold-rule-sm" aria-hidden="true" />
          <p className="plede plede-sm">Nenhuma empresa fica de fora por não ter API. Os dados entram por três portas, e o PENN nunca inventa um número: se a fonte está fora do ar, ele avisa em vez de estimar.</p>
          <div className="pports">
            {PORTS.map(([label, port, text], i) => (
              <div key={label}>
                <span className="pport-n">Porta {i + 1}</span>
                <strong>{label}</strong>
                <span className="pport-src">{port}</span>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="pwrap psection" id="duvidas" aria-labelledby="d-title">
          <p className="pnum">04</p>
          <h2 id="d-title">Dúvidas</h2>
          <span className="pgold-rule pgold-rule-sm" aria-hidden="true" />
          <div className="ss-faq">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <svg className="chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
          <p className="pnote">
            Quer saber como os dados são protegidos? <Link to="/seguranca">Veja a página de Segurança</Link>.
          </p>
        </section>

        <section className="psection-band" id="contato" aria-labelledby="c-title">
          <div className="pwrap pcontact">
            <div>
              <p className="pnum">05</p>
              <h2 id="c-title">Você sabe se está lucrando?</h2>
              <span className="pgold-rule pgold-rule-sm" aria-hidden="true" />
              <p className="plede plede-sm">Conte a maior dor da gestão hoje. A EC11 responde com o caminho para colocar o PENN para trabalhar na sua empresa.</p>
            </div>
            <ContactForm />
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
