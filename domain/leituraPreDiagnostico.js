// Leitura das respostas do pré-diagnóstico: a base única do relatório do cliente e do consultor.
// 1) Cada resposta recebe UM estado só (existe, em parte, falta, a esclarecer ou registrado). Assim, a mesma resposta
//    nunca aparece como "já existe" numa página e como "falta" em outra. Resposta que não responde à pergunta vira
//    uma pergunta para a conversa, nunca uma conclusão.
// 2) A dor escrita pelo cliente é lida por temas: tudo o que ele contou entra, não só o que casa com uma área.
// 3) Os pontos cegos juntam a dor escrita com as respostas das perguntas, cada um com o primeiro passo e com a parte
//    da EC11 / PENN que cuida dele.
// Texto fixo e testado, sem modelo. As citações são trechos literais do cliente.
import { semAcento } from './bancoCriticas.js';
import { PERGUNTAS_AREA, areaPorId, quantificada } from './preDiagnostico.js';

export const ESTADOS = { tem: 'Já existe', parcial: 'Em parte', falta: 'Falta', esclarecer: 'A esclarecer', nota: 'Registrado' };
const texto = (t) => semAcento(String(t || ''));
export const cita = (t) => `“${String(t || '').trim().replace(/[.;,]+$/, '')}”`;

