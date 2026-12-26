# Prova local de extração · 21 de dezembro de 2026

A decisão de produto é saber se uma pessoa consegue localizar a despesa certa sem abrir sucessivos PDFs. O primeiro ensaio mede o material disponível para preencher a lista.

## Amostra

200 PDFs de comunicações comerciais de uma pessoa, 163 obtidos pelo Gmail e 37 pelo Outlook. Os ficheiros vieram de 33 domínios de envio. O domínio pode representar uma plataforma de faturação com vários emitentes. A seleção privilegiou comunicações de fornecedores, incluindo recibos, notas de crédito, bilhetes e anexos de apoio. Não representa a frequência de cada tipo no mercado.

Foram retiradas dez repetições binárias e duas cópias adicionais cujo texto normalizado e renderização de todas as páginas coincidiam. A identidade de um PDF e a identidade fiscal são verificações diferentes. O mesmo par de NIF de emitente e número ocorreu em dois ficheiros. Não remover um original com base nessa coincidência.

A divisão local tem 150 PDFs para desenvolvimento e 50 para avaliação. Não há interseção de domínios, NIF de emitente legíveis por QR ou textos completos normalizados entre os dois grupos. A análise exploratória incidiu sobre todos os documentos. A parte reservada ainda não foi anotada nem pontuada num teste cego. Há 75 PDFs com QR fiscal no desenvolvimento e apenas cinco na avaliação. Reportar os dois estratos separadamente.

## Resultados reproduzíveis

| Observação | Resultado |
| --- | ---: |
| PDFs processados sem erro | 200 de 200 |
| Páginas | 431 |
| PDFs com pelo menos 120 caracteres de texto incorporado sem espaços | 200 |
| PDFs em que o leitor encontrou algum QR | 100 |
| Sem registo fiscal aceite pelo leitor, incluindo 20 com outro QR ou formato não reconhecido | 120 |
| Com um registo fiscal | 62 |
| Com dois registos fiscais | 1 |
| Com três registos fiscais | 17 |
| Registos fiscais, após remover repetições iguais dentro do PDF | 115 |

