// Relatório do cliente (modelo 2): 4 páginas e o anexo com as respostas. O conteúdo vem pronto da API; aqui só se
// desenha. Na tela é uma página que se adapta ao celular; na impressão, uma versão clara em A4, em fluxo normal (sem
// altura fixa nem corte), para sair igual no Safari, no Chrome e no celular.
// O mesmo arquivo existe no site oficial (Penn-app-site, src/components/pre-diagnostico/Relatorio.jsx). Se mudar aqui,
// leve para lá.
import { useState } from 'react';
import './relatorio-leitura.css';

const BARRAS = { alta: 3, media: 2, baixa: 1 };
const Gravidade = ({ p }) => (
  <span className={`r2-grav r2-${p.gravidade}`}>
    <i aria-hidden="true">{[1, 2, 3].map((n) => <b key={n} className={n <= BARRAS[p.gravidade] ? 'on' : ''} />)}</i>
    Gravidade {p.gravidadeNome.toLowerCase()}
  </span>
);

function imprimir(arquivo) {
  const antes = document.title;
  const folha = document.createElement('style');
  folha.textContent = '@page { size: A4 portrait; margin: 14mm; }';
  document.head.appendChild(folha);
  document.title = arquivo;
  window.print();
  // O Safari devolve o controle antes de montar o PDF: só desfaz depois da impressão.
  const desfaz = () => ((document.title = antes), folha.remove());
  window.addEventListener('afterprint', desfaz, { once: true });
  setTimeout(desfaz, 60000);
}

