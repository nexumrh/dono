// Autoatendimento do cliente pelo WhatsApp (NexumCell): responde na hora, sem esperar atendente.
//   vencimento · pede a troca do dia de vencimento (pedido VENCIMENTO, igual ao app)
//   roubo      · comunica roubo, furto ou perda e trava o aparelho (com confirmação)
//   pedidos    · andamento dos pedidos + declaração de quitação dos contratos quitados
//   comprar    · crédito pré-aprovado, vitrine e lojas da cidade · indique: link e valor da indicação
//   comprovante· lê a foto do comprovante, confere e libera 24 h enquanto o financeiro dá baixa
//   pagar    · valor de hoje + link de pagamento (PIX) de cada contrato
//   contrato · link do contrato em PDF
//   guia     · passo a passo com imagens de como pagar e usar o app
//   acordo   · renegociação: atraso de hoje, quitação com desconto, e o pedido de acordo em X vezes
//   liberar  · celular travado: libera 20 minutos para pagar (até 2 vezes por parcela)
// Usado pelo menu do robô, por palavras-chave e pela fila waSaida ({auto:'pagar'|...}) que a IA e o CRM gravam.

import { pdfDoHtml, pdfExtrato, pdfQuitacao } from './pdf.js';
const so = (s) => String(s || '').replace(/\D/g, '');
const r2 = (n) => Math.round(n * 100) / 100;
const brl = (n) => 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtD = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/');
const hoje = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const dias = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
export const URL_CLIENTE = (process.env.CLIENTE_URL || 'https://nexumrh.github.io/cliente/').replace(/\/?$/, '/');
const linkPagar = (tk) => URL_CLIENTE + '?pagar=' + encodeURIComponent(tk);
const linkContrato = (tk) => URL_CLIENTE + '?contrato=' + encodeURIComponent(tk) + '&pdf=1';

export const GUIA = [
  ['Acesse o aplicativo NexumCell', 'Informe o CPF, a data de nascimento e os 4 últimos dígitos do celular. Pelo link de pagamento, o acesso é direto às parcelas.'],
  ['Selecione "Pagar com PIX"', 'A parcela do mês é exibida primeiro, com o valor atualizado.'],
  ['Selecione "Copiar código PIX"', 'O código será copiado automaticamente para o seu celular.'],
  ['Conclua no aplicativo do seu banco', 'Acesse a área Pix, escolha "Pix Copia e Cola", cole o código e confirme o pagamento.'],
  ['Pagamento confirmado', 'A confirmação é automática em até 1 minuto e, se o aparelho estiver bloqueado, ele é liberado.'],
  ['Consulte a seção Faturas', 'Em Faturas você acompanha os valores em aberto, baixa os recibos e pode solicitar acordo para parcelas em atraso.'],
].map(([t, s], i) => ({ url: URL_CLIENTE + `ajuda/pagar-${i + 1}.png`, legenda: `*Passo ${i + 1} de 6 · ${t}*\n${s}` }));

// guias com imagens para a equipe das lojas (enviados pelo CRM): instalar a trava e fazer a venda
const GUIAS_URL = 'https://nexumrh.github.io/dono/treino/guias/';
export const GUIA_TRAVA = [
  ["trava-1.jpg", "instalação da trava", "No último passo, instale a trava. Restaure o aparelho de fábrica, toque seis vezes na primeira tela de boas-vindas, conecte no Wi-Fi e leia este QR code. O aparelho baixa e instala o app NexumCell sozinho."],
  ["trava-2.jpg", "Se o QR não funcionar", "Se o QR code não funcionar no aparelho, use Instalar pelo computador, com o cabo USB. Existe um módulo só sobre isso no treinamento. Nunca entregue o aparelho sem a trava."],
  ["trava-3.jpg", "3. Baixe o instalador", "No computador, na etapa da trava, abra Instalar pelo computador e toque em Baixar instalador para o computador. O arquivo serve só para aquela venda. Dê dois cliques nele. Se o Windows avisar, clique em Mais informações e em Executar assim mesmo."],
  ["trava-4.jpg", "Trava confirmada", "Quando o aparelho confirma a trava, esta caixa fica verde: trava instalada e confirmada. Só agora a venda está concluída e você pode entregar o aparelho ao cliente."],
  ["trava-5.jpg", "6. Confira e entregue", "Tire o cabo, conecte o celular no Wi-Fi e abra o app NexumCell uma vez. Espere a tela da venda ficar verde. Por fim, desligue a depuração USB e entregue o aparelho."]
].map(([f, t, s], i, a) => ({ url: GUIAS_URL + f, legenda: `*Como instalar a trava · passo ${i + 1} de ${a.length}*\n*${t}*\n${s}` }));
export const GUIA_VENDA = [
  ["venda-1.jpg", "Os 8 passos da venda", "Toda venda tem oito passos, que aparecem no alto da tela: documento, biometria, contato, análise, aparelho, contrato, entrada e trava. O sistema só deixa avançar quando o passo atual está completo, e nenhum passo pode ser pulado."],
  ["venda-2.jpg", "Etapa 2: biometria facial", "No passo dois é feita a biometria. Peça ao cliente para tirar óculos escuros e boné e ficar num lugar iluminado. O rosto precisa ficar dentro do oval."],
  ["venda-3.jpg", "Etapa 3: contato", "No passo três, cadastre dois telefones do próprio cliente, diferentes entre si. Nunca coloque o seu telefone, de outro vendedor ou de alguém da equipe: o sistema bloqueia e isso é tratado como fraude. A equipe vai confirmar os dados pelo WhatsApp em até três dias."],
  ["venda-4.jpg", "Proposta aprovada", "Quando aprovada, aparece o valor que o cliente pode financiar. Toque em Vamos escolher o aparelho para seguir. Se for reprovada, explique com educação e informe que ele pode tentar de novo depois de trinta dias."],
  ["venda-5.jpg", "Etapa 5: escolha do aparelho", "No passo cinco, escolha a marca e o modelo. Só aparecem os aparelhos que estão no estoque da sua loja, com a quantidade disponível de cada memória."],
  ["venda-6.jpg", "Etapa 6: contrato", "No passo seis aparece o contrato completo. Leia com o cliente os pontos principais: valor, parcelas, juros, e a cláusula do bloqueio do aparelho em caso de atraso. Nunca prometa nada que não esteja no contrato."],
  ["venda-7.jpg", "Etapa 7: entrada", "No passo sete, receba a entrada. Informe o valor, a forma de pagamento e o comprovante. O aparelho só sai da loja com a entrada paga. Se vender chip ou plano junto, registre aqui também. Marque a confirmação e toque em Confirmar entrada e instalar a trava."],
  ["venda-8.jpg", "Concluir a venda", "Toque em Concluir venda. Antes de o cliente ir embora, mostre o app NexumCell no celular dele: lá ele vê as faturas, paga por PIX, baixa o contrato e fala com o suporte."]
].map(([f, t, s], i, a) => ({ url: GUIAS_URL + f, legenda: `*Como fazer a venda · passo ${i + 1} de ${a.length}*\n*${t}*\n${s}` }));

