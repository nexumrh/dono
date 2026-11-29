// PDFs enviados pelo robô do WhatsApp como arquivo (não como link): contrato, extrato de parcelas e declaração de quitação.
import PDFDocument from 'pdfkit';

const AZUL = '#0B1F4B', CINZA = '#5B6475';
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ordm: 'º', ordf: 'ª', sect: '§', middot: '·', ndash: '–', mdash: '—', hellip: '...', laquo: '«', raquo: '»' };
const decodif = (s) => String(s || '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&([a-z]+);/gi, (m, k) => ENT[k.toLowerCase()] ?? m);
// as fontes padrão do PDF não têm alguns símbolos: troca por equivalentes
const limpo = (s) => decodif(s).replace(/[✓✔]/g, '').replace(/[→]/g, '->').replace(/[•]/g, '·').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x00-\xFF–—·€]/g, '');
const tira = (h) => limpo(String(h || '').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim();

// transforma o HTML do contrato em blocos simples: títulos, parágrafos e linhas de tabela
export function htmlParaBlocos(html) {
  let s = String(html || '').replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<div class="cab">[\s\S]*?<\/div><\/div>/i, '').replace(/<div class="rod">[\s\S]*?<\/div>/i, '');
  s = s.replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (m, r) => '\n[[L]]' + [...r.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((x) => tira(x[1])).join('  |  ') + '\n');
  s = s.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (m, t) => '\n[[T]]' + tira(t.replace(/<br\s*\/?>/gi, ' ')) + '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|table|ol|ul)>/gi, '\n').replace(/<li[^>]*>/gi, '\n· ');
  return tira(s.replace(/\n/g, '[[N]]')).split('[[N]]').map((x) => x.trim()).filter(Boolean)
    .map((x) => (x.startsWith('[[T]]') ? { t: 'h', v: x.slice(5).trim() } : x.startsWith('[[L]]') ? { t: 'l', v: x.slice(5).trim() } : { t: 'p', v: x }));
}

function novoDoc(titulo, sub) {
  const doc = new PDFDocument({ bufferPages: true, size: 'A4', margins: { top: 54, bottom: 60, left: 54, right: 54 }, info: { Title: titulo, Author: 'NexumCell' } });
  const partes = []; doc.on('data', (b) => partes.push(b));
  const fim = new Promise((r) => doc.on('end', () => r(Buffer.concat(partes))));
  doc.font('Helvetica-Bold').fontSize(17).fillColor(AZUL).text('NexumCell', { continued: false });
  doc.font('Helvetica').fontSize(9).fillColor(CINZA).text(sub || 'Crediário de celulares');
  doc.moveDown(0.3); doc.moveTo(54, doc.y).lineTo(541, doc.y).lineWidth(2).strokeColor(AZUL).stroke(); doc.moveDown(0.8);
  doc.font('Helvetica-Bold').fontSize(12.5).fillColor(AZUL).text(limpo(titulo), { align: 'center' }); doc.moveDown(0.6);
  return { doc, fim };
}
function rodape(doc, texto) {
  const r = doc.bufferedPageRange();
  for (let i = r.start; i < r.start + r.count; i++) { doc.switchToPage(i); const mb = doc.page.margins.bottom; doc.page.margins.bottom = 0; doc.font('Helvetica').fontSize(8).fillColor(CINZA).text(`${limpo(texto)} · página ${i + 1} de ${r.count}`, 54, 800, { width: 487, align: 'center', lineBreak: false }); doc.page.margins.bottom = mb; }
}

export async function pdfDoHtml(html, titulo, sub) {
  const { doc, fim } = novoDoc(titulo, sub);
  const blocos = htmlParaBlocos(html).filter((b, i) => !(i === 0 && b.t === 'h' && /INSTRUMENTO PARTICULAR/i.test(b.v) && /INSTRUMENTO PARTICULAR/i.test(titulo)));
  for (const b of blocos) {
    if (b.t === 'h') { doc.moveDown(0.5); doc.font('Helvetica-Bold').fontSize(10.5).fillColor(AZUL).text(b.v); doc.moveDown(0.2); }
    else if (b.t === 'l') { doc.font('Helvetica').fontSize(9).fillColor('#222').text(b.v, { indent: 8 }); }
    else { doc.font('Times-Roman').fontSize(10.5).fillColor('#14171F').text(b.v, { align: 'justify', lineGap: 1.5 }); doc.moveDown(0.25); }
  }
  rodape(doc, 'NexumCell · documento emitido pelo atendimento oficial');
  doc.end(); return fim;
}

const brl = (n) => 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtD = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/');

