// Repasse automático às lojas: PIX pelo Asaas (transferência) para a chave PIX cadastrada na loja.
// POST /api/repasse {"vendaIds":[...]}  (Dono/Financeiro) → transfere e marca o repasse como PAGO
// A rotina da manhã também repassa sozinha as vendas ativas, se “Repasse automático” estiver ligado.
// Estornos (venda cancelada depois do repasse pago) da mesma loja são descontados do valor transferido.
// Atenção: no Asaas, transferências por API podem exigir autorização (SMS/token ou webhook de validação).
import { db, cors, exigirEquipe, asaas, asaasLigadoSrv, hoje, config } from './_base.js';

const somaDias = (n) => new Date(Date.now() - 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

const r2 = (x) => Math.round(x * 100) / 100;
const TIPOS = { CPF: 'CPF', CNPJ: 'CNPJ', EMAIL: 'EMAIL', TELEFONE: 'PHONE', ALEATORIA: 'EVP' };
export const valorRepasse = (v) => r2(Math.max(0, (+v.valor || 0) - (+v.entrada || 0)));

export async function repassar(vendaId, por) {
  const ref = db.collection('vendas').doc(vendaId), v = (await ref.get()).data();
  if (!v) throw new Error('venda não encontrada');
  if (v.repasse?.status === 'PAGO' || v.repasse?.status === 'PROCESSANDO') return { ja: true };
  if (!['ATIVA', 'QUITADA'].includes(v.status)) throw new Error(`venda nº ${v.numero} não está ativa`);
  const loja = (await db.collection('lojas').doc(v.lojaId).get()).data() || {};
  if (!loja.pixChave) throw new Error(`a loja ${loja.nome || v.lojaNome} não tem chave PIX cadastrada`);
  // REGRA: só lojas aprovadas, com chave PIX do CNPJ da empresa e titularidade validada pela NexumCell
  if (loja.bloqueada || loja.encerrada) throw new Error(`a loja ${loja.nome || v.lojaNome} está bloqueada ou inativa: repasse suspenso`);
  if (loja.pixTipo !== 'CNPJ') throw new Error(`a chave PIX da loja ${loja.nome || ''} não é CNPJ: o repasse só vai para a chave PIX do CNPJ da empresa`);
  { const dg = (x) => String(x || '').replace(/\D/g, ''), emp = loja.empresaId ? (await db.collection('empresas').doc(loja.empresaId).get()).data() : null;
    const raizes = [loja.cnpj, emp?.cnpj].map(dg).filter((c) => c.length === 14).map((c) => c.slice(0, 8));
    if (raizes.length && !raizes.includes(dg(loja.pixChave).slice(0, 8))) throw new Error(`a chave PIX da loja ${loja.nome || ''} não é do CNPJ da empresa cadastrada`);
    if (loja.pixValidado !== true) throw new Error(`a titularidade da conta da loja ${loja.nome || ''} ainda não foi validada pela NexumCell`); }
  const valor = valorRepasse(v); if (!(valor > 0)) throw new Error('valor do repasse zerado');
  // estornos: vendas da mesma loja canceladas depois do repasse pago são descontadas deste repasse
  const ests = (await db.collection('vendas').where('lojaId', '==', v.lojaId).where('status', '==', 'CANCELADA').get()).docs
    .map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.repasse?.status === 'PAGO' && !x.repasse?.devolvido)
    .sort((a, b) => (a.canceladoEm || 0) - (b.canceladoEm || 0));
  const usar = []; let saldo = valor;
  for (const e of ests) { const ve = r2(+e.repasse.valor || valorRepasse(e)); if (ve <= saldo) { usar.push({ e, ve }); saldo = r2(saldo - ve); } }
  const desconto = r2(valor - saldo), liquido = saldo;
  const baixarEstornos = async (obs) => { for (const { e, ve } of usar) await db.collection('vendas').doc(e.id).set({ repasse: { devolvido: { em: Date.now(), por, obs, compensado: true } }, estorno: { status: 'COMPENSADO', valor: ve, baixadoEm: Date.now(), vendaRepasse: vendaId } }, { merge: true }); };
  if (usar.length && !(liquido > 0)) {
    await ref.set({ repasse: { status: 'PAGO', valor, pagoEm: hoje(), forma: 'Compensado com estorno', obs: `Estornos descontados: ${usar.map((x) => 'nº ' + x.e.numero).join(', ')}`, descontoEstorno: desconto, transferido: 0, por, em: Date.now(), automatico: true } }, { merge: true });
    await baixarEstornos(`Descontado do repasse da venda nº ${v.numero}`);
    await db.collection('logs').add({ em: Date.now(), acao: 'Repasse compensado com estorno', alvo: vendaId, det: `nº ${v.numero} · R$ ${valor} − estornos R$ ${desconto}`, por });
    return { ok: true, valor, transferido: 0, descontoEstorno: desconto };
  }
  await ref.set({ repasse: { status: 'PROCESSANDO', valor, em: Date.now(), por } }, { merge: true });
  try {
    const t = await asaas('/transfers', { method: 'POST', body: JSON.stringify({ value: liquido, operationType: 'PIX', pixAddressKey: loja.pixChave, pixAddressKeyType: TIPOS[loja.pixTipo] || 'EVP',
      description: `Repasse venda nº ${v.numero} — ${v.clienteNome || ''}`.slice(0, 120), externalReference: 'repasse:' + vendaId }) });
    await ref.set({ repasse: { status: 'PAGO', valor, pagoEm: hoje(), forma: 'PIX automático (Asaas)', obs: (t.id || '') + (desconto ? ` · estornos descontados R$ ${desconto}` : ''), asaasTransferencia: t.id || '', situacaoAsaas: t.status || '', descontoEstorno: desconto, transferido: liquido, por, em: Date.now(), automatico: true } }, { merge: true });
    if (usar.length) await baixarEstornos(`Descontado do repasse da venda nº ${v.numero}`);
    await db.collection('logs').add({ em: Date.now(), acao: 'Repasse automático (Asaas)', alvo: vendaId, det: `nº ${v.numero} · R$ ${valor}${desconto ? ` − estornos R$ ${desconto} = R$ ${liquido}` : ''} → ${loja.nome}`, por });
    return { ok: true, valor, transferido: liquido, descontoEstorno: desconto, transferencia: t.id };
  } catch (e) {
    await ref.set({ repasse: { status: 'PENDENTE', erroAuto: e.message.slice(0, 200), tentouEm: Date.now() } }, { merge: true });
    throw e;
  }
}
export async function repasseRotina(cfg) {
  if (cfg.repasseAuto !== 'sim' || !(await asaasLigadoSrv().catch(() => false))) return { repassados: 0 };
  const max = Math.min(5, Number(process.env.ROTINA_MAX) || 5);
  const vs = (await db.collection('vendas').where('status', '==', 'ATIVA').get()).docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((v) => !v.repasse || (v.repasse.status === 'PENDENTE' && !v.repasse.erroAuto)).slice(0, max);
  let n = 0; for (const v of vs) { try { await repassar(v.id, 'Rotina automática'); n++; } catch (e) { console.warn('repasse', v.id, e.message); } }
  return { repassados: n };
}
// ---- Estorno (venda cancelada depois do repasse): link de pagamento do Asaas para a loja devolver ----
// acao 'estornoLink'      (Dono, Financeiro, Suporte e o gerente da própria loja) → cria/reaproveita a cobrança e devolve o link
// acao 'estornoSolicitar' (Dono, Financeiro) → cria o link e marca que a NexumCell pediu o valor à loja
async function clienteLoja(loja) {
  const dg = (x) => String(x || '').replace(/\D/g, ''), emp = loja.empresaId ? (await db.collection('empresas').doc(loja.empresaId).get()).data() : null;
  const doc = [loja.cnpj, emp?.cnpj, loja.cpfResponsavel, loja.cpf].map(dg).find((c) => c.length === 14 || c.length === 11);
  if (!doc) throw Object.assign(new Error(`a loja ${loja.nome || ''} não tem CNPJ cadastrado para gerar a cobrança`), { status: 400 });
  const achado = (await asaas('/customers?cpfCnpj=' + doc)).data?.[0]; if (achado) return achado.id;
  const c = await asaas('/customers', { method: 'POST', body: JSON.stringify({ name: emp?.razaoSocial || loja.razaoSocial || loja.nome, cpfCnpj: doc, email: loja.email || emp?.email || undefined,
    mobilePhone: dg(loja.whatsapp || loja.telefone) || undefined, externalReference: 'loja:' + (loja.id || ''), notificationDisabled: false }) });
  return c.id;
}
async function estornoLink(vendaId, q, marcarSolicitado) {
  const ref = db.collection('vendas').doc(vendaId), v = (await ref.get()).data();
  if (!v) throw Object.assign(new Error('venda não encontrada'), { status: 404 });
  if (q.role === 'GERENTE' && v.lojaId !== q.lojaId) throw Object.assign(new Error('sem permissão'), { status: 403 });
  if (v.status !== 'CANCELADA' || v.repasse?.status !== 'PAGO' || v.repasse?.devolvido) throw Object.assign(new Error(`a venda nº ${v.numero} não tem estorno em aberto`), { status: 400 });
  const valor = r2(+v.repasse.valor || valorRepasse(v)), agora = Date.now();
  let cob = v.estorno?.cobranca;
  if (cob?.id) { const p = await asaas('/payments/' + cob.id).catch(() => null); if (!p || p.deleted || !['PENDING', 'OVERDUE'].includes(p.status) || +p.value !== valor) cob = null; }
  if (!cob?.id) {
    const loja = { id: v.lojaId, ...((await db.collection('lojas').doc(v.lojaId).get()).data() || {}) };
    const p = await asaas('/payments', { method: 'POST', body: JSON.stringify({ customer: await clienteLoja(loja), billingType: 'UNDEFINED', value: valor, dueDate: somaDias(3),
      description: `Devolução do repasse da venda nº ${v.numero} (cancelada) — ${v.clienteNome || ''}`.slice(0, 200), externalReference: 'estorno:' + vendaId }) });
    cob = { id: p.id, url: p.invoiceUrl, valor, em: agora, por: q.nome || q.role };
  }
  await ref.set({ estorno: { cobranca: cob, ...(marcarSolicitado ? { solicitado: { em: agora, por: q.nome || 'NexumCell', valor } } : {}) } }, { merge: true });
  await db.collection('logs').add({ em: agora, uid: q.uid, nome: q.nome, acao: marcarSolicitado ? 'Estorno solicitado à loja (link Asaas)' : 'Link de pagamento do estorno gerado', alvo: vendaId, detalhe: `nº ${v.numero} · R$ ${valor} · ${cob.url}` });
  return { ok: true, url: cob.url, valor };
}
export async function estornoPago(payment) {
  const vendaId = String(payment.externalReference || '').slice(8), ref = db.collection('vendas').doc(vendaId), v = (await ref.get()).data(); if (!v) return;
  const agora = Date.now(), obs = `Pago pelo link do Asaas (${payment.billingType || ''}) · ${payment.id}`;
  await ref.set({ repasse: { devolvido: { em: agora, por: 'Asaas', obs } }, estorno: { status: 'DEVOLVIDO', baixadoEm: agora, valorPago: +payment.value || null, forma: 'Asaas' } }, { merge: true });
  await db.collection('logs').add({ em: agora, acao: 'Estorno pago pela loja (Asaas)', alvo: vendaId, detalhe: `nº ${v.numero} · R$ ${payment.value} · ${obs}`, nome: 'Asaas' });
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const acao = String(req.body?.acao || '');
    if (acao === 'estornoLink' || acao === 'estornoSolicitar') {
      const q = await exigirEquipe(req, acao === 'estornoSolicitar' ? ['DONO', 'FINANCEIRO'] : ['DONO', 'FINANCEIRO', 'SUPORTE', 'GERENTE']);
      if (!(await asaasLigadoSrv())) throw Object.assign(new Error('Asaas não configurado'), { status: 400 });
      return res.status(200).json(await estornoLink(String(req.body?.vendaId || ''), q, acao === 'estornoSolicitar'));
    }
    const q = await exigirEquipe(req, ['DONO', 'FINANCEIRO']);
    if (!(await asaasLigadoSrv())) throw Object.assign(new Error('Asaas não configurado'), { status: 400 });
    const ids = [...new Set((req.body?.vendaIds || []).map(String))].slice(0, 10), out = [];
    for (const id of ids) { try { out.push({ id, ...(await repassar(id, q.nome || 'Dono')) }); } catch (e) { out.push({ id, erro: e.message }); } }
    return res.status(200).json({ resultados: out });
  } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
}
