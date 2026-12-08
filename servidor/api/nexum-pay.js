// NexumCell ↔ NEXUM PAY (app onde as empresas parceiras pagam a mensalidade do sistema).
// POST /api/nexum-pay  (cabeçalhos X-NexumPay-Ts e X-NexumPay-Assinatura = HMAC-SHA256 de "ts.corpo" com NEXUM_PAY_SEGREDO)
//   {acao:'teste'}                                  → confere a ligação
//   {acao:'clientes'}                               → empresas parceiras (nome, CNPJ, responsável, valor da mensalidade)
//   {acao:'vincular', itens:[{id, matricula}]}      → guarda a matrícula Nexum Pay na empresa
//   {acao:'pagamento', id, emDia, ...}              → mensalidade paga no Nexum Pay: em dia e libera o que a cobrança bloqueou
//   {acao:'atraso', id, dias, total}                → atraso informado pelo Nexum Pay: aplica o bloqueio pelos dias configurados
//   {acao:'modo', ligado}                           → a cobrança passa a ser do Nexum Pay (a assinatura própria do Asaas para de ser usada)
import { db, config, asaas, asaasLigadoSrv } from './_base.js';
import { valorEmpresa, mudarBloqueio, licPagamento } from './saas.js';

const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
async function hmacHex(segredo, texto) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function conferir(req) {
  const segredo = process.env.NEXUM_PAY_SEGREDO || '';
  if (segredo.length < 32) throw erro('Integração com o Nexum Pay não configurada neste servidor (segredo NEXUM_PAY_SEGREDO).', 503);
  const ts = String(req.headers['x-nexumpay-ts'] || ''), ass = String(req.headers['x-nexumpay-assinatura'] || '');
  if (!/^\d{13}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > 5 * 60e3) throw erro('Assinatura vencida.', 401);
  const esperado = await hmacHex(segredo, `${ts}.${req.rawBody ?? JSON.stringify(req.body || {})}`);
  let dif = ass.length ^ esperado.length; for (let i = 0; i < esperado.length; i++) dif |= esperado.charCodeAt(i) ^ ass.charCodeAt(i % (ass.length || 1));
  if (dif) throw erro('Assinatura inválida.', 401);
}
const hoje = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const log = (acao, alvo, det) => db.collection('logs').add({ em: Date.now(), acao, alvo, det, por: 'Nexum Pay' }).catch(() => null);

