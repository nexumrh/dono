// DATACON → Minhas Metas.
// O servidor do DATACON manda, de hora em hora, o realizado do mês de cada vendedor e gerente das empresas DATACON
// (só vendas válidas e pagas). Cada loja DATACON vira um "escopo" próprio no app Minhas Metas (dc{código}_{loja}),
// separado das lojas da NexumCell: o Dono da NexumCell não vê esses escopos; quem define as metas é o gerente da loja,
// entrando no app com o CPF.
//
// POST /api/datacon-metas  (cabeçalhos X-Datacon-Ts e X-Datacon-Assinatura = HMAC-SHA256 de "ts.corpo" com DATACON_SEGREDO)
// corpo: { origem:'DATACON', empresa, empresaCodigo, empresaNome, mes:'AAAA-MM', lojas:[{id,codigo,nome}],
//          pessoas:[{cpf,nome,papel,lojas:[id],aparelhos,aparelhosValor,capas,peliculas,acessoriosValor,faturamento}] }
import { db } from './_base.js';

const soD = (s) => String(s || '').replace(/\D/g, '');
const limpa = (s, n = 60) => String(s || '').replace(/[^\w\s.\-À-ÿ·]/g, '').trim().slice(0, n);
const idSeguro = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
const n2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });

export const escopoDatacon = (empresaCodigo, lojaCodigo) => `dc${idSeguro(empresaCodigo)}_${idSeguro(lojaCodigo)}`;

async function hmacHex(segredo, texto) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function conferirAssinatura(req) {
  const segredo = process.env.DATACON_SEGREDO || '';
  if (segredo.length < 32) throw erro('Integração DATACON não configurada neste servidor (variável DATACON_SEGREDO).', 503);
  const ts = String(req.headers['x-datacon-ts'] || ''), ass = String(req.headers['x-datacon-assinatura'] || '');
  if (!/^\d{13}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > 5 * 60e3) throw erro('Assinatura vencida.', 401);
  const esperado = await hmacHex(segredo, `${ts}.${req.rawBody ?? JSON.stringify(req.body || {})}`);
  let dif = ass.length ^ esperado.length; for (let i = 0; i < esperado.length; i++) dif |= esperado.charCodeAt(i) ^ ass.charCodeAt(i % (ass.length || 1));
  if (dif) throw erro('Assinatura inválida.', 401);
}

export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method !== 'POST') throw erro('Use POST.', 405);
    await conferirAssinatura(req);
    const b = req.body || {};
    if (b.acao === 'ping') return res.json({ ok: true, servidor: 'NexumCell · Minhas Metas' });
    const mes = String(b.mes || ''), cod = idSeguro(b.empresaCodigo), empresaNome = limpa(b.empresaNome, 80) || 'Empresa DATACON';
    if (!/^\d{4}-\d{2}$/.test(mes)) throw erro('Mês inválido.');
    if (!cod) throw erro('Código da empresa não informado.');
    const lojas = (Array.isArray(b.lojas) ? b.lojas : []).slice(0, 200).map((l) => ({ id: String(l.id || ''), codigo: idSeguro(l.codigo || l.id), nome: limpa(l.nome, 60) || 'Loja' })).filter((l) => l.id && l.codigo);
    if (!lojas.length) return res.json({ ok: true, gravados: 0, escopos: 0 });
    const porId = Object.fromEntries(lojas.map((l) => [l.id, l]));
    const agora = Date.now(), auto = {}, pessoasPorEscopo = {};
    for (const l of lojas) {
      const esc = escopoDatacon(cod, l.codigo); auto[esc] = {}; pessoasPorEscopo[esc] = [];
      await db.collection('metasEscopos').doc(esc).set({ escopo: esc, origem: 'DATACON', empresa: String(b.empresa || ''), empresaCodigo: cod, empresaNome, lojaId: l.id, lojaCodigo: l.codigo, lojaNome: l.nome, nome: `${empresaNome} · ${l.nome}`, atualizadoEm: agora }, { merge: true });
    }
    let gravados = 0;
    for (const p of (Array.isArray(b.pessoas) ? b.pessoas : []).slice(0, 2000)) {
      const cpf = soD(p.cpf); if (cpf.length !== 11) continue;
      const cargo = p.papel === 'GERENTE' ? 'GERENTE' : 'VENDEDOR';
      // sem loja definida (gerente de todas as lojas): entra em todas; os números contam só na primeira loja
      const ids = (Array.isArray(p.lojas) && p.lojas.length ? p.lojas : lojas.map((l) => l.id)).filter((id) => porId[id]);
      ids.forEach((id, i) => {
        const esc = escopoDatacon(cod, porId[id].codigo);
        pessoasPorEscopo[esc].push({ cpf, nome: limpa(p.nome, 80), cargo });
        auto[esc][cpf] = i === 0 ? { aparelhos: Math.round(Number(p.aparelhos) || 0), faturamento: n2(p.aparelhosValor), capas: Math.round(Number(p.capas) || 0), peliculas: Math.round(Number(p.peliculas) || 0),
          acessorios: n2(p.acessoriosValor), fatTotal: n2(p.faturamento), em: agora } : { aparelhos: 0, faturamento: 0, capas: 0, peliculas: 0, acessorios: 0, fatTotal: 0, em: agora };
      });
      gravados++;
    }
    for (const [esc, ps] of Object.entries(pessoasPorEscopo)) {
      for (const p of ps) {
        const ref = db.collection('metasPessoas').doc(`${esc}_${p.cpf}`), ant = await ref.get();
        if (!ant.exists) await ref.set({ escopo: esc, cpf: p.cpf, nome: p.nome, cargo: p.cargo, ativo: true, origem: 'DATACON', criadoEm: agora, atualizadoEm: agora });
        else if (ant.data().origem === 'DATACON') {
          // o nome e o cargo vêm do DATACON; desativar a pessoa continua sendo escolha do gerente no app
          await ref.set({ nome: p.nome, cargo: p.cargo, atualizadoEm: agora }, { merge: true });
          const uid = ant.data().uid; if (uid) await db.collection('metasAcesso').doc(uid).set({ gestor: p.cargo === 'GERENTE', origem: 'DATACON' }, { merge: true });
        }
      }
      await db.collection('metasPlano').doc(`${esc}_${mes}`).set({ escopo: esc, mes, auto: auto[esc], origem: 'DATACON', autoEm: agora }, { merge: true });
    }
    return res.json({ ok: true, gravados, escopos: lojas.length });
  } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
}
