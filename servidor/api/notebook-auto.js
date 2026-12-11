// Aprovação automática do notebook (dez/2026): o notebook que foi cadastrado DENTRO da loja é aprovado sozinho.
//   POST /api/notebook-auto {}              -> vendedor/gerente: confere o pedido do próprio notebook (dispositivos/{nb}_{uid})
//   POST /api/notebook-auto {todos:true}    -> dono/suporte: confere todos os pedidos pendentes e aprova os que estão na loja
// Regra: a loja precisa ter a localização cadastrada (lat/lng); o ponto do cadastro do notebook, descontada a precisão
// do GPS (até 100 m), tem de cair dentro do raio da loja (padrão 150 m), e a loja não pode passar do limite de notebooks.
import { db, cors, exigirEquipe, config } from './_base.js';

const rad = (x) => (x * Math.PI) / 180;
export function distM(a, b) {
  const R = 6371000, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

async function conferir(id, cfg) {
  const ref = db.collection('dispositivos').doc(id), d = (await ref.get()).data();
  if (!d) return { id, aprovado: false, motivo: 'cadastro não encontrado' };
  if (d.status !== 'PENDENTE') return { id, aprovado: d.status === 'APROVADO', motivo: 'já está ' + String(d.status || '').toLowerCase() };
  const loja = d.lojaId ? (await db.collection('lojas').doc(d.lojaId).get()).data() : null;
  if (!loja) return { id, aprovado: false, motivo: 'notebook sem loja' };
  const lat = Number(loja.lat ?? loja.geo?.lat), lng = Number(loja.lng ?? loja.geo?.lng);
  if (!isFinite(lat) || !isFinite(lng) || (!lat && !lng)) return { id, aprovado: false, motivo: 'a loja não tem a localização cadastrada' };
  if (!isFinite(Number(d.lat)) || !isFinite(Number(d.lng))) return { id, aprovado: false, motivo: 'o notebook não mandou a localização' };
  const raio = Number(loja.raio) || 150, prec = Math.max(0, Number(d.precisao) || 0);
  if (prec > 100) return { id, aprovado: false, motivo: `localização imprecisa (${Math.round(prec)} m)` };
  const dist = distM({ lat, lng }, { lat: Number(d.lat), lng: Number(d.lng) });
  if (dist - prec > raio) return { id, aprovado: false, motivo: `notebook a ${dist} m da loja (raio de ${raio} m)` };
  const seg = { maxNotebooks: 3, revisaoDias: 35, ...(cfg.seguranca || {}) }, max = Number(loja.maxNotebooks) || Number(seg.maxNotebooks) || 3;
  const agora = Date.now();
  const aprov = (await db.collection('dispositivos').where('lojaId', '==', d.lojaId).get()).docs.map((x) => ({ id: x.id, ...x.data() }))
    .filter((x) => x.status === 'APROVADO' && !(x.validoAte && x.validoAte < agora));
  const nbs = new Set(aprov.map((x) => String(x.nb || String(x.id).replace('_' + x.uid, ''))));
  if (!nbs.has(String(d.nb)) && nbs.size >= max) return { id, aprovado: false, motivo: `a loja já tem ${nbs.size} notebooks autorizados (limite ${max})` };
  await ref.set({ status: 'APROVADO', aprovadoPor: 'Sistema (notebook dentro da loja)', aprovadoUid: 'sistema', aprovadoEm: agora, motivo: null, distLoja: dist,
    autoAprovado: { em: agora, dist, raio, precisao: prec }, validoAte: agora + (Number(seg.revisaoDias) || 35) * 86400000 }, { merge: true });
  await db.collection('logs').add({ em: agora, acao: 'Notebook aprovado automaticamente (dentro da loja)', alvo: d.nb || id, det: `${d.nome || ''} · ${d.apelido || ''} · ${loja.nome || ''} · ${dist} m`, por: 'Sistema' });
  return { id, aprovado: true, dist, raio };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const b = req.body || {}, cfg = await config();
    if (b.todos) {
      await exigirEquipe(req, ['DONO', 'SUPORTE']);
      const pend = (await db.collection('dispositivos').where('status', '==', 'PENDENTE').get()).docs.map((x) => x.id);
      const out = []; for (const id of pend.slice(0, 200)) out.push(await conferir(id, cfg).catch((e) => ({ id, aprovado: false, motivo: e.message })));
      return res.status(200).json({ conferidos: out.length, aprovados: out.filter((x) => x.aprovado).length, itens: out });
    }
    const quem = await exigirEquipe(req, ['VENDEDOR', 'GERENTE']);
    const nb = String(b.nb || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40);
    if (!nb) return res.status(400).json({ erro: 'informe o notebook' });
    return res.status(200).json(await conferir(nb + '_' + quem.uid, cfg));
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
