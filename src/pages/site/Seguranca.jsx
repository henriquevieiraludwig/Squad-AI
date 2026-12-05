// Página "Segurança" do site do PENN App (design "PENN App · Site · Segurança").
import { useEffect } from 'react';
import { SiteHeader, SiteCta, SiteFooter, useHashScroll } from './SiteChrome.jsx';

const ICONS = {
  doc: (
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8M16 13H8M16 17H8" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4M12 16h.01" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  shield: (
    <>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5M12 7v5l4 2" />
    </>
  ),
  lock: (
    <>
      <rect width="18" height="11" x="3" y="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  db: (
    <>
      <ellipse cx="12" cy="5" rx="9" ry="3" />
      <path d="M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
      <path d="m2 2 20 20" />
    </>
  ),
};

const RULES = [
  ['doc', 'Número sempre com fonte', 'Todo valor mostra de onde veio, de que período e quando foi carregado.'],
  ['alert', 'Sem dado, ele avisa', 'Se a informação faltar, o gestor diz que falta. Não estima por conta própria.'],
  ['check', 'Aprovação registrada', 'Lançar, pagar ou publicar só acontece com a sua aprovação gravada.'],
  ['shield', 'Quem analisa não lança', 'Cada gestor tem a sua permissão. O financeiro lê, não grava.'],
  ['history', 'Nada é sobrescrito', 'Se dois dados não batem, vira uma pendência para você decidir. O valor antigo fica guardado.'],
  ['lock', 'Cada empresa isolada', 'Os dados de uma empresa nunca aparecem para outra.'],
  ['db', 'Uma fonte de verdade', 'O app lê o seu ERP e não duplica os dados.'],
  ['eyeOff', 'Relatório confidencial', 'Todo relatório formal sai com o aviso de confidencialidade.'],
];

function Icon({ name }) {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

export default function Seguranca() {
  useHashScroll();
  useEffect(() => {
    document.title = 'PENN App · Segurança';
  }, []);
  return (
    <div className="ss-site">
      <a href="#conteudo" className="skip-link">
        Pular para o conteúdo
      </a>
      <SiteHeader />
      <main id="conteudo">
        <section className="ss-hero">
          <div className="ss-wrap ss-hero-inner">
            <span className="ss-eyebrow-gold a-up">Segurança</span>
            <h1 className="a-up d1">Confiança se mostra no número.</h1>
            <p className="a-up d2">Regras do produto que valem para todos os gestores, em qualquer tela, pensadas junto com a LGPD.</p>
          </div>
        </section>

        <section className="ss-gold">
          <div className="ss-wrap ss-gold-inner">
            <p className="rv">O agente propõe.</p>
            <p className="rv">Você decide.</p>
            <p className="rv ss-gold-lede">Nenhuma escrita no ERP, pagamento ou publicação acontece sem um registro de aprovação.</p>
          </div>
        </section>

        <section className="ss-section">
          <div className="ss-wrap ss-stack">
            <div className="rv ss-heading">
              <span className="ss-eyebrow">As regras</span>
              <h2>Oito regras que nenhum gestor quebra</h2>
            </div>
            <div className="ss-rules">
              {RULES.map(([icon, title, text]) => (
                <div key={title} className="rv">
                  <div className="ss-rule lift">
                    <span className="ss-rule-icon">
                      <Icon name={icon} />
                    </span>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="ss-section ss-paper">
          <div className="ss-wrap ss-split">
            <div className="rv ss-split-text">
              <span className="ss-eyebrow">Na prática</span>
              <h2>Todo número vem com a origem</h2>
              <p>Abaixo do valor, você vê a porta de entrada do dado, o sistema, o período e quando foi carregado.</p>
            </div>
            <div className="zoom ss-example">
              <div className="ss-kpi">
                <span className="ss-kpi-label">Caixa hoje</span>
                <strong>R$ 62.000</strong>
                <span className="ss-kpi-pill">Acima do mínimo</span>
                <span className="ss-kpi-target">Mínimo: R$ 20.000</span>
              </div>
              <div className="ss-source">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <ellipse cx="12" cy="5" rx="8" ry="3" />
                  <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
                </svg>
                <strong>Dado nativo</strong>
                <span>ERP · 03/12 · carga 04/12 08:00</span>
              </div>
              <span className="ss-note">Exemplo com dados fictícios</span>
            </div>
          </div>
        </section>

        <section className="ss-section">
          <div className="ss-wrap ss-lgpd rv">
            <div className="ss-lgpd-title">
              <span className="ss-eyebrow">LGPD</span>
              <h2>Os dados são da sua empresa</h2>
            </div>
            <div className="ss-lgpd-body">
              <p>A sua empresa é a controladora dos dados. A EC11, operadora do PENN, só trata o que o contrato permite, com registro de quem acessou o quê.</p>
              <p>O registro de auditoria não pode ser alterado nem apagado, e as credenciais das integrações ficam guardadas com criptografia.</p>
            </div>
          </div>
        </section>
      </main>
      <SiteCta />
      <SiteFooter />
    </div>
  );
}