// ——— As 20 perguntas ———
// tema: palavras que mostram que a resposta fala do que foi perguntado (sem elas, a resposta não conclui nada).
// falta / parcial: respostas que, naquela pergunta, já dizem que falta ou que existe em parte. ok: resposta que resolve.
// valor: a pergunta pede um número ou o conteúdo; um "sim" sozinho não basta. neutra: "não" ali não é um problema.
const FRENTES = {
  financeiro: [
    { frente: 'Controle do dinheiro', sobre: 'o controle do dinheiro', titulo: 'Dinheiro controlado à mão', tema: /planilha|excel|caderno|extrato|banco|sistema|erp|vhsys|omie|bling|tiny|conta azul|controle|lanc|anot|papel|contador/, ok: /\b(erp|vhsys|omie|bling|tiny|totvs|conta azul|sankhya|sistema)\b/, parcial: /planilha|excel|caderno|extrato|papel|anot/,
      provoca: 'O resultado do mês depende de quem faz os lançamentos e de quando os faz.', passo: 'Registrar todas as entradas e saídas num lugar só, com data e valor.', pergunta: 'Onde os lançamentos são feitos hoje, por quem e com que frequência?', numero: null },
    { frente: 'Caixa', sobre: 'o caixa', titulo: 'Caixa visto só pelo saldo do banco', tema: /caixa|saldo|banco|projet|previs|fluxo|pagar|receber|dias|planilha|sistema/, falta: /\b(so|somente|apenas) (o |pelo |no |vejo |vemos |olho )*(saldo|extrato|banco)|^(pelo |o |no )?(saldo|extrato)( do banco)?$/,
      provoca: 'O saldo mostra o dinheiro de hoje, não o que vai faltar ou sobrar nas próximas semanas.', passo: 'Listar o que entra e o que sai nas próximas semanas.', pergunta: 'Você vê o que vai entrar e sair nos próximos 90 dias, ou só o saldo de hoje?', numero: 'Caixa dos próximos 90 dias' },
    { frente: 'Fechamento do mês', sobre: 'o fechamento do mês', titulo: 'Mês sem fechamento', tema: /fech|mes|dre|demonstrativo|contador|contabil|resultado|dia \d|despesa/,
      provoca: 'Sem fechar o mês, não dá para ver quanto sobrou nem em que se gastou.', passo: 'Fechar o mês com as despesas separadas por tipo.', pergunta: 'Quem fecha o mês, em que dia, e as despesas saem separadas por tipo?', numero: 'Dia do fechamento do mês' },
    { frente: 'Quanto precisa faturar', sobre: 'quanto é preciso faturar para não ter prejuízo', titulo: 'Não se sabe quanto é preciso faturar', tema: /equilibrio|fatur|r\$|\d|mil|prejuizo|custo|sei|calcul/, valor: true,
      provoca: 'Fica difícil saber se um mês foi bom ou se deu prejuízo.', passo: 'Somar os custos do mês e calcular quanto é preciso faturar para pagá-los.', pergunta: 'Quanto a empresa precisa faturar por mês para não ter prejuízo?', numero: 'Quanto precisa faturar por mês' },
    { frente: 'Preço e custo', sobre: 'o preço e o custo', titulo: 'Preço sem o custo real', tema: /preco|custo|margem|cmv|ficha|concorr|mercado|tabela|valor|calcul|r\$|estima|olho|markup|hora/, parcial: /concorr|mercado|estima|olho|parecid/,
      provoca: 'Uma venda pode dar prejuízo sem que ninguém perceba.', passo: 'Levantar o custo real dos itens ou serviços que mais vendem.', pergunta: 'Como você chega ao preço do que mais vende: pelo custo ou pelo preço do concorrente?', numero: 'Custo real de cada item' },
  ],
  comercial: [
    { frente: 'Controle dos clientes', sobre: 'o controle dos clientes', titulo: 'Clientes controlados à mão', tema: /planilha|excel|caderno|whats|memoria|cabeca|sistema|crm|agenda|controle|anot|papel/, ok: /\b(crm|sistema|pipedrive|rd station|hubspot|erp)\b/, parcial: /planilha|excel|caderno|whats|agenda|papel|anot/, falta: /^(?!.*(planilha|excel|caderno|whats|agenda|sistema|crm)).*\b(memoria|cabeca)\b/,
      provoca: 'O histórico do cliente depende de quem o atendeu.', passo: 'Colocar todos os contatos num lugar só, com o próximo passo de cada um.', pergunta: 'Onde ficam os contatos dos clientes e quem mantém isso atualizado?', numero: null },
    { frente: 'Clientes novos', sobre: 'os clientes novos', titulo: 'Clientes novos sem origem conhecida', tema: /client|indica|\d|nenhum|novo|instagram|google|site|contato/, parcial: /indicac|boca a boca/, valor: true,
      provoca: 'Quando os clientes chegam só por indicação, a empresa não controla quantos virão no mês seguinte.', passo: 'Anotar quantos clientes novos chegam por mês e de onde vem cada um.', pergunta: 'Quantos clientes novos chegaram nos últimos 90 dias e de onde vieram?', numero: 'Clientes novos em 90 dias e a origem' },
    { frente: 'Busca de clientes', sobre: 'a busca de clientes', titulo: 'Nenhuma meta de contatos', tema: /meta|indica|semana|contato|prospec|depende|client|procur|\d/, falta: /depende (so )?(de|da) indicac|(so|somente|apenas) (por |de |a )?indicac/, valor: true,
      provoca: 'A entrada de clientes varia de uma semana para a outra, sem ninguém saber por quê.', passo: 'Definir quantos contatos novos fazer por semana e quem vai fazer.', pergunta: 'Quantos contatos com clientes novos a empresa pretende fazer por semana?', numero: 'Meta semanal de contato' },
    { frente: 'Registro e prazo', sobre: 'o registro dos contatos', titulo: 'Contatos que se perdem', tema: /registr|prazo|whats|perde|contato|nome|respon|anot|planilha|sistema|hora|dia/, falta: /se perde/,
      provoca: 'O contato que fica sem resposta esfria e procura outra empresa.', passo: 'Definir um prazo de resposta e quem responde.', pergunta: 'Em quanto tempo a empresa responde a quem a procura, e quem cobra esse prazo?', numero: 'Prazo de resposta ao contato' },
    { frente: 'Orçamentos e vendas', sobre: 'os orçamentos que viram venda', titulo: 'Orçamentos sem acompanhamento', tema: /orcament|venda|propost|retom|volta|fecha|\d|some|cliente|sei|convers|metade|maioria/, falta: /\b(some|somem|desaparece\w*)\b|ninguem retoma/, valor: true,
      provoca: 'A proposta parada é esquecida, e ninguém sabe em que ponto o cliente desistiu.', passo: 'Listar os orçamentos em aberto e voltar a falar com cada cliente.', pergunta: 'De cada 10 orçamentos, quantos viram venda?', numero: 'Quantos orçamentos viram venda' },
  ],
  marketing: [
    { frente: 'Canais da empresa', sobre: 'os canais da empresa', titulo: 'Canais sem responsável', tema: /site|instagram|google|face|canal|canais|rede|whats|tiktok|linkedin|agencia|cuid|post/,
      provoca: 'A empresa só aparece quando alguém se lembra de postar.', passo: 'Escolher um responsável por canal.', pergunta: 'Quais canais a empresa tem hoje e quem cuida de cada um?', numero: null },
    { frente: 'Quem faz o marketing', sobre: 'quem faz o marketing', titulo: 'Entregas sem conferência', tema: /agenc|freela|entreg|confer|post|sozinh|eu |equipe|filh|contrat/, falta: /\b(nao|ninguem) confer|\bnao confir/, neutra: true,
      provoca: 'Paga-se pelo serviço sem conferir o que foi entregue.', passo: 'Conferir todo mês o que foi combinado e o que foi entregue.', pergunta: 'Quem faz o marketing e como você confere o que foi entregue?', numero: null },
    { frente: 'Concorrente e canais', sobre: 'o concorrente e a origem dos clientes', titulo: 'Origem dos clientes desconhecida', tema: /concorr|preco|cobra|canal|client|custa|r\$|\d|sei|indica/, valor: true,
      provoca: 'Fica difícil saber em que canal vale a pena investir.', passo: 'Perguntar a cada cliente novo como ele chegou até a empresa.', pergunta: 'Quanto o seu concorrente direto cobra e por qual canal chegam os seus clientes?', numero: 'Preço do concorrente e custo por cliente' },
    { frente: 'Calendário de publicações', sobre: 'o calendário de publicações', titulo: 'Publicações sem frequência', tema: /calendario|frequenc|semana|dia|post|public|mes|\d/, falta: /quando (da|posso|sobra|lembr)/,
      provoca: 'Publicar só quando dá deixa a marca semanas sem aparecer.', passo: 'Definir os dias de publicação e quem publica.', pergunta: 'Com que frequência a empresa publica e quem cria o conteúdo?', numero: 'Frequência de publicação' },
    { frente: 'O que se mede', sobre: 'o que você mede', titulo: 'Publicações sem medição', tema: /med|curt|alcan|seguid|avali|resultado|acompanh|visual|respond|lembr|\d/,
      provoca: 'Não dá para saber o que traz cliente e o que só ocupa tempo.', passo: 'Anotar quantos contatos chegam depois de cada publicação.', pergunta: 'O que você acompanha das publicações e quem responde às avaliações?', numero: 'O que cada publicação traz' },
  ],
  estrategia: [
    { frente: 'Tamanho do mercado', sobre: 'o tamanho do mercado', titulo: 'Mercado sem medida', tema: /client|mercado|regiao|\d|mil|sei|cidade|empresa/, valor: true,
      provoca: 'Fica difícil saber até onde a empresa pode crescer.', passo: 'Levantar quantos clientes em potencial existem na região, com a fonte do número.', pergunta: 'Quantos clientes em potencial existem na sua região?', numero: 'Clientes potenciais e gasto por ano' },
    { frente: 'Concorrentes', sobre: 'os concorrentes', titulo: 'Preço dos concorrentes desconhecido', tema: /.{3,}/, valor: true,
      provoca: 'O preço é definido sem saber quanto os outros cobram.', passo: 'Listar 3 concorrentes diretos e o preço de cada um.', pergunta: 'Quanto cobram os seus 3 concorrentes diretos?', numero: 'Preço dos 3 concorrentes' },
    { frente: 'Meta de 12 meses', sobre: 'a meta de 12 meses', titulo: 'Crescimento sem meta', tema: /meta|cresc|\d|dobr|aument|sei|fatur/, valor: true,
      provoca: 'Sem uma meta escrita, não há como saber se o ano foi bom.', passo: 'Escrever a meta de 12 meses, em valor.', pergunta: 'Quanto a empresa quer faturar daqui a 12 meses?', numero: 'Meta de 12 meses em valor e em percentual' },
    { frente: 'O que o cliente valoriza', sobre: 'o que o cliente valoriza', titulo: 'O que o cliente valoriza é suposição', tema: /.{3,}/,
      provoca: 'A empresa pode investir no que o cliente não valoriza.', passo: 'Perguntar a 5 clientes por que eles compram de você.', pergunta: 'Quais são os 3 motivos que levam o cliente a escolher a sua empresa?', numero: null },
    { frente: 'Preço e diferença', sobre: 'o seu preço', titulo: 'Preço sem justificativa clara', tema: /preco|maior|menor|igual|caro|barat|\d|qualidade|atend|sei|justific/, neutra: true,
      provoca: 'O cliente compara só pelo preço quando não vê a diferença.', passo: 'Escrever, em uma frase, o que justifica o seu preço.', pergunta: 'O que, para o cliente, justifica o seu preço?', numero: 'Diferença de preço para o concorrente' },
  ],
};
export const frentesDaArea = (id) => FRENTES[id] || [];

