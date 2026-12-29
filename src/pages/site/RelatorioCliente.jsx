// Relatórios do pré-diagnóstico no layout escuro da EC11 (prompt "Pré-diagnóstico PENN" e modelo da Zadok):
// o do consultor (8 páginas, só no console da EC11) é desenhado aqui; o do cliente, em RelatorioLeitura.jsx. O conteúdo vem pronto
// do servidor (domain/relatorioPreDiagnostico.js); aqui só se desenha. "Baixar PDF" usa a impressão do navegador, com
// uma página A4 em retrato por folha e o nome de arquivo no padrão da EC11.
import RelatorioLeitura from './RelatorioLeitura.jsx';
import './relatorio.css';

function Pagina({ n, total, children, className = '', rodape }) {
  return (
    <section className={`rel-pagina ${className}`} aria-label={`Página ${n} de ${total}`}>
      <div className="rel-corpo">{children}</div>
      <footer className="rel-rodape">
        <span>
          {rodape.lgpd}
          <br />
          {rodape.contato}
        </span>
        <span>
          {n} / {total}
        </span>
      </footer>
    </section>
  );
}

const Faixa = ({ children }) => <h2 className="rel-faixa">{children}</h2>;

function Tabela({ colunas, linhas, className = '' }) {
  return (
    <table className={`rel-tabela ${className}`}>
      <thead>
        <tr>
          {colunas.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {linhas.map((l, i) => (
          <tr key={i}>
            {l.map((v, k) => (
              <td key={k}>{v}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Capa({ capa, rodape, total }) {
  return (
    <Pagina n={1} total={total} className="rel-capa" rodape={rodape}>
      <div className="rel-capa-fio" />
      <span className="rel-kicker">{capa.kicker}</span>
      <h1>{capa.empresa}</h1>
      <p className="rel-sub">{capa.subtitulo}</p>
      {capa.selo && <span className="rel-selo">{capa.selo}</span>}
      <p className="rel-manchete">{capa.manchete}</p>
      <div className="rel-tiles">
        {capa.tiles.map(([rotulo, valor]) => (
          <div key={rotulo} className={capa.alerta === 'divergencia' && rotulo === 'Divergência' ? 'alerta' : ''}>
            <span>{rotulo}</span>
            <b>{valor}</b>
          </div>
        ))}
      </div>
      <div className="rel-preparado">
        {capa.preparadoPara && <p>{/^Respondente/.test(capa.preparadoPara) ? capa.preparadoPara : `Preparado para: ${capa.preparadoPara}`}</p>}
        <p className="rel-site">{rodape.site}</p>
      </div>
    </Pagina>
  );
}

function Acoes({ arquivo, texto }) {
  // A folha A4 em retrato entra por último no <head>: o painel tem um @page em paisagem no mesmo pacote de CSS.
  function baixar() {
    const antes = document.title;
    const folha = document.createElement('style');
    folha.textContent = '@page { size: 210mm 297mm; margin: 0; }';
    document.head.appendChild(folha);
    document.title = arquivo;
    window.print();
    setTimeout(() => {
      document.title = antes;
      folha.remove();
    }, 500);
  }
  return (
    <div className="rel-acoes">
      <span>{texto}</span>
      <button type="button" className="ss-btn ss-btn-gold btn" onClick={baixar}>
        Baixar PDF
      </button>
    </div>
  );
}

export default function RelatorioCliente({ doc, onComplemento, complemento, onAceite, texto }) {
  if (!doc) return null;
  if (doc.tipo === 'consultor') return <RelatorioConsultor doc={doc} />;
  const aceite = doc.proximo.aceite;
  const iniciar = onAceite && doc.proximo.semana && (
    <>
      <h3>{aceite.titulo}</h3>
      <p>{aceite.texto}</p>
      <p className="r2-nota">O cartão é cadastrado num ambiente de pagamento seguro (Stripe). Para cancelar, use o botão "Gerenciar assinatura", em Conta › Assinatura, dentro do app.</p>
      <button type="button" className="ss-btn ss-btn-gold btn" style={{ marginTop: 20 }} onClick={onAceite}>
        {aceite.botao}
      </button>
    </>
  );
  return <RelatorioLeitura doc={doc} texto={texto} logo={{ escuro: '/marca/ec11-escuro.png', claro: '/marca/ec11.png' }} botao="ss-btn ss-btn-gold btn" onComplemento={onComplemento} complemento={complemento} fecho={iniciar} />;
}

// Relatório do consultor: 8 páginas, com códigos, só no console da EC11.
export function RelatorioConsultor({ doc }) {
  const { capa, divergencia, matriz, numeros, achado, degustacao, erros, aprendizado, rodape } = doc;
  const T = 8;
  return (
    <div className="rel">
      <Acoes arquivo={doc.arquivo} texto="Relatório do consultor: uso interno da EC11, não vai para o cliente." />
      <Capa capa={capa} rodape={rodape} total={T} />

      <Pagina n={2} total={T} rodape={rodape}>
        <Faixa>Divergência registrada</Faixa>
        <Tabela colunas={['Campo', 'Registro']} linhas={divergencia.linhas} />
        <p className={`rel-caixa ${/^Sem divergência/.test(divergencia.fecho) ? '' : 'rel-caixa-alerta'}`}>{divergencia.fecho}</p>
      </Pagina>

      <Pagina n={3} total={T} rodape={rodape}>
        <Faixa>Matriz de dores</Faixa>
        {matriz.linhas.length ? <Tabela className="rel-tabela-densa" colunas={matriz.colunas} linhas={matriz.linhas} /> : <p className="rel-texto">{matriz.vazio}</p>}
        {matriz.frentes.length > 0 && (
          <>
            <h3 className="rel-subtitulo">Frentes do bloco com lacuna</h3>
            <Tabela className="rel-tabela-densa" colunas={['Frente', 'Evidência', 'Custa hoje e teria de mudar']} linhas={matriz.frentes.slice(0, 5)} />
          </>
        )}
      </Pagina>

      <Pagina n={4} total={T} rodape={rodape}>
        <Faixa>{numeros.titulo}</Faixa>
        <Tabela colunas={['Número pedido', 'Resposta', 'Situação']} linhas={numeros.linhas.map(([a, b, c]) => [a, b, <span className={c === 'sem número' ? 'rel-ruim' : 'rel-bom'}>{c}</span>])} />
        <p className="rel-caixa">
          {numeros.ausentes} número{numeros.ausentes === 1 ? '' : 's'} ausente{numeros.ausentes === 1 ? '' : 's'}. Calibragem: {numeros.estagio}
        </p>
      </Pagina>

      <Pagina n={5} total={T} rodape={rodape}>
        <Faixa>O achado silencioso</Faixa>
        <div className="rel-achado">
          <h3>{achado.titulo}</h3>
          {achado.notas.length > 0 && (
            <ul className="rel-chips">
              {achado.notas.map(([k, v]) => (
                <li key={k}>
                  <span>{k}</span> {v}
                </li>
              ))}
            </ul>
          )}
          {achado.paragrafos.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      </Pagina>

      <Pagina n={6} total={T} rodape={rodape}>
        <Faixa>Degustação de 7 dias — {degustacao.area}</Faixa>
        <Tabela colunas={['O que se executa', 'KPI (um só)']} linhas={[[degustacao.executa, degustacao.kpi]]} />
        <Tabela className="rel-momentos" colunas={['Momento', 'O que acontece']} linhas={degustacao.momentos} />
        <div className="rel-caixa">
          <h3>O que esta degustação não é</h3>
          <p>{degustacao.naoE}</p>
          <p>
            <b>Depois da degustação:</b> {degustacao.encaminhamento}
          </p>
        </div>
      </Pagina>

      <Pagina n={7} total={T} rodape={rodape}>
        <Faixa>O que o instrumento errou</Faixa>
        {erros.length ? (
          <ul className="rel-lista">
            {erros.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        ) : (
          <p className="rel-texto">Nada a registrar: a área marcada, a dor declarada e os números estão coerentes.</p>
        )}
        <div className="rel-caixa">
          <h3>Frentes da área {degustacao.area} (definição fechada)</h3>
          <ul className="rel-lista">
            {degustacao.frentes.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      </Pagina>

      <Pagina n={8} total={T} rodape={rodape}>
        <Faixa>Linha de aprendizado e próximos passos</Faixa>
        <Tabela className="rel-tabela-densa" colunas={['Campo', 'Valor']} linhas={aprendizado.campos} />
        <div className="rel-caixa">
          <h3>Próximos passos</h3>
          <ol className="rel-lista">
            {aprendizado.proximos.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </div>
      </Pagina>
    </div>
  );
}
