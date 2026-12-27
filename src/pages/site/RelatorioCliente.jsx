// Relatório do cliente do pré-diagnóstico: as 6 páginas do modelo da EC11, no layout escuro (handover de 26/12/2026).
// O conteúdo vem pronto do servidor (domain/relatorioPreDiagnostico.js); aqui só se desenha. "Baixar PDF" usa a
// impressão do navegador, com uma página A4 por folha e o nome de arquivo no padrão da EC11.
import './relatorio.css';

function Pagina({ n, children, className = '', rodape }) {
  return (
    <section className={`rel-pagina ${className}`} aria-label={`Página ${n} de 6`}>
      <div className="rel-corpo">{children}</div>
      <footer className="rel-rodape">
        <span>
          {rodape.lgpd}
          <br />
          {rodape.contato}
        </span>
        <span>{n} / 6</span>
      </footer>
    </section>
  );
}

const Faixa = ({ children }) => <h2 className="rel-faixa">{children}</h2>;

export default function RelatorioCliente({ doc, onComplemento, complemento, onAceite }) {
  if (!doc) return null;
  const { capa, leitura, diagnostico, achado, areas, bonus, rodape } = doc;
  // A folha A4 em retrato entra por último no <head>: o painel tem um @page em paisagem no mesmo pacote de CSS.
  function baixar() {
    const antes = document.title;
    const folha = document.createElement('style');
    folha.textContent = '@page { size: 210mm 297mm; margin: 0; }';
    document.head.appendChild(folha);
    document.title = doc.arquivo;
    window.print();
    setTimeout(() => {
      document.title = antes;
      folha.remove();
    }, 500);
  }
  return (
    <div className="rel">
      <div className="rel-acoes">
        <span>Seu relatório está pronto. Você pode ler aqui ou baixar em PDF.</span>
        <button type="button" className="ss-btn ss-btn-gold btn" onClick={baixar}>
          Baixar PDF
        </button>
      </div>

      <Pagina n={1} className="rel-capa" rodape={rodape}>
        <div className="rel-capa-fio" />
        <span className="rel-kicker">{capa.kicker}</span>
        <h1>{capa.empresa}</h1>
        <p className="rel-sub">{capa.subtitulo}</p>
        {capa.selo && <span className="rel-selo">{capa.selo}</span>}
        <p className="rel-manchete">{capa.manchete}</p>
        <div className="rel-tiles">
          {capa.tiles.map(([rotulo, valor]) => (
            <div key={rotulo}>
              <span>{rotulo}</span>
              <b>{valor}</b>
            </div>
          ))}
        </div>
        <div className="rel-preparado">
          {capa.preparadoPara && <p>Preparado para: {capa.preparadoPara}</p>}
          <p className="rel-site">{rodape.site}</p>
        </div>
      </Pagina>

      <Pagina n={2} rodape={rodape}>
        <Faixa>Leitura executiva</Faixa>
        {leitura.nota && <p className="rel-nota">{leitura.nota}</p>}
        {leitura.paragrafos.map((p, i) => (
          <p key={i} className="rel-texto">
            {p}
          </p>
        ))}
      </Pagina>

      <Pagina n={3} rodape={rodape}>
        <Faixa>Diagnóstico</Faixa>
        <table className="rel-tabela">
          <thead>
            <tr>
              {diagnostico.colunas.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {diagnostico.linhas.map((l, i) => (
              <tr key={i}>
                <td>{l.frente}</td>
                <td>
                  {l.declarou}
                  {l.quem && <small> — {l.quem}</small>}
                </td>
                <td>
                  Custa hoje: {l.custa} Teria de mudar: {l.mudar}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="rel-nota">{diagnostico.nota}</p>
      </Pagina>

      <Pagina n={4} rodape={rodape}>
        <Faixa>O achado</Faixa>
        <div className="rel-achado">
          <h3>{achado.titulo}</h3>
          {achado.paragrafos.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
        {achado.oQueMuda && <p className="rel-caixa">{achado.oQueMuda}</p>}
      </Pagina>

      <Pagina n={5} rodape={rodape}>
        <Faixa>As quatro áreas do Penn App</Faixa>
        {areas.faltaUmPasso && (
          <div className="rel-falta">
            <h3>Falta um passo</h3>
            <p>{areas.faltaUmPasso.texto}</p>
            {complemento ||
              (onComplemento && (
                <button type="button" className="rel-botao" onClick={onComplemento}>
                  Responder o complemento {areas.faltaUmPasso.nome} →
                </button>
              ))}
          </div>
        )}
        <p className="rel-caixa">{areas.texto}</p>
        <div className="rel-cards">
          {areas.cards.map((c) => (
            <article key={c.id} className={c.trava ? 'trava' : ''}>
              <h3>{c.titulo}</h3>
              <p>{c.texto}</p>
            </article>
          ))}
        </div>
        <p className="rel-fecho">{areas.fecho}</p>
      </Pagina>

      <Pagina n={6} rodape={rodape}>
        <span className="rel-kicker">{bonus.kicker}</span>
        <Faixa>{bonus.titulo}</Faixa>
        <p className="rel-texto">{bonus.texto}</p>
        <table className="rel-tabela rel-momentos">
          <thead>
            <tr>
              <th scope="col">Momento</th>
              <th scope="col">O que acontece</th>
            </tr>
          </thead>
          <tbody>
            {bonus.momentos.map(([quando, o]) => (
              <tr key={quando}>
                <td>{quando}</td>
                <td>{o}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="rel-caixa">
          <h3>O que esta degustação não é</h3>
          <p>{bonus.naoE}</p>
        </div>
        {bonus.aceite.link && (
          <div className="rel-aceite">
            <h3>{bonus.aceite.titulo}</h3>
            <p className="rel-texto">{bonus.aceite.texto}</p>
            <a className="rel-botao" href={bonus.aceite.link} target="_blank" rel="noopener noreferrer" onClick={onAceite}>
              {bonus.aceite.botao}
            </a>
            <p className="rel-nota">
              WhatsApp {bonus.aceite.numero} · Se o botão não abrir: {bonus.aceite.link}
            </p>
          </div>
        )}
      </Pagina>
    </div>
  );
}
