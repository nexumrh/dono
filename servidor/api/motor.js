// Motor de crédito com regras próprias + alerta de fraude entre lojas.
// O portal do vendedor chama logo depois de enviar a proposta: POST /api/motor {"vendaId":"..."}
// Resultado: APROVA sozinho, REPROVA sozinho ou deixa para a análise manual (com o parecer e os alertas).
// Regras em config/sistema.motor (o Dono edita no painel). Modo "sugerir" só grava a recomendação.
import { db, cors, exigirEquipe, hoje, config, asaas, asaasLigadoSrv } from './_base.js';
import { contatoConfirmado } from './contato-codigo.js';
import { brevoLigado } from './_brevo.js';

export const MOTOR_PADRAO = {
  modo: 'sugerir',            // desligado | sugerir | automatico
  idadeMin: 18, idadeMax: 75, rendaMin: 1000,
  fatorRendaNovo: 1.0,        // limite do cliente novo = renda × fator
  limiteMaxNovo: 2500,        // teto do valor financiado para cliente novo
  scoreAprovar: 600,          // nota interna mínima para aprovar sozinho
  scoreReprovar: 300,         // nota interna abaixo disso reprova sozinho
  exigirDocOriginal: true, exigirRosto: true, aceitarEditados: false,
  maxContratosAtivos: 2,
  cidades: '',                // lista separada por vírgula; vazio = qualquer cidade
  fraudeDias: 7,              // procura o mesmo CPF/telefone/e-mail em outra loja nesse período
  fraudeReprova: false,       // true = reprova; false = manda para análise manual
  serasaAuto: false,          // consulta Serasa (Asaas, paga) para cliente novo antes de aprovar
  comprometimentoMax: 30,     // a parcela não pode passar deste % da renda do cliente
  comprPrazoRef: 10,          // prazo de referência (parcelas) para calcular o comprometimento
  entOuroPct: 20, entPrataPct: 20, entBronzePct: 35, entRiscoPct: 50, // entrada mínima sugerida por faixa de risco
  limiteAprovMin: 1700, limiteAprovMax: 4000, // faixa do limite pré-aprovado quando o sistema aprova
  // ---- padrão de mercado (CrediSmart/PayJoy) ----
  diasNovaAnalise: 60,        // reprovado só pode pedir de novo depois de N dias (0 = sem espera)
  docMaxAnos: 10,             // documento com mais de N anos de emissão não é aceito (0 = sem limite)
  rgExigeCpf: true,           // RG precisa ter o CPF impresso
  exigirTelConfirmado: true,  // WhatsApp do cliente confirmado por código na venda
  exigirEmailConfirmado: true,// e-mail do cliente confirmado por código na venda
  faixasLigado: true,         // pontuação MA/AL/ME/BA/MB define entrada mínima, limite e parcelas
  faixas: { MA: { min: 800, entradaPct: 20, limite: 2500, parcelas: 12 }, AL: { min: 680, entradaPct: 25, limite: 2000, parcelas: 12 },
            ME: { min: 560, entradaPct: 30, limite: 1700, parcelas: 10 }, BA: { min: 440, entradaPct: 35, limite: 1400, parcelas: 8 },
            MB: { min: 0, entradaPct: 40, limite: 1000, parcelas: 6 } },
};
export const FAIXAS_NOMES = { MA: 'Muito alto', AL: 'Alto', ME: 'Médio', BA: 'Baixo', MB: 'Muito baixo' };
// sigla da pontuação (como a CrediSmart): MA, AL, ME, BA, MB
export function siglaPontuacao(R, score, atraso) {
  const F = { ...MOTOR_PADRAO.faixas, ...(R.faixas || {}) };
  if (atraso) return 'MB';
  for (const k of ['MA', 'AL', 'ME', 'BA']) if (score >= (Number(F[k]?.min) || 0)) return k;
  return 'MB';
}
// entrada mínima sugerida pela faixa de risco
function entradaDaFaixa(R, faixa) {
  const m = { Ouro: R.entOuroPct, Prata: R.entPrataPct, Bronze: R.entBronzePct, Risco: R.entRiscoPct };
  return Math.max(0, Math.min(90, Number(m[faixa]) || 0));
}
const r2 = (x) => Math.round(x * 100) / 100;
const brl0 = (x) => 'R$ ' + Math.round(Number(x) || 0).toLocaleString('pt-BR');
const dias = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function nota(hist, renda) {
  let s = 500; let atrasoAberto = 0, emDia = 0, atrasadas = 0, quitados = 0; const motivos = []; const h = hoje();
  for (const v of hist) {
    if (v.status === 'QUITADA') { s += 80; quitados++; }
    if (v.status === 'RETOMADA') { s -= 250; motivos.push('aparelho já retomado'); }
    if (v.reprovadoPorImei) { s -= 300; motivos.push('tentativa com IMEI irregular'); }
    for (const p of v.parcelas || []) {
      if (p.pago) { const d = p.pagoEm ? dias(p.venc, String(p.pagoEm).slice(0, 10)) : 0; if (d <= 0) { s += 25; emDia++; } else { s -= Math.min(60, 5 + 2 * d); atrasadas++; } }
      else if (['ATIVA', 'INSTALANDO'].includes(v.status) && p.venc < h) { s -= 120; atrasoAberto++; }
    }
  }
  s = Math.max(0, Math.min(1000, Math.round(s)));
  if (!hist.length) motivos.push('cliente novo'); if (emDia) motivos.push(`${emDia} parcela(s) em dia`); if (atrasadas) motivos.push(`${atrasadas} paga(s) com atraso`);
  if (quitados) motivos.push(`${quitados} contrato(s) quitado(s)`); if (atrasoAberto) motivos.push(`${atrasoAberto} parcela(s) em atraso agora`);
  const faixa = atrasoAberto ? 'Risco' : s >= 750 ? 'Ouro' : s >= 600 ? 'Prata' : s >= 450 ? 'Bronze' : 'Risco';
  const mult = { Ouro: 2.5, Prata: 1.8, Bronze: 1.2, Risco: 0.5 }[faixa] * (hist.length ? 1 : 0.9);
  return { score: s, faixa, limite: atrasoAberto ? 0 : Math.round(((renda || 0) * mult) / 50) * 50, motivos, atrasoAberto, quitados };
}

