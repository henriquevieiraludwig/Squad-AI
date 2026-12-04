// Fundação: implantação em 30 dias e as duas travas (fonte de dados aprovada e mapa de responsáveis).
// Os passos mostram o estado real da empresa na plataforma; o que é da onda 2 aparece como pendente.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { LoadingRows } from '../common.jsx';
import { Pill } from './ui.jsx';

export default function Fundacao() {
  const [d, setD] = useState(null);
  useEffect(() => {
    Promise.all([api('/people'), api('/directives'), api('/penn'), api('/integrations').catch(() => ({ providers: [] }))]).then(([p, dir, penn, integ]) =>
      setD({ people: p.people, directives: dir.directives, penn, integrations: integ.providers.filter((x) => x.connected) }),
    );
  }, []);
  if (!d) return <LoadingRows rows={5} />;

  const noSuperior = d.people.filter((p) => !p.superiorId && p.role !== 'owner');
  const noTitle = d.people.filter((p) => !p.jobTitle);
  const mapOk = noSuperior.length === 0 && noTitle.length === 0 && d.people.length > 1;
  const steps = [
    { title: 'Empresa cadastrada', text: 'Ambiente próprio e isolado da empresa', status: <Pill tone="ok">Feito</Pill> },
    {
      title: 'Mapa de responsáveis',
      text: `${d.people.length} pessoa(s); ${noSuperior.length} sem superior imediato; ${noTitle.length} sem cargo`,
      status: <Pill tone={mapOk ? 'ok' : 'warn'}>{mapOk ? 'Completo' : 'Incompleto'}</Pill>,
    },
    { title: 'Diretrizes do dono', text: `${d.directives.length} diretriz(es) permanente(s)`, status: <Pill tone={d.directives.length ? 'ok' : 'neutral'}>{d.directives.length ? 'Iniciado' : 'Não iniciado'}</Pill> },
    { title: 'PENN informal', text: `${d.penn.total}% completo; faltam ${d.penn.missing} capítulo(s)`, status: <Pill tone={d.penn.total >= 60 ? 'ok' : d.penn.total ? 'warn' : 'neutral'}>{d.penn.total}%</Pill> },
    { title: 'Ferramentas conectadas', text: d.integrations.length ? d.integrations.map((i) => i.name).join(', ') : 'Nenhuma ainda', status: <Pill tone={d.integrations.length ? 'ok' : 'neutral'}>{d.integrations.length}</Pill> },
    { title: 'Triagem de 17 perguntas', text: 'Onda 2: perguntas de implantação, com respostas vindas do Pré-Diagnóstico para confirmar', status: <Pill tone="gold">Onda 2</Pill> },
    { title: 'ERP conectado (VHSYS ou STI3)', text: 'Onda 2: depende do teste das APIs do ERP (pré-requisito P2)', status: <Pill tone="gold">Onda 2</Pill> },
    { title: 'De-para do plano de contas e centros de custo', text: 'Onda 2: mapeamento por família de ERP, verificado antes de prometer', status: <Pill tone="gold">Onda 2</Pill> },
    { title: 'Auditoria da primeira carga', text: 'Onda 2: soma dos centros confere com o total antes de liberar relatórios', status: <Pill tone="gold">Onda 2</Pill> },
  ];

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <h1>Fundação</h1>
          <p>Implantação da empresa no PENN e as duas travas que protegem a gestão</p>
        </div>
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>Implantação em 30 dias</h2>
        </div>
        <ol className="ppdca">
          <li className="is-on">
            <strong>Plan</strong>
            <span>Dias 1 a 3</span>
          </li>
          <li>
            <strong>Do</strong>
            <span>Dias 4 a 15</span>
          </li>
          <li>
            <strong>Check</strong>
            <span>Dias 16 a 25</span>
          </li>
          <li>
            <strong>Act</strong>
            <span>Dias 26 a 30</span>
          </li>
        </ol>
      </section>
      <div className="pgrid2">
        <section className="panel">
          <div className="panel-head">
            <h2>Trava 1 · Fonte de dados</h2>
            <Pill tone="gold">Falta aprovar</Pill>
          </div>
          <p className="muted">Sem fonte de dados aprovada, nenhum relatório financeiro é gerado (RN-14). Chega na onda 2: ERP, planilha padronizada ou PDF.</p>
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Trava 2 · Mapa de responsáveis</h2>
            <Pill tone={mapOk ? 'ok' : 'gold'}>{mapOk ? 'Completo' : 'Falta completar'}</Pill>
          </div>
          <p className="muted">Sem mapa de responsáveis, a cobrança não sabe a quem escalar. Cada pessoa precisa de cargo e superior imediato.</p>
          <Link to="/app/equipe" className="btn btn-secondary">
            Completar mapa
          </Link>
        </section>
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>Passos</h2>
        </div>
        <ul className="plist">
          {steps.map((s) => (
            <li key={s.title} className="prow">
              <div>
                <strong>{s.title}</strong>
                <span className="muted">{s.text}</span>
              </div>
              {s.status}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
