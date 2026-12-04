// Cena da tela de login: MacBook com o painel do PENN App e o iPhone na frente, de lado (dados de exemplo).
// A cena é desenhada em tamanho fixo e escalada para caber no painel, sem distorcer os textos.
import { useEffect, useRef, useState } from 'react';
import PhoneMockup from './PhoneMockup.jsx';
import { PennSymbol } from './Penn.jsx';

const W = 760;
const H = 560;

const NAV = ['Início', 'Chat', 'Aprovações', 'Financeiro', 'Metas e OKRs', 'Plano de ação', 'Processos', 'Conselho Fiscal', 'Equipe', 'PENN'];
const KPIS = [
  ['Faturamento ontem', 'R$ 14.320', '▲ +4,1% vs. quinta', 'ok'],
  ['Pedidos', '212', '▲ +6 vs. quinta', 'ok'],
  ['Ticket médio', 'R$ 67,55', '▼ -3,5% vs. meta', 'warn'],
  ['Caixa hoje', 'R$ 62.000', 'Acima do mínimo', 'ok'],
];

function MacScreen() {
  return (
    <div className="mac-app">
      <aside className="mac-side">
        <div className="mac-logo">
          <PennSymbol size={12} ink="#0B0F14" />
          <b>PENN</b> <span>App</span>
        </div>
        {NAV.map((n, i) => (
          <span key={n} className={i === 0 ? 'on' : ''}>
            {n}
          </span>
        ))}
      </aside>
      <div className="mac-main">
        <div className="mac-title">
          <div>
            <strong>Bom dia, Marina</strong>
            <span>Sexta, 4 de dezembro · sua lista de hoje</span>
          </div>
          <i>Perguntar ao PENN</i>
        </div>
        <div className="mac-kpis">
          {KPIS.map(([l, v, d, t]) => (
            <div key={l} className={`mac-kpi tone-${t}`}>
              <span>{l}</span>
              <strong>{v}</strong>
              <em>{d}</em>
            </div>
          ))}
        </div>
        <div className="mac-grid">
          <div className="mac-card">
            <div className="mac-card-head">
              <b>Esperando sua decisão (5)</b>
              <i className="dark">Abrir fila</i>
            </div>
            {[
              ['Agenda de pagamentos da semana', 'Gerente Financeiro', 'R$ 38.940'],
              ['Despesa de combustível', 'Notas e Despesas', 'R$ 312,40'],
              ['PDCA: compras de hortifruti', 'Gestor de Projetos', ''],
              ['3 posts da próxima semana', 'Social Media', ''],
            ].map(([t, s, v]) => (
              <div key={t} className="mac-row">
                <span>
                  {t}
                  <small>{s}</small>
                </span>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <div className="mac-col">
            <div className="mac-card">
              <div className="mac-card-head">
                <b>Vencidos (2)</b>
                <i>Ver plano</i>
              </div>
              <div className="mac-row">
                <span>
                  Renovar alvará sanitário
                  <small>Rafael · crítico</small>
                </span>
                <em className="danger">Atrasada D+3</em>
              </div>
              <div className="mac-row">
                <span>
                  Conciliar extrato de novembro
                  <small>Júlia · importante</small>
                </span>
                <em className="warn">Atrasada D+1</em>
              </div>
            </div>
            <div className="mac-card">
              <div className="mac-card-head">
                <b>Metas do trimestre</b>
              </div>
              {[
                ['Recuperar a margem', 47, 'danger'],
                ['Proteger o caixa', 83, 'ok'],
                ['Crescer reservas de fim de ano', 65, 'warn'],
              ].map(([t, p, c]) => (
                <div key={t} className="mac-goal">
                  <span>
                    {t} <b>{p}%</b>
                  </span>
                  <i>
                    <u className={c} style={{ width: `${p}%` }} />
                  </i>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DeviceScene() {
  const box = useRef(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = () => setScale(Math.max(0.3, Math.min(1, (el.clientWidth - 32) / W, (el.clientHeight - 36) / H)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <figure className="scene" ref={box} aria-label="PENN App no computador e no celular, com dados de exemplo">
      <div className="scene-stage" style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale})` }}>
        <div className="mac">
          <div className="mac-lid">
            <div className="mac-cam" aria-hidden="true" />
            <div className="mac-screen">
              <MacScreen />
            </div>
          </div>
          <div className="mac-base" aria-hidden="true">
            <span />
          </div>
        </div>
        <div className="scene-phone">
          <PhoneMockup bare />
        </div>
      </div>
      <figcaption>Dados de exemplo</figcaption>
    </figure>
  );
}