export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method !== 'POST') throw erro('Use POST.', 405);
    await conferir(req);
    const b = req.body || {}, cfg = await config();
    if (b.acao === 'teste') return res.status(200).json({ ok: true, sistema: 'NexumCell', mensagem: 'Servidor da NexumCell conectado.', cobrancaPeloNexumPay: !!cfg.saasViaNexumPay });

    if (b.acao === 'clientes') {
      const emps = (await db.collection('empresas').get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      const itens = [];
      for (const e of emps) {
        if (e.encerrada || e.excluida) continue;
        let valor = 0; try { valor = (await valorEmpresa(e.id)).valor; } catch (er) { valor = Number(e.porLoja) || 0; }
        itens.push({ id: e.id, nome: e.fantasia || e.razao || e.id, razao: e.razao || e.fantasia || '', doc: String(e.cnpj || '').replace(/\D/g, ''), email: e.respEmail || e.emailCorp || '', telefone: e.respTelefone || e.telefone || '', responsavel: e.respNome || '',
          plano: e.planoNome || e.plano || '', valor: e.cortesia ? 0 : valor, diaVencimento: Number(e.diaVencimento) || Number(String(e.ultimoPagamento?.vencimento || '').slice(8, 10)) || 10, situacao: e.situacao || '', ativo: !e.cortesia && e.situacao !== 'CORTESIA', matricula: e.nexumPayMatricula || '' });
      }
      return res.status(200).json({ itens });
    }
    if (b.acao === 'vincular') {
      for (const it of (Array.isArray(b.itens) ? b.itens : []).slice(0, 500)) if (/^e_\d{14}$/.test(String(it.id)) && /^M\d{7}$/.test(String(it.matricula))) await db.collection('empresas').doc(it.id).set({ nexumPayMatricula: it.matricula }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'modo') {
      await db.collection('config').doc('sistema').set({ saasViaNexumPay: !!b.ligado, saasViaNexumPayEm: Date.now() }, { merge: true });
      // evita cobrança em dobro: as assinaturas mensais antigas (Asaas da NexumCell) são canceladas ao passar para o Nexum Pay
      let canceladas = 0;
      if (b.ligado && (await asaasLigadoSrv())) {
        for (const d of (await db.collection('empresas').get()).docs) {
          const sub = d.data().asaasAssinatura; if (!sub) continue;
          try { await asaas('/subscriptions/' + sub, { method: 'DELETE' }); } catch (er) { if (!/404|not.?found/i.test(er.message)) continue; }
          await d.ref.set({ asaasAssinatura: '', asaasAssinaturaAntiga: sub, assinaturaCanceladaEm: Date.now() }, { merge: true }); canceladas++;
        }
      }
      await log(b.ligado ? 'Mensalidades passaram para o Nexum Pay' : 'Mensalidades voltaram para a cobrança da NexumCell', 'config', '');
      return res.status(200).json({ ok: true, assinaturasCanceladas: canceladas });
    }
    const id = String(b.id || ''); if (!/^e_\d{14}$/.test(id)) throw erro('empresa inválida');
    const ref = db.collection('empresas').doc(id), e = (await ref.get()).data(); if (!e) throw erro('Empresa não encontrada', 404);
    if (b.acao === 'pagamento') {
      // fatura avulsa de licenças paga no Nexum Pay: credita as licenças da loja e não mexe na mensalidade
      if (String(b.ref || '').startsWith('lic:')) { await licPagamento('PAYMENT_RECEIVED', { externalReference: b.ref, value: b.valor }); return res.status(200).json({ ok: true, licencas: true }); }
      if (b.emDia !== false) {
        await ref.set({ situacao: 'EM_DIA', atrasadaDesde: null, bloqueadaPorAtraso: false, ultimoPagamento: { valor: Number(b.valor) || 0, em: Date.now(), vencimento: b.vencimento || '', via: 'Nexum Pay' } }, { merge: true });
        await mudarBloqueio(id, false);
      } else await ref.set({ ultimoPagamento: { valor: Number(b.valor) || 0, em: Date.now(), vencimento: b.vencimento || '', via: 'Nexum Pay' } }, { merge: true });
      await log('Mensalidade paga (Nexum Pay)', id, `R$ ${b.valor} · ${b.competencia || ''}`);
      return res.status(200).json({ ok: true, liberou: b.emDia !== false });
    }
    if (b.acao === 'atraso') {
      const dias = Math.max(0, Number(b.dias) || 0), limite = Number(cfg.saasDiasBloqueio ?? 5);
      const desde = new Date(Date.parse(hoje() + 'T12:00:00Z') - dias * 864e5).toISOString().slice(0, 10);
      await ref.set({ situacao: 'ATRASADA', atrasadaDesde: e.atrasadaDesde || desde }, { merge: true });
      let bloqueou = false;
      if (limite > 0 && dias >= limite && !e.bloqueadaPorAtraso) {
        await mudarBloqueio(id, true, `Mensalidade do sistema em atraso desde ${desde.split('-').reverse().join('/')}. Pague pelo app Nexum Pay para liberar na hora.`);
        await ref.set({ bloqueadaPorAtraso: true, bloqueadaEm: Date.now() }, { merge: true }); bloqueou = true;
        await log('Lojas bloqueadas por atraso (Nexum Pay)', id, `${dias} dia(s)`);
      }
      return res.status(200).json({ ok: true, passo: bloqueou ? 'BLOQUEAR' : 'AVISAR' });
    }
    throw erro('Ação inválida.');
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}

/** NexumCell → Nexum Pay: cria uma cobrança avulsa (ex.: licenças) para a empresa no Nexum Pay.
 *  Usa a Service Binding "NEXUMPAY" (Workers da mesma conta) ou a variável NEXUM_PAY_URL. */
export async function chamarPay(corpo) {
  const seg = process.env.NEXUM_PAY_SEGREDO || ''; if (seg.length < 32) throw erro('Integração com o Nexum Pay não configurada (NEXUM_PAY_SEGREDO).', 503);
  const lig = globalThis.__ligacoes?.NEXUMPAY, base = String(process.env.NEXUM_PAY_URL || 'https://nexumpay.invalid').replace(/\/+$/, '');
  if (!lig && !process.env.NEXUM_PAY_URL) throw erro('Ligue o Nexum Pay a este servidor: Service Binding "NEXUMPAY" ou variável NEXUM_PAY_URL.', 503);
  const ts = String(Date.now()), txt = JSON.stringify({ origem: 'NEXUMCELL', ...corpo });
  const opts = { method: 'POST', headers: { 'content-type': 'application/json', 'X-NexumPay-Ts': ts, 'X-NexumPay-Assinatura': await hmacHex(seg, `${ts}.${txt}`) }, body: txt };
  const r = lig && typeof lig.fetch === 'function' ? await lig.fetch(base + '/integracao', opts) : await fetch(base + '/integracao', opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro('Nexum Pay: ' + (j.erro || 'HTTP ' + r.status), r.status);
  return j;
}