// nota da proposta: histórico + dados deste cliente (idade, renda, comprovantes, documento, rosto, contatos, fraude)
function notaProposta(v, hist) {
  const c = v.cliente || {}, vf = v.verificacao || {}, f = vf.face || {}, cp = vf.comprovantes || {};
  const N = nota(hist, c.renda); let s = N.score; const motivos = [...N.motivos];
  const add = (p, t) => { s += p; motivos.push(`${t} (${p > 0 ? '+' : ''}${p})`); };
  const idade = c.nasc ? Math.floor((Date.now() - new Date(c.nasc + 'T12:00:00')) / 31557600000) : null;
  if (idade == null || isNaN(idade)) add(-30, 'sem data de nascimento');
  else if (idade < 21) add(-60, `${idade} anos`); else if (idade < 26) add(-20, `${idade} anos`); else if (idade <= 55) add(20, `${idade} anos`); else if (idade > 65) add(-20, `${idade} anos`);
  const renda = Number(c.renda) || 0;
  if (renda < 1200) add(-60, 'renda abaixo de R$ 1.200'); else if (renda < 2000) add(-20, 'renda até R$ 2.000'); else if (renda >= 4000) add(40, 'renda acima de R$ 4.000'); else if (renda >= 2500) add(20, 'renda acima de R$ 2.500');
  if (cp.renda?.ok) add(40, 'renda comprovada'); else if (cp.renda?.alerta) add(-60, 'comprovante de renda com alerta'); else add(-15, 'renda sem comprovante');
  if (cp.endereco?.ok) add(30, 'endereço comprovado'); else if (cp.endereco?.alerta) add(-40, 'comprovante de endereço com alerta');
  if (vf.documentoOriginal === false) add(-150, 'documento parece cópia ou foto de tela'); else if (vf.documentoOriginal) add(20, 'documento original');
  const ed = (vf.editados || []).length; if (ed) add(-Math.min(120, 40 * ed), 'dados do documento editados à mão');
  if (f.mesma_pessoa === 'sim') add((Number(f.confianca) || 0) >= 85 ? 50 : 30, 'rosto confere com o documento');
  else if (f.mesma_pessoa === 'nao') add(-300, 'rosto NÃO confere com o documento'); else if (f.mesma_pessoa) add(-60, 'rosto com dúvida');
  const tels = (c.telefones || []).filter(Boolean).length; if (tels >= 2) add(15, '2 ou mais telefones'); else add(-20, 'só 1 telefone');
  const refs = [c.ref1Nome, c.ref2Nome].filter((x) => String(x || '').trim().length > 2).length; if (refs >= 2) add(25, '2 referências'); else if (!refs) add(-40, 'sem referências');
  if (c.email) add(5, 'tem e-mail');
  if ((v.alertasFraude || []).length) add(-200, 'mesmo CPF ou telefone em outra loja');
  if (c.docValidade && c.docValidade < hoje()) add(-40, 'documento vencido');
  s = Math.max(0, Math.min(1000, Math.round(s)));
  const faixa = N.atrasoAberto ? 'Risco' : s >= 750 ? 'Ouro' : s >= 600 ? 'Prata' : s >= 450 ? 'Bronze' : 'Risco';
  const mult = { Ouro: 2.5, Prata: 1.8, Bronze: 1.2, Risco: 0.5 }[faixa] * (hist.length ? 1 : 0.9);
  return { ...N, score: s, faixa, motivos, limite: N.atrasoAberto ? 0 : Math.round((renda * mult) / 50) * 50 };
}

