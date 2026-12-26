# Protocolo de avaliação v1 · 23 de dezembro de 2026

Manter inalterados o leitor de QR, os critérios de envio, o pedido ao Gemini 3.1 Flash-Lite, os filtros e as verificações de campos do ensaio de desenvolvimento. Usar apenas os 50 identificadores previamente marcados como `test`, sem sobreposição com os 150 de desenvolvimento. Os originais, as referências, o registo das execuções e as respostas por ficheiro são privados.

## Antes da previsão

1. Fixar a versão do código, a divisão original e o modelo. Não consultar os resultados individuais do leitor anterior durante a anotação. A exploração inicial de todo o corpus já revelou quantos QR existiam em cada grupo.
2. Ler os originais, incluindo anexos de várias páginas, com um leitor independente do modelo e do descodificador de QR. Registar zero ou mais documentos por ficheiro. Contar faturas, faturas-recibo, notas de crédito e recibos. Excluir duplicados dentro do mesmo PDF, resumos, guias, avisos, proformas, bilhetes sem fatura e comprovativos de pagamento sem recibo. Uma nota de crédito mantém o sinal impresso.
3. Identificar data de emissão, total com impostos, moeda, número completo, emitente e identificação fiscal quando legíveis. Usar a data do recibo quando aplicável. Não substituir o total por saldo em dívida, vencimento ou montante de uma prestação. Marcar ambiguidade sem recorrer às previsões. Guardar a referência e a respetiva impressão digital antes da execução.

## Previsão e medição

Executar o leitor local nos 50 originais. Enviar ao Gemini os PDFs sem QR utilizável e um exemplo por novo NIF para propor o nome, com cache exclusiva do teste. O ficheiro de referência nunca integra o pedido. Guardar as previsões antes de comparar. Não ajustar o extrator, trocar de modelo ou repetir uma resposta válida. Falhas temporárias seguem a política de repetição existente.

- Medir deteção por PDF, falsos positivos, documentos omitidos e multiplicidade incorreta. Separar ausência de resposta de resposta vazia. Separar com e sem QR.
- Comparar por registo, emparelhando por número único quando há vários. Não selecionar a previsão mais favorável. Distinguir acerto, valor incorreto, campo omitido e referência indisponível. Número sem espaços, preservando prefixos e pontuação. Datas civis ISO, montantes na precisão impressa com separador decimal normalizado e moedas ISO. Para os nomes, ignorar apenas caixa, diacríticos, espaços e pontuação. Para identificações fiscais, ignorar espaços e pontuação. Preservar zeros iniciais.
- Reportar a combinação de data, número e total e, separadamente, a combinação que inclui moeda. Usar apenas referências completas no denominador de cada combinação e explicitar a cobertura. Contar PDFs a corrigir ou completar nos campos verificados, sem inferir tempo humano. Distinguir a cobertura por emitente do número de faturas.
- Somar tokens nas respostas válidas e calcular o custo normal publicado, sem assumir o valor cobrado. Manter as conclusões limitadas ao lote. Os 50 PDFs passam a ser uma amostra já observada depois da pontuação.

## Resultado de 23 de dezembro de 2026

**43 dos 48 documentos de interesse foram encontrados.** A combinação de data de emissão, número e total coincidiu em 41 dos 47 casos verificáveis (87,2%). Incluindo a moeda, coincidiu em 33 dos 43 casos verificáveis (76,7%). São denominadores diferentes, determinados pela informação presente nos originais.

A versão congelada foi `790eb1f`. O lote tinha 50 PDFs, 73 páginas e texto incorporado em todos os ficheiros. A referência, guardada em modo de leitura antes da execução, foi constituída a partir dos originais com PyMuPDF 1.26.5, por inspeção das páginas e extração dos campos impressos por posição e legenda. As previsões foram guardadas antes da junção com a referência. A conferência incluiu uma segunda implementação das métricas. Não houve um segundo anotador humano. O resultado é uma avaliação num conjunto reservado e não equivale a uma auditoria contabilística.