const NAO_SABE = /\bnao (sei|sabemos|sabia|faco ideia|tenho (ideia|nocao|certeza)|temos (ideia|nocao))\b|\bdesconhec|\bnem ideia\b|\bsem ideia\b/;
const NEGA = /\b(nao|nunca|nenhum|nenhuma|nada|sem|ninguem|inexistente)\b/;
const AFIRMA = /^(sim|tenho|temos|tem|existe|uso|usamos|fica|ficam|faco|fazemos|fecho|fechamos|registr\w+|consigo|vejo)\b/;
const FRACO = /\b(so|apenas|somente|no olho|a olho|chute|estimad\w*|achismo|depende|as vezes|mais ou menos|acho|talvez|quando (da|sobra|posso|lembr\w*)|nem sempre|parcial\w*|quase)\b/;
// Expressões com "não", "sem" ou "só" que não indicam falta.
const SEM_FALTA = /\bsem (falta|atraso|problema|excecao|erro)s?\b|\bnao (atrasa|falha|depende)\b|\bnao so\b|\bso (eu|ele|ela|nos|a gente|o financeiro|a financeira|uma pessoa)\b/g;
const SIM_SECO = /^(sim|sei|sabemos|tenho|temos|tem|existe|claro|com certeza|sei sim|sim,? (sei|tenho|temos|existe))[.! ]*$/;

export function lerResposta(resposta, fr = {}) {
  const t = texto(resposta).replace(/[.!]+$/, '').trim();
  if (!t) return null;
  const s = t.replace(SEM_FALTA, ' ');
  if (NAO_SABE.test(t)) return 'falta';
  if (SIM_SECO.test(t)) return fr.valor ? 'esclarecer' : 'tem';
  const nega = NEGA.test(s);
  const afirma = AFIRMA.test(s);
  if (fr.neutra && fr.falta?.test(t)) return 'falta';
  if (fr.neutra) return !nega && !(fr.tema?.test(t) ?? true) ? 'esclarecer' : 'nota';
  if (!nega && !afirma && fr.tema && !fr.tema.test(t)) return 'esclarecer';
  if (fr.falta?.test(t)) return 'falta';
  // "Não uso sistema, só planilha" existe em parte; "Usamos o sistema X" resolve.
  if (fr.ok?.test(t) && !/\b(sem|nao \w+)( nenhum| um| o)? ?(erp|crm|sistema)\b/.test(t)) return nega ? 'parcial' : 'tem';
  if (fr.parcial?.test(t)) return 'parcial';
  if (nega) return afirma ? 'parcial' : 'falta';
  if (FRACO.test(s)) return 'parcial';
  if (fr.valor && !/\d/.test(t) && afirma) return 'esclarecer';
  return 'tem';
}

