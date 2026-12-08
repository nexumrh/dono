// Vendas do Comercial (CRM): o comercial vende a distância pelo WhatsApp ou pelo site de vendas.
// POST /api/comercial  (Dono, Comercial ou Suporte, com Authorization: Bearer <idToken>)
//   {acao:'criar', nome, tel, cpf?, lojaId, instaladorUid?, origem:'WHATSAPP'|'SITE'}
//       → cria a venda a distância (com entrega), manda pelo WhatsApp do robô o link de documento, selfie e dados.
//   {acao:'oferta', vendaId, catalogoId, desconto, entrada, n, venc}
//       → depois de aprovada: aparelho do catálogo com o desconto do comercial (até o máximo das configurações),
//         entrada e parcelas. O robô manda a proposta ao cliente.
//   {acao:'transferir', vendaId, entrega:{endereco,bairro,cidade,referencia,data,periodo}}
//       → agenda a entrega com o instalador da loja e avisa o cliente; o instalador conclui no portal (IMEI, contrato, entrada e trava).
//   {acao:'reenviar', vendaId} → manda o link de novo.
//   {acao:'parecer', vendaId, texto} → parecer do comercial para a análise de crédito.
//   {acao:'cobrarEntrada', vendaId} → PIX do Asaas da entrada (gerado sozinho quando o cliente concorda); o envio só sai depois de pago.
//   {acao:'entradaManual', vendaId, valor, forma} (Dono/Financeiro) → entrada paga por fora: cancela o PIX pendente e libera o envio.
import { db, cors, exigirEquipe, config, hoje, asaas, asaasLigadoSrv, clienteAsaas } from './_base.js';

const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
const so = (x) => String(x || '').replace(/\D/g, '');
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const brl = (n) => 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtD = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/');
const tok = (n = 24) => { const a = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; const b = new Uint8Array(n); globalThis.crypto.getRandomValues(b); for (const x of b) s += a[x % a.length]; return s; };
const URL_CLIENTE = (process.env.CLIENTE_URL || 'https://nexumrh.github.io/cliente/').replace(/\/?$/, '/');
const n55 = (t) => { const d = so(t); return d.startsWith('55') && d.length >= 12 ? d : '55' + d; };
function addMeses(iso, k, freq) { const d = new Date(iso + 'T12:00:00Z'); if (freq === 'QUINZENAL') d.setUTCDate(d.getUTCDate() + 15 * k); else d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 10); }

// taxa efetiva, IOF e CET (mesma conta do contrato dos portais: finInfo)
function taxaPeriodo(fin, parc, n) { if (fin <= 0 || parc <= 0 || n <= 0) return 0; const f = (i) => { let v = 0; for (let k = 1; k <= n; k++) v += parc / Math.pow(1 + i, k); return v - fin; };
  if (f(0) <= 0) return 0; let lo = 0, hi = 2; for (let x = 0; x < 80; x++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; } return (lo + hi) / 2; }
export function finInfo(fin, parc, n) { const i = taxaPeriodo(fin, parc, n), iaa = Math.pow(1 + i, 12) - 1, iof = r2(Math.max(0, fin) * (0.000082 * Math.min(365, 30 * n) + 0.0038));
  const ic = taxaPeriodo(Math.max(1, fin - iof), parc, n), cetA = Math.pow(1 + ic, 12) - 1; const p2 = (x) => Math.round(x * 10000) / 100;
  return { financiado: r2(fin), iam: p2(i), iaa: p2(iaa), iof, cetM: p2(ic), cetA: p2(cetA) }; }
const pct = (x) => (Number(x) || 0).toFixed(2).replace('.', ',') + '%';

async function whats(tel, texto, por) {
  if (!so(tel)) return false;
  await db.collection('waSaida').add({ numero: n55(tel), texto, status: 'PENDENTE', em: Date.now(), por: por || 'Comercial NexumCell' });
  return true;
}
async function log(acao, alvo, detalhe, q) { await db.collection('logs').add({ em: Date.now(), uid: q.uid, nome: q.nome, role: q.role, acao, alvo, detalhe }).catch(() => {}); }

async function criar(b, q) {
  const tel = so(b.tel), nome = String(b.nome || '').trim().slice(0, 120);
  if (tel.length < 10) throw erro('Informe o WhatsApp do cliente com DDD.');
  const lj = (await db.collection('lojas').doc(String(b.lojaId || '')).get()).data();
  if (!lj) throw erro('Escolha a loja que vai fazer a entrega e a instalação da trava.');
  if (lj.bloqueada) throw erro('Esta loja está desativada.');
  let inst = null; if (b.instaladorUid) { const u = (await db.collection('users').doc(String(b.instaladorUid)).get()).data(); if (u && u.lojaId === b.lojaId && u.ativo !== false) inst = { uid: b.instaladorUid, nome: u.nome || '' }; }
  const ref = db.collection('config').doc('contador'); let numero = 0;
  await db.runTransaction(async (t) => { const s = await t.get(ref); numero = ((s.exists ? s.data().venda : 0) || 0) + 1; t.set(ref, { venda: numero }, { merge: true }); });
  const id = 'v' + numero + '_' + tok(5), agora = Date.now(), token = tok(24);
  const v = { numero, status: 'REMOTA', criadoEm: agora, lojaId: b.lojaId, lojaNome: lj.nome || '', vendedorUid: inst?.uid || '', vendedorNome: inst?.nome || 'Comercial NexumCell',
    canal: 'COMERCIAL', comercial: { uid: q.uid, nome: q.nome, origem: b.origem === 'SITE' ? 'SITE' : 'WHATSAPP', etapa: 'LINK', criadoEm: agora, instaladorUid: inst?.uid || '', instaladorNome: inst?.nome || '' },
    cliente: { telefones: [tel] }, clienteCpf: so(b.cpf).length === 11 ? so(b.cpf) : '', clienteNome: nome || 'Cliente a distância', aparelho: null, valor: 0, entrada: 0,
    remota: { token, criadoEm: agora, tel, modalidade: 'ENTREGA', enviadoEm: agora, envios: 1 } };
  await db.collection('vendas').doc(id).set(v);
  const link = URL_CLIENTE + '?remoto=' + encodeURIComponent(token);
  await whats(tel, `*NexumCell · Proposta de crédito*\n\nOlá${nome ? ', ' + nome.split(' ')[0] : ''}. Aqui é ${q.nome.split(' ')[0] || 'o Comercial'}, da NexumCell.\n\nPara fazer a sua análise de crédito sem sair de casa, abra o link abaixo pelo celular. Você vai informar os seus dados, enviar a foto do documento e fazer a biometria facial (leva cerca de 3 minutos):\n\n${link}\n\nO link é pessoal e vale por 7 dias. Assim que a análise sair, nós avisamos por aqui.`, q.nome);
  await log('Venda do comercial: link enviado ao cliente', id, `nº ${numero} · ${nome || tel} · ${v.comercial.origem === 'SITE' ? 'site de vendas' : 'WhatsApp'} · entrega pela ${lj.nome}`, q);
  return { ok: true, id, numero, link };
}