| Resultado por PDF | Com QR fiscal | Sem QR fiscal | Conjunto |
| --- | ---: | ---: | ---: |
| PDFs | 5 | 45 | 50 |
| Faturas ou recibos detetados | 5 de 5 | 38 de 43 | 43 de 48 |
| Anexos de apoio classificados como despesa | Sem exemplos | 0 de 2 | 0 de 2 |
| Número, data e total corretos em conjunto | 4 de 5 | 37 de 42 | 41 de 47 |
| Número, data, total e moeda corretos em conjunto | 0 de 5 | 33 de 38 | 33 de 43 |
| Emitentes com pelo menos um documento detetado, agrupados pelo identificador fiscal da referência | 5 de 5 | 25 de 28 | 30 de 33 |

Não houve pendências de leitura nem erros de multiplicidade entre os detetados. Cada PDF positivo tinha apenas um documento distinto. Existiam repetições impressas e páginas de resumo. A amostra não testa vários registos distintos no mesmo original.

| Campo nos 48 positivos | Coincide | Diverge | Omitido | Sem referência inequívoca |
| --- | ---: | ---: | ---: | ---: |
| Data | 43 | 0 | 5 | 0 |
| Número | 42 | 1 | 5 | 0 |
| Total | 42 | 0 | 5 | 1 |
| Moeda | 33 | 0 | 10 | 5 |
| Emitente | 41 | 0 | 6 | 1 |
| Identificação fiscal do emitente | 42 | 1 | 4 | 1 |

### Onde se perderam dados

- O modelo devolveu os 48 documentos de interesse e também os dois bilhetes. O filtro excluiu os bilhetes e, por aceitar uma lista de tipos em português e inglês, descartou quatro faturas com o tipo `Rechnung` e um recibo `Kaufbeleg`. Ambos são termos alemães. As cinco respostas descartadas continham o número, a data e o total corretos.
- Nos cinco PDFs com QR, o registo final deixou sempre a moeda em branco. Em dois casos a pontuação no NIF impediu a associação do nome. Num único PDF o QR separava a série e o número com espaço e barra e o NIF impresso incluía o prefixo PT. As comparações estritas registaram duas divergências nesse PDF. As sequências alfanuméricas dos números e os algarismos dos NIF coincidem depois de remover esses elementos.
- A referência excluiu da pontuação cinco moedas indicadas apenas por um símbolo de dólar, um total com consumo integralmente compensado por crédito e o nome e identificador fiscal de um emitente com intermediação ambígua. Nestes campos não se deve interpretar um valor devolvido como acerto.
- **Dez PDFs exigem intervenção** para completar ou conferir campos com referência. Cinco não chegaram à lista de sugestões e cinco precisavam de moeda. Um dos cinco últimos também apresentou diferenças de formato. Não se mediu tempo humano.

Como diagnóstico posterior, as respostas diretas do Gemini, antes da aplicação das regras, coincidiram nos 47 conjuntos verificáveis de número, data e total. No desenvolvimento o modelo tinha devolvido quatro saldos a pagar incorretos. O ganho no lote reservado não justifica abandonar a validação de valores. Há apenas dois exemplos negativos e 24 dos 50 ficheiros partilham um modelo de fatura-recibo. Os resultados não medem a frequência real de falsos positivos em caixas de correio nem a qualidade em digitalizações sem texto.

### Custo e decisão

Foram enviados 45 originais sem QR fiscal utilizável e cinco amostras de cinco NIFs novos, num total de 50 PDFs distintos. O modelo Gemini 3.1 Flash-Lite usou 44 102 tokens de entrada e 5 203 de saída nas respostas guardadas. Pelos [preços da Google](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite#pricing) de 0,25 e 1,50 USD por milhão, respetivamente, a estimativa é de **0,01883 USD**. Houve pausas por limites temporários. O valor exclui infraestrutura, pedidos sem resposta e eventuais efeitos de quota gratuita.

Recomenda-se manter as propostas como sugestões e preservar os originais. A próxima versão deve pedir uma categoria fixa ao modelo e guardar o rótulo original à parte, distinguir o número impresso do identificador fiscal e aproveitar a moeda explícita no PDF quando o QR não a fornece. Estas alterações não foram aplicadas à versão avaliada. Uma nova estimativa independente requer outros documentos.