export function valorHoje(p, ap) {
  const d = dias(p.venc, hoje());
  if (d < 0) return r2(p.valor * (1 - (+ap.descontoPct || 0) / 100));
  if (d === 0) return +p.valor;
  return r2(p.valor * (1 + (+ap.multaPct || 0) / 100 + ((+ap.moraDiaPct || 0) / 100) * d));
}
// mesma conta do app do cliente: parcelas futuras saem pelo valor principal (sem os juros)
export function quitacao(ap) {
  const n = +ap.nParcelas || (ap.parcelas || []).length, princ = n ? (+ap.financiado || 0) / n : 0, h = hoje();
  let total = 0, cheio = 0;
  for (const p of (ap.parcelas || []).filter((x) => !x.pago)) {
    const vh = valorHoje(p, ap), fut = p.venc > h;
    if (fut && princ > 0) { total += Math.min(princ, p.valor); cheio += p.valor; } else { total += vh; cheio += fut ? p.valor : vh; }
  }
  return { total: r2(total), desconto: r2(cheio - total) };
}
const linkQuitacao = (tk) => URL_CLIENTE + '?quitacao=' + encodeURIComponent(tk) + '&pdf=1';
const encerrado = (ap) => ap.quitado || ['QUITADO', 'CANCELADO', 'CANCELADA', 'REPROVADA'].includes(ap.status);

