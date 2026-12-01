// DATACON → CRM NexumCell (suporte).
// Quando um chamado do DATACON passa para atendimento humano, o servidor do DATACON manda o chamado para cá.
// Ele entra no CRM como "Chat dos portais" (coleção atendimentos, id dc_{id}, perfil "DATACON · …"), na fila Suporte.
// O que a equipe responde no CRM volta para o DATACON: o servidor de lá pergunta as novidades a cada 2 minutos.
// As mensagens que vieram do DATACON ficam marcadas com dc:true, para não voltarem; notas internas nunca saem daqui.
//
// POST /api/datacon-suporte  (mesma assinatura do /api/datacon-metas: X-Datacon-Ts e X-Datacon-Assinatura com DATACON_SEGREDO)
// acoes: ping | abrir {chamado, msgs} | mensagem {id, texto, por, em} | equipe {id, texto, por} | concluir {id, por}
//        | avaliar {id, nota, resolvido, comentario, avaliador} | novidades {ids}
import { db } from './_base.js';
import { conferirAssinatura } from './datacon-metas.js';

const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
const txt = (s, n) => String(s ?? '').trim().slice(0, n);
const idDc = (id) => { const s = String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60); if (!s) throw erro('Chamado sem id.'); return 'dc_' + s; };
const PAPEL = { ADMIN: 'Administrador', GERENTE: 'Gerente', VENDEDOR: 'Vendedor', CAIXA: 'Caixa', SUPORTE: 'Suporte interno' };

// mensagem vinda do DATACON → formato do chat dos portais
const daDatacon = (m, nome) => ({
  de: m.de === 'user' ? 'user' : m.de === 'bot' ? 'bot' : 'atendente',
  t: txt(m.t, 4000), em: Number(m.em) || Date.now(),
  por: m.de === 'user' ? (m.por || nome) : m.de === 'bot' ? 'Assistente DATACON' : `${txt(m.por, 60) || 'Equipe'} (DATACON)`,
  dc: true,
});

async function abrir(b) {
  const c = b.chamado || {}, ref = db.collection('atendimentos').doc(idDc(c.id)), agora = Date.now();
  const nome = txt(c.nome, 80) || 'Usuário DATACON';
  const vindas = (Array.isArray(b.msgs) ? b.msgs : []).filter((m) => m && m.de !== 'interno' && m.t).slice(-200).map((m) => daDatacon(m, nome));
  const dados = {
    origem: 'DATACON', dataconId: String(c.id), nome, abertoPorNome: nome, abertoPor: 'datacon:' + String(c.id),
    perfil: `DATACON · ${PAPEL[c.papel] || txt(c.papel, 30) || 'Usuário'}`,
    lojaNome: [txt(c.empresa, 60), txt(c.loja, 60)].filter(Boolean).join(' · '),
    categoria: txt(c.categoria, 60) || 'Suporte DATACON', assunto: txt(c.assunto, 200), protocolo: txt(c.protocolo, 30),
    status: 'HUMANO', naoLidoSuporte: true, naoLidoUser: false, atualizadoEm: agora,
    autoAckEm: agora, // o DATACON já avisou o usuário; sem a mensagem automática "da NexumCell"
  };
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) { tx.set(ref, { ...dados, msgs: vindas, criadoEm: agora }); return; }
    // reaberto no DATACON: o que já existe aqui já foi entregue (ou ficou para trás), então fica marcado como dc
    const ant = (s.data().msgs || []).map((m) => ({ ...m, dc: true })), ult = Math.max(0, ...ant.filter((m) => m.de === 'user').map((m) => +m.em || 0));
    tx.set(ref, { ...dados, msgs: [...ant, ...vindas.filter((m) => m.de === 'user' && m.em > ult)].slice(-300), reabertoEm: agora, encerradoAuto: false }, { merge: true });
  });
  return { ok: true, id: ref.id };
}

