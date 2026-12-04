// iPhone com a tela inicial do PENN App no celular (arte da tela de login; dados de exemplo).
import { PennSymbol } from './Penn.jsx';

const KPIS = [
  { label: 'Faturamento ontem', value: 'R$ 14.320', delta: '▲ +4,1%', tone: 'ok' },
  { label: 'Pedidos', value: '212', delta: '▲ +6', tone: 'ok' },
  { label: 'Ticket médio', value: 'R$ 67,55', delta: '▼ -3,5% da meta', tone: 'warn' },
  { label: 'Caixa hoje', value: 'R$ 62.000', delta: 'Acima do mínimo', tone: 'ok' },
];

export default function PhoneMockup({ bare = false }) {
  return (
    <figure className={`phone ${bare ? 'phone-bare' : ''}`} aria-label="Tela inicial do PENN App no celular, com dados de exemplo">
      <div className="phone-frame">
        <div className="phone-screen">
          <div className="phone-status" aria-hidden="true">
            <span>9:41</span>
            <span className="phone-island" />
            <span className="phone-icons">
              <i />
              <i />
              <i />
            </span>
          </div>
          <header className="phone-head">
            <PennSymbol size={24} ink="#0B0F14" />
            <div>
              <strong>Bom dia, Marina</strong>
              <span>Sexta, 4 de dezembro</span>
            </div>
          </header>
          <div className="phone-body">
            <div className="phone-kpis">
              {KPIS.map((k) => (
                <div key={k.label} className={`phone-kpi tone-${k.tone}`}>
                  <span>{k.label}</span>
                  <strong>{k.value}</strong>
                  <em>{k.delta}</em>
                </div>
              ))}
            </div>
            <p className="phone-source">Dado nativo · ERP · 03/12</p>
            <div className="phone-card">
              <b>Esperando você (2)</b>
              <div className="phone-row">
                <span>
                  Pagamentos da semana
                  <small>R$ 38.940</small>
                </span>
                <i className="phone-pill gold">Decidir</i>
              </div>
              <div className="phone-row">
                <span>
                  Despesa de combustível
                  <small>R$ 312,40</small>
                </span>
                <i className="phone-pill gold">Decidir</i>
              </div>
            </div>
            <div className="phone-card">
              <b>Vencidos (2)</b>
              <div className="phone-row">
                <span>
                  Alvará sanitário
                  <small>Rafael</small>
                </span>
                <i className="phone-pill danger">D+3</i>
              </div>
              <div className="phone-row">
                <span>
                  Extrato de novembro
                  <small>Júlia</small>
                </span>
                <i className="phone-pill warn">D+1</i>
              </div>
            </div>
          </div>
          <nav className="phone-tabs" aria-hidden="true">
            <span>
              <svg viewBox="0 0 24 24">
                <path d="M4 5h16v11H8l-4 4z" />
              </svg>
              Chat
            </span>
            <span className="on">
              <svg viewBox="0 0 24 24">
                <path d="M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5" />
              </svg>
              Início
            </span>
            <span>
              <svg viewBox="0 0 24 24">
                <path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17M10 6h11M10 12h11M10 18h11" />
              </svg>
              Meu ToDo
            </span>
          </nav>
        </div>
      </div>
      {!bare && <figcaption>Dados de exemplo</figcaption>}
    </figure>
  );
}
