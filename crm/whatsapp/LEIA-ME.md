# NexumCell WhatsApp (QR code)

Programa que liga o WhatsApp da NexumCell ao **CRM NexumCell**. Ele precisa ficar ligado 24 horas
(num computador da empresa ou numa VPS). As mensagens entram no CRM e saem por ele; continuam no celular.

## Como ligar
1. Instale o **Node.js** (versão LTS) em https://nodejs.org
2. Coloque nesta pasta o arquivo **conta-servico.json** (Firebase → Configurações do projeto → Contas de serviço →
   Gerar nova chave privada). É a mesma conta de serviço do servidor.
3. Windows: dê dois cliques em **iniciar.bat**. VPS/Linux: `npm install` e depois `npm start` (use `pm2 start index.js` para ficar sempre ligado).
4. Abra o CRM → **WhatsApp** e leia o QR code com o celular da NexumCell (WhatsApp → Aparelhos conectados → Conectar um aparelho).

## O que ele faz
- Mensagem recebida vira atendimento no CRM (fila Suporte, Financeiro ou Comercial).
- Robô de triagem e **autoatendimento** (liga/desliga no CRM → WhatsApp). O menu tem 14 opções, em ordem e por assunto:
  Pagamentos: 1 pagar a parcela (valor de hoje e PIX) · 2 renegociar (atraso, quitação com desconto e pedido de acordo) · 3 celular travado: libera 20 min para pagar (2 vezes por parcela).
  Contrato: 4 contrato em PDF · 5 mudar o dia do vencimento · 6 meus pedidos e declaração de quitação.
  Aparelho: 7 como pagar e usar o app (6 imagens) · 8 celular roubado, furtado ou perdido (trava depois do CONFIRMO).
  Comprar um celular: 9 quero comprar · 10 pré-análise de crédito · 11 nova compra (pré-aprovado, lojas da cidade) e indique e ganhe.
  Outros assuntos: 12 Suporte · 13 Financeiro · 14 seja uma loja parceira (Comercial).
  Também entende frases como "quero o boleto", "como pago?", "meu celular travou", "fui roubado", "quero mudar o vencimento".
  Acha o contrato pelo número do WhatsApp; se não achar, pede CPF e data de nascimento (a mesma conferência do app).
- **Comprovante:** o cliente manda a foto, a IA lê (valor, data, recebedor, ID), confere com a parcela e, se estiver tudo certo,
  libera o celular por 24 h e abre um pedido "Comprovante (WhatsApp)" para o financeiro dar a baixa. O mesmo comprovante não vale duas vezes.
- **Espanhol:** quem escreve em espanhol recebe o menu e as respostas em espanhol (a IA traduz).
- **Avisos de cobrança** (liga/desliga no CRM → WhatsApp): 3 dias antes, no dia e 1, 3 e 7 dias de atraso, das 8h às 20h,
  com intervalo entre as mensagens. O cliente responde 1, 2, 3 ou 7 e o autoatendimento resolve.
- A IA do CRM (resposta automática) também manda esses itens sozinha quando o cliente pede.
- Envia o que a equipe escreve no CRM, inclusive fotos e PDFs como arquivo de verdade.

## Atualizar para a versão 2.0
Feche a janela do programa, troque os arquivos **index.js** e **autoatendimento.js** desta pasta e abra o **iniciar.bat** de novo.
Não precisa ler o QR code de novo. No CRM → WhatsApp aparece "versão 2.0".
- 2.0: menu com os números em ordem (1 a 14, por assunto). Quem já tinha o menu antigo no celular continua sendo entendido pelos números antigos
  até receber a próxima mensagem do robô. Os avisos de cobrança saem com os números novos.
- 1.9: o cliente responde **SAIR** (ou PARAR) e deixa de receber as mensagens em massa do CRM (aniversário, recompra, pré-aprovação e as outras abas).
  Responde **VOLTAR** para receber de novo. Os avisos automáticos de vencimento do contrato continuam. A equipe também para ou volta pela ficha do cliente no CRM.
  Nota 1 ou 2 na pesquisa recebe uma resposta de desculpas, e o CRM abre um retorno para o supervisor no mesmo dia.
- 1.8: corrige as mensagens do CRM e do SOLUTION que saíam e não chegavam no WhatsApp do cliente. Muitos celulares do Brasil
  continuam registrados no WhatsApp sem o 9 na frente (ex.: 55 45 9912-3456). Agora o programa confere no WhatsApp o endereço
  certo antes de mandar. Número sem WhatsApp aparece como erro no CRM, em vez de "enviado". A resposta do cliente cai na mesma conversa.
- 1.7: vendas do comercial: o cliente responde ACEITO à oferta e a venda fica confirmada para a instalação.
- 1.6: corrige o "Aguardando mensagem" no celular do cliente (reenvio automático quando o WhatsApp pede e resposta sempre pelo mesmo endereço da conversa).
- 1.5: pede CPF e data de nascimento antes de atender; contrato, extrato de parcelas e quitação vão como PDF; parcela vai com QR Code e código PIX (sem link); guias com imagens para instalar a trava e fazer a venda (enviados pelo CRM).
- 1.4: mensagens do robô reescritas em tom profissional (menu por assunto, avisos e confirmações).
- 1.3: responde também os clientes com número oculto pelo WhatsApp (código LID); antes a resposta aparecia no CRM mas não chegava.
- A sessão fica salva na pasta `sessao/`: não precisa ler o QR code de novo ao reiniciar.

Conexão não oficial: não mande mensagens em massa nem para quem nunca falou com a NexumCell.
