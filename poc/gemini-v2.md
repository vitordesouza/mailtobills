# Gemini como leitor principal · 23 de dezembro de 2026

O Gemini 3.1 Flash-Lite lê todas as páginas do PDF e devolve uma lista de sugestões. A categoria é uma de quatro opções, fatura, fatura-recibo, recibo ou nota de crédito. O rótulo original é guardado separadamente. Uma resposta vazia mantém o PDF no arquivo. Uma resposta inválida ou em falta deixa a leitura por concluir.

O QR fiscal permite conferir tipo, identificação do emitente, número, data e total. A associação usa emitente e número, respeita zeros à esquerda e exige uma correspondência única. Quando há apenas um registo de cada lado mostramos também os campos que não coincidem. Números diferentes não são substituídos pelo identificador do QR. Em caso de conflito no total, o campo fica vazio e a conferência mostra os dois valores. O total de um PDF com vários registos nunca é calculado por soma.

## Repetição nos 50 originais já conhecidos

| Métrica | [Versão inicial](holdout.md) | Gemini direto | Gemini com verificação |
| --- | ---: | ---: | ---: |
| Documentos de interesse encontrados | 43/48 | 48/48 | 48/48 |
| Anexos de apoio com propostas indevidas | 0/2 | 2/2 | 0/2 |
| Número, data e total corretos em conjunto | 41/47 | 47/47 | 47/47 |
| Número, data, total e moeda corretos em conjunto | 33/43 | 43/43 | 43/43 |
| Identificação fiscal do emitente conforme a referência | 42/47 | 43/47 | 47/47 |

A versão inicial foi avaliada em teste cego. A nova versão foi ajustada com estes exemplos, incluindo bilhetes e prefixos fiscais. **Esta repetição mede regressões no mesmo lote.** Não permite estimar a precisão em novos fornecedores. Mantivemos os critérios, as referências e os denominadores iniciais. Campos sem referência inequívoca não contam como acertos.

Os quatro documentos com o rótulo alemão *Rechnung* e o *Kaufbeleg* deixaram de ser excluídos. Em quatro identificadores de emitente, o modelo acrescentou PT. A verificação elimina o prefixo apenas quando encontra a sequência completa de nove algarismos sem o prefixo no texto e não encontra a forma com PT. A resposta direta mantém-se intacta. A conferência sinalizou dois bilhetes e cinco documentos com moeda ambígua. Num destes, o saldo compensado por crédito também ficou por confirmar.

## Desenvolvimento

- **74 PDFs sem QR fiscal utilizável.** Os 47 documentos relevantes apareceram. As 47 datas e os 40 números com referência coincidiram. Em quatro faturas o Gemini usou o saldo a pagar. A conferência pela legenda do total no PDF deixou esses quatro campos por preencher. Os outros 43 totais coincidiram. Dos 27 anexos de apoio, sete receberam uma sugestão indevida do modelo. Depois das verificações locais, os 27 ficaram sem registo. A página assinalou 21 originais neste grupo.
- **76 PDFs com QR fiscal.** O Gemini propôs 112 registos. Num recibo de uma página, uma linha da tabela de pagamentos mencionava uma fatura anterior do mesmo emitente e valor. A verificação sinalizou essa referência e retirou a segunda proposta da lista de despesas. Os 111 registos restantes coincidem em quantidade com os QR de cada PDF. A página assinalou 40 originais neste grupo.
- **18 dos 76 continham vários QR fiscais.** A lista ficou com 53 registos nestes 18 PDFs, seis dos quais pedem conferência. Não se emparelham registos pela ordem nem apenas pelo valor. A coincidência das contagens não prova a exatidão dos campos ou das associações.

## Lote completo e custo

Os 200 PDFs originaram 206 sugestões em 171 ficheiros. Os outros 29 ficaram no arquivo sem registo. **68 PDFs têm pelo menos um aviso**, incluindo 29 com diferenças entre o número sugerido e o identificador fiscal do QR. Em dez PDFs ficou pelo menos um total por preencher. Os avisos incluem dúvidas e diferenças de representação, pelo que a sua contagem não mede a taxa de erro. A página de conferência é local e apenas de leitura.

A revisão `83025d39ed7c6f59` guardou 200 respostas válidas, com 282 124 tokens de entrada e 25 658 de saída. Pelas [tarifas normais da Google](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite#pricing) de 0,25 e 1,50 USD por milhão, respetivamente, a estimativa é de **0,109018 USD** pelo lote. A faturação pode diferir por quota gratuita e tentativas sem resposta. A estimativa exclui infraestrutura e os ensaios anteriores.

Os originais tinham texto incorporado. Faltam digitalizações reais e uma avaliação independente com novos documentos. Os sinais de apoio, as legendas de totais e a deteção de referências em recibos cobrem apenas alguns formatos. Mantém as sugestões sujeitas a conferência. Os comandos de [reprodução local](../README.md#leitura-e-conferência) usam os dados privados fora do repositório.