O leitor implementa um subconjunto da [especificação de QR da AT](https://info.portaldasfinancas.gov.pt/pt/apoio_ao_contribuinte/Negocios/Faturacao/Regras_mecanismos_comunicacao/Comunicacao_de_series_ATCUD/Codigo_barras_bidimensional/Documents/Especificacoes_Tecnicas_Codigo_QR.pdf). Guarda NIF de emitente, tipo, data, identificador e total. Não verifica autenticidade, anulação ou saldo em dívida. O QR não fornece o nome comercial do emitente.

Nos 62 PDFs com um único registo, o montante também aparecia em algum ponto do texto dos 62. Em 31 foram encontradas as quatro representações procuradas, incluindo NIF, data e número. A ocorrência de um valor não demonstra que o extractor escolheu o campo certo. O identificador fiscal pode incluir prefixos ou separadores diferentes dos impressos.

## Ensaio de OCR

Para simular digitalizações, o Tesseract recebeu apenas píxeis de 33 primeiras páginas, uma por domínio. Cada palavra de referência foi comparada com uma ocorrência reconhecida, após normalização Unicode NFKC, conversão em minúsculas e separação por pontuação e espaços. Cada ocorrência conta uma vez. Mediana de 92,8% de recuperação por página. Em 27 de 33, a recuperação foi de pelo menos 80%. A métrica ignora ordem e palavras adicionais. Texto incorporado é uma referência imperfeita. Uma renderização limpa não reproduz fotografias, sombras ou digitalizações reais.

## Decisão

Associar zero ou mais registos a um único PDF. Preservar o mês de receção, o ficheiro e o acesso ao original quando a leitura falhar. Mostrar os totais por registo, sem somá-los automaticamente. Para sugestões de fornecedor, número, data e montante, comparar o texto incorporado com leitura multimodal direta sobre a mesma seleção autorizada. Testar OCR de imagem em documentos que o exijam. Não houve chamadas a Gemini ou Jev.

Antes da comparação, registar manualmente o tipo, os campos corretos por documento e os casos em que não devem ser preenchidos. Incluir originais de fornecedores diferentes e digitalizações reais num grupo adicional. Medir a proporção de PDFs em que todos os campos coincidem, valores incorretos, abstenções e custo por documento completo. Usar montante com moeda e data de emissão, mantendo a data de receção separada. A aprovação para recolha local não inclui o envio a um fornecedor de modelos.

## Primeiro ensaio com Gemini · 22 de dezembro de 2026

Após autorização para enviar ao Gemini os documentos comerciais recolhidos, testámos três PDFs de desenvolvimento (oito páginas) com Gemini 3.1 Flash-Lite. Cada original foi enviado uma vez como PDF e uma vez como texto incorporado por ordem de leitura do PDF.js. O pedido de extração foi o mesmo, com a descrição do formato adaptada. Os 50 PDFs de avaliação ficaram de fora.

| Entrada | Registos devolvidos | Registos com os quatro campos iguais ao QR | Tokens de entrada | Tokens de saída | Estimativa em USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| PDF | 5 | 4 de 4 | 4 595 | 578 | 0,002016 |
| Texto | 5 | 3 de 4 | 7 214 | 577 | 0,002669 |

Comparação exata de NIF do emitente, número, data de emissão e total por registo. Na leitura de texto, um NIF devolvido como emitente correspondia ao campo B do QR (adquirente). No único documento sem referência fiscal reconhecida, o total do PDF coincidiu com o valor diretamente por baixo da legenda do total da nota. A leitura de texto deu outro montante. Ambos inferiram uma moeda que não se conseguiu confirmar no texto incorporado. Os tipos vieram em texto livre. Não avaliámos sistematicamente nomes, tipos ou moedas.

O cálculo usa os [preços normais publicados](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite#pricing) de 0,25 USD por milhão de tokens de entrada e 1,50 USD por milhão de saída. A cobrança efetiva depende da quota do projeto. O PDF de seis páginas explica grande parte da diferença de custo. A amostra serve para testar a integração e encontrar modos de falha. Não permite estimar a precisão geral.

Priorizar os campos fiscais do QR quando disponíveis, conservar o original para conferência e testar o PDF diretamente como complemento. Antes de alargar o ensaio, anotar casos sem QR e medir as abstenções nas moedas e nos totais ambíguos.

## Lote de desenvolvimento · 22 de dezembro de 2026

**150 PDFs, 123 com registos, 158 registos no total.** Os 50 PDFs de avaliação ficaram fora das chamadas, da referência e da página de conferência. Este ensaio serviu para desenvolver as regras. Os números abaixo descrevem a amostra usada no ajuste.

### Percurso

- **76 com QR fiscal, 111 registos.** Uma nota de crédito com total negativo era rejeitada. O leitor agora preserva o sinal impresso nas notas de crédito, inclusive quando o valor é positivo. O histórico de 21 de dezembro acima foi medido com o leitor antigo. O código fornece o NIF do emitente, tipo, número, data e total. A interpretação não estabelece o montante em dívida nem a moeda.
- **11 emitentes.** Um exemplo por NIF, incluindo dois do piloto, bastou para sugerir nomes. Para associar o nome usa-se NIF e número completo. Quando há apenas um registo de cada lado também se admite NIF, data e total coincidentes. A apresentação exige um nome sem alternativas contraditórias e uma ocorrência no texto do PDF depois de normalizar espaços, maiúsculas, acentos e pontuação. Os 76 PDFs tiveram sugestões. Em cinco exemplos o número não coincidiu na comparação estrita e o QR prevaleceu. Não houve validação independente dos nomes.
- **74 sem QR fiscal utilizável.** O Gemini recebeu o PDF original, incluindo um caso já lido no piloto. A referência local combina classificação por inspeção e campos retirados das legendas e posições no documento, sem usar o modelo como referência. Ficou registada antes do lote. Corrigiu-se posteriormente uma conversão de fuso horário que mudava o dia de emissão numa data inglesa. Não existe dupla anotação independente.

| PDF sem QR | Resposta direta | Com regras locais |
| --- | ---: | ---: |
| Documentos de interesse encontrados | 47 de 47 | 47 de 47 |
| Anexos de apoio com propostas indevidas | 17 de 27 | 0 de 27 |
| Datas de emissão coincidentes | 47 de 47 | 47 de 47 |
| Números coincidentes, removendo espaços | 40 de 40 verificados | 40 de 40 verificados |
| Totais coincidentes | 43 de 47 | 43 de 47 |
| Totais incorretos apresentados | 4 | 0 |
| Totais em branco | 0 | 4 |

Nos quatro erros de total, o valor a pagar incluía saldo anterior. A conferência visual confirmou o conflito em todas as quatro páginas, que usam o mesmo modelo de fatura. A regra procura o total impresso na mesma linha de uma legenda explícita. Em caso de conflito, retém a sugestão original no resultado privado e deixa o total em branco na lista. Não há garantia para outros formatos. Em 18 casos a moeda sugerida não tinha confirmação textual e foi omitida. Os nomes, NIF e moedas dos 47 registos sem QR não foram pontuados.

Para esta prova, guias de entrega, títulos de transporte sem fatura, boletos isolados, avisos e material contratual são anexos de apoio. Permanecem no arquivo. Filtrar pelo tipo sugerido e por sinais de condições contratuais resolveu os falsos positivos observados. A política de produto para bilhetes e comprovativos ainda pode mudar.

### Custo observado em tokens

85 PDFs distintos enviados ao Gemini 3.1 Flash-Lite, com 86 761 tokens de entrada e 8 668 de saída nas respostas guardadas. Pelos [preços normais publicados](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite#pricing), a estimativa é de **0,03469 USD** para o lote, incluindo 0,02926 USD da leitura sem QR e 0,00544 USD dos exemplos dos emitentes. A reutilização dos nomes evitou o envio de outros 65 PDFs. Não se incluem infraestrutura, o teste separado de texto, pedidos sem resposta ou eventuais descontos e quota gratuita. Houve interrupções temporárias e repetições, pelo que a faturação efetiva pode diferir.

### Decisão para o próximo teste

Manter os dados do QR, usar o PDF original para completar a leitura e apresentar valores incertos para conferência. Congelar as regras antes de pontuar os 50 documentos reservados com referências independentes. Preservar a distinção entre ausência de registos, erro de leitura e ausência de um campo. Medir também o trabalho de correção e a cobertura por fornecedor. Todos os PDFs tinham texto incorporado. Falta validar digitalizações sem texto.
