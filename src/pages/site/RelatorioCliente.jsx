// Relatórios do pré-diagnóstico no layout escuro da EC11 (prompt "Pré-diagnóstico PENN" e modelo da Zadok):
// o do cliente (6 páginas, no fim do site) e o do consultor (8 páginas, só no console da EC11). O conteúdo vem pronto
// do servidor (domain/relatorioPreDiagnostico.js); aqui só se desenha. "Baixar PDF" usa a impressão do navegador, com
// uma página A4 em retrato por folha e o nome de arquivo no padrão da EC11.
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

export default function RelatorioCliente({ doc, onComplemento, complemento, onAceite, texto = 'Seu relatório está pronto. Você pode ler aqui ou baixar em PDF.' }) {
  if (!doc) return null;
  if (doc.tipo === 'consultor') return <RelatorioConsultor doc={doc} />;
  const { capa, leitura, diagnostico, declarado, achado, areas, bonus, rodape } = doc;
  const T = 6;
  return (
    <div className="rel">
      <Acoes arquivo={doc.arquivo} texto={texto} />
      <Capa capa={capa} rodape={rodape} total={T} />

      <Pagina n={2} total={T} rodape={rodape}>
        <Faixa>Leitura executiva</Faixa>
        {leitura.nota && <p className="rel-nota">{leitura.nota}</p>}
        {leitura.paragrafos.map((p, i) => (
          <p key={i} className="rel-texto">
            {p}
          </p>
        ))}
        {leitura.inventario?.length > 0 && (
          <div className="rel-caixa">
            <h3>O que já existe hoje</h3>
            <ul className="rel-chips">
              {leitura.inventario.map(([k, v]) => (
                <li key={k}>
                  <span>{k}</span> {v}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Pagina>

      <Pagina n={3} total={T} rodape={rodape}>
        <Faixa>Diagnóstico</Faixa>
        <Tabela
          colunas={diagnostico.colunas}
          linhas={diagnostico.linhas.map((l) => [
            l.frente,
            <>
              {l.declarou}
              {l.quem && <small> — {l.quem}</small>}
            </>,
            `Custa hoje: ${l.custa} Teria de mudar: ${l.mudar}`,
          ])}
        />
        <p className="rel-nota">{diagnostico.nota}</p>
      </Pagina>

      <Pagina n={4} total={T} rodape={rodape}>
        <Faixa>{declarado.titulo}</Faixa>
        <div className="rel-caixa">
          <h3>O que você declarou</h3>
          <ul className="rel-chips">
            {declarado.declarados.map(([k, v]) => (
              <li key={k}>
                <span>{k}</span> {v}
              </li>
            ))}
          </ul>
        </div>
        {declarado.semNumero.length > 0 && (
          <div className="rel-caixa rel-caixa-alerta">
            <h3>O que ficou sem número</h3>
            <ul className="rel-chips">
              {declarado.semNumero.map(([k, v]) => (
                <li key={k}>
                  <span>{k}</span> {v}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="rel-nota">{declarado.nota}</p>
      </Pagina>

      <Pagina n={5} total={T} rodape={rodape}>
        <Faixa>O achado e as quatro áreas do Penn App</Faixa>
        <div className="rel-achado">
          <h3>{achado.titulo}</h3>
          {achado.paragrafos.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          {achado.oQueMuda && <p className="rel-muda">{achado.oQueMuda}</p>}
        </div>
        {areas.faltaUmPasso && (
          <div className="rel-falta">
            <h3>Falta um passo</h3>
            <p>{areas.faltaUmPasso.texto}</p>
            {complemento ||
              (onComplemento && (
                <button type="button" className="rel-botao" onClick={onComplemento}>
                  Responder o complemento do {areas.faltaUmPasso.nome} →
                </button>
              ))}
          </div>
        )}
        <p className="rel-caixa">{areas.texto}</p>
        <div className="rel-cards rel-cards-curtos">
          {areas.cards.map((c) => (
            <article key={c.id} className={c.trava ? 'trava' : ''}>
              <h3>{c.titulo}</h3>
              <p>{c.texto}</p>
            </article>
          ))}
        </div>
        <p className="rel-fecho">{areas.fecho}</p>
      </Pagina>

      <Pagina n={6} total={T} rodape={rodape}>
        <span className="rel-kicker">{bonus.kicker}</span>
        <Faixa>{bonus.titulo}</Faixa>
        <p className="rel-texto">{bonus.texto}</p>
        {bonus.divergencia && <p className="rel-texto rel-destaque">{bonus.divergencia}</p>}
        <Tabela className="rel-momentos" colunas={['Momento', 'O que acontece']} linhas={bonus.momentos} />
        <div className="rel-caixa">
          <h3>O que esta degustação não é</h3>
          <p>{bonus.naoE}</p>
        </div>
        {onAceite && (
          <div className="rel-aceite">
            <h3>{bonus.aceite.titulo}</h3>
            <p className="rel-texto">{bonus.aceite.texto}</p>
            <button type="button" className="rel-botao" onClick={onAceite}>
              {bonus.aceite.botao}
            </button>
            <p className="rel-nota">O cartão é cadastrado num ambiente de pagamento seguro (Stripe). Para cancelar, use o botão "Gerenciar assinatura", em Conta › Assinatura, dentro do app.</p>
          </div>
        )}
      </Pagina>
    </div>
  );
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
