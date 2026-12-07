// Religar a trava depois de um reset de fábrica (Samsung Knox Mobile Enrollment).
// O aparelho zerado conecta no Wi-Fi, a Samsung reinstala o app da trava como dono do aparelho
// e o app chama esta rota com os IMEIs. Se houver contrato ativo para o IMEI, devolve o token do
// aparelho e a mesma chave de antes (para os códigos sem internet continuarem valendo) e avisa a loja.
//   POST /api/religar { imeis:[..], k:'segredo do perfil KME' } -> { token, chave }
// O segredo do perfil fica em KME_SEGREDO (Cloudflare) e nos "dados extras" do perfil no Knox — nunca no app.
import { db, cors } from './_base.js';

const iguais = (a, b) => {
  a = String(a || ''); b = String(b || '');
  if (!a || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
const ativo = (a) => a && !a.quitado && !a.removerRemoto && !['CANCELADO', 'QUITADO', 'FINALIZADO'].includes(String(a.status || '').toUpperCase());

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  const seg = String(process.env.KME_SEGREDO || '');
  if (seg.length < 24) return res.status(503).json({ erro: 'KME_SEGREDO não configurado no servidor.' });
  const b = req.body || {};
  if (!iguais(b.k, seg)) return res.status(403).json({ erro: 'Não autorizado.' });
  const imeis = [...new Set((Array.isArray(b.imeis) ? b.imeis : []).map((x) => String(x).replace(/\D/g, '')).filter((x) => x.length === 15))].slice(0, 2);
  if (!imeis.length) return res.status(400).json({ erro: 'IMEI não informado.' });

  const achados = [];
  for (const im of imeis) for (const campo of ['imei', 'imei2']) {
    const q = await db.collection('aparelhos').where(campo, '==', im).get();
    q.docs.forEach((d) => { if (!achados.some((x) => x.id === d.id)) achados.push({ id: d.id, ...d.data() }); });
  }
  const ap = achados.filter(ativo).sort((x, y) => (y.criadoEm || 0) - (x.criadoEm || 0))[0];
  if (!ap) return res.status(404).json({ erro: 'Nenhum contrato ativo para este aparelho.' });

  const ch = await db.collection('chavesTrava').doc(ap.id).get().catch(() => null);
  const chave = ch?.exists ? String(ch.data().k || '') : '';
  const agora = Date.now();
  await db.collection('aparelhos').doc(ap.id).set({ resetDetectado: { em: agora, imeis } }, { merge: true });
  await db.collection('chamados').add({
    criadoEm: agora, status: 'ABERTO', setor: 'SUPORTE', lojaId: ap.lojaId || '', cliente: ap.clienteNome || '', imei: imeis[0],
    assunto: `Aparelho zerado (reset de fábrica) — nº ${ap.vendaNumero || ''}`,
    descricao: `O aparelho de ${ap.clienteNome || 'cliente'} foi formatado e a trava voltou sozinha pelo Knox (IMEI ${imeis[0]}). Vale ligar para o cliente.`,
    abertoPor: 'sistema', abertoPorNome: 'Sistema (automático)', respostas: [],
  }).catch(() => {});
  return res.status(200).json({ token: ap.id, chave });
}