async function acrescentar(b, msg, extra = {}) {
  const ref = db.collection('atendimentos').doc(idDc(b.id));
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref); if (!s.exists) throw erro('Chamado não está no CRM.', 404);
    const a = s.data();
    tx.set(ref, { ...(msg ? { msgs: [...(a.msgs || []), msg].slice(-300) } : {}), atualizadoEm: Date.now(), ...extra(a) }, { merge: true });
  });
  return { ok: true };
}

async function avaliar(b) {
  const id = idDc(b.id), ref = db.collection('atendimentos').doc(id), s = await ref.get();
  if (!s.exists) throw erro('Chamado não está no CRM.', 404);
  const a = s.data(), nota = Math.round(+b.nota); if (!(nota >= 1 && nota <= 5)) throw erro('Nota inválida.');
  const atr = (await db.collection('crmAtrib').doc('portal_' + id).get()).data() || {};
  const nomeAt = atr.nome || [...(a.msgs || [])].reverse().find((m) => m.de === 'atendente' && !m.auto && !m.dc && m.por)?.por || a.concluidoPor || '';
  const pesquisa = { nota, resolvido: b.resolvido === null || b.resolvido === undefined ? null : !!b.resolvido, comentario: txt(b.comentario, 500), em: Date.now(), atendente: nomeAt, atendenteUid: atr.uid || '' };
  await ref.set({ pesquisa, atualizadoEm: Date.now() }, { merge: true });
  await db.collection('crmAvaliacoes').doc('portal_' + id).set({ key: 'portal:' + id, nota, resolvido: pesquisa.resolvido, comentario: pesquisa.comentario, uid: pesquisa.atendenteUid, nome: nomeAt, fila: atr.fila || 'suporte', canal: 'portal', origem: 'DATACON', em: Date.now() }, { merge: true });
  return { ok: true };
}

async function novidades(b) {
  const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 200);
  const snaps = ids.length ? await Promise.all(ids.map((i) => db.collection("atendimentos").doc(idDc(i)).get())) : [];
  return {
    ok: true,
    chamados: snaps.filter((s) => s.exists).map((s) => {
      const a = s.data();
      return { id: a.dataconId, status: a.status, msgs: (a.msgs || []).map((m) => ({ de: m.de, t: m.t || (m.doc?.titulo || m.arquivo?.nome || ''), em: m.em, por: m.por || '', ...(m.dc ? { dc: true } : {}), ...(m.tipo ? { tipo: m.tipo } : {}) })) };
    }),
  };
}

export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method !== 'POST') throw erro('Use POST.', 405);
    await conferirAssinatura(req);
    const b = req.body || {};
    switch (b.acao) {
      case 'ping': return res.json({ ok: true, servidor: 'NexumCell · CRM' });
      case 'abrir': return res.json(await abrir(b));
      case 'mensagem': return res.json(await acrescentar(b, { de: 'user', t: txt(b.texto, 4000), em: Number(b.em) || Date.now(), por: txt(b.por, 80), dc: true },
        (a) => ({ naoLidoSuporte: true, ...(a.status === 'CONCLUIDO' ? { status: 'HUMANO', reabertoEm: Date.now(), encerradoAuto: false } : {}) })));
      case 'equipe': return res.json(await acrescentar(b, { de: 'atendente', t: txt(b.texto, 4000), em: Date.now(), por: `${txt(b.por, 60) || 'Equipe'} (DATACON)`, dc: true }, () => ({})));
      case 'concluir': return res.json(await acrescentar(b, null, (a) => (a.status === 'CONCLUIDO' ? {} : { status: 'CONCLUIDO', concluidoEm: Date.now(), concluidoPor: `${txt(b.por, 60) || 'DATACON'} (DATACON)` })));
      case 'avaliar': return res.json(await avaliar(b));
      case 'novidades': return res.json(await novidades(b));
      default: throw erro('Ação desconhecida.');
    }
  } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
}
