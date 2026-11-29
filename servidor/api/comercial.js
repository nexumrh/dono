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
import { db, cors, exigirEquipe, config, hoje } from './_base.js';

const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
const so = (x) => String(x || '').replace(/\D/g, '');
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const brl = (n) => 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtD = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/');
const tok = (n = 24) => { const a = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; const b = new Uint8Array(n); globalThis.crypto.getRandomValues(b); for (const x of b) s += a[x % a.length]; return s; };
const URL_CLIENTE = (process.env.CLIENTE_URL || 'https://nexumrh.github.io/cliente/').replace(/\/?$/, '/');
const n55 = (t) => { const d = so(t); return d.startsWith('55') && d.length >= 12 ? d : '55' + d; };
function addMeses(iso, k, freq) { const d = new Date(iso + 'T12:00:00Z'); if (freq === 'QUINZENAL') d.setUTCDate(d.getUTCDate() + 15 * k); else d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 10); }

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
  const e = b.entrega || {}; if (!String(e.endereco || '').trim() || !String(e.bairro || '').trim()) throw erro('Informe o endereço e o bairro da entrega.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.data || '') || e.data < hoje()) throw erro('Informe a data da entrega.');
  const inst = v.comercial.instaladorUid ? { uid: v.comercial.instaladorUid, nome: v.comercial.instaladorNome } : null, agora = Date.now(), c = v.cliente || {};
  await db.collection('entregas').doc(String(b.vendaId)).set({ vendaId: b.vendaId, lojaId: v.lojaId, numero: v.numero, clienteNome: v.clienteNome, tel: (c.telefones || [])[0] || '',
    endereco: String(e.endereco).trim(), bairro: String(e.bairro).trim(), cidade: String(e.cidade || c.cidade || '').trim(), referencia: String(e.referencia || '').trim(), data: e.data, periodo: e.periodo || 'Tarde (13h–18h)',
    entregadorUid: inst?.uid || '', entregadorNome: inst?.nome || 'A definir pela loja', taxa: 0, formaEntrada: e.formaEntrada || 'PIX antes de sair', obs: `Venda do comercial ${q.nome}. Condições combinadas: ${v.comercial.oferta.marca} ${v.comercial.oferta.modelo} por ${brl(v.comercial.oferta.preco)}, entrada ${brl(v.comercial.oferta.entrada)}, ${v.comercial.oferta.n}x ${brl(v.comercial.oferta.parcela)}.`,
    status: 'AGENDADA', historico: [{ em: agora, por: q.nome, acao: 'Agendada pelo comercial', det: `${fmtD(e.data)} ${e.periodo || ''}` }], criadoEm: agora, criadoPor: q.nome, atualizadoEm: agora }, { merge: true });
  await ref.set({ comercial: { ...v.comercial, etapa: 'INSTALACAO', transferidoEm: agora, transferidoPor: q.nome, entrega: { ...e } } }, { merge: true });
  await whats((c.telefones || [])[0], `*NexumCell · Pedido confirmado*\n\nOlá, ${String(v.clienteNome || '').split(' ')[0]}. O seu pedido foi confirmado.\n\n*Entrega:* ${fmtD(e.data)}, ${e.periodo || 'período da tarde'}\n*Endereço:* ${e.endereco}, ${e.bairro}${e.cidade ? ', ' + e.cidade : ''}\n\nNa entrega, ${inst ? inst.nome.split(' ')[0] : 'o nosso técnico'} vai conferir o seu documento, colher a assinatura do contrato, receber a entrada e instalar o aplicativo de gestão no aparelho. Tenha o documento original em mãos.\n\nProtocolo da venda: nº ${v.numero}.`, q.nome);
  await db.collection('notificacoes').add({ em: agora, para: inst?.uid || '', lojaId: v.lojaId, tipo: 'ENTREGA_COMERCIAL', titulo: 'Nova entrega do comercial', texto: `Venda nº ${v.numero} · ${v.clienteNome} · ${fmtD(e.data)} · ${e.bairro}` }).catch(() => {});
  await log('Venda do comercial: transferida para instalação', b.vendaId, `entrega ${fmtD(e.data)} ${e.periodo || ''} · ${e.bairro} · ${inst?.nome || 'instalador a definir'}`, q);
  return { ok: true };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const q = await exigirEquipe(req, ['DONO', 'COMERCIAL', 'SUPORTE']), b = req.body || {};
    if (b.acao === 'criar') return res.status(200).json(await criar(b, q));
    if (b.acao === 'oferta') return res.status(200).json(await oferta(b, q));
    if (b.acao === 'transferir') return res.status(200).json(await transferir(b, q));
    if (b.acao === 'reenviar') { const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data(); if (!v || v.canal !== 'COMERCIAL' || v.status !== 'REMOTA') throw erro('Só dá para reenviar enquanto o cliente não mandou os documentos.');
      await whats(v.remota.tel, `Olá! Este é o link da sua análise de crédito na NexumCell:\n${URL_CLIENTE}?remoto=${encodeURIComponent(v.remota.token)}\n\nLeva cerca de 3 minutos. Qualquer dúvida, responda por aqui.`, q.nome);
      await ref.set({ remota: { ...v.remota, envios: (v.remota.envios || 1) + 1, reenviadoEm: Date.now() } }, { merge: true }); return res.status(200).json({ ok: true }); }
    if (b.acao === 'parecer') { const ref = db.collection('vendas').doc(String(b.vendaId)), v = (await ref.get()).data(); if (!v || v.canal !== 'COMERCIAL') throw erro('Venda não encontrada', 404);
      await ref.set({ comercial: { ...v.comercial, parecer: String(b.texto || '').slice(0, 800), parecerEm: Date.now(), parecerPor: q.nome } }, { merge: true }); await log('Parecer do comercial', b.vendaId, String(b.texto || '').slice(0, 160), q); return res.status(200).json({ ok: true }); }
    throw erro('ação desconhecida');
  } catch (e) { return res.status(e.status || 500).json({ erro: e.status ? e.message : 'Não foi possível agora: ' + (e.message || e) }); }
}