// ——— Os temas da dor, na linguagem do dono ———
// area: null quando o tema atravessa a empresa. apoio: perguntas que confirmam o tema ("comercial.a3").
// solucao: a parte da EC11 / PENN que cuida do tema, só com o que o produto já faz.
const quem = (t) => (/\bsoci/.test(t) ? 'dos sócios' : 'de você');
const TEMAS = [
  { id: 'cresc', area: 'estrategia', re: /\b(nao|sem|falta\w*|dificuldade|dificil|quero|queria|queremos|preciso|precisamos|parad\w|medo)\b.*\b(cresc\w*|caminho|direcao|rumo|expandir|expansao|futuro)\b|\bestagn\w*|\b(sem|falta de) planejamento\b/, titulo: 'Crescimento sem caminho definido', manchete: () => 'ainda não tem um caminho definido para crescer', quer: 'Você quer crescer.',
    provoca: 'Sem saber aonde quer chegar, a empresa não tem como escolher o que fazer primeiro.', passo: 'Escrever aonde a empresa quer chegar em 12 meses.', solucao: 'O PENN Diagnóstico organiza a empresa e monta o planejamento, com a meta de 12 meses. O PENN App leva o plano para as tarefas da semana.', apoio: ['comercial.a3', 'estrategia.a3', 'comercial.a2', 'estrategia.a1'], extra: ['f5'] },
  { id: 'socios', area: null, re: /\b(depend\w*|passa\w*|centraliz\w*|sobrecarreg\w*|em cima|na mao|nas maos)\b.*\b(soci\w*|don[oa]s?|mim|proprietari\w*|eu)\b|\b(so|somente|apenas) (eu|nos)\b|\b(faco|fazemos|resolvo) tudo\b|\bsozinh\w*|\bsem mim\b|\b(se|quando) (eu|nos|os socios|o dono)\b.*\b(para|param|trava|nao anda)\b/, titulo: (t) => (/\bsoci/.test(t) ? 'Tudo passa pelos sócios' : 'Tudo passa por você'), manchete: (t) => `depende ${quem(t)} para funcionar`, quer: 'Você quer uma empresa que ande sem depender de uma pessoa só.',
    provoca: (t) => (/\bsoci/.test(t) ? 'Quando os sócios param, a empresa para junto. E sobra pouco tempo para pensar no negócio.' : 'Quando você para, a empresa para junto. E sobra pouco tempo para pensar no negócio.'), passo: (t) => `Listar o que ${/\bsoci/.test(t) ? 'só os sócios fazem' : 'só você faz'} e escolher uma tarefa para delegar.`, solucao: 'O PENN App distribui as tarefas da semana entre as pessoas, com responsável e prazo, e cobra cada uma.', apoio: [], extra: ['f3'], extraRe: /tempo|sozinh|tudo|hora/ },
  { id: 'tempo', area: null, re: /\b(falta de|sem|nao tenho|nao temos|pouco|falta) tempo\b|\bcorreria\b|apagando incendio/, titulo: 'Dia tomado pela operação', manchete: () => 'toma o seu dia e não deixa tempo para pensar no negócio', quer: 'Você quer ter tempo para cuidar do negócio.',
    provoca: 'O urgente ocupa o lugar do importante, e as decisões ficam para depois.', passo: 'Anotar por uma semana em que o seu tempo é gasto.', solucao: 'O PENN App distribui as tarefas da semana entre as pessoas, com responsável e prazo, e cobra cada uma.', apoio: [], extra: ['f3'], extraRe: /hora|tempo/ },
  { id: 'divida', area: 'financeiro', re: /\bdivida\w*|\bdev(o|endo|emos)\b|\bendivid\w*|\bemprest\w*|\bjuros\b/, titulo: 'Dívida pesando no mês', manchete: () => 'convive com uma dívida que pesa no mês', quer: 'Você quer tirar o peso da dívida.',
    provoca: 'Parte do que entra já sai comprometida, e a empresa trabalha para pagar juros.', passo: 'Listar cada dívida com valor, juros e prazo.', solucao: 'O Financeiro do PENN App mostra o caixa dos próximos 90 dias, com as contas a pagar e a receber.', apoio: ['financeiro.a2'], extra: ['f2'], extraRe: /\d/ },
  { id: 'lucro', area: 'financeiro', re: /\bmarge(m|ns)\b|\blucr\w*|\bprejuizo\w*|\bsobra\w*\b.*\b(mes|dinheiro|nada|pouco)\b|\bquanto sobra\b|\bcor do dinheiro\b|\bnao (me )?sobra\b/, titulo: (t) => (NAO_SABE.test(t) || /sem saber/.test(t) ? 'Lucro que ninguém enxerga' : 'Lucro abaixo do esperado'), manchete: (t) => (NAO_SABE.test(t) || /sem saber/.test(t) ? 'vende sem saber quanto sobra' : 'trabalha muito para o que sobra no fim do mês'), quer: 'Você quer ver o lucro do seu trabalho.',
    provoca: 'A empresa pode vender mais e mesmo assim ganhar menos.', passo: 'Fechar o mês e ver quanto sobrou depois de pagar tudo.', solucao: 'O Financeiro do PENN App fecha o mês, mostra quanto sobrou e onde o dinheiro está escapando.', apoio: ['financeiro.a5', 'financeiro.a3', 'financeiro.a4'], extra: ['f2'], extraRe: /\d/ },
  { id: 'caixa', area: 'financeiro', re: /\bcaixa\b|\bboletos?\b|\bcontas? a pagar\b|\bpagar (as |minhas )?contas\b|\bfalta(ndo)? (de )?dinheiro\b|\bdinheiro (falta|some|acaba)|\bcapital de giro\b|\bfluxo\b/, titulo: 'Caixa sem previsão', manchete: () => 'precisa de controle sobre o caixa', quer: 'Você quer o caixa sob controle.',
    provoca: 'As contas chegam antes de a empresa saber se vai ter dinheiro para pagá-las.', passo: 'Listar o que entra e o que sai nas próximas semanas.', solucao: 'O Financeiro do PENN App mostra o caixa dos próximos 90 dias, com as contas a pagar e a receber.', apoio: ['financeiro.a2', 'financeiro.a1'], extra: ['f2'], extraRe: /\d/ },
  { id: 'custo', area: 'financeiro', re: /\bcustos?\b|\bdespesas?\b|\bgasto\w*|\bdesperdic\w*/, titulo: 'Gastos sem acompanhamento', manchete: () => 'precisa saber para onde vai o dinheiro', quer: 'Você quer saber para onde vai o dinheiro.',
    provoca: 'O gasto cresce aos poucos e só aparece quando o dinheiro falta.', passo: 'Separar as despesas do último mês por tipo.', solucao: 'O Financeiro do PENN App separa as despesas por tipo e cobra a correção do que saiu do combinado.', apoio: ['financeiro.a3', 'financeiro.a5'], extra: ['f2'], extraRe: /\d/ },
  { id: 'volta', area: 'comercial', re: /\bclient\w*\b.*\b(nao volta\w*|some|somem|sumi\w*|desaparece\w*)\b|\bper[dc]\w*\b.*\bclient\w*|\bfideliz\w*|\brecompra\b/, titulo: 'Clientes que não voltam', manchete: () => 'perde clientes sem saber por quê', quer: 'Você quer que o cliente volte.',
    provoca: 'A empresa precisa conquistar um cliente novo só para ficar no mesmo lugar.', passo: 'Listar os clientes que pararam de comprar e perguntar o motivo a cada um.', solucao: 'O Comercial do PENN App acompanha cada contato e retoma quem ficou parado.', apoio: ['comercial.a1', 'comercial.a4', 'comercial.a5'], extra: [] },
  { id: 'vendas', area: 'comercial', re: /\bvend(a|as|er|o|emos|endo|ido|eu)\b(?! (bastante|muito|bem)\b)|\bnao vend\w*|\borcamentos?\b|\bpropostas?\b|\b(poucos|falta (de )?|faltam|conseguir|atrair|trazer|novos) (novos )?clientes?\b|\bclientes? novos?\b|\bprospec\w*|\b(movimento|procura) (fraco|baixo|pequeno|caiu)|\bpouco movimento\b|\b(falta|faltam|faltando) (e )?client\w*/, titulo: 'Vendas sem regularidade', manchete: () => 'precisa vender com mais regularidade', quer: 'Você quer vender mais.',
    provoca: 'Um mês bom não garante o seguinte, e fica difícil planejar.', passo: 'Definir quantos contatos novos fazer por semana e quem vai fazer.', solucao: 'O Comercial do PENN App busca clientes novos, acompanha cada negociação e retoma as propostas paradas.', apoio: ['comercial.a5', 'comercial.a3', 'comercial.a2'], extra: [] },
  { id: 'equipe', area: null, re: /\bequipe\b|\bfuncionari\w*|\bcolaborador\w*|\bvendedor\w*|\bmao de obra\b|\bfalta (de )?(gente|pessoal|pessoas)\b|\brotatividade\b|\bcontratar\b/, titulo: 'Equipe sem acompanhamento', manchete: () => 'precisa de uma equipe que entregue o combinado', quer: 'Você quer uma equipe que entregue o combinado.',
    provoca: 'O que foi combinado se perde, e alguém precisa refazer ou cobrar.', passo: 'Escrever o que cada pessoa deve entregar na semana.', solucao: 'O PENN App distribui as tarefas da semana entre as pessoas, com responsável e prazo, e cobra cada uma.', apoio: [], extra: [] },
  { id: 'marca', area: 'marketing', re: /\bmarca\b|\bconhec(e|em|id\w*)\b|\binstagram\b|\bredes? socia(l|is)\b|\bdivulg\w*|\banunci\w*|\bvisibilidade\b|\bseguidor\w*|\bmarketing\b|\bpropaganda\b/, titulo: 'Marca pouco conhecida', manchete: () => 'ainda é pouco conhecida por quem poderia comprar', quer: 'Você quer ser mais conhecido por quem pode comprar.',
    provoca: 'O cliente escolhe outra empresa porque não lembrou da sua.', passo: 'Definir os dias de publicação e quem publica.', solucao: 'O Marketing do PENN App acompanha os concorrentes, define a pauta das publicações e mede o resultado de cada uma.', apoio: ['marketing.a4', 'marketing.a5', 'marketing.a1'], extra: [] },
  { id: 'concorrencia', area: 'estrategia', re: /\bconcorr\w*|\bdiferencial\b|\bposicionamento\b|\bmais barat\w*|\bpreco\w*/, titulo: 'Diferença de preço difícil de explicar', manchete: () => 'precisa mostrar por que vale o preço que cobra', quer: 'Você quer competir sem baixar o preço.',
    provoca: 'Quando o cliente não vê a diferença, ele decide só pelo preço.', passo: 'Listar 3 concorrentes diretos, com o preço e o que cada um oferece.', solucao: 'O PENN Diagnóstico compara os concorrentes com preço e define o que justifica o seu.', apoio: ['estrategia.a2', 'estrategia.a5', 'marketing.a3', 'financeiro.a5'], extra: [] },
  { id: 'estoque', area: 'financeiro', re: /\bestoque\b|\bmercadoria parada\b/, titulo: 'Dinheiro parado no estoque', manchete: () => 'tem dinheiro preso no estoque', quer: 'Você quer o estoque virando dinheiro.',
    provoca: 'O que está na prateleira não paga as contas do mês.', passo: 'Listar os itens parados há mais tempo e decidir o que fazer com cada um.', solucao: 'O PENN App traz as vendas, o caixa e o estoque do seu sistema de gestão, sem digitar de novo.', apoio: ['financeiro.a5'], extra: ['f2'], extraRe: /\d/ },
  { id: 'receber', area: 'financeiro', re: /\binadimpl\w*|\bfiado\b|\bcalote\w*|\bcobrar (os |o )?client\w*|\bclient\w*\b.*\bnao pag\w*/, titulo: 'Vendas que não foram recebidas', manchete: () => 'vende, mas demora a receber', quer: 'Você quer receber o que já vendeu.',
    provoca: 'A empresa paga para trabalhar enquanto espera o dinheiro do cliente.', passo: 'Listar quem deve, quanto e desde quando.', solucao: 'O Financeiro do PENN App mostra o caixa dos próximos 90 dias, com as contas a pagar e a receber.', apoio: ['financeiro.a2'], extra: ['f2'], extraRe: /\d/ },
  { id: 'atendimento', area: null, re: /\batendimento\b|\breclam\w*|\batras\w*|\bdemora\w*\b/, titulo: 'Cliente que espera ou reclama', manchete: () => 'precisa atender melhor e no prazo', quer: 'Você quer o cliente bem atendido.',
    provoca: 'O cliente mal atendido vai embora, e muitas vezes não diz por quê.', passo: 'Anotar cada reclamação do mês, com o motivo.', solucao: 'O PENN App distribui as tarefas da semana entre as pessoas, com responsável e prazo, e cobra cada uma.', apoio: ['comercial.a4'], extra: [] },
  { id: 'organiza', area: null, re: /\bdesorganiz\w*|\bbagunca\w*|\bprocessos?\b|\brotina\b|\bretrabalho\b|\bimprovis\w*|\b(sem|falta de|falta) (controle|organizacao)\b/, titulo: 'Trabalho sem rotina definida', manchete: () => 'precisa de rotina e de processos claros', quer: 'Você quer a casa em ordem.',
    provoca: 'Cada um faz de um jeito, e o erro se repete.', passo: 'Escrever, passo a passo, a tarefa que mais dá retrabalho.', solucao: 'O PENN Diagnóstico organiza a empresa, um capítulo por vez, e o PENN App leva o plano para as tarefas da semana.', apoio: [], extra: ['f2'], extraRe: /\d/ },
];
const val = (v, t) => (typeof v === 'function' ? v(t) : v);

