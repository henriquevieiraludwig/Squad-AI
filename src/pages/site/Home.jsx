// Página inicial do site do PENN App (design "PENN App · Site", página 1).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import GestorIcon from '../../components/GestorIcon.jsx';
import { PennLogo } from '../../components/Penn.jsx';
import laptop from '../../assets/devices/macbook-silver.webp';
import { SitePage, Marquee, Arrow, Ico, PRE_DIAGNOSTICO, VER_APP } from './SiteChrome.jsx';

const FRENTES = ['Gerente Financeiro', 'Notas e Despesas', 'Secretária Executiva', 'Gestor de Projetos', 'Marketing', 'Ensino', 'Conselho Fiscal'];

const PERGUNTAS = [
  ['checklist', 'O que precisa ser feito', 'Tarefas e processos com prazo, em uma lista clara para cada pessoa.'],
  ['user', 'Quem faz', 'Cada tarefa tem um responsável com nome.'],
  ['clip', 'Com que prova', 'A entrega é validada com evidência anexada, não com um “feito”.'],
  ['trend', 'Se o resultado melhorou', 'Indicadores e metas mostram o antes e o depois.'],
];

export const GESTORES_SITE = [
  {
    id: 'financeiro',
    role: 'Gerente Financeiro',
    title: 'Saiba para onde vai o caixa',
    text: 'Painel, alertas e relatórios, com a fonte de cada número. Também prepara o Conselho Fiscal do mês.',
    items: ['Painel diário do caixa e do resultado', 'Alertas quando algo sai do esperado', 'Pauta e ata do Conselho Fiscal'],
    never: 'Nunca lança, nunca paga e nunca cobra cliente.',
    level: 2,
    levelLabel: 'Preparar',
  },
  {
    id: 'notas',
    role: 'Notas e Despesas',
    title: 'A despesa entra no dia',
    text: 'Envie a foto da nota ou do cupom. Ele lê o documento, monta o lançamento e pede a sua aprovação.',
    items: ['Lê nota, cupom e boleto', 'Pergunta o que faltar', 'Prepara o lançamento no ERP'],
    never: 'Nunca lança sem aprovação registrada.',
    level: 2,
    levelLabel: 'Preparar',
  },
  {
    id: 'secretaria',
    role: 'Secretária Executiva',
    title: 'Sua lista do dia pronta',
    text: 'Organiza a lista da manhã, distribui tarefas, lembra prazos e avisa o superior quando algo atrasa.',
    items: ['Lista da manhã para cada pessoa', 'Lembretes na cadência combinada', 'Avisa o superior em atraso'],
    never: 'Nunca valida tarefa e nunca muda a sua agenda sem confirmação.',
    level: 4,
    levelLabel: 'Decidir e executar',
    limit: 'Só na régua de cobrança',
  },
  {
    id: 'projetos',
    role: 'Gestor de Projetos',
    title: 'Processo que melhora',
    text: 'Cuida do PDCA de cada área: o que fazer, quem faz, até quando e com que prova.',
    items: ['PDCA de cada área', 'Tarefa com responsável e 5W2H', 'Validação com evidência'],
    never: 'Nunca valida sem evidência e nunca cria tarefa sem responsável.',
    level: 3,
    levelLabel: 'Executar',
  },
  {
    id: 'marketing',
    role: 'Gerente de Marketing',
    title: 'Conteúdo e interessados',
    text: 'Planeja o calendário, cria os posts e atende quem demonstrou interesse, registrando tudo no CRM.',
    items: ['Calendário e metas de conteúdo', 'Posts adaptados por rede', 'Atendimento dos interessados'],
    never: 'Nunca publica nem gasta verba sem aprovação.',
    level: 2,
    levelLabel: 'Preparar',
  },
  {
    id: 'ensino',
    role: 'Ensino',
    title: 'A equipe aprende a usar',
    text: 'Faz o onboarding de cada papel, tira dúvidas e acompanha a adoção. Ninguém é cobrado pelo que não aprendeu.',
    items: ['Onboarding por papel', 'Dúvidas no dia a dia', 'Acompanhamento da adoção'],
    never: 'Nunca responde no lugar da área e nunca publica conteúdo sem aprovação.',
    level: 3,
    levelLabel: 'Executar',
  },
];