// PIX copia e cola + QR Code da parcela, gerado pelo servidor (o mesmo do app do cliente)
let _serv = null;
async function servidor(db) { if (_serv !== null) return _serv; try { _serv = String((await db.collection('publico').doc('vitrine').get()).data()?.servidor || '').replace(/\/$/, ''); } catch (e) { _serv = ''; } return _serv; }
export async function pixParcela(db, tk, n) {
  const sv = await servidor(db); if (!sv.startsWith('https://')) return null;
  try { const r = await fetch(sv + '/api/pix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: tk, n }) }); const j = await r.json(); return r.ok && j.copiaECola ? j : null; } catch (e) { return null; }
}
async function itensPix(db, c) {
  const h = hoje(), ab = (c.ap.parcelas || []).filter((p) => !p.pago).sort((a, b) => a.venc.localeCompare(b.venc)); if (!ab.length) return [];
  const p = ab[0], pix = await pixParcela(db, c.tk, p.n), out = [];
  if (pix) {
    if (pix.qrBase64) out.push({ imagemB64: pix.qrBase64, legenda: `*PIX · parcela ${p.n} · contrato nº ${c.ap.vendaNumero}*\nValor: *${brl(pix.valor ?? valorHoje(p, c.ap))}*\nLeia o QR Code no aplicativo do seu banco ou use o código *Pix Copia e Cola* da próxima mensagem.` });
    else out.push({ texto: `*PIX · parcela ${p.n} · contrato nº ${c.ap.vendaNumero}*\nValor: *${brl(pix.valor ?? valorHoje(p, c.ap))}*\nCopie o código da próxima mensagem e cole em *Pix Copia e Cola* no aplicativo do seu banco.` });
    out.push({ texto: pix.copiaECola });
  } else out.push({ texto: `Para pagar a parcela ${p.n} via PIX, acesse o pagamento seguro:\n${linkPagar(c.tk)}` });
  if (ab.filter((x) => x.venc < h).length > 1) out.push({ texto: 'Após confirmar este pagamento, responda *1* para receber o PIX da próxima parcela em atraso.' });
  return out;
}

// contratos do cliente: pelo CPF da conversa ou pelo número de WhatsApp cadastrado
export async function contratosDe(db, numero, cpf) {
  const tel = so(numero).replace(/^55(?=\d{10,11}$)/, ''), variantes = [...new Set([tel, tel.length === 11 ? tel.slice(0, 2) + tel.slice(3) : tel.slice(0, 2) + '9' + tel.slice(2)])];
  let vendas = [];
  try {
    if (!cpf) for (const t of variantes) { const q = await db.collection('clientes').where('telefones', 'array-contains', t).limit(1).get(); if (!q.empty) { cpf = q.docs[0].id; break; } }
    if (cpf) vendas = (await db.collection('vendas').where('clienteCpf', '==', so(cpf)).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!vendas.length) for (const t of variantes) { const q = await db.collection('vendas').where('cliente.telefones', 'array-contains', t).get(); if (!q.empty) { vendas = q.docs.map((d) => ({ id: d.id, ...d.data() })); break; } }
  } catch (e) { console.error('contratos', e.message); }
  const out = [];
  for (const v of vendas.filter((x) => x.aparelhoToken && !['REPROVADA', 'CANCELADA', 'PENDENTE', 'EM_ANALISE'].includes(x.status))) {
    try { const s = await db.collection('aparelhos').doc(v.aparelhoToken).get(); if (s.exists) out.push({ venda: v, ap: s.data(), tk: v.aparelhoToken }); } catch (e) { }
  }
  return { cpf, lista: out.sort((a, b) => (+b.venda.numero || 0) - (+a.venda.numero || 0)) };
}

const SEM_CONTRATO = 'Não localizamos um contrato vinculado a este número de WhatsApp.\n\nPara identificarmos o seu cadastro, envie em uma única mensagem o *CPF do titular* e a *data de nascimento*, conforme o exemplo:\n123.456.789-00 10/05/1990';
const nomeAp = (c) => [c.ap.marca, c.ap.modelo].filter(Boolean).join(' ') || 'celular';

function textoPagar(c) {
  const ap = c.ap, h = hoje(), ab = (ap.parcelas || []).filter((p) => !p.pago).sort((a, b) => a.venc.localeCompare(b.venc)), atr = ab.filter((p) => p.venc < h);
  if (encerrado(ap) || !ab.length) return `*Contrato nº ${ap.vendaNumero}* · ${nomeAp(c)}\nEste contrato está quitado. Não há parcelas em aberto.`;
  const linhas = [`*Contrato nº ${ap.vendaNumero}* · ${nomeAp(c)}`];
  if (atr.length) linhas.push(`Parcelas em atraso: *${atr.length}*\nValor atualizado para hoje: *${brl(atr.reduce((s, p) => s + valorHoje(p, ap), 0))}* (com multa e juros)`);
  else linhas.push(`Próxima parcela: *${ab[0].n}ª de ${ab.length + (ap.parcelas || []).filter((p) => p.pago).length}*\nValor: *${brl(valorHoje(ab[0], ap))}*${ab[0].venc > h && +ap.descontoPct ? ` (já com ${+ap.descontoPct}% de desconto por antecipação)` : ''}\nVencimento: *${ab[0].venc === h ? 'hoje' : fmtD(ab[0].venc)}*`);
  return linhas.join('\n');
}

// monta as mensagens de cada ação: [{texto} | {imagem:{url,legenda}}]; e devolve estado para gravar na conversa
export async function montar(db, acao, { numero, cpf, c: conversa = {}, cfg = {} }) {
  const { cpf: cpfAchado, lista } = await contratosDe(db, numero, cpf);
  const msgs = [], estado = cpfAchado && !cpf ? { cpf: cpfAchado, cliente: true } : {};
  const ativos = lista.filter((c) => !encerrado(c.ap)), h = hoje();
  if (acao === 'guiaTrava' || acao === 'guiaVenda') {
    const g = acao === 'guiaTrava' ? GUIA_TRAVA : GUIA_VENDA;
    msgs.push({ texto: acao === 'guiaTrava' ? '*NexumCell · Guia de instalação da trava*\nSiga o passo a passo abaixo. Em caso de dúvida, responda esta mensagem.' : '*NexumCell · Guia da venda*\nConfira abaixo as etapas da venda no portal. Em caso de dúvida, responda esta mensagem.' });
    g.forEach((x) => msgs.push({ imagem: x }));
    return { msgs, estado: {} };
  }
  if (acao === 'portal') {
    const c = ativos[0] || lista[0];
    msgs.push({ texto: `*Aplicativo NexumCell*\nNo aplicativo você acompanha as parcelas, paga via PIX, baixa recibos e o contrato:\n${c ? URL_CLIENTE + '?pagar=' + encodeURIComponent(c.tk) : URL_CLIENTE}\n\nPara entrar, use o CPF, a data de nascimento e os 4 últimos dígitos do celular cadastrado. No Android, toque em *Instalar* ou *Adicionar à tela inicial*.` });
    return { msgs, estado };
  }
  if (acao === 'guia') {
    msgs.push({ texto: '*Guia de pagamento e uso do aplicativo NexumCell*\nConfira abaixo o passo a passo:' });
    GUIA.forEach((g) => msgs.push({ imagem: g }));
    const c = ativos[0];
    msgs.push({ texto: c ? `Para receber o código PIX da sua parcela, responda *1*.\n\nAplicativo NexumCell:\n${URL_CLIENTE}\nNo Android, toque em *Instalar* ou *Adicionar à tela inicial*.` : `Aplicativo NexumCell:\n${URL_CLIENTE}\nNo Android, toque em *Instalar* ou *Adicionar à tela inicial*.` });
    return { msgs, estado };
  }
  if (!lista.length && acao === 'comprar') return { msgs: [{ texto: await ofertaCompra(db, numero) }], estado: { ...estado, naoCliente: true, aguardandoCompra: { ate: Date.now() + 72 * 3600e3 } } };
  if (!lista.length) return { msgs: [{ texto: SEM_CONTRATO }], estado: { ...estado, aguardandoCpf: acao } };
  if (acao === 'pagar') {
    const alvo = (ativos.length ? ativos : lista).slice(0, 3);
    for (const c of alvo) { msgs.push({ texto: textoPagar(c) }); if (!encerrado(c.ap)) { msgs.push(...await itensPix(db, c)); try { msgs.push({ pdf: await pdfExtrato(c.ap, valorHoje, h), nome: `Extrato-contrato-${c.ap.vendaNumero}.pdf`, legenda: `Extrato das parcelas · contrato nº ${c.ap.vendaNumero}` }); } catch (e) { console.error('extrato pdf', e.message); } } }
    if (ativos.length) msgs.push({ texto: 'Após o pagamento, a confirmação é automática e, se o aparelho estiver bloqueado, a liberação ocorre em até 1 minuto.\n\nPara ver o passo a passo com imagens, responda *3*. Para voltar ao menu, digite *0*.' });
  } else if (acao === 'contrato') {
    for (const c of lista.slice(0, 3)) {
      let pdf = null; try { const d = (await db.collection('contratos').doc(c.tk).get()).data(); if (d?.html) pdf = await pdfDoHtml(d.html, `CONTRATO Nº ${c.ap.vendaNumero}`, `${c.ap.lojaNome || 'NexumCell'} · segunda via`); } catch (e) { console.error('contrato pdf', e.message); }
      if (pdf) msgs.push({ pdf, nome: `Contrato-NexumCell-${c.ap.vendaNumero}.pdf`, legenda: `*Segunda via do contrato*\nContrato nº ${c.ap.vendaNumero} · ${nomeAp(c)} · ${c.ap.lojaNome || 'NexumCell'}` });
      else msgs.push({ texto: `*Segunda via do contrato*\nContrato nº ${c.ap.vendaNumero} · ${nomeAp(c)}\nO arquivo deste contrato ainda não está disponível para envio automático. Responda *10* para que o Suporte envie a sua via.` });
    }
    msgs.push({ texto: 'Os recibos das parcelas pagas estão disponíveis no aplicativo, na seção *Faturas*.' });
  } else if (acao === 'acordo') {
    const c = ativos.find((x) => (x.ap.parcelas || []).some((p) => !p.pago && p.venc < h)) || ativos[0];
    if (!c) { msgs.push({ texto: 'Todos os seus contratos estão quitados. Não há valores a renegociar.' }); return { msgs, estado }; }
    const ap = c.ap, atr = (ap.parcelas || []).filter((p) => !p.pago && p.venc < h), q = quitacao(ap);
    const tAtr = r2(atr.reduce((s, p) => s + valorHoje(p, ap), 0)), sMulta = r2(atr.reduce((s, p) => s + (+p.valor || 0), 0));
    const max = Math.min(12, Math.max(2, +cfg.acordoMaxParcelas || 4));
    const t = [`*Renegociação · Contrato nº ${ap.vendaNumero}*\nAparelho: ${nomeAp(c)}\n`];
    if (atr.length) t.push(`Parcelas em atraso: *${atr.length}*\nValor atualizado para hoje: *${brl(tAtr)}* (com multa e juros)`);
    else t.push('Não há parcelas em atraso neste contrato.');
    t.push(`Quitação total do contrato hoje: *${brl(q.total)}*${q.desconto > 0 ? ` (desconto de ${brl(q.desconto)} nos juros)` : ''}`);
    t.push('\nPara pagar as parcelas em atraso via PIX, responda *1*. Para quitar o contrato à vista, responda *10* e o Suporte envia o código PIX da quitação.');
    if (atr.length && cfg.acordoCliente !== 'nao' && !(ap.acordoPedidoEm && Date.now() - ap.acordoPedidoEm < 30 * 864e5)) {
      t.push(`\n*Parcelamento do atraso*\nResponda com a quantidade de parcelas desejada, de *1* a *${max}*.\nValor do atraso sem encargos: ${brl(sMulta)}. Os valores finais serão confirmados pelo setor financeiro.${cfg.acordoLiberar !== 'nao' && !ap.roubo ? `\nAo solicitar, o aparelho será liberado por ${Math.min(120, Math.max(0, +cfg.acordoLiberarHoras || 48))} horas enquanto o acordo é formalizado.` : ''}`);
      estado.aguardandoAcordo = { tk: c.tk, max, ate: Date.now() + 2 * 3600e3 };
    } else if (atr.length && ap.acordoPedidoEm) t.push('\nJá existe uma solicitação de acordo neste mês. Nossa equipe entrará em contato por esta conversa.');
    msgs.push({ texto: t.join('\n') });
  } else if (acao === 'liberar') {
    const c = ativos.find((x) => (x.ap.parcelas || []).some((p) => !p.pago)) || null;
    if (!c) { msgs.push({ texto: 'Não há parcelas em aberto neste contrato. Caso o aparelho permaneça bloqueado, responda *10* para falar com o Suporte.' }); return { msgs, estado }; }
    const r = await liberar20(db, c);
    msgs.push({ texto: r.ok
      ? `*Liberação temporária concedida*\nO seu ${nomeAp(c)} foi liberado por *20 minutos* para o pagamento da parcela ${r.parcela} (${r.usadas}ª de 2 liberações disponíveis para esta parcela).\nCom a internet ligada, a liberação ocorre em até 1 minuto.\n\n${textoPagar(c)}`
      : `${r.erro}\n\nO pagamento pode ser feito por outro celular ou computador: responda *1* para receber o código PIX.\n\nPara falar com o Suporte, responda *10*.` });
  } else if (acao === 'vencimento') {
    const c = ativos[0];
    if (!c) { msgs.push({ texto: 'Todos os seus contratos estão quitados.' }); return { msgs, estado }; }
    const ab = (c.ap.parcelas || []).filter((p) => !p.pago).sort((a, b) => a.venc.localeCompare(b.venc));
    msgs.push({ texto: `*Alteração da data de vencimento · Contrato nº ${c.ap.vendaNumero}*\nVencimento atual: todo dia *${+String(ab[0]?.venc || '').slice(8, 10) || '—'}*.\n\nResponda com o *novo dia* desejado (de 1 a 28). A solicitação será analisada e confirmada por esta conversa, podendo haver ajuste proporcional na parcela seguinte.` });
    estado.aguardandoVenc = { tk: c.tk, ate: Date.now() + 2 * 3600e3 };
  } else if (acao === 'roubo') {
    const c = ativos.find((x) => !(x.ap.roubo && !x.ap.roubo.liberadoEm)) || ativos[0];
    if (!c) { msgs.push({ texto: 'Não localizamos contrato ativo para bloqueio. Responda *10* para falar com o Suporte.' }); return { msgs, estado }; }
    if (c.ap.roubo && !c.ap.roubo.liberadoEm) { msgs.push({ texto: `O aparelho ${nomeAp(c)} (contrato nº ${c.ap.vendaNumero}) já possui comunicado de ${String(c.ap.roubo.tipo || 'roubo').toLowerCase()} registrado e está bloqueado. Caso precise de ajuda, responda *10* para falar com o Suporte.` }); return { msgs, estado }; }
    msgs.push({ texto: `*Comunicado de roubo, furto ou perda*\nAparelho: ${nomeAp(c)} · Contrato nº ${c.ap.vendaNumero}\n\nApós o registro, o aparelho será *bloqueado* assim que se conectar à internet, impedindo o uso por terceiros. As parcelas do contrato permanecem válidas.\n\nInforme em uma única mensagem *o ocorrido* (roubo, furto ou perda) e *o local* (bairro e cidade).\nExemplo: Roubo, Centro, Foz do Iguaçu` });
    estado.aguardandoRoubo = { tk: c.tk, passo: 1, ate: Date.now() + 2 * 3600e3 };
  } else if (acao === 'pedidos') {
    const nomes = { ACORDO: 'Acordo do atraso', VENCIMENTO: 'Troca do vencimento', ASSISTENCIA: 'Assistência técnica', PROTECAO: 'Proteção do aparelho', DADOS: 'Atualização de cadastro', COMPROVANTE: 'Conferência de comprovante', TROCA: 'Troca do aparelho' };
    const st = { ABERTO: 'recebido, aguardando a loja', RECEBIDO: 'em análise', ANDAMENTO: 'em andamento', CONCLUIDO: 'concluído', APROVADO: 'aprovado', RECUSADO: 'recusado', CANCELADO: 'cancelado' };
    let peds = [];
    for (const c of lista.slice(0, 3)) { try { (await db.collection('pedidos').where('token', '==', c.tk).get()).docs.forEach((d) => peds.push(d.data())); } catch (e) { } }
    peds = peds.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0)).slice(0, 5);
    msgs.push({ texto: peds.length ? '*Suas solicitações*\n' + peds.map((p) => `• ${nomes[p.tipo] || p.tipo} · contrato nº ${p.vendaNumero} · ${new Date(p.criadoEm).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}: *${st[p.status] || String(p.status || '').toLowerCase()}*${p.resposta ? `\n  Retorno: ${String(p.resposta).slice(0, 200)}` : ''}`).join('\n') : 'Não há solicitações em andamento.' });
    const quit = lista.filter((c) => encerrado(c.ap) && c.ap.status !== 'CANCELADO' && (c.ap.parcelas || []).every((p) => p.pago));
    for (const c of quit.slice(0, 3)) { try { msgs.push({ pdf: await pdfQuitacao(c.ap, h), nome: `Quitacao-contrato-${c.ap.vendaNumero}.pdf`, legenda: `*Declaração de quitação*\nContrato nº ${c.ap.vendaNumero} · ${nomeAp(c)}` }); } catch (e) { msgs.push({ texto: `*Declaração de quitação*\nContrato nº ${c.ap.vendaNumero}: ${linkQuitacao(c.tk)}` }); } }
    if (!quit.length && ativos.length) msgs.push({ texto: 'A declaração de quitação será disponibilizada após a quitação do contrato. Para quitar antecipadamente com desconto, responda *4*.' });
  } else if (acao === 'comprar') {
    const c = lista[0], ap = c.ap, pre = lista.map((x) => x.ap.preAprovado).find(Boolean);
    let vit = {}; try { vit = (await db.collection('publico').doc('vitrine').get()).data() || {}; } catch (e) { }
    const t = [];
    if (pre) t.push(`*Crédito pré-aprovado*\nVocê possui crédito pré-aprovado para um novo aparelho${pre.valor ? ` de até *${brl(pre.valor)}*` : ''}. Basta comparecer a uma loja NexumCell com documento oficial com foto.`);
    else t.push('*Novo aparelho*\nRealize sua pré-análise de crédito gratuitamente e sem compromisso pelo link abaixo:');
    t.push(URL_CLIENTE + 'seja-cliente.html' + (ap.lojaId ? '?l=' + encodeURIComponent(ap.lojaId) : ''));
    try { const lj = ap.lojaId ? (await db.collection('lojas').doc(ap.lojaId).get()).data() || {} : {};
      if (lj.cidade) { const q = (await db.collection('lojas').where('cidade', '==', lj.cidade).get()).docs.map((d) => d.data()).filter((l) => !l.encerrada).slice(0, 4);
        if (q.length) t.push(`\n*Lojas NexumCell em ${lj.cidade}*\n` + q.map((l) => `• ${l.nome}${l.endereco ? ' · ' + l.endereco : ''}${l.telefone ? ' · ' + l.telefone : ''}`).join('\n')); } } catch (e) { }
    msgs.push({ texto: t.join('\n') });
    const tag = nxTag(ap.vendaNumero), link = URL_CLIENTE + 'seja-cliente.html?ind=' + tag + (ap.lojaId ? '&l=' + encodeURIComponent(ap.lojaId) : '');
    msgs.push({ texto: `*Programa de indicação*\nA cada indicação que resultar em compra, você recebe ${+vit.indicacaoValor ? `*${brl(vit.indicacaoValor)}* de desconto` : 'desconto'} na sua parcela.\n\nCompartilhe o link:\n${link}\n\nNa loja, a pessoa indicada também pode informar o código *NXC-${ap.vendaNumero}*.` });
  }
  return { msgs, estado };
}
function nxTag(n) { let x = (Math.max(0, Math.floor(+n || 0)) * 1103515245 + 12345) % 8031810176, s = ''; for (let i = 0; i < 7; i++) { s = String.fromCharCode(65 + (x % 26)) + s; x = Math.floor(x / 26); } return 'N' + s; }

