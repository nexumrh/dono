// Confirmação do telefone (WhatsApp/SMS) e do e-mail do cliente por código, na etapa "Contato" da venda
// (como a CrediSmart: o cliente recebe um código de 6 dígitos e o vendedor digita). O motor de crédito confere aqui
// se o telefone e o e-mail da proposta foram confirmados (coleção codigosContato, só o servidor lê e grava).
// POST /api/contato-codigo  (equipe da loja)
//   {acao:'enviar', canal:'whats'|'email', destino, nome}  → manda o código (1 por minuto, até 5 por hora por destino)
//   {acao:'conferir', canal, destino, codigo}               → confirma (5 tentativas; vale 10 min; fica confirmado 24 h)
import { db, cors, exigirEquipe } from './_base.js';
import { enviarEmail, moldura, brevoLigado, enviarSms } from './_brevo.js';

const so = (x) => String(x || '').replace(/\D/g, '');
const erro = (m, s = 400) => Object.assign(new Error(m), { status: s });
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const chaveContato = async (canal, destino) => (await sha(canal + ':' + (canal === 'email' ? String(destino).trim().toLowerCase() : so(destino)))).slice(0, 40);
// usado pelo motor: o destino foi confirmado nas últimas 24 h?
export async function contatoConfirmado(canal, destino) {
  if (!destino) return false;
  const d = (await db.collection('codigosContato').doc(await chaveContato(canal, destino)).get()).data();
  return !!(d?.verificadoEm && Date.now() - d.verificadoEm < 24 * 36e5);
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const q = await exigirEquipe(req, ['DONO', 'GERENTE', 'VENDEDOR', 'SUPORTE', 'COMERCIAL']), b = req.body || {}, agora = Date.now();
    if (b.acao === 'status') return res.status(200).json({ ok: true, email: brevoLigado(), sms: brevoLigado() });
    const canal = b.canal === 'email' ? 'email' : 'whats';
    const destino = canal === 'email' ? String(b.destino || '').trim().toLowerCase() : so(b.destino);
    if (canal === 'email' && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(destino)) throw erro('E-mail inválido.');
    if (canal === 'whats' && !/^\d{10,11}$/.test(destino)) throw erro('Telefone inválido (com DDD).');
    const ref = db.collection('codigosContato').doc(await chaveContato(canal, destino)), d = (await ref.get()).data() || {};
    if (b.acao === 'enviar') {
      const env = (d.envios || []).filter((t) => agora - t < 36e5);
      if (env.length && agora - env[env.length - 1] < 60e3) throw erro('Espere 1 minuto para mandar outro código.', 429);
      if (env.length >= 5) throw erro('Muitos códigos para este contato. Tente daqui a 1 hora.', 429);
      const n = new Uint32Array(1); crypto.getRandomValues(n); const cod = String(n[0] % 1e6).padStart(6, '0');
      const nome = String(b.nome || '').split(' ')[0];
      if (canal === 'email') {
        if (!brevoLigado()) throw erro('O envio de e-mail (Brevo) não está configurado no servidor.');
        await enviarEmail({ para: destino, assunto: `NexumCell: seu código de confirmação é ${cod}`, html: moldura('Confirme o seu e-mail',
          `Olá${nome ? ', ' + nome : ''}!\n\nSeu código de confirmação NexumCell é:\n\n${cod}\n\nInforme este código ao vendedor da loja. Ele vale por 10 minutos.\nSe você não está comprando na NexumCell agora, ignore este e-mail.`) });
      } else {
        const texto = `NexumCell: seu código de confirmação é ${cod}. Informe ao vendedor da loja. Vale 10 min. Não compartilhe com mais ninguém.`;
        await db.collection('waSaida').add({ numero: '55' + destino, texto, status: 'PENDENTE', em: agora, por: 'Confirmação de telefone' });
        if (brevoLigado() && b.sms !== false) { try { await enviarSms(destino, texto); } catch (e) { /* o WhatsApp já foi */ } }
      }
      await ref.set({ canal, hash: await sha(destino + ':' + cod), ate: agora + 10 * 60e3, tentativas: 0, envios: [...env, agora], verificadoEm: null, porUid: q.uid, lojaId: q.lojaId || '' }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (b.acao === 'conferir') {
      if (d.verificadoEm && agora - d.verificadoEm < 24 * 36e5) return res.status(200).json({ ok: true, ja: true });
      if (!d.hash || agora > d.ate) throw erro('Código vencido. Mande outro.', 410);
      if (d.tentativas >= 5) throw erro('Muitas tentativas. Mande outro código.', 429);
      if ((await sha(destino + ':' + so(b.codigo))) !== d.hash) { await ref.set({ tentativas: d.tentativas + 1 }, { merge: true }); throw erro(`Código errado. Restam ${4 - d.tentativas} tentativa(s).`, 401); }
      await ref.set({ verificadoEm: agora, hash: null, verificadoPor: q.nome || '' }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    throw erro('ação desconhecida');
  } catch (e) { return res.status(e.status || 500).json({ erro: e.message }); }
}