export function GestorTag({ id, role }) {
  return (
    <span className="ss-gtag">
      <GestorIcon gestor={id} size={30} />
      {role}
    </span>
  );
}

export function Interlocutor() {
  return (
    <div className="ss-inter rv">
      <div className="ss-inter-text">
        <span className="ss-eyebrow-gold">PENN · seu único interlocutor</span>
        <h3>Pergunte uma vez. Receba uma resposta só.</h3>
        <p>O PENN consulta os especialistas, mostra onde eles divergem e devolve uma leitura consolidada, no chat do computador ou do celular.</p>
      </div>
      <div className="ss-inter-chat" aria-label="Exemplo fictício de conversa">
        <p className="ss-bubble ss-bubble-me">Posso contratar mais um entregador?</p>
        <p className="ss-bubble ss-bubble-penn">Hoje eu não recomendaria. Pelo caixa projetado, ficaria abaixo do mínimo na semana 7. Quer rever em 18/12?</p>
        <small>Exemplo fictício</small>
      </div>
    </div>
  );
}

// Computador com a tela do PENN: a foto tem a tela recortada, então o conteúdo fica por baixo da moldura
// e nunca passa da borda preta. A tela é desenhada em tamanho de projeto e escalada para caber.
const LAPTOP = { w: 1400, h: 835, screen: { x: 187, y: 44, w: 1050, h: 698 }, design: 900 };

function HeroLaptop() {
  const scale = LAPTOP.screen.w / LAPTOP.design;
  const pct = (v, t) => `${(v / t) * 100}%`;
  return (
    <figure className="ss-laptop" aria-label="Tela ilustrativa do PENN App no computador, com dados fictícios">
      <div className="ss-laptop-device" style={{ aspectRatio: `${LAPTOP.w} / ${LAPTOP.h}` }}>
        <div
          className="ss-laptop-screen"
          style={{ left: pct(LAPTOP.screen.x, LAPTOP.w), top: pct(LAPTOP.screen.y, LAPTOP.h), width: pct(LAPTOP.screen.w, LAPTOP.w), height: pct(LAPTOP.screen.h, LAPTOP.h), containerType: 'inline-size' }}
        >
          <div className="ss-laptop-canvas" style={{ width: LAPTOP.design, height: LAPTOP.design * (LAPTOP.screen.h / LAPTOP.screen.w), transform: `scale(calc(100cqw / ${LAPTOP.design}px))` }}>
            <LaptopScreen />
          </div>
          <span className="ss-laptop-notch" aria-hidden="true" />
        </div>
        <img src={laptop} alt="" className="ss-laptop-photo" draggable="false" />
      </div>
      <figcaption>Tela ilustrativa · dados fictícios</figcaption>
    </figure>
  );
}

// Tela do computador: o Início do dono com indicadores, gráficos, a decisão pendente e o ToDo.
// Cada número leva a fonte e a porta de origem, como no produto. Dados fictícios.
const LT_FAT = [38, 41, 40, 44, 47, 46, 51, 53, 52, 56, 58, 61];
const LT_META = [40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62];
const LT_DESP = [
  ['Folha', 41],
  ['Fornecedores', 33],
  ['Aluguel', 12],
  ['Marketing', 8],
  ['Outros', 6],
];

function LtLine() {
  const W = 360, H = 120, P = 6, max = 66, min = 34;
  const x = (i) => P + (i * (W - P * 2)) / (LT_FAT.length - 1);
  const y = (v) => H - P - ((v - min) / (max - min)) * (H - P * 2);
  const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="ss-lt-svg" aria-hidden="true">
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="#eeeeea" strokeWidth="1" />
      ))}
      <path d={`${path(LT_FAT)} L${x(LT_FAT.length - 1)} ${H} L${x(0)} ${H} Z`} fill="#0b0f14" opacity="0.05" />
      <path d={path(LT_META)} fill="none" stroke="#c89b2c" strokeWidth="2" strokeDasharray="5 4" />
      <path d={path(LT_FAT)} fill="none" stroke="#0b0f14" strokeWidth="2" strokeLinejoin="round" />
      <circle cx={x(LT_FAT.length - 1)} cy={y(LT_FAT[LT_FAT.length - 1])} r="4" fill="#0b0f14" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}

