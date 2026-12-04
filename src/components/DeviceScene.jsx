// Cena da tela de login: MacBook com o painel do PENN App e o iPhone na frente, de lado (dados de exemplo).
// A cena é desenhada em tamanho fixo e escalada para caber no painel, sem distorcer os textos.
import { useEffect, useRef, useState } from 'react';
import { PhoneScreen } from './PhoneMockup.jsx';
import macbook from '../assets/devices/macbook.webp';
import iphone from '../assets/devices/iphone-frame.webp';
import iphoneEdge from '../assets/devices/iphone-edge.webp';
import { PennSymbol } from './Penn.jsx';

const W = 780;
const H = 500;

// Fotos dos aparelhos (fundo transparente). A tela do PENN é desenhada em tamanho de projeto
// e encaixada, em escala, exatamente sobre a área da tela de cada foto.
const MAC = { w: 640, ratio: 1193 / 2000, screen: { x: 274 / 2000, y: 66 / 1193, w: 1485 / 2000, h: 968 / 1193 }, design: 640 };
// Espessura do iPhone: camadas da silhueta empilhadas atrás da frente (dá a lateral em 3D).
const EDGE_LAYERS = 14;
const EDGE_STEP = 1.2;
// A foto do iPhone tem a tela recortada; o conteúdo fica por baixo da moldura e nunca passa da borda.
const PHONE = { w: 290, ratio: 999 / 700, screen: { x: 146 / 700, y: 52 / 999, w: 408 / 700, h: 894 / 999 }, design: 300 };

function Device({ spec, src, className, edge, children }) {
  const h = spec.w * spec.ratio;
  const area = { left: spec.w * spec.screen.x, top: h * spec.screen.y, width: spec.w * spec.screen.w, height: h * spec.screen.h };
  const scale = area.width / spec.design;
  return (
    <div className={`device ${className}`} style={{ width: spec.w, height: h }}>
      {edge &&
        Array.from({ length: EDGE_LAYERS }, (_, i) => (
          <img
            key={i}
            src={edge}
            alt=""
            className={`device-edge${i === EDGE_LAYERS - 1 ? ' last' : ''}`}
            style={{ transform: `translateZ(${-(i + 1) * EDGE_STEP}px)` }}
            draggable="false"
          />
        ))}
      <div className="device-screen" style={area}>
        <div className="device-canvas" style={{ width: spec.design, height: area.height / scale, transform: `scale(${scale})` }}>
          {children}
        </div>
      </div>
      <img src={src} alt="" className="device-photo" draggable="false" />
    </div>
  );
}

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
        <Device spec={MAC} src={macbook} className="device-mac">
          <MacScreen />
        </Device>
        <Device spec={PHONE} src={iphone} edge={iphoneEdge} className="device-phone">
          <PhoneScreen />
        </Device>
      </div>
      <figcaption>Dados de exemplo</figcaption>
    </figure>
  );
}