// troca do vencimento: o cliente respondeu o novo dia
export async function pedirVencimento(db, pend, dia) {
  const ap = (await db.collection('aparelhos').doc(pend.tk).get()).data() || {};
  await db.collection('pedidos').add({ tipo: 'VENCIMENTO', token: pend.tk, vendaId: ap.vendaId || '', vendaNumero: ap.vendaNumero || 0, lojaId: ap.lojaId || '', lojaNome: ap.lojaNome || '', clienteNome: ap.clienteNome || '',
    marca: ap.marca || '', modelo: ap.modelo || '', imei: ap.imei || '', descricao: `Novo dia: ${dia} · pedido pelo WhatsApp`, status: 'ABERTO', criadoEm: Date.now(), novoDia: dia, origem: 'whatsapp' });
  return `*Solicitação registrada*\nAlteração do vencimento para todo dia *${dia}* · Contrato nº ${ap.vendaNumero}.\nA confirmação será enviada por esta conversa. Para acompanhar, responda *8*.`;
}
// roubo/furto/perda: passo 1 (o que e onde) → passo 2 (CONFIRMO) → trava
export async function passoRoubo(db, pend, texto) {
  const t = String(texto || '').trim();
  if (pend.passo === 1) {
    const tipo = /furt/i.test(t) ? 'Furto' : /perd|perdi/i.test(t) ? 'Perda' : /roub|assalt/i.test(t) ? 'Roubo' : '';
    const local = t.replace(/^\s*(roubo|furto|perda|perdi|fui roubad[oa]|assalto)\s*[,.:;-]?\s*/i, '').slice(0, 120);
    if (!tipo || local.length < 3) return { resposta: 'Por favor, informe em uma única mensagem o ocorrido (roubo, furto ou perda) e o local.\nExemplo: Roubo, Centro, Foz do Iguaçu', pend };
    return { resposta: `*Confirmação de bloqueio*\nOcorrência: ${tipo} · ${local}\n\nConfirma que o aparelho *não está em sua posse* e autoriza o *bloqueio*?\nResponda *CONFIRMO* para bloquear agora ou *0* para cancelar.`, pend: { ...pend, passo: 2, tipo, local } };
  }
  if (!/^confirmo\b/i.test(t)) return { resposta: 'Para confirmar o bloqueio, responda *CONFIRMO*. Para cancelar, responda *0*.', pend };
  const ref = db.collection('aparelhos').doc(pend.tk), ap = (await ref.get()).data() || {};
  const roubo = { tipo: pend.tipo, data: hoje(), local: pend.local, bo: '', relato: 'Comunicado pelo WhatsApp', em: Date.now(), via: 'WHATSAPP', localizar: false };
  await ref.set({ roubo }, { merge: true });
  await db.collection('logs').add({ em: Date.now(), acao: 'Roubo/perda comunicado pelo WhatsApp', alvo: pend.tk, detalhe: `nº ${ap.vendaNumero} · ${ap.clienteNome || ''} · ${pend.tipo} · ${pend.local}`, nome: 'Assistente NexumCell (WhatsApp)', role: 'IA' }).catch(() => {});
  return { resposta: `*Comunicado registrado*\nO aparelho ${[ap.marca, ap.modelo].filter(Boolean).join(' ')} (contrato nº ${ap.vendaNumero}) será *bloqueado* assim que se conectar à internet. A loja e o Suporte já foram notificados.\n\n*Próximos passos recomendados:*\n1. Registre o boletim de ocorrência (na delegacia ou pela Delegacia Online da Polícia Civil).\n2. Solicite à operadora o bloqueio do chip.\n3. Altere as senhas de e-mail, aplicativos bancários e redes sociais.\n\nAssim que tiver o número do boletim de ocorrência, envie nesta conversa.`, pend: null, fila: 'suporte' };
}