// logo: { escuro, claro }. acao: botão curto depois dos pontos cegos. fecho: a chamada principal do próximo passo.
export default function RelatorioLeitura({ doc, logo, acao, fecho, complemento, onComplemento, privacidade = '/privacidade', botao = 'botao', texto = 'Seu relatório está pronto. Você pode ler aqui ou baixar em PDF.' }) {
  const [respostas, setRespostas] = useState(false);
  const { capa, pontos, tambem, caminho, proximo, anexo, rodape } = doc;
  return (
    <div className="r2">
      <div className="r2-acoes">
        <span>{texto}</span>
        <button type="button" className="r2-baixar" onClick={() => imprimir(doc.arquivo)}>Baixar PDF</button>
      </div>

      <section className="r2-folha r2-capa" aria-label="Resumo">
        <header className="r2-marca">
          {logo && <img className="r2-logo-escuro" src={logo.escuro} alt="EC11 Inteligência Estratégica" width="203" height="145" />}
          {logo && <img className="r2-logo-claro" src={logo.claro} alt="" width="203" height="145" />}
          <p>Pré-diagnóstico feito pela EC11. O PENN App é o ecossistema de gestão da EC11.</p>
        </header>
        <p className="r2-empresa"><b>{capa.empresa}</b><span>{capa.subtitulo}</span><span>{capa.perfil}</span></p>
        <h1>{capa.manchete}</h1>
        <p className="r2-resumo">{capa.resumo}</p>
        {capa.selo && <p className="r2-selo">{capa.selo}</p>}
        <ul className="r2-lista">
          {pontos.map((p) => (
            <li key={p.titulo}>
              <Gravidade p={p} />
              <div><h2>{p.titulo}</h2><p>Você disse: {p.provas[0].texto}</p></div>
            </li>
          ))}
        </ul>
        {capa.preparadoPara && <p className="r2-para">Preparado para {capa.preparadoPara}</p>}
      </section>

      {pontos.length > 0 && (
        <section className="r2-folha" aria-label="Pontos cegos">
          <h2 className="r2-titulo">O que cada ponto cego provoca e por onde começar</h2>
          {pontos.map((p) => (
            <article key={p.titulo} className="r2-ponto">
              <h3>{p.titulo}</h3>
              <Gravidade p={p} />
              <dl>
                <div className="r2-disse">
                  <dt>O que você disse</dt>
                  {p.provas.map((x) => <dd key={x.sobre}><span>Sobre {x.sobre}:</span> {x.texto}</dd>)}
                </div>
                <div><dt>O que isso provoca</dt><dd>{p.provoca}</dd></div>
                <div><dt>Primeiro passo</dt><dd>{p.passo}</dd></div>
              </dl>
            </article>
          ))}
          {tambem.length > 0 && (
            <div className="r2-tambem">
              <h3>Você também contou</h3>
              <ul>{tambem.map((t) => <li key={t.titulo}><b>{t.titulo}.</b> {t.passo}</li>)}</ul>
            </div>
          )}
          {acao && <div className="r2-tela">{acao}</div>}
        </section>
      )}

      <section className="r2-folha" aria-label="Caminho recomendado">
        <h2 className="r2-titulo">{caminho.titulo}</h2>
        <p className="r2-ponte">{caminho.ponte}</p>
        {caminho.faltaUmPasso && (
          <div className="r2-falta">
            <h3>Falta um passo</h3>
            <p>{caminho.faltaUmPasso.texto}</p>
            {complemento || (onComplemento && <button type="button" className={`${botao} r2-tela`} onClick={onComplemento}>Responder sobre o {caminho.faltaUmPasso.nome}</button>)}
          </div>
        )}
        {caminho.provas.length > 0 && (
          <>
            <h3>O que as suas respostas mostram</h3>
            <ul className="r2-provas">{caminho.provas.map((x) => <li key={x.sobre}><span>Sobre {x.sobre}</span><q>{x.texto.slice(1, -1)}</q><em>{x.estado}</em></li>)}</ul>
          </>
        )}
        <h3>O que fazer primeiro</h3>
        <ol className="r2-passos">{caminho.passos.map((x) => <li key={x}>{x}</li>)}</ol>
        <h3>As áreas da empresa nas suas respostas</h3>
        <ul className="r2-areas">{caminho.areas.map((x) => <li key={x.id} className={`r2-${x.cor}`}><i aria-hidden="true" /><b>{x.nome}</b><span>{x.texto}</span></li>)}</ul>
      </section>

      <section className="r2-folha" aria-label="Próximo passo">
        <h2 className="r2-titulo">{proximo.titulo}</h2>
        <p className="r2-ponte">{proximo.texto}</p>
        {proximo.liga.length > 0 && (
          <>
            <h3>Como isso ajuda no que você contou</h3>
            <ul className="r2-liga">{proximo.liga.map((l) => <li key={l.solucao}><b>{l.dores.join(' e ')}</b><p>{l.solucao}</p></li>)}</ul>
          </>
        )}
        {proximo.semana && (
          <>
            <h3>{proximo.semana.titulo}</h3>
            <dl className="r2-semana">{proximo.semana.momentos.map(([q, t]) => <div key={q}><dt>{q}</dt><dd>{t}</dd></div>)}</dl>
            <p className="r2-nota">{proximo.semana.nota}</p>
          </>
        )}
        {proximo.perguntas.length > 0 && (
          <>
            <h3>O que ainda queremos entender com você</h3>
            <ul className="r2-perguntas">{proximo.perguntas.map((x) => <li key={x}>{x}</li>)}</ul>
          </>
        )}
        {fecho && <div className="r2-tela">{fecho}</div>}
      </section>

      <section className="r2-folha r2-anexo" aria-label="Anexo">
        <h2 className="r2-titulo">{anexo.titulo}</h2>
        <button type="button" className="r2-ver r2-tela" aria-expanded={respostas} onClick={() => setRespostas(!respostas)}>{respostas ? 'Esconder as respostas' : 'Ver as respostas'}</button>
        <div className={respostas ? '' : 'r2-fechado'}>
          <p className="r2-nota">{anexo.nota}</p>
          {anexo.grupos.map((g) => (
            <div key={g.titulo}>
              <h3>{g.titulo}</h3>
              <dl className="r2-respostas">{g.linhas.map(([k, t, e]) => <div key={k}><dt>{k}</dt><dd>{t}</dd><dd className="r2-estado">{e}</dd></div>)}</dl>
            </div>
          ))}
        </div>
        <footer className="r2-rodape">
          <p>{rodape.lgpd} <a href={privacidade} target="_blank" rel="noopener">Política de privacidade</a></p>
          <p>{rodape.contato}</p>
        </footer>
      </section>
    </div>
  );
}