async function oferta(b, q) {
  const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== 'COMERCIAL') throw erro('Venda do comercial não encontrada', 404);
  if (v.status !== 'APROVADA') throw erro('A proposta precisa estar aprovada para montar a oferta.');
  const x = (await db.collection('catalogo').doc(String(b.catalogoId)).get()).data();
  if (!x || x.ativo === false || !(x.preco > 0)) throw erro('Aparelho indisponível no catálogo.');
  const cfg = await config(), crmCfg = (await db.collection('config').doc('crm').get()).data() || {}, maxDesc = Math.min(50, Math.max(0, Number(cfg.descontoComercialMax ?? crmCfg.descontoComercialMax ?? 10)));
  const desc = Math.max(0, Math.min(maxDesc, Number(b.desconto) || 0));
  const preco = r2(x.preco * (1 - desc / 100)), juros = x.juros != null && x.juros !== '' ? Number(x.juros) : Number(cfg.jurosFinanciamentoPct) || 0;
  const contra = v.analise?.contraproposta || {}, entPct = Math.max(Number(cfg.entradaPct) || 30, Number(contra.entradaPct) || 0), limite = Number(contra.limite || v.analise?.limite) || 0;
  const entrada = r2(b.entrada), n = Math.floor(Number(b.n) || 0), opc = String(cfg.parcelasOpcoes || '6,10,12').split(',').map((s) => +s.trim()).filter(Boolean);
  if (entrada < r2(preco * entPct / 100)) throw erro(`A entrada mínima é ${entPct}% (${brl(preco * entPct / 100)}).`);
  if (entrada >= preco) throw erro('A entrada precisa ser menor que o valor do aparelho.');
  if (limite && preco - entrada > limite) throw erro(`O valor financiado (${brl(preco - entrada)}) passa do aprovado (${brl(limite)}). Aumente a entrada para ${brl(preco - limite)} ou escolha outro aparelho.`);
  if (!opc.includes(n)) throw erro(`Escolha o número de parcelas entre: ${opc.join(', ')}.`);
  const venc = /^\d{4}-\d{2}-\d{2}$/.test(b.venc || '') && b.venc > hoje() ? b.venc : addMeses(hoje(), 1);
  const parcela = r2((preco * (1 + juros / 100) - entrada) / n);
  const of = { catalogoId: b.catalogoId, marca: x.marca, modelo: x.modelo, capacidade: x.capacidade || '', precoTabela: x.preco, desconto: desc, preco, juros, entrada, n, parcela, total: r2(entrada + parcela * n), venc, em: Date.now(), por: q.nome };
  await ref.set({ comercial: { ...v.comercial, oferta: of, etapa: 'OFERTA' } }, { merge: true });
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell · Proposta aprovada*\n\nOlá, ${String(v.clienteNome || '').split(' ')[0]}. A sua análise foi aprovada. Esta é a proposta:\n\n*Aparelho:* ${x.marca} ${x.modelo} ${x.capacidade || ''}\n*Valor:* ${desc ? `~${brl(x.preco)}~ ` : ''}${brl(preco)}${desc ? ` (${desc}% de desconto)` : ''}\n*Entrada:* ${brl(entrada)}\n*Parcelas:* ${n}x de ${brl(parcela)}\n*1º vencimento:* ${fmtD(venc)}\n\nO aparelho é entregue no seu endereço com o aplicativo de gestão instalado, e o contrato é assinado no ato da entrega.\n\nPara confirmar, responda *ACEITO*.`, q.nome);
  await log('Venda do comercial: oferta enviada', b.vendaId, `${x.marca} ${x.modelo} · ${brl(preco)}${desc ? ` (−${desc}%)` : ''} · entrada ${brl(entrada)} · ${n}x ${brl(parcela)}`, q);
  return { ok: true, oferta: of };
}

async function transferir(b, q) {
  const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== 'COMERCIAL') throw erro('Venda do comercial não encontrada', 404);
  if (!v.comercial?.oferta) throw erro('Monte e envie a oferta antes de transferir para a instalação.');
  if ((b.modalidade || v.comercial?.proposta?.modalidade) === 'ENVIO' && precisaEntrada(v) && (await asaasLigadoSrv() || v.comercial?.entradaCobranca)) throw erro(`Envio bloqueado: a entrada de ${brl(v.comercial.proposta.entrada)} ainda não foi paga. Ela cai sozinha pelo PIX; se o cliente pagou de outro jeito, o Dono ou o Financeiro registra a entrada recebida.`);
  const e = b.entrega || {}; if (!String(e.endereco || '').trim() || !String(e.bairro || '').trim()) throw erro('Informe o endereço e o bairro da entrega.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.data || '') || e.data < hoje()) throw erro('Informe a data da entrega.');
  const inst = v.comercial.instaladorUid ? { uid: v.comercial.instaladorUid, nome: v.comercial.instaladorNome } : null, agora = Date.now(), c = v.cliente || {};
  await db.collection('entregas').doc(String(b.vendaId)).set({ vendaId: b.vendaId, lojaId: v.lojaId, numero: v.numero, clienteNome: v.clienteNome, tel: (c.telefones || [])[0] || '',
    endereco: String(e.endereco).trim(), bairro: String(e.bairro).trim(), cidade: String(e.cidade || c.cidade || '').trim(), referencia: String(e.referencia || '').trim(), data: e.data, periodo: e.periodo || 'Tarde (13h–18h)',
    entregadorUid: inst?.uid || '', entregadorNome: inst?.nome || 'A definir pela loja', taxa: 0, formaEntrada: e.formaEntrada || 'PIX antes de sair', obs: `Venda do comercial ${q.nome}. Condições combinadas: ${v.comercial.oferta.marca} ${v.comercial.oferta.modelo} por ${brl(v.comercial.oferta.preco)}, entrada ${brl(v.comercial.oferta.entrada)}, ${v.comercial.oferta.n}x ${brl(v.comercial.oferta.parcela)}.`,
    status: 'AGENDADA', historico: [{ em: agora, por: q.nome, acao: 'Agendada pelo comercial', det: `${fmtD(e.data)} ${e.periodo || ''}` }], criadoEm: agora, criadoPor: q.nome, atualizadoEm: agora }, { merge: true });
  const envio = (b.modalidade || v.comercial?.proposta?.modalidade) === 'ENVIO';
  if (envio) await db.collection('entregas').doc(String(b.vendaId)).set({ tipo: 'ENVIO', obs: `ENVIO COM A TRAVA (venda do comercial ${q.nome}): 1) instalar a trava na loja pelo QR com o IMEI do aparelho; 2) mandar o contrato para o cliente assinar pelo link; 3) receber a entrada por PIX; 4) embalar com ${(v.comercial?.proposta?.acessorios || []).map((a) => a.nome).join(', ') || 'os itens da proposta'} e enviar; 5) informar o código de rastreio ao comercial.` }, { merge: true });
  await ref.set({ comercial: { ...v.comercial, etapa: 'INSTALACAO', modalidade: envio ? 'ENVIO' : 'ENTREGA', transferidoEm: agora, transferidoPor: q.nome, entrega: { ...e } } }, { merge: true });
  await whats((c.telefones || [])[0], `*NexumCell · Pedido confirmado*\n\nOlá, ${String(v.clienteNome || '').split(' ')[0]}. O seu pedido foi confirmado.\n\n*Entrega:* ${fmtD(e.data)}, ${e.periodo || 'período da tarde'}\n*Endereço:* ${e.endereco}, ${e.bairro}${e.cidade ? ', ' + e.cidade : ''}\n\nNa entrega, ${inst ? inst.nome.split(' ')[0] : 'o nosso técnico'} vai conferir o seu documento, colher a assinatura do contrato, receber a entrada e instalar o aplicativo de gestão no aparelho. Tenha o documento original em mãos.\n\nProtocolo da venda: nº ${v.numero}.`, q.nome);
  await db.collection('notificacoes').add({ em: agora, para: inst?.uid || '', lojaId: v.lojaId, tipo: 'ENTREGA_COMERCIAL', titulo: 'Nova entrega do comercial', texto: `Venda nº ${v.numero} · ${v.clienteNome} · ${fmtD(e.data)} · ${e.bairro}` }).catch(() => {});
  await log('Venda do comercial: transferida para instalação', b.vendaId, `entrega ${fmtD(e.data)} ${e.periodo || ''} · ${e.bairro} · ${inst?.nome || 'instalador a definir'}`, q);
  return { ok: true };
}


// ======================= dez/2026: venda a distância completa pelo CRM =======================
// link de escolha do aparelho → proposta com acessórios, seguro e frete (PDF + Concordo/Não concordo) → envio com a trava → NF → DATACON
const lista = (txt, padrao) => String(txt || padrao).split(/[\n;,]/).map((x) => x.trim()).filter(Boolean).map((x) => { const [n, v] = x.split('='); return { nome: String(n || '').trim().slice(0, 60), preco: r2(String(v || '0').replace(',', '.')) }; }).filter((x) => x.nome && x.preco >= 0);
const acessoriosCfg = (cfg) => lista(cfg.acessoriosComercial, 'Capinha=39.90;Película de vidro=29.90;Carregador turbo=59.90;Fone de ouvido=39.90');
const seguroCfg = (cfg) => lista(cfg.seguroComercial, 'Seguro roubo e quebra (12 meses)=149.90')[0] || null;
async function viaCep(c) { try { const r = await fetch('https://viacep.com.br/ws/' + c + '/json/'); const j = await r.json(); return j && !j.erro ? j : {}; } catch (e) { return {}; } }
export async function calcularFrete(cep, valorDeclarado = 0) {
  const c = so(cep); if (c.length !== 8) throw erro('CEP inválido.');
  const cfg = await config(), via = await viaCep(c), opcoes = [];
  if (process.env.MELHOR_ENVIO_TOKEN && so(cfg.freteCepOrigem).length === 8) {
    try {
      const r = await fetch((process.env.MELHOR_ENVIO_URL || 'https://melhorenvio.com.br').replace(/\/$/, '') + '/api/v2/me/shipment/calculate', { method: 'POST',
        headers: { Authorization: 'Bearer ' + process.env.MELHOR_ENVIO_TOKEN, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'NexumCell' },
        body: JSON.stringify({ from: { postal_code: so(cfg.freteCepOrigem) }, to: { postal_code: c }, package: { height: 8, width: 12, length: 18, weight: 0.6 }, options: { insurance_value: r2(valorDeclarado), receipt: false, own_hand: false } }) });
      const j = await r.json().catch(() => []);
      (Array.isArray(j) ? j : []).filter((x) => !x.error && (x.custom_price || x.price)).forEach((x) => opcoes.push({ nome: `${x.company?.name || ''} ${x.name || ''}`.trim(), valor: r2(+x.custom_price || +x.price), prazo: +x.custom_delivery_time || +x.delivery_time || null }));
    } catch (e) { console.warn('melhorenvio', e.message); }
  }
  if (!opcoes.length) {
    // tabela própria (Configurações → Venda a distância): "Foz do Iguaçu=0:1; PR=25:3; *=45:7" → cidade ou UF = valor : prazo em dias úteis
    const tab = String(cfg.freteTabela || 'PR=25:3;*=45:7').split(/[\n;,]/).map((x) => x.trim()).filter(Boolean).map((x) => { const [k, v] = x.split('='), [val, pz] = String(v || '').split(':'); return { k: String(k || '').trim().toLowerCase(), valor: r2(String(val || '0').replace(',', '.')), prazo: +pz || null }; });
    const t = tab.find((x) => x.k === String(via.localidade || '').toLowerCase()) || tab.find((x) => x.k === String(via.uf || '').toLowerCase()) || tab.find((x) => x.k === '*');
    if (t) opcoes.push({ nome: t.valor ? 'Envio NexumCell' : 'Entrega grátis', valor: t.valor, prazo: t.prazo });
  }
  return { cep: c, cidade: via.localidade || '', uf: via.uf || '', endereco: via.logradouro ? `${via.logradouro}, ${via.bairro || ''}` : '', opcoes: opcoes.sort((a, b) => a.valor - b.valor) };
}
async function notaNaConversa(v, texto) {
  const tel = so(v.remota?.tel || v.cliente?.telefones?.[0]); if (!tel) return;
  const num = n55(tel), ref = db.collection('waConversas').doc(num), agora = Date.now();
  await ref.collection('msgs').add({ de: 'sistema', t: texto, em: agora, auto: true }).catch(() => {});
  await ref.set({ numero: num, nome: v.clienteNome || '', ultimaMsg: texto.slice(0, 120), ultimaDe: 'cliente', atualizadoEm: agora, naoLido: true, fila: 'comercial', fim: false }, { merge: true }).catch(() => {});
}
async function linkEscolha(b, q) {
  const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== 'COMERCIAL') throw erro('Venda do comercial não encontrada', 404);
  if (v.status !== 'APROVADA') throw erro('O link de escolha do aparelho só vai depois que o crédito for aprovado.');
  const t = v.comercial?.escolhaToken || tok(24);
  await ref.set({ comercial: { ...v.comercial, escolhaToken: t, escolhaEnviadaEm: Date.now(), etapa: 'ESCOLHA' } }, { merge: true });
  const link = URL_CLIENTE + 'escolher.html?t=' + encodeURIComponent(t);
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell · Crédito aprovado* ✅\n\nOlá, ${String(v.clienteNome || '').split(' ')[0]}! Agora escolha o seu celular e os acessórios pelo link:\n${link}\n\nDepois o nosso Comercial manda a proposta completa para você conferir.`, q.nome);
  await log('Venda do comercial: link de escolha do aparelho enviado', b.vendaId, `nº ${v.numero}`, q);
  return { ok: true, link };
}
async function proposta(b, q) {
  const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== 'COMERCIAL') throw erro('Venda do comercial não encontrada', 404);
  if (v.status !== 'APROVADA') throw erro('A proposta precisa estar aprovada para montar a oferta.');
  const x = (await db.collection('catalogo').doc(String(b.catalogoId)).get()).data();
  if (!x || x.ativo === false || !(x.preco > 0)) throw erro('Aparelho indisponível no catálogo.');
  const cfg = await config(), crmCfg = (await db.collection('config').doc('crm').get()).data() || {}, maxDesc = Math.min(50, Math.max(0, Number(cfg.descontoComercialMax ?? crmCfg.descontoComercialMax ?? 10)));
  const desc = Math.max(0, Math.min(maxDesc, Number(b.desconto) || 0)), preco = r2(x.preco * (1 - desc / 100)), juros = x.juros != null && x.juros !== '' ? Number(x.juros) : Number(cfg.jurosFinanciamentoPct) || 0;
  const permitidos = acessoriosCfg(cfg), acs = (Array.isArray(b.acessorios) ? b.acessorios : []).map((a) => permitidos.find((p) => p.nome === a.nome)).filter(Boolean).slice(0, 10);
  const seg = b.seguro ? seguroCfg(cfg) : null, fr = b.frete && Number(b.frete.valor) >= 0 ? { nome: String(b.frete.nome || 'Envio').slice(0, 60), valor: r2(b.frete.valor), prazo: Number(b.frete.prazo) || null, cep: so(b.frete.cep) } : null;
  const extras = r2(acs.reduce((s, a) => s + a.preco, 0) + (seg?.preco || 0) + (fr?.valor || 0)), total = r2(preco + extras);
  const contra = v.analise?.contraproposta || {}, entPct = Math.max(Number(cfg.entradaPct) || 30, Number(contra.entradaPct) || 0), limite = Number(contra.limite || v.analise?.limite) || 0;
  const entrada = r2(b.entrada), n = Math.floor(Number(b.n) || 0), opc = String(cfg.parcelasOpcoes || '6,10,12').split(',').map((z) => +z.trim()).filter(Boolean);
  if (entrada < r2(total * entPct / 100)) throw erro(`A entrada mínima é ${entPct}% (${brl(total * entPct / 100)}).`);
  if (entrada >= total) throw erro('A entrada precisa ser menor que o total.');
  if (limite && total - entrada > limite) throw erro(`O valor financiado (${brl(total - entrada)}) passa do aprovado (${brl(limite)}). Aumente a entrada para ${brl(total - limite)} ou tire itens.`);
  if (!opc.includes(n)) throw erro(`Escolha o número de parcelas entre: ${opc.join(', ')}.`);
  const venc = /^\d{4}-\d{2}-\d{2}$/.test(b.venc || '') && b.venc > hoje() ? b.venc : addMeses(hoje(), 1);
  const parcela = r2((total * (1 + juros / 100) - entrada) / n), token = tok(24), agora = Date.now(), modalidade = b.modalidade === 'ENTREGA' ? 'ENTREGA' : 'ENVIO';
  const of = { catalogoId: b.catalogoId, marca: x.marca, modelo: x.modelo, capacidade: x.capacidade || '', precoTabela: x.preco, desconto: desc, preco, juros, entrada, n, parcela, total: r2(entrada + parcela * n), venc, em: agora, por: q.nome };
  const pr = { itens: [{ nome: `${x.marca} ${x.modelo} ${x.capacidade || ''}`.trim(), valor: preco, tipo: 'APARELHO' }, ...acs.map((a) => ({ nome: a.nome, valor: a.preco, tipo: 'ACESSORIO' })), ...(seg ? [{ nome: seg.nome, valor: seg.preco, tipo: 'SEGURO' }] : []), ...(fr ? [{ nome: `Frete · ${fr.nome}${fr.prazo ? ` (${fr.prazo} dia(s) úteis)` : ''}`, valor: fr.valor, tipo: 'FRETE' }] : [])],
    acessorios: acs, seguro: seg, frete: fr, total, entrada, n, parcela, totalPrazo: r2(entrada + parcela * n), juros, venc, modalidade, token, enviadaEm: agora, por: q.nome, validaAte: agora + 3 * 864e5, fin: finInfo(total - entrada, parcela, n) };
  await ref.set({ comercial: { ...v.comercial, oferta: of, proposta: pr, etapa: 'OFERTA', aceiteEm: null } }, { merge: true });
  const link = URL_CLIENTE + 'proposta.html?t=' + encodeURIComponent(token);
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell · Sua proposta está pronta*\n\nOlá, ${String(v.clienteNome || '').split(' ')[0]}! Confira tudo, baixe o PDF e responda *Concordo* ou *Não concordo* pelo link:\n${link}\n\n*${pr.itens[0].nome}*${acs.length ? ' + ' + acs.map((a) => a.nome).join(', ') : ''}${seg ? ' + seguro' : ''}\nEntrada ${brl(entrada)} + ${n}x de ${brl(parcela)}\nJuros ${pct(pr.fin.iam)} ao mês · CET ${pct(pr.fin.cetM)} ao mês (${pct(pr.fin.cetA)} ao ano)\n\nA proposta vale 3 dias.`, q.nome);
  await log('Venda do comercial: proposta enviada', b.vendaId, `${pr.itens.map((i) => i.nome).join(' + ')} · total ${brl(total)} · entrada ${brl(entrada)} · ${n}x ${brl(parcela)} · ${modalidade}`, q);
  return { ok: true, proposta: pr, link };
}
async function rastreio(b, q) {
  const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data(); if (!v || v.canal !== 'COMERCIAL') throw erro('Venda não encontrada', 404);
  const cod = String(b.codigo || '').trim().toUpperCase().slice(0, 40); if (cod.length < 6) throw erro('Informe o código de rastreio.');
  await ref.set({ comercial: { ...v.comercial, rastreio: { codigo: cod, transportadora: String(b.transportadora || '').slice(0, 40), em: Date.now(), por: q.nome } } }, { merge: true });
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell · Seu celular foi enviado* 📦\n\nCódigo de rastreio: *${cod}*${b.transportadora ? ` (${b.transportadora})` : ''}\nAcompanhe em https://rastreamento.correios.com.br/app/index.php ou no site da transportadora.\n\nO aparelho já vai com o app NexumCell instalado. Ao receber, ligue no Wi-Fi e abra o app NexumCell.`, q.nome);
  await log('Venda do comercial: código de rastreio', b.vendaId, cod, q);
  return { ok: true };
}
async function datacon(b, q) {
  const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data(); if (!v || v.canal !== 'COMERCIAL') throw erro('Venda não encontrada', 404);
  const prot = String(b.protocolo || '').trim().toUpperCase().slice(0, 30); if (prot.length < 4) throw erro('Informe o protocolo da venda no DATACON.');
  await ref.set({ comercial: { ...v.comercial, datacon: { protocolo: prot, em: Date.now(), por: q.nome } } }, { merge: true });
  await log('Venda do comercial lançada no DATACON', b.vendaId, prot, q); return { ok: true };
}