function LaptopScreen() {
  return (
    <div className="ss-lt">
      <aside className="ss-lt-side">
        <PennLogo size={16} />
        {['Início', 'Chat', 'Aprovações', 'Meu ToDo', 'Financeiro', 'Plano de ação', 'Conselho Fiscal'].map((n, i) => (
          <span key={n} className={i === 0 ? 'on' : ''}>
            {n}
            {n === 'Aprovações' && <i className="ss-lt-badge">3</i>}
          </span>
        ))}
      </aside>
      <div className="ss-lt-main">
        <div className="ss-lt-head">
          <div>
            <strong className="ss-phone-hello">Bom dia, Marina</strong>
            <span className="ss-phone-sub">3 decisões esperando você · dezembro até dia 4</span>
          </div>
          <span className="ss-lt-filter">Dez 2026 · Todas as lojas</span>
        </div>

        <div className="ss-lt-kpis">
          {[
            ['Faturamento do mês', 'R$ 61.240', '98% da meta', 'ok', 'ERP · nativo'],
            ['Margem bruta', '38,2%', '−2,1 p.p. vs. nov', 'warn', 'ERP · nativo'],
            ['Caixa hoje', 'R$ 62.000', 'Acima do mínimo', 'ok', 'Banco · nativo'],
            ['Inadimplência', '7,4%', 'Meta: até 4%', 'danger', 'Planilha · importado'],
          ].map(([l, v, d, t, f]) => (
            <div key={l} className={`ss-lt-kpi tone-${t}`}>
              <span>{l}</span>
              <b>{v}</b>
              <em>{d}</em>
              <small>{f}</small>
            </div>
          ))}
        </div>

        <div className="ss-lt-row">
          <div className="ss-lt-panel">
            <div className="ss-lt-panel-head">
              <b>Faturamento × meta</b>
              <span className="ss-lt-legend">
                <i className="ink" /> Realizado <i className="gold" /> Meta
              </span>
            </div>
            <LtLine />
            <div className="ss-lt-axis">
              <span>Jan</span>
              <span>Abr</span>
              <span>Jul</span>
              <span>Out</span>
              <span>Dez</span>
            </div>
            <small className="ss-lt-src">R$ mil por mês · Fonte: ERP · nativo</small>
          </div>
          <div className="ss-lt-panel ss-lt-approve">
            <GestorTag id="notas" role="Notas e Despesas" />
            <span className="ss-phone-pill">Aguarda sua decisão</span>
            <b className="ss-phone-title">Lançar despesa de combustível</b>
            <dl>
              <dt>Valor</dt>
              <dd>R$ 312,40</dd>
              <dt>Fornecedor</dt>
              <dd>Posto Exemplo</dd>
            </dl>
            <div className="ss-phone-actions">
              <span className="ss-mini ss-mini-ink">Aprovar</span>
              <span className="ss-mini">Ajustar</span>
            </div>
          </div>
        </div>

        <div className="ss-lt-row">
          <div className="ss-lt-panel">
            <div className="ss-lt-panel-head">
              <b>Despesas por categoria</b>
              <span className="ss-lt-legend">% do total</span>
            </div>
            <div className="ss-lt-bars">
              {LT_DESP.map(([n, v]) => (
                <div key={n} className="ss-lt-bar">
                  <span>{n}</span>
                  <i style={{ width: `${(v / 41) * 100}%` }} />
                  <b>{v}%</b>
                </div>
              ))}
            </div>
          </div>
          <div className="ss-lt-panel">
            <div className="ss-lt-panel-head">
              <b>Meu ToDo de hoje</b>
              <span className="ss-lt-legend">3 tarefas</span>
            </div>
            <ul className="ss-lt-todo">
              <li className="crit">Renegociar prazo com fornecedor<small>Crítico · vence hoje</small></li>
              <li>Conferir fechamento do caixa<small>Importante · 18h</small></li>
              <li>Aprovar posts da semana<small>Rotina · amanhã</small></li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function SlideKpis() {
  return (
    <div className="ss-slide-kpis">
      {[
        ['Faturamento ontem', 'R$ 14.320', '▲ +4,1% vs. quinta passada', 'ok'],
        ['Ticket médio', 'R$ 67,55', '▼ -3,5% vs. meta de R$ 70', 'warn'],
        ['Caixa hoje', 'R$ 62.000', 'Acima do mínimo', 'ok'],
      ].map(([l, v, d, t]) => (
        <div key={l} className={`ss-kpi ss-kpi-sm tone-${t}`}>
          <span className="ss-kpi-label">{l}</span>
          <strong>{v}</strong>
          <span className="ss-kpi-pill">{d}</span>
        </div>
      ))}
    </div>
  );
}

function SlideApproval() {
  return (
    <div className="ss-slide-card">
      <GestorTag id="financeiro" role="Gerente Financeiro" />
      <b>Agenda de pagamentos da semana</b>
      <span className="ss-slide-meta">5 boletos · R$ 38.940 · vencem até sexta</span>
      <div className="ss-phone-actions">
        <span className="ss-mini ss-mini-ink">Aprovar</span>
        <span className="ss-mini">Ajustar</span>
        <span className="ss-mini ss-mini-ghost">Recusar</span>
      </div>
    </div>
  );
}

function SlideTodo() {
  return (
    <div className="ss-slide-card">
      <b>Meu ToDo · Rafael</b>
      {[
        ['Renovar alvará sanitário', 'Atrasada D+3', 'danger'],
        ['Conferir estoque de bebidas', 'Hoje', 'neutral'],
        ['Enviar foto da nota do gás', 'Amanhã', 'neutral'],
      ].map(([t, w, tone]) => (
        <div key={t} className="ss-todo-row">
          <span>{t}</span>
          <em className={`ss-todo-${tone}`}>{w}</em>
        </div>
      ))}
    </div>
  );
}

const SLIDES = [
  ['Saiba como está o negócio sem pedir planilha.', SlideKpis],
  ['Decida pelo celular, com a origem de cada valor.', SlideApproval],
  ['Cada pessoa sabe o que fazer hoje.', SlideTodo],
];

function DayCarousel() {
  const [i, setI] = useState(0);
  const go = (d) => setI((v) => (v + d + SLIDES.length) % SLIDES.length);
  const [caption, Slide] = SLIDES[i];
  return (
    <div className="ss-carousel rv" aria-roledescription="carrossel">
      <div className="ss-carousel-stage" aria-live="polite">
        <Slide />
      </div>
      <div className="ss-carousel-foot">
        <p>{caption}</p>
        <div className="ss-carousel-nav">
          <button type="button" className="ss-round" onClick={() => go(-1)} aria-label="Anterior">
            <Ico name="left" />
          </button>
          <span className="ss-dots">
            {SLIDES.map(([c], k) => (
              <button key={c} type="button" className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Exemplo ${k + 1}`} aria-current={k === i} />
            ))}
          </span>
          <button type="button" className="ss-round" onClick={() => go(1)} aria-label="Próximo">
            <Ico name="right" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  const [answer, setAnswer] = useState('');
  return (
    <SitePage title="PENN App | Gestão executada">
      <section className="ss-hero">
        <div className="ss-wrap ss-home-hero">
          <div className="ss-home-hero-text">
            <span className="ss-eyebrow-gold a-up">Gestão executada</span>
            <h1 className="a-up d1">Sua empresa com gestores. Você com a decisão.</h1>
            <p className="a-up d2">Gestores de IA acompanham o caixa, organizam despesas, cobram tarefas e preparam o conselho. Nada sai sem a sua aprovação.</p>
            <div className="ss-hero-ctas a-up d3">
              <Link to={PRE_DIAGNOSTICO} className="ss-btn ss-btn-gold btn">
                Fazer o Pré-Diagnóstico grátis
              </Link>
              <Link to={VER_APP} className="ss-btn ss-btn-outline-light btn">
                Ver o app funcionando
              </Link>
            </div>
            <small className="ss-hero-note a-up d3">7 perguntas · 5 a 10 minutos · sem compromisso</small>
          </div>
          <div className="a-up d4">
            <HeroLaptop />
          </div>
        </div>
      </section>

      <Marquee items={FRENTES} />

      <section className="ss-section">
        <div className="ss-wrap ss-stack ss-center-head">
          <div className="rv ss-heading ss-heading-center">
            <span className="ss-eyebrow">PENN App</span>
            <h2>Gestão executada, do dado à decisão</h2>
            <p>Não é só automação. Cada tela do PENN responde a uma destas quatro perguntas.</p>
          </div>
          <div className="ss-four">
            {PERGUNTAS.map(([icon, t, d]) => (
              <div key={t} className="rv">
                <span className="ss-rule-icon ss-rule-icon-sm">
                  <Ico name={icon} />
                </span>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="ss-section ss-paper">
        <div className="ss-wrap ss-stack">
          <div className="ss-head-row rv">
            <div className="ss-heading">
              <h2>Um gestor para cada frente</h2>
              <p>Você conversa com um só. Os especialistas trabalham por trás e dividem a mesma memória da empresa.</p>
            </div>
            <Link to="/gestores" className="ss-more more">
              Conhecer os gestores <Arrow />
            </Link>
          </div>
          <Interlocutor />
          <div className="ss-gcards">
            {GESTORES_SITE.map((g) => (
              <div key={g.id} className="rv">
                <div className="ss-gcard lift">
                  <GestorTag id={g.id} role={g.role} />
                  <h3>{g.title}</h3>
                  <p>{g.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="ss-section" id="dia-a-dia">
        <div className="ss-wrap ss-stack">
          <div className="ss-head-row rv">
            <h2>Como funciona no dia a dia</h2>
            <Link to="/como-funciona" className="ss-more more">
              Ver o passo a passo <Arrow />
            </Link>
          </div>
          <DayCarousel />
          <span className="ss-note ss-note-center">Exemplos com dados fictícios</span>
        </div>
      </section>

      <section className="ss-gold">
        <div className="ss-wrap ss-gold-steps">
          <div className="rv">
            <h2 className="ss-gold-title">Nada sai sem a sua decisão.</h2>
            <p className="ss-gold-sub">O agente propõe, você decide. Lançamentos, pagamentos e publicações esperam o seu ok.</p>
          </div>
          <ol className="ss-three">
            {[
              ['O gestor prepara', 'Reúne os dados, monta a proposta e mostra de onde veio.'],
              ['Você decide', 'Aprova, ajusta ou recusa, no computador ou no celular.'],
              ['Fica registrado', 'A ação só acontece com a sua aprovação gravada.'],
            ].map(([t, d], k) => (
              <li key={t} className="rv">
                <b>{k + 1}</b>
                <strong>{t}</strong>
                <span>{d}</span>
              </li>
            ))}
          </ol>
          <Link to="/seguranca" className="ss-more ss-more-ink more">
            Ver como protegemos seus dados <Arrow />
          </Link>
        </div>
      </section>

      <section className="ss-section ss-paper">
        <div className="ss-wrap ss-split">
          <div className="rv ss-split-text">
            <h2>Comece pelo Pré-Diagnóstico. É grátis.</h2>
            <p>Uma conversa de 7 perguntas, de 5 a 10 minutos. Você recebe até 3 pontos cegos da sua gestão, com a gravidade de cada um, e no máximo uma oferta.</p>
          </div>
          <div className="zoom ss-quiz">
            <span className="ss-quiz-step">Prévia · pergunta 2 de 7</span>
            <span className="ss-quiz-bar" aria-hidden="true">
              <i style={{ width: `${(2 / 7) * 100}%` }} />
            </span>
            <b>Como você controla os números hoje?</b>
            <div className="ss-quiz-opts" role="group" aria-label="Opções de exemplo">
              {['ERP em uso', 'ERP parado', 'Planilha', 'Controle manual', 'Só o contador'].map((o) => (
                <button key={o} type="button" className={answer === o ? 'on' : ''} aria-pressed={answer === o} onClick={() => setAnswer(o)}>
                  {o}
                </button>
              ))}
            </div>
            {answer && (
              <Link to={PRE_DIAGNOSTICO} className="ss-more more">
                Continuar no Pré-Diagnóstico <Arrow />
              </Link>
            )}
          </div>
        </div>
      </section>
    </SitePage>
  );
}