// comprovante (foto): a IA lê, confere com a parcela e o recebedor, e libera 24 h enquanto o financeiro dá baixa
export async function conferirComprovante(db, { numero, cpf, dataUrl, arquivo, ler, cfg = {} }) {
  const { lista } = await contratosDe(db, numero, cpf), h = hoje();
  const c = lista.filter((x) => !encerrado(x.ap)).find((x) => (x.ap.parcelas || []).some((p) => !p.pago));
  if (!c) return null;                                   // sem contrato em aberto: a foto segue para a equipe
  let j = {}; try { j = await ler(dataUrl); } catch (e) { console.error('comprovante', e.message); return null; }
  if (!j || !j.ehComprovante) return null;               // não é comprovante (foto do aparelho, documento...)
  const ap = c.ap, ab = (ap.parcelas || []).filter((p) => !p.pago).sort((a, b) => a.venc.localeCompare(b.venc)), par = ab[0];
  const valor = Math.round((+String(j.valor || 0).replace(',', '.') || 0) * 100) / 100, data = String(j.data || '').slice(0, 10);
  const id = String(j.idTransacao || '').replace(/\s+/g, '').slice(0, 80), idDoc = id.replace(/[\/]/g, '_');
  const problemas = [];
  if (!(valor > 0)) problemas.push('valor ilegível');
  else if (valor < valorHoje(par, ap) * 0.98 && valor < par.valor * 0.98) problemas.push(`valor ${brl(valor)} menor que a parcela (${brl(valorHoje(par, ap))})`);
  if (!data || dias(data, h) > 3 || dias(data, h) < 0) problemas.push(data ? `data ${fmtD(data)} fora do prazo` : 'sem data');
  const receb = String(ap.recebedor || cfg.recebedor || 'NEXUMCELL').toLowerCase().split(/\s+/)[0];
  if (j.recebedor && receb && !String(j.recebedor).toLowerCase().includes(receb)) problemas.push(`recebedor "${j.recebedor}"`);
  if (String(j.duvidas || '').trim()) problemas.push('imagem com sinal de edição ou corte');
  if (id) { try { const a = await db.collection('comprovantes').doc(idDoc).get(), b = await db.collection('comprovantesWa').doc(idDoc).get(); if (a.exists || b.exists) problemas.push('comprovante já enviado antes'); } catch (e) { } }
  else problemas.push('sem ID da transação');
  const ok = !problemas.length, agora = Date.now(), horas = Math.max(0, Math.min(72, +cfg.comprovanteLiberarHoras || 24));
  if (ok && id) await db.collection('comprovantesWa').doc(idDoc).set({ em: agora, token: c.tk, vendaNumero: ap.vendaNumero, n: par.n, valor, data, numero });
  const libera = ok && horas > 0 && !ap.roubo;
  if (libera) await db.collection('aparelhos').doc(c.tk).set({ liberadoAte: Math.max(+ap.liberadoAte || 0, agora + horas * 3600e3), modoPor: 'Comprovante enviado pelo WhatsApp', modoMotivo: `Liberado ${horas} h enquanto o financeiro confere o comprovante da parcela ${par.n}` }, { merge: true });
  await db.collection('pedidos').add({ tipo: 'COMPROVANTE', token: c.tk, vendaId: ap.vendaId || '', vendaNumero: ap.vendaNumero || 0, lojaId: ap.lojaId || '', lojaNome: ap.lojaNome || '', clienteNome: ap.clienteNome || '',
    marca: ap.marca || '', modelo: ap.modelo || '', imei: ap.imei || '', status: 'ABERTO', criadoEm: agora, origem: 'whatsapp', arquivo: arquivo || null,
    descricao: `Comprovante pelo WhatsApp: ${j.tipo || 'PIX'} de ${brl(valor)}${data ? ' em ' + fmtD(data) : ''}${j.pagador ? ' · pagador ' + j.pagador : ''}${id ? ' · ID ' + id : ''} · parcela ${par.n}. ${ok ? `Conferido pela IA${libera ? `; celular liberado ${horas} h` : ''}. Falta dar a baixa no CRM.` : 'Conferir: ' + problemas.join('; ') + '.'}${arquivo?.url ? ' Foto: ' + arquivo.url : ''}`,
    comprovante: { valor, data, id, pagador: j.pagador || '', recebedor: j.recebedor || '', n: par.n, ok, problemas } });
  return { ok, texto: ok
    ? `*Comprovante recebido*\nValor: *${brl(valor)}* · Data: ${fmtD(data)}\nParcela ${par.n} · Contrato nº ${ap.vendaNumero}\n\nAs informações conferem.${libera ? ` O aparelho foi liberado por *${horas} horas* enquanto o setor financeiro confirma a baixa.` : ' O setor financeiro fará a confirmação da baixa.'}\nAgradecemos o pagamento.`
    : `*Comprovante recebido*\nSeu comprovante foi encaminhado ao *setor financeiro* para conferência (${problemas[0]}). O retorno será dado por esta conversa.\n\nPagamentos realizados pelo link oficial da NexumCell são confirmados automaticamente em até 1 minuto.` };
}

