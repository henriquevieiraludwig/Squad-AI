// Página "Gestores" do site do PENN App (design "PENN App · Site", página 2).
import { Link } from 'react-router-dom';
import { SitePage, SiteHero, Marquee, Ico, PRE_DIAGNOSTICO, VER_APP } from './SiteChrome.jsx';
import { GESTORES_SITE, GestorTag, Interlocutor } from './Home.jsx';

const PROXIMOS = ['Gerente Comercial', 'Gerente de RH', 'Gerente Operacional', 'Estoque e Compras', 'Gerente Fiscal', 'Gerente Jurídico', 'Compliance'];

function LevelBadge({ level, label, limit }) {
  return (
    <div className="ss-level">
      <span className="ss-level-dashes" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <i key={i} className={i <= level ? 'on' : ''} />
        ))}
      </span>
      <span>
        Nível {level} · {label}
      </span>
      {limit && <small>Limite: {limit}</small>}
    </div>
  );
}

export default function Gestores() {
  return (
    <SitePage title="PENN App · Gestores">
      <SiteHero eyebrow="Gestores" title="Uma equipe de gestão que não para." lede="Cada gestor de IA cuida de uma frente da empresa, com limites claros. Você conversa com um só, o PENN, e decide o que sai.">
        <div className="ss-hero-ctas a-up d2">
          <Link to={PRE_DIAGNOSTICO} className="ss-btn ss-btn-gold btn">
            Fazer o Pré-Diagnóstico grátis
          </Link>
          <Link to={VER_APP} className="ss-btn ss-btn-outline-light btn">
            Ver o app funcionando
          </Link>
        </div>
      </SiteHero>

      <Marquee items={['Uma memória da empresa', 'Nada sai sem a sua decisão', 'Um interlocutor', 'Seis especialistas']} />

      <section className="ss-section ss-paper">
        <div className="ss-wrap ss-stack ss-stack-tight">
          <Interlocutor />
          {GESTORES_SITE.map((g, k) => (
            <div key={g.id} className={`ss-grow rv ${k % 2 ? 'ss-grow-flip' : ''}`}>
              <div className="ss-grow-main">
                <GestorTag id={g.id} role={g.role} />
                <h2>{g.title}</h2>
                <p>{g.text}</p>
                <ul>
                  {g.items.map((it) => (
                    <li key={it}>
                      <Ico name="check" size={16} />
                      {it}
                    </li>
                  ))}
                </ul>
              </div>
              <aside className="ss-grow-never">
                <span className="ss-eyebrow-gold">O que nunca faz sozinho</span>
                <strong>{g.never}</strong>
                <LevelBadge level={g.level} label={g.levelLabel} limit={g.limit} />
              </aside>
            </div>
          ))}
        </div>
      </section>

      <section className="ss-next">
        <div className="ss-wrap ss-next-inner rv">
          <span className="ss-eyebrow-gold">Próximas fases</span>
          <h2>A equipe cresce com a sua empresa</h2>
          <p>Novos gestores estão no planejamento. As datas ainda serão definidas.</p>
          <ul>
            {PROXIMOS.map((n) => (
              <li key={n}>
                <Ico name="sparkle" size={16} />
                {n}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </SitePage>
  );
}
