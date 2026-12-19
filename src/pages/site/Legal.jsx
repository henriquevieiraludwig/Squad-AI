// Páginas legais e de transparência (auditoria de 19/12/2026, itens 11, 16, 17, 20, 21, 24 a 26 e 30).
// Os textos descrevem o funcionamento real do sistema e saem marcados como RASCUNHO até a validação jurídica
// (shared/legal.js, "revisado"). Dados do fornecedor vêm das variáveis LEGAL_* do servidor: o que falta aparece como
// "a informar"; nada é inventado aqui.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { SitePage, SiteHero } from './SiteChrome.jsx';
import { DOCUMENTOS, COOKIES, PEDIDOS_TITULAR, PRAZO_TITULAR_DIAS } from '../../../shared/legal.js';
import { RETENCAO } from '../../../shared/retencao.js';
import { SUBOPERADORES } from '../../../shared/suboperadores.js';
import { abrirPreferenciasCookies } from '../../components/Cookies.jsx';
import Select from '../../components/Select.jsx';
import './legal.css';

const AINFORMAR = <em className="lg-falta">a informar</em>;

function useFornecedor() {
  const [f, setF] = useState(null);
  useEffect(() => {
    api('/legal')
      .then((r) => setF(r.fornecedor))
      .catch(() => setF({}));
  }, []);
  return f;
}

function Rascunho({ doc }) {
  const d = DOCUMENTOS[doc];
  if (d.revisado) return <p className="lg-versao">Versão {d.versao}</p>;
  return (
    <div className="lg-rascunho" role="note">
      <strong>Rascunho em revisão jurídica · versão {d.versao}.</strong> Este texto descreve como o sistema funciona hoje. Ainda não foi validado por advogado e pode mudar antes da
      versão final. Pontos marcados "a validar" ou "a informar" dependem dessa revisão.
    </div>
  );
}

function Pagina({ doc, lede, children }) {
  const d = DOCUMENTOS[doc];
  return (
    <SitePage title={d.titulo} cta={false}>
      <SiteHero eyebrow="Transparência" title={d.titulo} lede={lede} />
      <section className="ss-section">
        <div className="ss-wrap lg-doc">
          <Rascunho doc={doc} />
          {children}
          <nav className="lg-outros" aria-label="Outros documentos">
            {Object.entries(DOCUMENTOS)
              .filter(([id]) => id !== doc)
              .map(([id, x]) => (
                <Link key={id} to={x.rota}>
                  {x.titulo}
                </Link>
              ))}
          </nav>
        </div>
      </section>
    </SitePage>
  );
}

export function Fornecedor() {
  const f = useFornecedor();
  if (!f) return <p className="muted">Carregando…</p>;
  const linha = (rotulo, v) => (
    <div>
      <dt>{rotulo}</dt>
      <dd>{v || AINFORMAR}</dd>
    </div>
  );
  return (
    <dl className="lg-fornecedor">
      {linha('Nome', f.nomeFantasia)}
      {linha('Razão social', f.razaoSocial)}
      {linha('CNPJ', f.cnpj)}
      {linha('Endereço', f.endereco)}
      {linha('E-mail', f.email)}
      {linha('Telefone', f.telefone)}
      {linha('Encarregado de dados (DPO)', f.encarregado && `${f.encarregado}${f.encarregadoEmail ? ` · ${f.encarregadoEmail}` : ''}`)}
    </dl>
  );
}