async function liberar20(db, c) {
  const ref = db.collection('aparelhos').doc(c.tk), ap = (await ref.get()).data() || {}, agora = Date.now(), h = hoje();
  if (ap.roubo) return { erro: 'Este aparelho possui um bloqueio de segurança. Responda *10* para falar com o Suporte.' };
  const parc = (ap.parcelas || []).filter((p) => !p.pago).sort((a, b) => a.venc.localeCompare(b.venc))[0];
  if (!parc) return { erro: 'Não há parcela em aberto neste contrato.' };
  const usos = { ...(ap.lib20Parcelas || {}) }, ja = +usos[parc.n] || 0;
  if (ja >= 2) return { erro: `A parcela ${parc.n} já usou as 2 liberações de 20 minutos.` };
  usos[parc.n] = ja + 1;
  await ref.set({ liberadoAte: Math.max(+ap.liberadoAte || 0, agora + 20 * 60e3), lib20Em: agora, lib20Parcelas: usos, modoPor: 'Assistente NexumCell (WhatsApp, 20 min para pagar)', modoMotivo: `Liberação de 20 minutos para pagar a parcela ${parc.n} (${usos[parc.n]}ª de 2)` }, { merge: true });
  await db.collection('logs').add({ em: agora, acao: 'Liberação de 20 min para pagar (WhatsApp)', alvo: c.tk, detalhe: `nº ${ap.vendaNumero} · ${ap.clienteNome || ''} · parcela ${parc.n}${parc.venc < h ? ' (atrasada)' : ''} · ${usos[parc.n]}ª de 2`, nome: 'Assistente NexumCell (WhatsApp)', role: 'IA' }).catch(() => {});
  return { ok: true, parcela: parc.n, usadas: usos[parc.n] };
}