// ---- entrada da venda a distância: PIX do Asaas gerado quando o cliente concorda; o envio só sai depois de pago ----
const cpfFmt = (c) => so(c).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
export async function cobrarEntrada(vendaId) {
  const ref = db.collection('vendas').doc(String(vendaId)), v = (await ref.get()).data();
  if (!v || v.canal !== 'COMERCIAL') throw erro('Venda do comercial não encontrada', 404);
  const pr = v.comercial?.proposta, valor = r2(pr?.entrada);
  if (!pr || !v.comercial?.aceiteEm) throw erro('O cliente ainda não concordou com a proposta.');
  if (v.entradaPaga?.valor) return { ok: true, paga: true };
  if (!(valor > 0)) return { ok: true, semEntrada: true };
  if (!(await asaasLigadoSrv())) return { ok: true, semAsaas: true };
  const ext = 'entrada:' + vendaId, ant = v.comercial.entradaCobranca;
  if (ant?.id && ant.valor === valor) { try { const c = await asaas('/payments/' + ant.id); if (['PENDING', 'OVERDUE'].includes(c.status)) return { ok: true, cobranca: ant }; } catch (e) {} }
  const cli = await clienteAsaas(v), venc = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  const cob = await asaas('/payments', { method: 'POST', body: JSON.stringify({ customer: cli.id, billingType: 'PIX', value: valor, dueDate: venc, externalReference: ext,
    description: `NexumCell · entrada da venda nº ${v.numero} · ${pr.itens?.[0]?.nome || 'celular'} · pagador ${v.clienteNome || ''} · CPF ${cpfFmt(v.clienteCpf)}`.slice(0, 500) }) });
  let copia = ''; try { copia = (await asaas(`/payments/${cob.id}/pixQrCode`)).payload || ''; } catch (e) {}
  const ec = { id: cob.id, valor, link: cob.invoiceUrl || '', copiaECola: copia, venc, criadaEm: Date.now() };
  await ref.set({ comercial: { ...v.comercial, entradaCobranca: ec, etapa: 'AGUARDANDO_ENTRADA' } }, { merge: true });
  return { ok: true, cobranca: ec };
}
// webhook do Asaas (externalReference "entrada:<vendaId>")
export async function entradaPaga(payment, manual) {
  const vendaId = manual ? manual.vendaId : String(payment.externalReference).slice(8);
  const ref = db.collection('vendas').doc(vendaId), v = (await ref.get()).data(); if (!v) return;
  if (v.entradaPaga?.valor) return;
  const forma = manual ? manual.forma : payment.billingType === 'PIX' ? 'PIX' : payment.billingType === 'CREDIT_CARD' ? 'Cartão' : 'Boleto';
  const ep = { valor: r2(manual ? manual.valor : payment.value), forma, em: Date.now(), por: manual ? manual.por : 'Asaas (automático)', ...(payment ? { asaasId: payment.id } : {}) };
  await ref.set({ entradaPaga: ep, comercial: { ...v.comercial, etapa: v.comercial?.transferidoEm ? v.comercial.etapa : 'ENTRADA_PAGA' } }, { merge: true });
  await notaNaConversa(v, `💰 Entrada de ${brl(ep.valor)} recebida (${forma}) na venda nº ${v.numero}. ${v.comercial?.transferidoEm ? 'A loja já pode enviar.' : 'Transfira para a loja instalar a trava e enviar.'}`);
  await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell · Entrada recebida* ✅\n\nRecebemos a sua entrada de ${brl(ep.valor)}. Agora a loja instala o app NexumCell no seu celular, manda o contrato para você assinar e envia o aparelho.`, 'Comercial NexumCell');
  await db.collection('logs').add({ em: Date.now(), acao: 'Entrada da venda a distância recebida', alvo: vendaId, detalhe: `nº ${v.numero} · ${brl(ep.valor)} · ${forma}`, nome: ep.por, role: manual ? manual.role : 'SISTEMA' }).catch(() => {});
}
const precisaEntrada = (v) => r2(v.comercial?.proposta?.entrada) > 0 && !v.entradaPaga?.valor;

// ---- rotina diária: lembrete das propostas sem resposta, cancelamento das vencidas e lembrete da entrada ----
export async function propostasRotina(max = 12) {
  const agora = Date.now(), r = { lembretes: 0, canceladas: 0, entradas: 0 }; let usos = 0;
  for (const d of (await db.collection('vendas').where('comercial.etapa', '==', 'OFERTA').get()).docs) {
    if (usos >= max) break;
    const v = d.data(), pr = v.comercial?.proposta, tel = v.remota?.tel || v.cliente?.telefones?.[0], nome = String(v.clienteNome || '').split(' ')[0];
    if (!pr?.token || !pr.validaAte || pr.resposta || v.status !== 'APROVADA') continue;
    if (agora > pr.validaAte) {
      await d.ref.set({ status: 'CANCELADA', canceladoEm: agora, motivoCancelamento: 'Proposta vencida sem resposta do cliente', comercial: { ...v.comercial, etapa: 'VENCIDA', proposta: { ...pr, resposta: 'VENCIDA', respondidaEm: agora } } }, { merge: true });
      await notaNaConversa(v, `⏰ A proposta da venda nº ${v.numero} venceu sem resposta e o sistema cancelou a venda. Se o cliente voltar, crie uma venda nova.`);
      await whats(tel, `*NexumCell* · Olá, ${nome}. A sua proposta venceu e foi cancelada. Se ainda quiser o celular, é só responder aqui que o Comercial monta uma nova para você.`, 'Comercial NexumCell');
      await db.collection('logs').add({ em: agora, acao: 'Proposta vencida: venda cancelada pelo sistema', alvo: d.id, detalhe: `nº ${v.numero}`, nome: 'Servidor', role: 'SISTEMA' }).catch(() => {});
      r.canceladas++; usos++; continue;
    }
    if (agora - pr.enviadaEm > 2 * 864e5 - 3 * 36e5 && !pr.lembreteEm) {
      await d.ref.set({ comercial: { ...v.comercial, proposta: { ...pr, lembreteEm: agora } } }, { merge: true });
      await whats(tel, `*NexumCell* · Oi, ${nome}! A sua proposta vence amanhã. Confira e responda *Concordo* ou *Não concordo* pelo link:\n${URL_CLIENTE}proposta.html?t=${encodeURIComponent(pr.token)}`, 'Comercial NexumCell');
      r.lembretes++; usos++;
    }
  }
  for (const d of (await db.collection('vendas').where('comercial.etapa', '==', 'AGUARDANDO_ENTRADA').get()).docs) {
    if (usos >= max) break;
    const v = d.data(), ec = v.comercial?.entradaCobranca; if (!ec || v.entradaPaga?.valor || v.status !== 'APROVADA') continue;
    if (agora - ec.criadaEm > 864e5 && !ec.lembreteEm) {
      await d.ref.set({ comercial: { ...v.comercial, entradaCobranca: { ...ec, lembreteEm: agora } } }, { merge: true });
      await whats(v.remota?.tel || v.cliente?.telefones?.[0], `*NexumCell* · Oi, ${String(v.clienteNome || '').split(' ')[0]}! Falta só a entrada de ${brl(ec.valor)} para enviarmos o seu celular. Pague pelo PIX:\n${URL_CLIENTE}proposta.html?t=${encodeURIComponent(v.comercial.proposta.token)}`, 'Comercial NexumCell');
      await notaNaConversa(v, `⏳ A entrada da venda nº ${v.numero} ainda não foi paga (1 dia). O sistema mandou um lembrete ao cliente.`);
      r.entradas++; usos++;
    }
  }
  return r;
}

// ---- páginas do cliente (sem login, pelo token do link) ----
export async function comercialCliente(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  try {
    const b = req.body || {}, t = String(b.t || ''); if (t.length < 20) throw erro('Link inválido.', 404);
    const cfg = await config();
    if (b.acao === 'escolha' || b.acao === 'escolher') {
      const qs = await db.collection('vendas').where('comercial.escolhaToken', '==', t).limit(1).get(); if (qs.empty) throw erro('Link inválido ou vencido.', 404);
      const d = qs.docs[0], v = d.data(); if (v.status !== 'APROVADA') throw erro('Esta proposta não está mais disponível. Fale com o Comercial NexumCell pelo WhatsApp.', 410);
      const contra = v.analise?.contraproposta || {}, entPct = Math.max(Number(cfg.entradaPct) || 30, Number(contra.entradaPct) || 0), limite = Number(contra.limite || v.analise?.limite) || 0;
      const cat = (await db.collection('catalogo').get()).docs.map((x) => ({ id: x.id, ...x.data() })).filter((x) => x.ativo !== false && x.preco > 0 && !x.semTrava);
      if (b.acao === 'escolha') return res.status(200).json({ ok: true, nome: String(v.clienteNome || '').split(' ')[0], limite, entradaPct: entPct, parcelas: String(cfg.parcelasOpcoes || '6,10,12'), jurosPadrao: Number(cfg.jurosFinanciamentoPct) || 0,
        aparelhos: cat.map((x) => ({ id: x.id, marca: x.marca, modelo: x.modelo, capacidade: x.capacidade || '', preco: x.preco, juros: x.juros ?? null, foto: x.foto || '', cabe: !limite || x.preco * (1 - entPct / 100) <= limite })).sort((a, c) => a.preco - c.preco),
        acessorios: acessoriosCfg(cfg), seguro: seguroCfg(cfg), escolha: v.comercial?.escolha || null });
      const x = cat.find((c) => c.id === String(b.catalogoId)); if (!x) throw erro('Escolha um aparelho da lista.');
      const acs = acessoriosCfg(cfg).filter((a) => (b.acessorios || []).includes(a.nome)), seg = b.seguro ? seguroCfg(cfg) : null, cep = so(b.cep);
      const es = { catalogoId: x.id, aparelho: `${x.marca} ${x.modelo} ${x.capacidade || ''}`.trim(), preco: x.preco, acessorios: acs, seguro: seg, cep: cep.length === 8 ? cep : '', endereco: String(b.endereco || '').slice(0, 160), em: Date.now() };
      await d.ref.set({ comercial: { ...v.comercial, escolha: es, etapa: 'ESCOLHEU' } }, { merge: true });
      await notaNaConversa(v, `🛒 O cliente escolheu pelo link: ${es.aparelho}${acs.length ? ' + ' + acs.map((a) => a.nome).join(', ') : ''}${seg ? ' + seguro' : ''}${es.cep ? ' · CEP ' + es.cep : ''}. Monte a proposta na venda nº ${v.numero}.`);
      await db.collection('logs').add({ em: Date.now(), acao: 'Cliente escolheu o aparelho pelo link', alvo: d.id, detalhe: es.aparelho, nome: 'Cliente', role: 'CLIENTE' }).catch(() => {});
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'proposta' || b.acao === 'responder') {
      const qs = await db.collection('vendas').where('comercial.proposta.token', '==', t).limit(1).get(); if (qs.empty) throw erro('Link inválido ou vencido.', 404);
      const d = qs.docs[0], v = d.data(), pr = v.comercial.proposta, resp = v.comercial.aceiteEm ? 'CONCORDO' : v.status === 'CANCELADA' ? 'NAO_CONCORDO' : '';
      const dados = { ok: true, numero: v.numero, nome: v.clienteNome || '', cpf: v.clienteCpf ? '***.' + v.clienteCpf.slice(3, 6) + '.***-' + v.clienteCpf.slice(9) : '', empresa: cfg.empresa || 'NexumCell', ...pr, token: undefined, resposta: resp, vencida: Date.now() > (pr.validaAte || 0) && !resp };
      if (resp === 'CONCORDO') { const ec = v.comercial.entradaCobranca; dados.entradaPaga = !!v.entradaPaga?.valor || !(r2(pr.entrada) > 0); dados.pix = !dados.entradaPaga && ec ? { valor: ec.valor, copiaECola: ec.copiaECola, link: ec.link, venc: ec.venc } : null;
        if (dados.pix && b.acao === 'proposta' && b.qr) { try { dados.pix.qr = (await asaas(`/payments/${ec.id}/pixQrCode`)).encodedImage || ''; } catch (e) {} } }
      if (b.acao === 'proposta') return res.status(200).json(dados);
      if (resp) throw erro('Esta proposta já foi respondida.', 409);
      if (dados.vencida) throw erro('A proposta venceu. Peça uma nova ao Comercial NexumCell.', 410);
      if (v.status !== 'APROVADA') throw erro('Esta proposta não está mais disponível.', 410);
      const agora = Date.now(), tel = v.remota?.tel || v.cliente?.telefones?.[0];
      if (b.concordo) {
        await d.ref.set({ comercial: { ...v.comercial, aceiteEm: agora, etapa: 'ACEITA', proposta: { ...pr, resposta: 'CONCORDO', respondidaEm: agora } } }, { merge: true });
        await db.collection('logs').add({ em: agora, acao: 'Cliente concordou com a proposta', alvo: d.id, detalhe: `nº ${v.numero}`, nome: 'Cliente', role: 'CLIENTE' }).catch(() => {});
        let ce = {}; try { ce = await cobrarEntrada(d.id); } catch (e) { ce = { erro: e.message }; await db.collection('logs').add({ em: agora, acao: 'Falha ao gerar o PIX da entrada', alvo: d.id, detalhe: String(e.message).slice(0, 300), nome: 'Servidor', role: 'SISTEMA' }).catch(() => {}); }
        const link = URL_CLIENTE + 'proposta.html?t=' + encodeURIComponent(t);
        await notaNaConversa(v, `✅ O cliente CONCORDOU com a proposta da venda nº ${v.numero}. ${ce.cobranca ? `PIX da entrada (${brl(ce.cobranca.valor)}) enviado: o envio libera quando cair.` : ce.semEntrada || ce.paga ? 'Transfira para a loja instalar a trava e enviar.' : 'Não deu para gerar o PIX da entrada automaticamente: cobre a entrada e registre no CRM antes de enviar.'}`);
        await whats(tel, ce.cobranca ? `*NexumCell · Proposta aceita* ✅\n\nObrigado! Para enviarmos o seu celular, pague a entrada de *${brl(ce.cobranca.valor)}* pelo PIX (vale até ${fmtD(ce.cobranca.venc)}):\n${link}\n\nAssim que cair, a loja instala o app NexumCell, manda o contrato para você assinar e envia o aparelho.`
          : `*NexumCell · Proposta aceita* ✅\n\nObrigado! Agora a loja prepara o seu celular: instala o app NexumCell, envia o contrato para você assinar pelo celular e combina o pagamento da entrada. Em seguida o aparelho é enviado.`, 'Comercial NexumCell');
        return res.status(200).json({ ok: true, pix: ce.cobranca ? { valor: ce.cobranca.valor, copiaECola: ce.cobranca.copiaECola, link: ce.cobranca.link, venc: ce.cobranca.venc } : null });
      } else {
        const motivo = String(b.motivo || '').slice(0, 300);
        await d.ref.set({ status: 'CANCELADA', canceladoEm: agora, motivoCancelamento: 'Cliente não concordou com a proposta' + (motivo ? ': ' + motivo : ''), comercial: { ...v.comercial, etapa: 'RECUSADA', proposta: { ...pr, resposta: 'NAO_CONCORDO', respondidaEm: agora, motivo } } }, { merge: true });
        await notaNaConversa(v, `❌ O cliente NÃO concordou com a proposta da venda nº ${v.numero}${motivo ? ' (' + motivo + ')' : ''}. A venda foi cancelada pelo sistema.`);
        await whats(tel, `Tudo bem! A proposta foi cancelada. Se quiser outra condição, é só responder por aqui que o nosso Comercial monta uma nova para você.`, 'Comercial NexumCell');
      }
      await db.collection('logs').add({ em: agora, acao: b.concordo ? 'Cliente concordou com a proposta' : 'Cliente não concordou: venda cancelada', alvo: d.id, detalhe: `nº ${v.numero}`, nome: 'Cliente', role: 'CLIENTE' }).catch(() => {});
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'frete') return res.status(200).json(await calcularFrete(b.cep, 0));
    throw erro('ação desconhecida');
  } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const q = await exigirEquipe(req, ['DONO', 'COMERCIAL', 'SUPORTE', 'FINANCEIRO']), b = req.body || {};
    if (q.role === 'FINANCEIRO' && b.acao !== 'entradaManual') throw erro('sem permissão', 403);
    if (b.acao === 'cobrarEntrada') return res.status(200).json(await cobrarEntrada(b.vendaId));
    if (b.acao === 'entradaManual') {
      if (!['DONO', 'FINANCEIRO'].includes(q.role)) throw erro('Só o Dono ou o Financeiro registra entrada recebida por fora.', 403);
      const v = (await db.collection('vendas').doc(String(b.vendaId)).get()).data(); if (!v || v.canal !== 'COMERCIAL') throw erro('Venda não encontrada', 404);
      const valor = r2(b.valor); if (!(valor > 0)) throw erro('Informe o valor recebido.');
      if (v.comercial?.entradaCobranca?.id) { try { await asaas('/payments/' + v.comercial.entradaCobranca.id, { method: 'DELETE' }); } catch (e) {} }
      await entradaPaga(null, { vendaId: String(b.vendaId), valor, forma: String(b.forma || 'PIX direto').slice(0, 40), por: q.nome, role: q.role });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'criar') return res.status(200).json(await criar(b, q));
    if (b.acao === 'oferta') return res.status(200).json(await oferta(b, q));
    if (b.acao === 'transferir') return res.status(200).json(await transferir(b, q));
    if (b.acao === 'linkEscolha') return res.status(200).json(await linkEscolha(b, q));
    if (b.acao === 'proposta') return res.status(200).json(await proposta(b, q));
    if (b.acao === 'frete') return res.status(200).json(await calcularFrete(b.cep, b.valor));
    if (b.acao === 'rastreio') return res.status(200).json(await rastreio(b, q));
    if (b.acao === 'datacon') return res.status(200).json(await datacon(b, q));
    if (b.acao === 'reenviar') { const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data(); if (!v || v.canal !== 'COMERCIAL' || v.status !== 'REMOTA') throw erro('Só dá para reenviar enquanto o cliente não mandou os documentos.');
      await whats(v.remota.tel, `Olá! Este é o link da sua análise de crédito na NexumCell:\n${URL_CLIENTE}?remoto=${encodeURIComponent(v.remota.token)}\n\nLeva cerca de 3 minutos. Qualquer dúvida, responda por aqui.`, q.nome);
      await ref.set({ remota: { ...v.remota, envios: (v.remota.envios || 1) + 1, reenviadoEm: Date.now() } }, { merge: true }); return res.status(200).json({ ok: true }); }
    if (b.acao === 'parecer') { const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data(); if (!v || v.canal !== 'COMERCIAL') throw erro('Venda não encontrada', 404);
      await ref.set({ comercial: { ...v.comercial, parecer: String(b.texto || '').slice(0, 800), parecerEm: Date.now(), parecerPor: q.nome } }, { merge: true }); await log('Parecer do comercial', b.vendaId, String(b.texto || '').slice(0, 160), q); return res.status(200).json({ ok: true }); }
    throw erro('ação desconhecida');
  } catch (e) { return res.status(e.status || 500).json({ erro: e.status ? e.message : 'Não foi possível agora: ' + (e.message || e) }); }
}
