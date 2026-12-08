// Conciliação do Asaas: o que caiu no Asaas num dia × o que o sistema deu baixa.
//   POST /api/conciliar {data:'AAAA-MM-DD'}  (Dono, Financeiro)
// Também: POST /api/guia-feedback {pagina, secao, util}  (público) → contagem do botão "Isso resolveu?" da Central de guias
import { db, cors, exigirEquipe, asaas, asaasLigadoSrv, parcelaDaCobranca } from './_base.js';

const TIPO = (ref) => /^estorno:/.test(ref) ? 'Estorno de loja' : /^lic:/.test(ref) ? 'Licenças' : /^emp:/.test(ref) ? 'Empréstimo' : /^cartao:/.test(ref) ? 'Venda no cartão' : /^saas:/.test(ref) ? 'Mensalidade' : 'Parcela';

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  try {
    await exigirEquipe(req, ['DONO', 'FINANCEIRO']);
    if (!(await asaasLigadoSrv())) throw Object.assign(new Error('Asaas não configurado'), { status: 400 });
    const data = String(req.body?.data || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw Object.assign(new Error('data inválida'), { status: 400 });
    const pags = [];
    for (let off = 0; off < 1000; off += 100) {
      const r = await asaas(`/payments?paymentDate%5Bge%5D=${data}&paymentDate%5Ble%5D=${data}&limit=100&offset=${off}`);
      pags.push(...(r.data || [])); if (!r.hasMore) break;
    }
    const cache = {}, out = [];
    for (const p of pags.filter((x) => ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'].includes(x.status))) {
      const ref = String(p.externalReference || ''), tipo = TIPO(ref); let situacao = 'OUTRO', venda = null, n = null;
      if (tipo === 'Parcela') {
        const a = await parcelaDaCobranca(p).catch(() => null);
        if (a) { venda = a.vendaId; n = a.n; const v = cache[a.vendaId] ||= (await db.collection('vendas').doc(a.vendaId).get()).data() || {};
          const pc = (v.parcelas || []).find((x) => x.n === a.n); situacao = pc?.pago ? 'BAIXADA' : 'SEM_BAIXA';
          out.push({ id: p.id, valor: p.value, liquido: p.netValue, forma: p.billingType, tipo, situacao, venda, n, numero: v.numero || '', cliente: v.clienteNome || '', descricao: p.description || '' }); continue; }
        situacao = 'SEM_REFERENCIA';
      }
      out.push({ id: p.id, valor: p.value, liquido: p.netValue, forma: p.billingType, tipo, situacao, venda, n, numero: '', cliente: '', descricao: p.description || '' });
    }
    return res.status(200).json({ ok: true, data, total: out.reduce((s, x) => s + (+x.valor || 0), 0), itens: out });
  } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
}

export async function guiaFeedback(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  const b = req.body || {}, lim = (s, n) => String(s || '').replace(/[^\w\-áéíóúâêôãõç ]/gi, '').slice(0, n);
  const pagina = lim(b.pagina, 40), secao = lim(b.secao, 40); if (!pagina) return res.status(400).json({ erro: 'página' });
  const id = (pagina + '__' + (secao || 'geral')).replace(/[^\w\-]/g, '_'), ref = db.collection('guiaFeedback').doc(id), d = (await ref.get()).data() || {};
  await ref.set({ pagina, secao, sim: (d.sim || 0) + (b.util ? 1 : 0), nao: (d.nao || 0) + (b.util ? 0 : 1), em: Date.now() }, { merge: true });
  return res.status(200).json({ ok: true });
}