// o cliente respondeu o número de vezes do acordo
export async function pedirAcordo(db, pend, n, cfg = {}) {
  const ref = db.collection('aparelhos').doc(pend.tk), ap = (await ref.get()).data() || {}, h = hoje(), agora = Date.now();
  const atraso = (ap.parcelas || []).filter((p) => !p.pago && p.venc < h);
  if (!atraso.length) return 'Não há mais parcelas em atraso neste contrato. Obrigado!';
  if (ap.acordoPedidoEm && agora - ap.acordoPedidoEm < 30 * 864e5) return 'Já existe uma solicitação de acordo neste mês. Nossa equipe entrará em contato por esta conversa.';
  const valor = r2(atraso.reduce((s, p) => s + (+p.valor || 0), 0)), horas = Math.min(120, Math.max(0, +cfg.acordoLiberarHoras || 48));
  const libera = cfg.acordoLiberar !== 'nao' && horas > 0 && !ap.roubo;
  await db.collection('pedidos').add({ tipo: 'ACORDO', token: pend.tk, vendaId: ap.vendaId || '', vendaNumero: ap.vendaNumero || 0, lojaId: ap.lojaId || '', lojaNome: ap.lojaNome || '',
    clienteNome: ap.clienteNome || '', marca: ap.marca || '', modelo: ap.modelo || '', imei: ap.imei || '', status: 'ABERTO', criadoEm: agora, origem: 'whatsapp',
    descricao: `Quer acertar ${atraso.length} parcela(s) em atraso (${brl(valor)}) em ${n}x. Pedido pelo WhatsApp.`,
    acordo: { parcelas: n, valorAtraso: valor, qtdAtraso: atraso.length, liberadoAte: libera ? agora + horas * 3600e3 : 0 } });
  await ref.set({ acordoPedidoEm: agora, ...(libera ? { liberadoAte: Math.max(+ap.liberadoAte || 0, agora + horas * 3600e3), modoPor: 'Pedido de acordo pelo WhatsApp', modoMotivo: `Liberado ${horas} h enquanto a loja formaliza o acordo` } : {}) }, { merge: true });
  return `*Solicitação de acordo registrada*\nParcelas em atraso: *${atraso.length}* (${brl(valor)})\nForma solicitada: *${n}x*${libera ? `\nO aparelho foi liberado por ${horas} horas.` : ''}\n\nO setor financeiro confirmará os valores com você por esta conversa.`;
}

