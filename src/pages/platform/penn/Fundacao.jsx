// Fundação: implantação em 30 dias e as duas travas (fonte de dados aprovada e mapa de responsáveis).
// Os passos mostram o estado real da empresa na plataforma; o que é da onda 2 aparece como pendente.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { LoadingRows } from '../common.jsx';
import { Pill } from './ui.jsx';
import Dados from './Dados.jsx';
import { podeAbrir } from '../menu.js';

export default function Fundacao({ user, notify }) {
  const [d, setD] = useState(null);
  const load = useCallback(() => {
    Promise.all([api('/people'), api('/directives'), api('/penn'), api('/integrations').catch(() => ({ providers: [] })), api('/fundacao/status')]).then(([p, dir, penn, integ, st]) =>
      setD({ people: p.people, directives: dir.directives, penn, integrations: integ.providers.filter((x) => x.connected), st }),
    );
  }, []);
  useEffect(load, [load]);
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
    { title: 'Triagem de 17 perguntas', text: 'Perguntas de implantação; o conteúdo vem da trilha da EC11', status: <Pill tone="gold">Aguarda EC11</Pill> },
    { title: 'De-para do plano de contas', text: `${d.st.dePara} conta(s) apontando para as categorias das fórmulas`, status: <Pill tone={d.st.dePara ? 'ok' : 'neutral'}>{d.st.dePara ? 'Iniciado' : 'Não iniciado'}</Pill> },
    {
      title: 'Primeira carga auditada e aprovada',
      text: d.st.pendenciasAbertas
        ? `${d.st.pendenciasAbertas} pendência(s) aguardando decisão`
        : d.st.cargasPendentes
          ? `${d.st.cargasPendentes} leitura(s) esperando aprovação em Dados, abaixo`
          : 'Período e total conferidos antes de liberar relatórios',
      status: <Pill tone={d.st.travas.fonte ? 'ok' : 'warn'}>{d.st.travas.fonte ? 'Feito' : 'Falta'}</Pill>,
    },
    {
      title: 'ERP conectado',
      text: !d.st.erp
        ? 'Nenhum ERP conectado. Conecte em Dados, abaixo, ou use a planilha padronizada.'
        : `${d.st.erp.sistema} conectado${d.st.erp.aprovado ? ' e aprovado' : '; falta aprovar a fonte em Dados, abaixo'}${d.st.erp.ultimaLeitura ? ' · já leu pelo menos um mês' : ' · nenhum mês lido ainda'}`,
      status: <Pill tone={!d.st.erp ? 'neutral' : d.st.erp.aprovado ? 'ok' : 'warn'}>{!d.st.erp ? 'Não conectado' : d.st.erp.aprovado ? 'Conectado' : 'Falta aprovar'}</Pill>,
    },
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
            <Pill tone={d.st.travas.fonte ? 'ok' : 'gold'}>{d.st.travas.fonte ? 'Liberada' : 'Falta aprovar'}</Pill>
          </div>
          <p className="muted">Sem fonte de dados aprovada e uma carga auditada, nenhum relatório financeiro é gerado (RN-14).</p>
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Trava 2 · Mapa de responsáveis</h2>
            <Pill tone={mapOk ? 'ok' : 'gold'}>{mapOk ? 'Completo' : 'Falta completar'}</Pill>
          </div>
          <p className="muted">Sem mapa de responsáveis, a cobrança não sabe a quem escalar. Cada pessoa precisa de cargo e superior imediato.</p>
          {podeAbrir(user, '/app/equipe') && (
            <Link to="/app/equipe" className="btn btn-secondary">
              Completar mapa
            </Link>
          )}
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
      <h2 className="psection-title">Dados da empresa</h2>
      {d.st.dados?.ler ? (
        <Dados user={user} notify={notify} onChange={load} podeAgir={d.st.dados.agir} />
      ) : (
        <section className="panel">
          <p className="muted">Fontes, cargas e pendências do financeiro ficam com quem responde pela área Financeiro.</p>
        </section>
      )}
    </>
  );
}
