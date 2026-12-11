// E-mail do SAC e da Ouvidoria dentro do CRM (aba "E-mail" do SOLUTION). dez/2026
// Entrada:  o Brevo (Inbound Parsing) recebe o e-mail da NexumCell e chama
//           POST /api/email-atendimento?t=EMAIL_ENTRADA_TOKEN  { items: [ { From, To, Subject, RawTextBody, ExtractedMarkdownMessage, ... } ] }
//           → cada e-mail vira (ou entra na) conversa da coleção "emails".
// Resposta: POST /api/email-atendimento { acao:'responder', id, texto, status }  (equipe: dono, SOLUTION, financeiro)
//           → manda o e-mail para o cliente pelo Brevo e guarda na conversa.
import { db, cors, exigirEquipe } from './_base.js';
import { brevoLigado, enviarEmail } from './_brevo.js';

const txt = (s, n) => String(s ?? '').replace(/\r/g, '').trim().slice(0, n);
const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
const baseAssunto = (a) => String(a || '').replace(/^\s*((re|res|fw|fwd|enc|rv)\s*:\s*)+/i, '').trim().toLowerCase().slice(0, 160);
const MAX_MSGS = 120;

function enderecos(x) { return (Array.isArray(x) ? x : x ? [x] : []).map((e) => (typeof e === 'string' ? { Address: e } : e || {})).map((e) => ({ email: String(e.Address || e.address || e.email || '').trim().toLowerCase(), nome: txt(e.Name || e.name, 100) })).filter((e) => /@/.test(e.email)); }

async function receber(it) {
  const de = enderecos(it.From || it.from)[0]; if (!de) return null;
  const para = enderecos(it.To || it.to).map((e) => e.email);
  const assunto = txt(it.Subject || it.subject || '(sem assunto)', 200);
  const corpo = txt(it.ExtractedMarkdownMessage || it.RawTextBody || it.text || String(it.RawHtmlBody || '').replace(/<[^>]+>/g, ' '), 8000);
  const ouv = process.env.EMAIL_OUVIDORIA ? para.includes(String(process.env.EMAIL_OUVIDORIA).toLowerCase()) : para.some((e) => /ouvidoria/.test(e)) || /ouvidoria/i.test(assunto);
  const agora = Date.now(), msg = { de: 'cliente', t: corpo || '(e-mail sem texto)', em: agora, anexos: (it.Attachments || []).map((a) => txt(a.Name || a.name, 120)).filter(Boolean).slice(0, 10), messageId: txt(it.MessageId, 200) };
  // mesma pessoa + mesmo assunto (sem Re:/Enc:) e conversa ainda aberta → entra na mesma conversa
  const abertos = (await db.collection('emails').where('de', '==', de.email).get()).docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((c) => c.assuntoBase === baseAssunto(assunto) && c.status !== 'ENCERRADO').sort((a, b) => b.atualizadoEm - a.atualizadoEm);
  if (abertos[0]) {
    const c = abertos[0];
    await db.collection('emails').doc(c.id).set({ msgs: [...(c.msgs || []), msg].slice(-MAX_MSGS), status: 'ABERTO', naoLido: true, atualizadoEm: agora }, { merge: true });
    return c.id;
  }
  const protocolo = (ouv ? 'OUV' : 'SAC') + new Date(agora - 3 * 3600e3).toISOString().slice(2, 10).replace(/-/g, '') + String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
  await db.collection('emails').doc(protocolo).set({ protocolo, canal: 'email', tipo: ouv ? 'OUVIDORIA' : 'SAC', de: de.email, nome: de.nome || de.email.split('@')[0], para, assunto, assuntoBase: baseAssunto(assunto),
    status: 'ABERTO', naoLido: true, criadoEm: agora, atualizadoEm: agora, msgs: [msg] });
  return protocolo;
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const b = req.body || {};
    if (b.acao === 'responder') {
      const eu = await exigirEquipe(req, ['DONO', 'SUPORTE', 'FINANCEIRO']);
      if (!brevoLigado()) throw erro('O envio de e-mail (Brevo) não está ligado no servidor.', 503);
      const ref = db.collection('emails').doc(txt(b.id, 40)), c = (await ref.get()).data(); if (!c) throw erro('Conversa não encontrada.', 404);
      const texto = txt(b.texto, 6000); if (texto.length < 2) throw erro('Escreva a resposta.');
      const status = ['ABERTO', 'RESPONDIDO', 'ENCERRADO'].includes(b.status) ? b.status : 'RESPONDIDO';
      const setor = c.tipo === 'OUVIDORIA' ? 'Ouvidoria NexumCell' : 'Atendimento NexumCell (SAC)';
      await enviarEmail({ para: c.de, assunto: /^re:/i.test(c.assunto) ? c.assunto : 'Re: ' + c.assunto, titulo: setor,
        texto: `${texto}\n\n${setor}\nProtocolo: ${c.protocolo}`, responderPara: (c.tipo === 'OUVIDORIA' ? process.env.EMAIL_OUVIDORIA : process.env.EMAIL_SAC) || undefined });
      const agora = Date.now();
      await ref.set({ msgs: [...(c.msgs || []), { de: 'equipe', por: eu.nome, t: texto, em: agora }].slice(-MAX_MSGS), status, naoLido: false, resp: { uid: eu.uid, nome: eu.nome }, atualizadoEm: agora, respondidoEm: agora }, { merge: true });
      return res.json({ ok: true });
    }
    // entrada do Brevo: só com o token secreto na URL
    const tok = String(process.env.EMAIL_ENTRADA_TOKEN || '');
    if (!tok) throw erro('Configure EMAIL_ENTRADA_TOKEN no servidor para receber os e-mails.', 503);
    if (String(req.query?.t || '') !== tok) throw erro('não autorizado', 401);
    const itens = Array.isArray(b.items) ? b.items : [b];
    const ids = [];
    for (const it of itens.slice(0, 20)) { const id = await receber(it).catch((e) => { console.error('email-entrada', e.message); return null; }); if (id) ids.push(id); }
    return res.json({ ok: true, recebidos: ids.length });
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.status ? e.message : 'Não foi possível concluir agora.' });
  }
}