export async function pdfExtrato(ap, valorHoje, hoje) {
  const { doc, fim } = novoDoc(`EXTRATO DE PARCELAS · CONTRATO Nº ${ap.vendaNumero}`, `${ap.lojaNome || 'NexumCell'} · emitido em ${fmtD(hoje)}`);
  doc.font('Helvetica').fontSize(10).fillColor('#14171F');
  doc.text(`Cliente: ${limpo(ap.clienteNome || '')}`); doc.text(`Aparelho: ${limpo([ap.marca, ap.modelo].filter(Boolean).join(' '))}`); doc.moveDown(0.6);
  const ps = (ap.parcelas || []).slice().sort((a, b) => String(a.venc).localeCompare(String(b.venc)));
  const col = [54, 104, 190, 290, 390], cab = ['Nº', 'Vencimento', 'Valor', 'Situação', 'Valor hoje / pago'];
  const linha = (vals, bold, y) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(bold ? AZUL : '#14171F'); vals.forEach((v, i) => doc.text(v, col[i], y, { width: (col[i + 1] || 541) - col[i] - 6, lineBreak: false })); };
  let y = doc.y; linha(cab, true, y); y += 16; doc.moveTo(54, y - 3).lineTo(541, y - 3).lineWidth(0.6).strokeColor('#C9D1E0').stroke();
  for (const p of ps) {
    if (y > 760) { doc.addPage(); y = 60; linha(cab, true, y); y += 16; }
    const st = p.pago ? 'Paga' : p.venc < hoje ? 'Em atraso' : p.venc === hoje ? 'Vence hoje' : 'A vencer';
    linha([`${p.n}/${ps.length}`, fmtD(p.venc), brl(p.valor), st, p.pago ? `${brl(p.valorPago || p.valor)}${p.pagoEm ? ' em ' + fmtD(typeof p.pagoEm === 'number' ? new Date(p.pagoEm).toISOString() : p.pagoEm) : ''}` : brl(valorHoje(p, ap))], false, y); y += 15;
  }
  const ab = ps.filter((p) => !p.pago);
  doc.font('Helvetica-Bold').fontSize(10).fillColor(AZUL).text(`Parcelas pagas: ${ps.length - ab.length} de ${ps.length}   ·   Em aberto hoje: ${brl(ab.reduce((s, p) => s + valorHoje(p, ap), 0))}`, 54, y + 10);
  doc.font('Helvetica').fontSize(8.5).fillColor(CINZA).text('Valores de parcelas em atraso incluem multa e juros de mora até hoje. Parcelas pagas até o vencimento têm o desconto previsto no contrato.', 54, y + 28, { width: 487 });
  rodape(doc, 'NexumCell · extrato emitido pelo atendimento oficial');
  doc.end(); return fim;
}

export async function pdfQuitacao(ap, hoje) {
  const { doc, fim } = novoDoc('DECLARAÇÃO DE QUITAÇÃO', `${ap.lojaNome || 'NexumCell'} · emitida em ${fmtD(hoje)}`);
  const ps = ap.parcelas || [], ult = ps.map((p) => p.pagoEm).filter(Boolean).map((x) => (typeof x === 'number' ? new Date(x).toISOString() : String(x))).sort().pop();
  doc.font('Times-Roman').fontSize(11.5).fillColor('#14171F').text(limpo(`A NexumCell declara, para os devidos fins, que ${ap.clienteNome || 'o(a) cliente'} quitou integralmente o contrato de compra e venda a prazo nº ${ap.vendaNumero}, referente ao aparelho ${[ap.marca, ap.modelo].filter(Boolean).join(' ')}${ap.imei ? `, IMEI ${ap.imei}` : ''}, composto por ${ps.length} parcela(s)${ult ? `, sendo a última paga em ${fmtD(ult)}` : ''}.`), { align: 'justify', lineGap: 2 });
  doc.moveDown(0.8); doc.text('Com a quitação, a propriedade do aparelho passa ao(à) comprador(a), nada mais havendo a reclamar quanto às obrigações de pagamento do referido contrato, e o aplicativo de gestão é removido do aparelho.', { align: 'justify', lineGap: 2 });
  doc.moveDown(2); doc.font('Helvetica').fontSize(10).text(`Emitida em ${fmtD(hoje)}.`, { align: 'right' }); doc.moveDown(3);
  doc.font('Helvetica-Bold').text('NexumCell', { align: 'center' }); doc.font('Helvetica').fontSize(9).fillColor(CINZA).text('Documento emitido eletronicamente pelo atendimento oficial', { align: 'center' });
  rodape(doc, 'NexumCell · declaração de quitação');
  doc.end(); return fim;
}