// intenção pela mensagem livre do cliente
export function intencao(t) {
  const s = String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/(como (eu )?pag|como (usa|uso|funciona) o app|passo a passo|tutorial|nao sei pagar|ensina)/.test(s)) return 'guia';
  if (/(roubad|roubaram|furtad|furtaram|assaltad|robad|robaron)/.test(s)) return 'roubo';
  if (/(como pago|como se paga|como usar la app)/.test(s)) return 'guia';
  if (/(pagar (mi|la) cuota|link de pago|cuanto debo|mi cuota)/.test(s)) return 'pagar';
  if (/(renegoci|acordo|parcelar (o )?atraso|negociar|quitar|quitacao|desconto pra quitar|valor pra quitar)/.test(s)) return 'acordo';
  if (/(bloquead|travad|trancad|liberar? (o )?(cel|aparelho)|desbloque)/.test(s)) return 'liberar';
  if (/(roubad|roubaram|furtad|furtaram|perdi (o|meu) (cel|aparelho)|assaltad)/.test(s)) return 'roubo';
  if (/(mudar|trocar|alterar).{0,20}(dia|data).{0,15}venc/.test(s)) return 'vencimento';
  if (/(declaracao de quitacao|carta de quitacao|meus pedidos|meu pedido|andamento)/.test(s)) return 'pedidos';
  if (/(comprar (outro|um|mais um) (cel|aparelho)|celular novo|trocar de celular|pre.?aprovad|indicar|indicacao|indique)/.test(s)) return 'comprar';
  if (/(contrato|2 ?a via do contrato|segunda via do contrato)/.test(s)) return 'contrato';
  if (/(boleto|pix|link (de|pra|para) pag|pagar (a |minha )?parcela|segunda via|2 ?a via|fatura|quanto (eu )?devo|valor da parcela)/.test(s)) return 'pagar';
  return '';
}

// o cliente mandou "CPF + nascimento" para achar o contrato (mesma conferência do login do app)
export async function conferirCpf(db, texto) {
  const t = String(texto || ''), cpf = so((t.match(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/) || [''])[0]);
  const d = t.replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/, '').match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (cpf.length !== 11 || !d) return { erro: 'Envie em uma única mensagem o CPF e a data de nascimento, conforme o exemplo:\n123.456.789-00 10/05/1990' };
  const ano = d[3].length === 2 ? (+d[3] > 30 ? '19' : '20') + d[3] : d[3], nasc = `${ano}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`;
  try {
    const vs = (await db.collection('vendas').where('clienteCpf', '==', cpf).get()).docs.map((x) => x.data());
    let ok = vs.some((v) => String(v.cliente?.nasc || v.clienteNasc || '').slice(0, 10) === nasc);
    if (!ok) { const c = (await db.collection('clientes').doc(cpf).get()).data() || {}; ok = String(c.nasc || '').slice(0, 10) === nasc; }
    if (ok) return { cpf, nome: vs[0]?.clienteNome || '' };
  } catch (e) { console.error('cpf', e.message); }
  return { naoAchou: true, cpf, erro: 'Não localizamos contrato com o CPF e a data de nascimento informados.\n\nConfira os dados e envie novamente em uma única mensagem, conforme o exemplo:\n123.456.789-00 10/05/1990' };
}

// espanhol: clientes do Paraguai e da Argentina
export function ehEspanhol(t) { const s = ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') + ' ';
  return /\b(hola|buen(os|as) (dias|tardes|noches)|quiero|necesito|cuota|celular bloqueado|como pago|gracias|por favor|tengo|puedo|ustedes|deuda|pagar la)\b/.test(s) && !/\b(obrigad|voce|quero|preciso|parcela)\b/.test(s); }

// ---------------------------------------------------------------- venda pelo WhatsApp para quem ainda não é cliente (1.9)
// O robô manda o link da pré-análise (com o número do WhatsApp), o cliente preenche, responde PRONTO e o robô
// acha a pré-análise pelo número, conta o resultado e passa a conversa para o Comercial com o resumo.
export async function ofertaCompra(db, numero, lojaId = '') {
  const tel = so(numero).replace(/^55(?=\d{10,11}$)/, '');
  const link = URL_CLIENTE + 'seja-cliente.html?wa=' + tel + (lojaId ? '&l=' + encodeURIComponent(lojaId) : '');
  return '*Compre seu celular parcelado na NexumCell*\n\nNão encontramos um contrato com os seus dados, mas você pode ser nosso cliente!\n\n' +
    '*1.* Faça a pré-análise de crédito, gratuita e sem compromisso (leva 2 minutos):\n' + link + '\n\n' +
    '*2.* Use *este mesmo número de WhatsApp* no cadastro.\n*3.* Quando terminar, responda *PRONTO* aqui que nós conferimos o resultado e o nosso Comercial dá continuidade à sua compra.\n\nPrefere falar com uma pessoa agora? Responda *12*.';
}
const ST_PRE = { PRE_APROVADO: 'pré-aprovada', NOVA: 'recebida e em análise', EM_ANALISE: 'em análise', NEGADO: 'não aprovada no momento', REPROVADO: 'não aprovada no momento' };
/** Pré-análise mais recente (até 3 dias) feita com este número de WhatsApp. */
export async function acharPreanalise(db, numero) {
  const fim = so(numero).slice(-8), desde = Date.now() - 3 * 864e5;
  const docs = (await db.collection('preanalises').where('criadoEm', '>=', desde).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  return docs.filter((p) => so(p.telefone).slice(-8) === fim).sort((a, b) => b.criadoEm - a.criadoEm)[0] || null;
}
export function resumoPreanalise(p) {
  const st = ST_PRE[p.status] || String(p.status || '').toLowerCase();
  return `*Pré-análise ${st}*\n\nNome: ${p.nome}\n${p.aparelho ? 'Aparelho desejado: ' + p.aparelho + '\n' : ''}${p.status === 'PRE_APROVADO' && p.limite ? 'Limite pré-aprovado: ' + brl(p.limite) + '\n' : ''}${p.lojaNome ? 'Loja: ' + p.lojaNome + '\n' : ''}${p.resposta ? '\n' + p.resposta + '\n' : ''}`;
}