// A resposta em orações, sem mexer no texto: cada dor é citada só no trecho que fala dela.
export function oracoes(resposta) {
  const partes = [];
  for (const frase of String(resposta || '').split(/(?<=[.;!?])\s+|\n+/)) {
    let atual = '';
    for (const p of frase.split(/(,?\s+(?:e|mas|porque|além disso,?)\s+)/i)) {
      const palavras = p.trim().split(/\s+/).length;
      if (/^,?\s+(e|mas|porque|além disso,?)\s+$/i.test(p)) atual += p;
      else if (palavras >= 4 && atual.trim().split(/\s+/).length >= 5) {
        partes.push(atual.replace(/,?\s+(e|mas|porque|além disso,?)\s+$/i, ''));
        atual = p;
      } else atual += p;
    }
    if (atual.trim()) partes.push(atual.trim());
  }
  return partes.map((x) => x.trim()).filter(Boolean);
}
const SEM_PROBLEMA = /\bnao (e|ha|tenho|temos|tem) (o |um |nenhum )?problema|\b(esta|vai|anda) (tudo )?(bem|ok|em ordem|sob controle|resolvid\w)\b/;
const temasDe = (t) => TEMAS.filter((tema) => tema.re.test(t)).sort((a, b) => t.search(a.re) - t.search(b.re));
export function temasDaDor(resposta) {
  const achados = [];
  const junta = (trecho, t = texto(trecho)) => {
    for (const tema of temasDe(t)) if (!achados.some((x) => x.tema === tema)) achados.push({ tema, trecho, t });
  };
  for (const inteira of String(resposta || '').split(/(?<=[.;!?])\s+|\n+/)) {
    // "Não tenho problema de caixa, o que falta é cliente": só a segunda parte é dor.
    const frase = SEM_PROBLEMA.test(texto(inteira)) ? inteira.split(/,\s*|\s+mas\s+/).filter((p) => !SEM_PROBLEMA.test(texto(p))).join(', ') : inteira;
    const partes = oracoes(frase).filter((p) => temasDe(texto(p)).length);
    // Só se divide a frase quando ela traz mais de uma dor; senão, a citação é a frase inteira.
    if (new Set(partes.flatMap((p) => temasDe(texto(p)))).size > 1 && partes.length > 1) partes.forEach((p) => junta(p));
    else if (frase.trim()) junta(frase.trim());
  }
  return achados;
}