export async function avaliarVenda(vendaId, { soSegundo = false } = {}) {
  const cfg = (await db.collection('config').doc('sistema').get()).data() || {}; const R = { ...MOTOR_PADRAO, ...(cfg.motor || {}) }; // lido na hora: regra nova vale já
  const ref = db.collection('vendas').doc(vendaId); const v = (await ref.get()).data();
  if (!v) throw Object.assign(new Error('venda não encontrada'), { status: 404 });
  if (v.status !== 'ANALISE') return { resultado: 'IGNORADO', motivo: 'venda não está em análise' };
  const c = v.cliente || {}, vf = v.verificacao || {};
  const reprova = [], manual = [], ok = [], alertas = [];
  // ---- histórico e nota interna ----
  const hist = (await db.collection('vendas').where('clienteCpf', '==', v.clienteCpf).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.id !== vendaId);
  const N = notaProposta(v, hist);
  // ---- lista negra ----
  const lnIds = ['cpf_' + v.clienteCpf, ...(c.telefones || []).map((t) => 'tel_' + String(t).replace(/\D/g, ''))];
  const ln = (await Promise.all(lnIds.map((i) => db.collection('listanegra').doc(i).get()))).filter((d) => d.exists && d.data().ativo !== false).length;
  if (ln) reprova.push('cliente ou telefone na lista negra');
  // ---- regras do Dono ----
  const idade = c.nasc ? Math.floor((Date.now() - new Date(c.nasc + 'T12:00:00')) / 31557600000) : null;
  if (idade == null) manual.push('sem data de nascimento');
  else if (idade < R.idadeMin) reprova.push(`idade ${idade} abaixo de ${R.idadeMin}`);
  else if (idade > R.idadeMax) reprova.push(`idade ${idade} acima de ${R.idadeMax}`);
  if (!(c.renda >= R.rendaMin)) reprova.push(`renda abaixo do mínimo (R$ ${R.rendaMin})`);
  if (R.cidades) { const lista = R.cidades.split(',').map(sem).filter(Boolean); if (lista.length && !lista.includes(sem(c.cidade))) manual.push(`cidade fora da área (${c.cidade || '—'})`); }
  // ---- nova análise só depois de N dias da última reprovação ----
  const espera = Number(R.diasNovaAnalise) || 0; let esperaAte = '';
  if (espera > 0) {
    const ult = hist.filter((x) => x.status === 'REPROVADA').map((x) => x.analise?.em || x.criadoEm || 0).sort((a, b) => b - a)[0];
    if (ult && Date.now() - ult < espera * 864e5) { const ate = new Date(ult + espera * 864e5).toISOString().slice(0, 10); esperaAte = ate; reprova.push(`reprovado há menos de ${espera} dias: nova análise só a partir de ${ate.split('-').reverse().join('/')}`); }
  }
  // ---- documento: até N anos de emissão; RG com CPF impresso ----
  const maxAnos = Number(R.docMaxAnos) || 0;
  if (maxAnos > 0 && c.docEmissao && !vf.docDigital) { const anos = (Date.now() - new Date(c.docEmissao + 'T12:00:00')) / 31557600000; if (anos > maxAnos) manual.push(`documento emitido há ${Math.floor(anos)} anos (aceito até ${maxAnos})`); }
  if (R.rgExigeCpf && c.docTipo === 'RG' && vf.rgSemCpf) manual.push('RG sem o CPF impresso');
  // ---- telefone e e-mail confirmados por código na venda ----
  const tel1 = (c.telefones || [])[0];
  if (R.exigirTelConfirmado && v.canal !== 'COMERCIAL' && !(await contatoConfirmado('whats', tel1).catch(() => false))) manual.push('WhatsApp do cliente não confirmado por código');
  if (R.exigirEmailConfirmado && brevoLigado() && v.canal !== 'COMERCIAL' && !(c.email && (await contatoConfirmado('email', c.email).catch(() => false)))) manual.push('e-mail do cliente não confirmado por código');
  if (R.exigirDocOriginal && vf.documentoOriginal === false) manual.push('documento parece cópia ou foto de tela');
  if (R.exigirRosto && vf.face?.mesma_pessoa && vf.face.mesma_pessoa !== 'sim') manual.push(`rosto x documento: ${vf.face.mesma_pessoa}`);
  if (!R.aceitarEditados && (vf.editados || []).length) manual.push('dados do documento editados à mão: ' + vf.editados.join(', '));
  if ((c.docDuvidas || []).length) manual.push('campos do documento lidos com dúvida: ' + c.docDuvidas.join(', '));
  if (c.docValidade && c.docValidade < hoje()) manual.push('documento vencido');
  if (N.atrasoAberto) reprova.push('tem parcela em atraso em outro contrato');
  const ativos = hist.filter((x) => ['ATIVA', 'INSTALANDO', 'APROVADA', 'AGUARDANDO_ENTRADA'].includes(x.status)).length;
  if (ativos >= R.maxContratosAtivos) manual.push(`já tem ${ativos} contrato(s) em andamento`);
  const pre = (await db.collection('clientes').doc(v.clienteCpf).get()).data()?.preAprovado;
  const preOk = pre && pre.ate >= hoje() && pre.valor > 0;
  if (preOk) ok.push(`cliente pré-aprovado até R$ ${pre.valor}`);
  if (preOk && !N.atrasoAberto) { /* bom pagador: a nota interna não segura a aprovação */ }
  else   if (N.score < R.scoreReprovar) reprova.push(`nota interna ${N.score} abaixo de ${R.scoreReprovar}`);
  else if (N.score < R.scoreAprovar) manual.push(`nota interna ${N.score} abaixo de ${R.scoreAprovar}`);
  else ok.push(`nota interna ${N.score} (${N.faixa})`);
  // ---- fraude entre lojas: mesmo CPF, telefone ou e-mail em outra loja nos últimos dias ----
  const desde = Date.now() - (Number(R.fraudeDias) || 7) * 86400000;
  const recentes = (await db.collection('vendas').where('criadoEm', '>=', desde).get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.id !== vendaId && x.lojaId !== v.lojaId);
  const tels = new Set(c.telefones || []), email = sem(c.email);
  for (const x of recentes) {
    const xc = x.cliente || {}, mot = [];
    if (x.clienteCpf === v.clienteCpf) mot.push('mesmo CPF');
    if ((xc.telefones || []).some((t) => tels.has(t))) mot.push('mesmo telefone' + (x.clienteCpf !== v.clienteCpf ? ' com outro CPF' : ''));
    if (email && sem(xc.email) === email && x.clienteCpf !== v.clienteCpf) mot.push('mesmo e-mail com outro CPF');
    if (mot.length) alertas.push({ vendaId: x.id, numero: x.numero, loja: x.lojaNome || '', status: x.status, quando: x.criadoEm, motivo: mot.join(', ') });
  }
  if (alertas.length) (R.fraudeReprova ? reprova : manual).push(`fraude entre lojas: ${alertas.map((a) => `nº ${a.numero} em ${a.loja} (${a.motivo})`).join('; ')}`);
  // ---- Serasa automático (cliente novo) ----
  let serasa = v.serasa || null;
  if (!soSegundo && R.serasaAuto && !hist.length && !serasa && !reprova.length && (await asaasLigadoSrv().catch(() => false))) {
    try { const r = await asaas('/creditBureauReport', { method: 'POST', body: JSON.stringify({ cpfCnpj: v.clienteCpf, state: c.uf || 'PR' }) }); serasa = { em: Date.now(), por: 'Motor de crédito', link: r.downloadUrl || r.reportFile || '', id: r.id || '' }; manual.push('Serasa consultado: confira o relatório antes de aprovar'); }
    catch (e) { manual.push('não consegui consultar o Serasa: ' + e.message); }
  }
  // ---- limite da loja (definido pela NexumCell): carteira em aberto e inadimplência acima do teto mandam a venda para análise manual ----
  try {
    const loja = (await db.collection('lojas').doc(v.lojaId).get()).data() || {}, teto = Number(loja.limiteCarteira) || 0, tetoInad = Number(loja.limiteInad) || 0;
    if (teto > 0 || tetoInad > 0) {
      const h = hoje(); let aberto = 0, vencido = 0, vencAberto = 0;
      (await db.collection('vendas').where('lojaId', '==', v.lojaId).get()).docs.map((d) => d.data()).filter((x) => ['ATIVA', 'INSTALANDO', 'QUITADA', 'RETOMADA'].includes(x.status)).forEach((x) => (x.parcelas || []).forEach((p) => {
        const val = Number(p.valor) || 0; if (!p.pago && ['ATIVA', 'INSTALANDO'].includes(x.status)) aberto += val; if (p.venc < h) { vencido += val; if (!p.pago) vencAberto += val; } }));
      const pct = vencido ? (vencAberto / vencido) * 100 : 0;
      if (teto > 0 && aberto >= teto) manual.push(`loja acima do limite de carteira (R$ ${Math.round(aberto)} em aberto, teto R$ ${teto})`);
      if (tetoInad > 0 && pct > tetoInad) manual.push(`loja com inadimplência de ${pct.toFixed(1)}%, acima do teto de ${tetoInad}%`);
    }
  } catch (e) { console.warn('limite da loja', e.message); }
  // ---- decisão ----
  let limite = preOk ? Math.max(pre.valor, N.limite) : Math.max(0, hist.length ? N.limite : Math.min(Math.round((c.renda || 0) * R.fatorRendaNovo / 50) * 50, R.limiteMaxNovo, N.limite || Infinity));
  // ---- comprometimento de renda: a parcela não pode passar de X% da renda ----
  const comprMax = Math.max(0, Number(R.comprometimentoMax) || 0);
  const prazoRef = Math.max(1, Number(R.comprPrazoRef) || 10);
  const parcelaMax = comprMax > 0 ? r2((Number(c.renda) || 0) * comprMax / 100) : 0;
  if (parcelaMax > 0 && limite > 0) {
    const limiteComp = Math.floor((parcelaMax * prazoRef) / 50) * 50; // teto do financiado p/ a parcela caber
    if (limiteComp < limite) {
      limite = Math.max(0, limiteComp);
      manual.push(`limite reduzido pelo comprometimento de renda (parcela máx. R$ ${parcelaMax} = ${comprMax}% da renda, em até ${prazoRef}x)`);
    } else {
      ok.push(`parcela cabe no comprometimento (máx. R$ ${parcelaMax} = ${comprMax}% da renda)`);
    }
  }
  // ---- entrada mínima sugerida pela faixa de risco ----
  let entradaMin = entradaDaFaixa(R, N.faixa);
  // ---- pontuação MA/AL/ME/BA/MB: entrada mínima, teto do limite e máximo de parcelas ----
  const sigla = siglaPontuacao(R, N.score, N.atrasoAberto), FX = { ...MOTOR_PADRAO.faixas, ...(R.faixas || {}) }[sigla] || {};
  let parcelasMax = 0;
  if (R.faixasLigado) {
    entradaMin = Math.max(0, Math.min(90, Number(FX.entradaPct) || entradaMin));
    if (Number(FX.limite) > 0 && limite > Number(FX.limite)) limite = Math.floor(Number(FX.limite) / 50) * 50;
    parcelasMax = Number(FX.parcelas) || 0;
    ok.push(`pontuação ${sigla} (${FAIXAS_NOMES[sigla]}): entrada mínima ${entradaMin}%, até ${brl0(FX.limite)} e ${parcelasMax || '—'} parcelas`);
  }
  // dez/2026: nenhuma venda é aprovada sem a IA conferir os documentos (código 444) e a biometria (código 1090)
  const fcIA = vf.face || {}, iaAntes = reprova.length + manual.length, mpIA = String(fcIA.mesma_pessoa || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!vf.iaLeitura || vf.simulado) manual.push('documento não foi lido pela IA (código 444): conferir os dados com o documento');
  else if (vf.documentoOriginal === false) manual.push('a IA não reconheceu o documento como original (código 444)');
  else if ((c.docDuvidas || []).length) manual.push('a IA leu dados do cliente com dúvida (código 444): ' + c.docDuvidas.join(', '));
  if (mpIA === 'nao' || fcIA.foto_de_tela_ou_papel === true) reprova.push('biometria recusada: o rosto não confere com o documento (código 1090)');
  else if (mpIA !== 'sim' || fcIA.aprovado === false || fcIA.falhaIA) manual.push('biometria não confirmada pela IA (código 1090)');
  const iaConferiu = reprova.length + manual.length === iaAntes;
  const resultado = reprova.length ? 'REPROVAR' : manual.length ? 'MANUAL' : 'APROVAR';
  // aprovado pelo sistema: o limite pré-aprovado fica entre R$ 1.700 e R$ 4.000 (editável nas regras do motor)
  if (resultado === 'APROVAR') limite = Math.round(Math.min(Number(R.limiteAprovMax) || 4000, Math.max(Number(R.limiteAprovMin) || 1700, limite || 0)) / 50) * 50;
  if (resultado === 'APROVAR' && R.faixasLigado && Number(FX.limite) > 0) limite = Math.min(limite, Math.floor(Number(FX.limite) / 50) * 50);
  const parecer = { resultado, modo: R.modo, score: N.score, faixa: N.faixa, sigla, parcelasMax, limite, entradaMin, parcelaMax, comprometimentoMax: comprMax, reprova, manual, ok: [...ok, ...N.motivos], alertas, em: Date.now() };
  const upd = { motor: parecer, ...(alertas.length ? { alertasFraude: alertas } : {}), ...(serasa ? { serasa } : {}) };
  if (esperaAte && R.modo !== 'desligado' && R.modo !== 'automatico') {   // espera de reanálise vale em qualquer modo
    Object.assign(upd, { status: 'REPROVADA', analise: { resultado: 'REPROVADA', por: 'motor', porNome: 'Motor de crédito', em: Date.now(), score: N.score, sigla, limite: 0, novaAnaliseEm: esperaAte, automatico: true,
      obs: `Cliente reprovado há menos de ${espera} dias. Nova solicitação a partir de ${esperaAte.split('-').reverse().join('/')}.`, checklist: { cpf: true, bio: true, doc: true } } });
  }
  if (R.modo === 'automatico' && resultado !== 'MANUAL') {
    const status = resultado === 'APROVAR' ? 'APROVADA' : 'REPROVADA';
    const entBase = Number((cfg.entradaPct)) || 30;
    const contra = (status === 'APROVADA' && entradaMin > entBase) ? { entradaPct: entradaMin, limite: limite || null } : null;
    Object.assign(upd, { status, analise: { resultado: status, por: 'motor', porNome: 'Motor de crédito', em: Date.now(), score: N.score, sigla, parcelasMax: status === 'APROVADA' ? parcelasMax : 0, entradaMinPct: status === 'APROVADA' ? entradaMin : 0, novaAnaliseEm: esperaAte || null, limite: status === 'APROVADA' ? limite : 0,
      obs: status === 'APROVADA' ? ('Aprovado automaticamente pelas regras de crédito.' + (contra ? ` Entrada mínima ${entradaMin}% pela faixa ${N.faixa}.` : '')) : 'Reprovado pelas regras: ' + reprova.join('; '), checklist: { cpf: true, bio: true, doc: true }, automatico: true, ...(contra ? { contraproposta: contra } : {}) } });
  }
  // 2º celular liberado pela NexumCell (Análise de crédito → Propostas já analisadas): aprova sozinho, em qualquer modo do motor,
  // menos se o cliente estiver na lista de bloqueio, com parcela em atraso ou fora das regras de idade e renda mínima.
  try {
    const cref = db.collection('clientes').doc(v.clienteCpf), seg = (await cref.get()).data()?.segundoCelular;
    const fin = Math.max(0, (Number(v.valor) || 0) - (Number(v.entrada) || 0));
    const segOk = seg && seg.ate >= hoje() && !seg.usadoEm && (!(Number(seg.valorMax) > 0) || !fin || fin <= Number(seg.valorMax) + 0.5);
    const grave = reprova.filter((r) => !/nota interna/.test(r));
    if (segOk && !grave.length && !N.atrasoAberto && iaConferiu) {
      upd.status = 'APROVADA';
      upd.analise = { resultado: 'APROVADA', por: 'segundo-celular', porNome: 'Aprovação automática (2º celular)', em: Date.now(), score: N.score, limite: Number(seg.valorMax) || limite || null,
        obs: `Aprovado automaticamente: 2º celular liberado por ${seg.por || 'NexumCell'}${seg.vendaNumero ? ` (cliente do contrato nº ${seg.vendaNumero})` : ''}.`, checklist: { cpf: true, bio: true, doc: true }, automatico: true, segundoCelular: true };
      await cref.set({ segundoCelular: { ...seg, usadoEm: Date.now(), usadoVenda: vendaId } }, { merge: true });
    }
  } catch (e) { console.warn('2º celular', e.message); }
  if (soSegundo && upd.status !== 'APROVADA') return { resultado: 'DESLIGADO', status: 'ANALISE' }; // motor desligado: só o 2º celular decide
  if (soSegundo) { delete upd.motor; delete upd.alertasFraude; delete upd.serasa; }
  // recompra do bom pagador: entrada menor e desconto nos juros (condições do Painel do Dono → Recompra)
  if (upd.status === 'APROVADA' && preOk && !upd.analise?.contraproposta && !upd.analise?.segundoCelular && (pre.entradaPct != null || pre.descontoPct)) {
    upd.analise.recompra = { entradaPct: Number(pre.entradaPct ?? 0), descontoJuros: Number(pre.descontoPct || 0) };
    if (pre.descontoPct > 0 && !(Number(v.vip?.descontoJuros) >= Number(pre.descontoPct))) upd.vip = { nivel: 'Recompra', descontoJuros: Number(pre.descontoPct) };
    upd.analise.obs += ` Recompra: entrada a partir de ${upd.analise.recompra.entradaPct}% e ${upd.analise.recompra.descontoJuros} ponto(s) a menos de juros.`;
  }
  await ref.set(upd, { merge: true });
  await db.collection('logs').add({ em: Date.now(), acao: 'Motor de crédito: ' + (upd.status || resultado), alvo: vendaId, det: [...reprova, ...manual].join('; ').slice(0, 400), por: 'Motor de crédito' });
  return { resultado, status: upd.status || 'ANALISE', limite, score: N.score };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const quem = await exigirEquipe(req, ['DONO', 'FINANCEIRO', 'SUPORTE', 'GERENTE', 'VENDEDOR']);
    const id = String(req.body?.vendaId || '');
    const v = (await db.collection('vendas').doc(id).get()).data();
    if (!v) throw Object.assign(new Error('venda não encontrada'), { status: 404 });
    if (quem.role === 'VENDEDOR' && v.vendedorUid !== quem.uid) throw Object.assign(new Error('sem permissão'), { status: 403 });
    if (quem.role === 'GERENTE' && v.lojaId !== quem.lojaId) throw Object.assign(new Error('sem permissão'), { status: 403 });
    const cfg = (await db.collection('config').doc('sistema').get()).data() || {}; const desl = (cfg.motor?.modo || MOTOR_PADRAO.modo) === 'desligado';
    const out = await avaliarVenda(id, { soSegundo: desl });
    if (desl && out.status !== 'APROVADA') return res.status(200).json({ resultado: 'DESLIGADO' });
    // Crédito/risco é só da Nexum: loja parceira (gerente/vendedor) não recebe a nota nem o parecer.
    if (quem.role === 'GERENTE' || quem.role === 'VENDEDOR') return res.status(200).json({ ok: true, status: out.status });
    return res.status(200).json(out);
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