function Tabela({ colunas, linhas }) {
  return (
    <div className="lg-tabela">
      <table>
        <thead>
          <tr>
            {colunas.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i}>
              {l.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Finalidades e bases legais propostas (art. 7º LGPD). Todas "a validar" pelo jurídico.
const FINALIDADES = [
  ['Criar e manter a conta, autenticar o acesso', 'Nome, e-mail, senha (guardada só como hash), código do autenticador', 'Execução de contrato (art. 7º, V)'],
  ['Operar o sistema para a empresa cliente (tarefas, plano, áreas, conselhos)', 'Dados que a empresa e a equipe registram', 'Execução de contrato (art. 7º, V)'],
  ['Gerar respostas dos gestores de IA', 'Mensagens, documentos e dados enviados aos gestores', 'Execução de contrato (art. 7º, V)'],
  ['Ler dados de ERPs e integrações que a empresa conectar', 'Dados autorizados na conexão', 'Execução de contrato (art. 7º, V)'],
  ['Segurança: auditoria, prevenção de fraude e de acesso indevido', 'Registro de ações, IP e navegador (como hash), eventos de segurança', 'Legítimo interesse (art. 7º, IX) e cumprimento de obrigação legal (art. 7º, II; Marco Civil, art. 15)'],
  ['Enviar e-mails do serviço (convite, senha, avisos)', 'Nome e e-mail', 'Execução de contrato (art. 7º, V)'],
  ['Responder ao formulário de contato do site', 'Nome, e-mail, empresa, mensagem', 'Procedimentos preliminares a contrato (art. 7º, V) ou legítimo interesse'],
  ['Cookies opcionais de medição (hoje não usados)', 'Dados de navegação', 'Consentimento (art. 7º, I)'],
];

function FormTitular() {
  const [v, setV] = useState({ name: '', email: '', kind: '', detail: '' });
  const [fields, setFields] = useState({});
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  async function enviar(e) {
    e.preventDefault();
    setBusy(true);
    setErro('');
    try {
      setOk(await api('/privacidade/solicitacao', { method: 'POST', body: v }));
    } catch (err) {
      setErro(err.message);
      setFields(err.fields || {});
    } finally {
      setBusy(false);
    }
  }
  if (ok)
    return (
      <div className="lg-ok" role="status">
        Pedido registrado. Protocolo <strong>nº {ok.protocolo}</strong>. Prazo de resposta: {new Date(ok.prazo).toLocaleDateString('pt-BR')}. Podemos pedir uma confirmação de
        identidade antes de atender.
      </div>
    );
  return (
    <form className="lg-form" onSubmit={enviar} noValidate>
      {erro && <p className="field-error">{erro}</p>}
      <div className="field">
        <label htmlFor="t-nome">Nome</label>
        <input id="t-nome" className="input" value={v.name} onChange={set('name')} autoComplete="name" />
        {fields.name && <span className="field-error">{fields.name}</span>}
      </div>
      <div className="field">
        <label htmlFor="t-email">E-mail para resposta</label>
        <input id="t-email" className="input" type="email" value={v.email} onChange={set('email')} autoComplete="email" />
        {fields.email && <span className="field-error">{fields.email}</span>}
      </div>
      <div className="field">
        <label htmlFor="t-tipo">O que você quer</label>
        <Select id="t-tipo" className="input" value={v.kind} onChange={set('kind')} placeholder="Escolha">
          {Object.entries(PEDIDOS_TITULAR).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </Select>
        {fields.kind && <span className="field-error">{fields.kind}</span>}
      </div>
      <div className="field">
        <label htmlFor="t-det">Detalhes (opcional)</label>
        <textarea id="t-det" className="input" value={v.detail} onChange={set('detail')} maxLength={2000} />
      </div>
      <button className="btn btn-primary" disabled={busy}>
        Enviar pedido
      </button>
    </form>
  );
}

export function Privacidade() {
  return (
    <Pagina doc="privacidade" lede="Quais dados o PENN App trata, para quê, com quem compartilha, por quanto tempo guarda e como você exerce os seus direitos.">
      <h2>1. Quem trata os dados</h2>
      <p>O PENN App é oferecido pela EC11 Inteligência Estratégica. Identificação e contato do encarregado de dados:</p>
      <Fornecedor />
      <p>
        <strong>Papéis (a validar).</strong> Quanto aos dados que uma empresa cliente registra no sistema (equipe, tarefas, dados financeiros, mensagens), a empresa cliente
        decide o que entra e para quê: ela é a controladora, e a EC11 trata esses dados em nome dela (operadora). Quanto aos dados de cadastro, de segurança e do site, a EC11 é a
        controladora.
      </p>

      <h2>2. Dados, finalidades e bases legais</h2>
      <p>Bases legais propostas, sujeitas à validação jurídica:</p>
      <Tabela colunas={['Para quê', 'Quais dados', 'Base legal (a validar)']} linhas={FINALIDADES} />
      <p>Não usamos os dados para publicidade nem os vendemos. Coletamos só o necessário para cada finalidade.</p>

      <h2>3. Compartilhamento</h2>
      <p>
        Os dados passam por serviços de terceiros que hospedam, armazenam, enviam e-mail ou geram as respostas de IA. A lista completa, com finalidade e país, está em{' '}
        <Link to="/suboperadores">Suboperadores</Link>. Parte deles fica fora do Brasil; as garantias da transferência internacional (art. 33 da LGPD) estão em validação.
      </p>

      <h2>4. Por quanto tempo guardamos</h2>
      <Tabela colunas={['Dado', 'Regra', 'Situação']} linhas={RETENCAO.map((r) => [r.dados, r.regra, r.validar ? 'Prazo proposto, a validar' : 'Em vigor'])} />
      <p>
        Os dados de uma empresa cliente ficam enquanto o contrato durar e saem quando o dono pede a exclusão da empresa. A trilha de auditoria (quem fez o quê e quando) é
        guardada para cumprir obrigações legais e para defesa de direitos; o prazo está em validação.
      </p>

      <h2>5. Segurança</h2>
      <ul>
        <li>Acesso por https; senha guardada só como hash (scrypt); verificação em duas etapas disponível para todos.</li>
        <li>Chaves de integração guardadas criptografadas (AES-256-GCM).</li>
        <li>Cada empresa só enxerga os próprios dados, e cada pessoa só o que o perfil permite.</li>
        <li>Trilha de auditoria que não pode ser alterada nem apagada.</li>
      </ul>

      <h2>6. Seus direitos</h2>
      <p>Pela LGPD (art. 18), você pode pedir:</p>
      <ul>
        {Object.values(PEDIDOS_TITULAR).map((l) => (
          <li key={l}>{l}.</li>
        ))}
      </ul>
      <p>
        Quem tem conta pode pedir pelo próprio sistema, em <strong>Minha conta › Privacidade</strong>; o pedido vai para a empresa responsável pelos dados. Quem não tem conta
        usa o formulário abaixo. Respondemos em até {PRAZO_TITULAR_DIAS} dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).
      </p>
      <h3 id="pedido">Fazer um pedido</h3>
      <FormTitular />

      <h2>7. Cookies e inteligência artificial</h2>
      <p>
        Veja a <Link to="/cookies">Política de cookies</Link> e a página de <Link to="/transparencia-ia">Transparência no uso de IA</Link>.
      </p>

      <h2>8. Mudanças nesta política</h2>
      <p>Quando o texto mudar, a versão muda e quem tem conta é chamado a ler e aceitar de novo.</p>
    </Pagina>
  );
}

export function Termos() {
  return (
    <Pagina doc="termos" lede="As regras de uso do PENN App: o que o serviço faz, o que cabe a você e o que cabe à EC11.">
      <h2>1. O serviço</h2>
      <p>
        O PENN App é um sistema de gestão para pequenas e médias empresas, com gestores de inteligência artificial que ajudam a organizar o plano de ação, os indicadores e as
        rotinas da empresa. O fornecedor está identificado abaixo.
      </p>
      <Fornecedor />

      <h2>2. Conta e acesso</h2>
      <ul>
        <li>Cada pessoa usa a própria conta; a senha e o código do autenticador são pessoais.</li>
        <li>O dono da conta da empresa define quem entra e com qual perfil, dentro da matriz de permissões definida pela EC11.</li>
        <li>Avise a EC11 assim que perceber um acesso que não reconhece.</li>
      </ul>

      <h2>3. Uso permitido</h2>
      <p>Não é permitido usar o sistema para atividade ilegal, para tentar acessar dados de outra empresa ou para contornar as proteções do sistema.</p>

      <h2>4. Gestores de IA</h2>
      <p>
        As respostas dos gestores são geradas por IA e podem conter erros. Números exibidos vêm das fontes indicadas e são calculados por código, não pela IA. Ações que escrevem
        fora do sistema passam pela política de cada ferramenta e, quando exigido, pela aprovação de uma pessoa. Detalhes em <Link to="/transparencia-ia">Transparência no uso de IA</Link>.
        As decisões de negócio continuam sendo da empresa.
      </p>

      <h2>5. Dados da empresa</h2>
      <p>
        Os dados que a empresa registra são dela. A empresa pode exportá-los a qualquer momento e pedir a exclusão (veja a <Link to="/privacidade">Política de privacidade</Link>).
      </p>

      <h2>6. Preço, cobrança e cancelamento</h2>
      <p>
        Preço, forma de cobrança e prazos seguem a proposta comercial aceita com a EC11 {AINFORMAR /* condições comerciais públicas */}. O cancelamento pode ser pedido pelo
        próprio sistema, sem precisar ligar: veja <Link to="/cancelamento">Cancelamento e reembolso</Link>.
      </p>

      <h2>7. Disponibilidade e suporte</h2>
      <p>
        A EC11 trabalha para manter o serviço disponível e seguro, mas não há, nestes termos, compromisso de disponibilidade em porcentagem. Compromissos de nível de serviço, se
        houver, constam da proposta comercial.
      </p>

      <h2>8. Responsabilidades, mudanças e foro</h2>
      <p>Limites de responsabilidade, regras de mudança destes termos e foro: {AINFORMAR} (dependem da revisão jurídica).</p>
    </Pagina>
  );
}

export function PoliticaCookies() {
  return (
    <Pagina doc="cookies" lede="O que fica guardado no seu navegador quando você usa o PENN App e como mudar a sua escolha.">
      <p>
        Hoje usamos só o necessário para o sistema funcionar. Ferramentas opcionais, como medição de uso, não estão em uso; se um dia entrarem, só rodam com o seu sim.
      </p>
      {COOKIES.categorias.map((c) => (
        <div key={c.id}>
          <h2>
            {c.nome} {c.obrigatoria ? '(sempre ligados)' : '(opcionais)'}
          </h2>
          <p>{c.descricao}</p>
          {c.itens.length > 0 && <Tabela colunas={['Nome', 'Tipo', 'Para quê', 'Duração']} linhas={c.itens.map((i) => [i.nome, i.tipo, i.finalidade, i.duracao])} />}
        </div>
      ))}
      <h2>Terceiros</h2>
      <p>
        A fonte da interface é carregada do Google Fonts, que recebe o endereço IP e o navegador de quem abre a página. O Google Fonts não grava cookies para isso.
      </p>
      <h2>Mudar a escolha</h2>
      <p>
        <button type="button" className="btn btn-secondary" onClick={abrirPreferenciasCookies}>
          Preferências de cookies
        </button>
      </p>
      <p className="muted">Cada escolha fica registrada com data e versão ({COOKIES.versao}), para que possamos comprovar o que foi escolhido.</p>
    </Pagina>
  );
}

export function TransparenciaIA() {
  return (
    <Pagina doc="ia" lede="Onde o PENN App usa inteligência artificial, o que ela faz, o que ela não faz e como pedir revisão humana.">
      <h2>Onde há IA</h2>
      <p>
        Os gestores (o PENN e os gestores de cada área) respondem com modelos de linguagem <strong>Claude</strong>, da Anthropic. Toda conversa com um gestor é com uma IA, não com
        uma pessoa, e a tela avisa isso.
      </p>
      <h2>O que a IA faz</h2>
      <ul>
        <li>Responde perguntas, organiza informações e sugere tarefas, planos e textos.</li>
        <li>Usa ferramentas do sistema (por exemplo, criar uma tarefa) dentro do nível de autonomia que a empresa definiu.</li>
      </ul>
      <h2>O que a IA não faz</h2>
      <ul>
        <li>
          <strong>Não inventa números.</strong> Indicadores e cálculos são feitos por código testado, a partir de dados com fonte, período e origem. Sem fonte, o indicador
          aparece como "Aguardando fonte".
        </li>
        <li>
          <strong>Não age fora do sistema sem regra.</strong> Escrita externa (e-mail, mensagem, integração) passa pela política da ferramenta e, conforme o nível de autonomia,
          pela aprovação de uma pessoa. Tudo fica registrado.
        </li>
        <li>
          <strong>Não valida o próprio trabalho.</strong> Quem executa uma tarefa não a valida.
        </li>
        <li>Não decide sozinha sobre pessoas (contratação, desligamento, avaliação).</li>
      </ul>
      <h2>Dados enviados ao provedor</h2>
      <p>
        As mensagens e os documentos que você envia a um gestor seguem para a Anthropic para gerar a resposta. Senhas e chaves de integração não são enviadas. Veja{' '}
        <Link to="/suboperadores">Suboperadores</Link>; as condições de uso dos dados pelo provedor estão em validação.
      </p>
      <h2>Limites</h2>
      <p>Respostas de IA podem estar erradas ou incompletas. Confira antes de decidir, principalmente em temas fiscais, jurídicos e financeiros.</p>
      <h2>Revisão humana</h2>
      <p>
        Se uma decisão que afeta você foi tomada só por meio automatizado, você pode pedir revisão (LGPD, art. 20) pelo pedido "Revisão de decisão tomada só por meio
        automatizado" em <Link to="/privacidade#pedido">Política de privacidade</Link> ou em Minha conta.
      </p>
    </Pagina>
  );
}

export function Suboperadores() {
  return (
    <Pagina doc="suboperadores" lede="Serviços de terceiros que hospedam, armazenam ou processam dados para o PENN App funcionar.">
      <Tabela
        colunas={['Serviço', 'Para quê', 'Dados', 'Quando', 'País', 'Contrato de dados']}
        linhas={SUBOPERADORES.map((s) => [s.nome, s.finalidade, s.dados, s.uso === 'sempre' ? 'Sempre' : s.uso === 'se_ligado' ? 'Só se a empresa conectar' : 'Se configurado', s.pais, s.dpa])}
      />
      <p className="muted">Quando a lista mudar, a versão desta página muda.</p>
    </Pagina>
  );
}

export function Cancelamento() {
  return (
    <Pagina doc="cancelamento" lede="Como cancelar o PENN App, o que acontece com os dados e como funciona o reembolso.">
      <h2>Como cancelar</h2>
      <ol>
        <li>
          O dono da conta abre <strong>Minha conta › Assinatura</strong> e clica em <strong>Pedir cancelamento</strong>. O motivo é opcional.
        </li>
        <li>O pedido fica registrado com data e número. Não é preciso ligar nem falar com ninguém para cancelar.</li>
        <li>A EC11 conclui o cancelamento e registra a resposta no sistema. Enquanto o pedido estiver aberto, o dono pode desistir.</li>
      </ol>
      <p>Também é possível pedir pelos contatos abaixo.</p>
      <Fornecedor />
      <h2>O que acontece com os dados</h2>
      <p>
        Cancelar o serviço não apaga os dados sozinho. Antes ou depois do cancelamento, o dono pode baixar os dados da empresa e pedir a exclusão em <strong>Minha conta ›
        Privacidade</strong> (veja a <Link to="/privacidade">Política de privacidade</Link>).
      </p>
      <h2>Reembolso</h2>
      <p>
        As condições de reembolso seguem a proposta comercial aceita com a EC11 ({AINFORMAR}). Quando a contratação for feita fora de um estabelecimento comercial (por exemplo, pela
        internet), o direito de arrependimento de 7 dias do art. 49 do Código de Defesa do Consumidor pode se aplicar; a aplicação a contratos entre empresas está em validação
        jurídica.
      </p>
    </Pagina>
  );
}