// ——— A leitura completa ———
const PONTE = {
  financeiro: 'Antes de investir nisso, precisa saber quanto pode investir sem apertar o caixa.',
  comercial: 'Para isso, os contatos e os orçamentos precisam de rotina e de acompanhamento.',
  marketing: 'Para isso, a empresa precisa ser lembrada por quem ainda não compra dela.',
  estrategia: 'Para isso, a direção precisa estar escrita: o mercado, os concorrentes e a meta de 12 meses.',
};
const PASSO_AREA = {
  financeiro: 'Registrar as entradas e saídas e olhar o caixa das próximas semanas.',
  comercial: 'Anotar o próximo passo de cada contato e retomar os orçamentos parados.',
  marketing: 'Definir a frequência das publicações e anotar o que cada canal traz.',
  estrategia: 'Escrever a meta de 12 meses e listar 3 concorrentes com preço.',
};
const SOLUCAO_AREA = {
  financeiro: 'O Financeiro do PENN App fecha o mês, mostra o caixa dos próximos 90 dias e quanto vender para não ter prejuízo.',
  comercial: 'O Comercial do PENN App busca clientes novos, acompanha cada negociação e retoma as propostas paradas.',
  marketing: 'O Marketing do PENN App acompanha os concorrentes, define a pauta das publicações e mede o resultado de cada uma.',
  estrategia: 'O PENN Diagnóstico define a meta de 12 meses, mede o mercado com fonte e compara os concorrentes.',
};
const peloNome = (id) => (id === 'estrategia' ? 'pelo Planejamento Estratégico' : `pelo ${areaPorId(id).nome}`);
const PESO = { falta: 0, parcial: 1, esclarecer: 2, tem: 3, nota: 3 };

export function lerPreDiagnostico(respostas, { area } = {}) {
  // Todas as perguntas de área respondidas: o bloco marcado e os complementos.
  const itens = [];
  const blocos = [[respostas.areaId, respostas, null]];
  for (const [id, lista] of Object.entries(respostas.complementos || {})) for (const c of lista || []) blocos.push([id, c, c.respondente || null]);
  for (const [id, fonte, respondente] of blocos) {
    frentesDaArea(id).forEach((fr, i) => {
      const p = PERGUNTAS_AREA[id][i].id;
      const estado = lerResposta(fonte[p], fr);
      if (estado) itens.push({ chave: `${id}.${p}`, area: id, pergunta: p, fr, resposta: String(fonte[p]).trim(), estado, quem: respondente });
    });
  }
  // O fecho: o que custou e as horas pedem número; o resto fica registrado.
  const horas = /\d+\s*(h\b|hora)/i.test(respostas.f3 || '');
  const estadoF = (t, ok) => (!t ? null : ok ? 'nota' : NAO_SABE.test(texto(t)) ? 'falta' : 'esclarecer');
  const fecho = [
    ['f1', 'A maior dor', respostas.f1 ? 'nota' : null],
    ['f2', 'O que isso já custou', estadoF(respostas.f2, quantificada(respostas.f2)), 'Quanto essa dor custou nos últimos 12 meses?'],
    ['f3', 'O tempo que isso consome', estadoF(respostas.f3, horas), 'Quantas horas por semana essa dor consome?'],
    ['f4', 'O uso de inteligência artificial', respostas.f4 ? 'nota' : null],
    ['f5', 'O que acontece se nada mudar', respostas.f5 ? 'nota' : null],
  ].filter(([, , e]) => e).map(([id, frente, estado, pergunta]) => ({ id, frente, estado, pergunta, resposta: String(respostas[id]).trim() }));

  // A dor escrita manda. O que já custou dinheiro entra depois dela, quando fala de outra dor. Sem tema em nenhuma das
  // duas, valem as outras respostas do fecho.
  const dorPrincipal = temasDaDor(respostas.f1);
  const temas = [];
  const ouve = (id) => {
    for (const x of temasDaDor(respostas[id])) if (!temas.some((y) => y.tema === x.tema)) temas.push({ ...x, origem: id });
  };
  ouve('f1');
  if (quantificada(respostas.f2)) ouve('f2');
  for (const id of ['f5', 'f3']) if (!temas.length) ouve(id);

  const usados = new Set();
  const pesa = respostas.dor >= 4 || quantificada(respostas.f2) || quantificada(respostas.f1);
  const SOBRE = { f1: 'a maior dor', f2: 'o que isso já custou', f3: 'o tempo', f5: 'o que acontece se nada mudar' };
  const deTema = ({ tema, trecho, t, origem }) => {
    const provas = [{ sobre: SOBRE[origem], texto: cita(trecho) }];
    const apoio = tema.apoio.map((k) => itens.find((x) => x.chave === k && PESO[x.estado] < 2 && !usados.has(x))).filter(Boolean).slice(0, 2);
    for (const x of apoio) {
      usados.add(x);
      provas.push({ sobre: x.fr.sobre, texto: cita(x.resposta) });
    }
    const f = tema.extra.find((k) => respostas[k] && k !== origem && !usados.has(k) && (tema.extraRe || tema.re).test(texto(respostas[k])) && !NAO_SABE.test(texto(respostas[k])));
    if (f && provas.length < 3) usados.add(f) && provas.push({ sobre: SOBRE[f], texto: cita(respostas[f]) });
    const direto = apoio.find((x) => x.estado === 'falta');
    return { id: tema.id, area: tema.area, daDor: true, gravidade: pesa ? 'alta' : 'media', titulo: val(tema.titulo, t), provas, provoca: val(tema.provoca, t), passo: direto && tema.area !== null ? direto.fr.passo : val(tema.passo, t), solucao: tema.solucao };
  };
  const deFrente = (x) => ({ id: x.chave, area: x.area, daDor: false, gravidade: x.estado === 'falta' ? 'media' : 'baixa', titulo: x.fr.titulo, provas: [{ sobre: x.fr.sobre, texto: cita(x.resposta) }], provoca: x.fr.provoca, passo: x.fr.passo, solucao: SOLUCAO_AREA[x.area] });

  const daDor = temas.map(deTema);
  const abertas = itens.filter((x) => PESO[x.estado] < 2).sort((a, b) => PESO[a.estado] - PESO[b.estado] || (b.area === area) - (a.area === area));
  const livres = abertas.filter((x) => !usados.has(x));
  // Um lugar é da área do primeiro passo, quando a dor escrita não fala dela.
  const reserva = daDor.slice(0, 3).some((p) => p.area === area) ? null : livres.find((x) => x.area === area);
  const pontos = daDor.slice(0, reserva ? 2 : 3);
  const tambem = daDor.slice(pontos.length);
  if (reserva) pontos.push(deFrente(reserva));
  for (const x of livres) if (pontos.length < 3 && x !== reserva && !pontos.some((p) => p.passo === x.fr.passo)) pontos.push(deFrente(x));
  const ordem = { alta: 0, media: 1, baixa: 2 };
  pontos.sort((a, b) => ordem[a.gravidade] - ordem[b.gravidade]);

  // O caminho: uma área só, com o motivo e o que as respostas mostram dela.
  const principal = temas[0]?.tema;
  const daArea = abertas.filter((x) => x.area === area);
  const nome = areaPorId(area)?.nome || '';
  const ponte = !area ? '' : principal && principal.area !== area ? `${principal.quer} ${PONTE[area]} Por isso, começamos ${peloNome(area)}.`
    : daArea.length ? `A dor que você contou e as suas respostas apontam para o mesmo lugar. Por isso, começamos ${peloNome(area)}.`
      : principal ? `A dor que você contou aponta para esta área. Por isso, começamos ${peloNome(area)}.` : `Pelas suas respostas, começamos ${peloNome(area)}.`;
  const passos = [...new Set(daArea.map((x) => x.fr.passo))].slice(0, 3);

  // Semáforo: só das áreas com respostas, sempre com a conta escrita (a cor não é a única informação).
  const areas = ['financeiro', 'comercial', 'marketing', 'estrategia'].map((id) => {
    const l = itens.filter((x) => x.area === id);
    const n = (e) => l.filter((x) => x.estado === e).length;
    const falta = n('falta');
    const aberto = n('parcial') + n('esclarecer');
    const cor = !l.length ? 'sem' : falta >= 3 ? 'vermelho' : falta || aberto ? 'amarelo' : 'verde';
    const partes = [[falta, falta === 1 ? 'falta' : 'faltam'], [n('parcial'), 'em parte'], [n('esclarecer'), 'a esclarecer'], [n('tem'), 'em ordem']].filter(([q]) => q).map(([q, r]) => `${q} ${r}`);
    return { id, nome: areaPorId(id).nome, cor, texto: l.length ? partes.join(', ') : 'Sem respostas nesta área' };
  });

  const perguntas = [...itens.filter((x) => x.estado === 'esclarecer').map((x) => x.fr.pergunta), ...fecho.filter((x) => x.estado === 'esclarecer').map((x) => x.pergunta)];
  // Dor que não casou com nenhum tema: a capa cita a frase inteira e a causa vira a primeira pergunta da conversa.
  if (!dorPrincipal.length) perguntas.unshift('Quando a dor que você contou aparece no dia a dia, e o que acontece em seguida?');
  const frases = dorPrincipal.slice(0, 2).map(({ tema, t }) => val(tema.manchete, t));
  return { itens, fecho, temas: temas.map((x) => x.tema.id), frases, pontos, tambem, perguntas: [...new Set(perguntas)], areas, caminho: { area, nome, ponte, passos: passos.length ? passos : area ? [PASSO_AREA[area]] : [], provas: daArea.slice(0, 3).map((x) => ({ sobre: x.fr.sobre, texto: cita(x.resposta), estado: ESTADOS[x.estado] })) } };
}
