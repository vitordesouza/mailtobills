# MailToBills · Arquivo

**As tuas despesas, prontas para o contabilista.**

Reencaminha as faturas e os recibos à medida que chegam. No fim do mês, descarrega um único ZIP com os PDFs e os dados que confirmaste.

O Arquivo é a área privada do MailToBills. Podes guardar só os originais, preencher os dados à mão ou, se a tua conta tiver acesso, pedir ao Gemini que sugira os dados do PDF. Tu decides o que entra na entrega ao contabilista.

Para a landing page, demonstrações e conversas com clientes, consulta o [posicionamento do MailToBills](POSICIONAMENTO.md).

## Experimentar a entrega de janeiro

Executa `pnpm exemplo` e abre `output/MailToBills/index.html` no navegador. A demonstração local usa só a Oficina Norte, funciona sem chaves nem servidor e não inicia a receção de emails. «Entrar no Arquivo» nessa cópia abre o serviço online. Os ficheiros gerados ficam fora do Git. O [percurso da beta](design/flows/beta.elyx) mostra as versões para computador e telemóvel.

A [apresentação](https://mailtobills.com/) inclui a demonstração e liga à [informação sobre os dados](https://mailtobills.com/privacidade). Na instalação local, abre `/exemplo` para a apresentação e `/` para entrar. O exemplo usa o exportador do Arquivo durante a compilação. O formulário compara as respostas localmente com a fatura fictícia. O ZIP descarregado é o exemplo fixo correspondente aos valores corretos. O servidor só disponibiliza os ficheiros públicos previstos.

A secção de [preços](design/blocks/precos.elyx) compara o plano gratuito e o Premium. Os [termos](src/web/terms.html), os [reembolsos](src/web/refunds.html) e a [privacidade](src/web/privacy.html) são publicados em `/termos`, `/reembolsos` e `/privacidade`. O comando `pnpm exemplo` inclui as três páginas na cópia local.

## Uma conta, duas formas de ter Premium

No [desenho do lançamento](design/flows/lancamento.elyx), a mesma conta serve para guardar os PDFs, conferir os dados à mão e descarregar o ZIP gratuitamente. O Premium acrescenta sugestões de leitura autorizadas por PDF. Há duas formas de acesso.

- **Oferta** — na versão local, o titular entra em **Email e conta → Ofertas Premium**, indica o email de uma conta que já iniciou sessão e confirma. Pode retirar a oferta nessa página. Não há cartão, email, cobrança nem renovação. Se a conta já tiver um pagamento em curso ou uma subscrição, primeiro é preciso resolver a situação no Paddle.
- **Subscrição mensal** — a integração com o Paddle está limitada ao ambiente de teste. A subscrição renova-se mensalmente. O cliente consulta faturas ou cancela no portal. O acesso termina no fim do período pago se o cancelamento estiver agendado para essa data. O servidor só ativa o mês seguinte depois de confirmar o pagamento.

O fim do Premium preserva a conta, o endereço de receção, os PDFs e os registos. Nem a oferta nem o pagamento enviam um PDF à Google. A instalação habitual não mostra compras. O preço anunciado para Portugal é 5,99 € por mês, com IVA incluído. A subscrição ainda não está à venda. Consulta o [ensaio isolado e os requisitos de lançamento](DEPLOY.md#paddle-em-ambiente-de-teste).

## Entrar online

Abre [app.mailtobills.com](https://app.mailtobills.com/#conta) e pede um código com o email autorizado. O remetente é `acesso@in.mailtobills.com`. Em **Email e conta** copia o endereço individual em `in.mailtobills.com`. A receção continua com o Mac desligado. O endereço de teste anterior do titular também continua a funcionar.

A instância online usa um arquivo persistente na VPS, independente da cópia local. Depois da migração, trabalha na instância online. As duas bases não se sincronizam. Não arranques outra instância com os mesmos destinatários. A página pública e o Arquivo usam o mesmo serviço. O correio do domínio principal é independente. Consulta a [operação da versão online](DEPLOY.md) para atualizar ou recuperar o serviço.

## Abrir uma instalação local

Na raiz do projeto, usa Node 24.22.2, pnpm 12.30.1 e os comandos de sistema `zip` e `unzip` (Info-ZIP). As dependências incluem a CLI do Elyx. Configura o correio antes do primeiro arranque.

```sh
pnpm install --frozen-lockfile
pnpm start
```

[Entra no Arquivo](http://127.0.0.1:4317) com o email autorizado. O código de oito dígitos é válido durante dez minutos, com cinco tentativas. Só podes pedir um novo código após um minuto. O código é de utilização única e fica em memória até ser usado, substituído ou expirar. Se reiniciares o servidor durante a entrada, pede um novo código. A sessão dura sete dias e pode ser terminada em **Email e conta**.

Em [Email e conta](http://127.0.0.1:4317/#conta), copia o endereço privado da tua conta. Encaminha uma mensagem com os PDFs em anexo a partir de um dos remetentes indicados, com o endereço privado como único destinatário no campo Para. A receção começa com a primeira entrada confirmada e continua a cada dois minutos enquanto o servidor estiver ligado, mesmo que feches o navegador. **Verificar agora** antecipa a consulta. As cinco últimas mensagens mostram o resultado da receção.

### Configurar o correio

Usa um [subdomínio de receção do Resend](https://resend.com/docs/dashboard/receiving/introduction) e uma [chave própria](https://resend.com/api-keys) com acesso de leitura e envio (Full access). O subdomínio aparece em **Emails → Receiving → ⋯ → Receiving address**. Não é preciso um webhook público, alterar o DNS ou usar a caixa de produção.

Guarda a configuração em `~/.config/mailtobills-rebuild/correio.env`, com permissões 700 na pasta e 600 no ficheiro. As variáveis de ambiente têm precedência. Exemplo fictício para uma única conta com o remetente de teste do Resend, que [só envia para o titular](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).

```dotenv
RESEND_API_KEY=re_SUBSTITUIR
MTB_INBOUND_DOMAIN=exemplo.resend.app
MTB_OWNER=clara@example.com
```

- **Titular** — `MTB_OWNER` é o email da conta do Resend neste cenário. O primeiro arranque associa o arquivo já existente a esse email. O servidor recusa a troca de titular por edição da configuração. O registo de novas contas vem desligado.
- **Outro remetente** — se o Gmail enviar por outro endereço, o administrador local pode definir `MTB_OWNER_SENDER` depois de verificar a titularidade na conta de correio. A autorização permite apenas encaminhar PDFs para o titular. Esse endereço não recebe códigos de acesso.
- **Outras contas** — para testes com convidados, configura `MTB_FROM` com um endereço de um domínio de envio verificado e `MTB_GUESTS` com emails separados por vírgulas. Reinicia após alterações. Cada convidado tem endereço de receção, base de dados e pasta de PDFs independentes. Retirar um convidado que entrou por esta lista invalida o acesso após reinício e preserva os documentos. Por omissão, só o titular pode pedir leituras se tiver chave configurada.
- **Registo** — com `MTB_OPEN_SIGNUP=1` e um remetente verificado, a apresentação passa a oferecer «Criar conta gratuita». O primeiro código válido cria a conta. Desligar o registo mantém estas contas. Uma conta anteriormente suspensa não pode voltar a registar-se. Não ativar no serviço alojado antes da preparação descrita em [DEPLOY.md](DEPLOY.md).
- **Leitura assistida** — para outras contas, confirma as [condições de ativação](DEPLOY.md) e acrescenta em `correio.env` a declaração `MTB_GEMINI_PAID=1`. É necessária uma oferta Premium ou uma subscrição ativa. Como exceção para convidados antigos, mantém-se a autorização individual por email em ambas as listas `MTB_GEMINI_GUESTS` e `MTB_GUESTS`. Ao substituir essa autorização por uma oferta, retira o email da primeira lista para evitar que a leitura continue depois da oferta. Reinicia após alterações. A aplicação não consulta o estado da faturação na Google. O servidor lê a chave no arranque e não a entrega ao navegador. Um ficheiro de chave acessível a outros utilizadores desativa a leitura quando não houver uma variável de ambiente válida.
- **Limites desta versão** — até 10 tentativas por conta e 50 no conjunto por dia de Lisboa, incluindo o titular. Uma leitura em curso por conta e duas no total, com um único processo de aplicação. A reserva é persistente e feita antes do pedido. Uma falha do fornecedor conta e não há repetição automática. Estes limites locais não garantem um custo máximo.

### O que acontece a cada email

O servidor consulta a [lista de emails recebidos](https://resend.com/docs/api-reference/emails/list-received-emails) filtrada pelo endereço privado. Verifica o remetente autorizado e a [autenticação reportada pelo Resend](https://resend.com/docs/api-reference/emails/retrieve-received-email). Aceita DMARC aprovado ou, se não houver avaliação DMARC, DKIM aprovado com alinhamento. O endereço privado não deve ser divulgado. A autenticação do domínio é uma verificação adicional e não prova, por si só, a identidade de uma pessoa.

- Cada mensagem pode conter até 20 PDFs, com 15 MB e 50 páginas por PDF e 30 MB de PDFs no total. Os outros formatos são ignorados. Um PDF inválido ou protegido recusa o conjunto. Corrige o documento e volta a encaminhar a mensagem.
- Cada mensagem é arquivada de uma só vez. Uma falha temporária volta a ser tentada. Consultas repetidas identificam a mensagem pelo identificador do Resend. Os PDFs idênticos partilham o original dentro da mesma conta. A seleção do principal é a mesma da importação da amostra.
- A aplicação guarda os PDFs e os metadados necessários localmente. Não guarda o corpo da mensagem, o assunto nem os links de descarga temporários. O Resend recebe o email completo e aplica a sua própria retenção. O servidor recupera mensagens depois de uma interrupção enquanto estiverem disponíveis no fornecedor. A receção não envia PDFs ao Gemini.

### Limites da versão local

O servidor escuta apenas em `127.0.0.1`. Podes mudar a porta com `PORT`. A sessão usa um cookie HTTP local, HttpOnly e SameSite Strict. Usa apenas num computador de confiança. Não exponhas o servidor na rede ou por túnel. A pasta `~/.local/share/mailtobills-arquivo` contém SQLite e os originais. Também podes definir `MTB_HOME` para uma pasta privada fora do Git. O acesso aos ficheiros pelo sistema operativo é independente da sessão do navegador. O arranque da aplicação não ativa as cópias externas. O [procedimento de operação](DEPLOY.md) explica como testar, ativar e recuperar todas as contas.

### Trabalhar no arquivo

O mês do arquivo é o da receção em Lisboa, mesmo quando a emissão é de outro mês. Cada PDF pode ter zero, um ou vários registos. A leitura opcional usa o **Gemini 3.1 Flash-Lite**. O QR fiscal e o texto incorporado ajudam a conferir as sugestões.

1. **Adicionar PDF** guarda um original localmente, até 15 MB e 50 páginas. A data de receção determina a pasta. A nova importação de um ficheiro idêntico abre o existente.
2. **Ler com Gemini** pede autorização antes de enviar o PDF completo à Google. A [chave](#chave-do-gemini) fica no servidor. Cada pedido desativa o registo de conteúdo no histórico do projeto Google com `store: false`. Mantém-se a [conservação para deteção de abusos](https://ai.google.dev/gemini-api/docs/usage-policies). Também podes preencher os registos manualmente. A falha da leitura mantém o original disponível.
3. **Pesquisar** procura em todos os meses por fornecedor, NIF, número, ficheiro ou valor. A tecla `/` dá foco à pesquisa. **A conferir** mostra cada PDF com avisos uma vez. **Totais e moedas** permite começar pelos valores que precisam de atenção.
4. Abre o PDF e compara as páginas, o QR e os registos propostos. Podes adicionar ou remover registos, copiar um campo do QR ou do texto e confirmar com `⌘ + Enter` ou `Ctrl + Enter`. As correções ficam associadas ao PDF e valem também para outras mensagens com esse mesmo original. **Repor** recupera a sugestão anterior sem contactar o modelo.
5. Cada mensagem tem um PDF principal. Na importação inicial, documentos com registos têm prioridade. Nome, tamanho e ordem resolvem os restantes casos. **Tornar principal** altera a seleção para essa mensagem.
6. **Descarregar ZIP** inclui os principais do mês e permite selecionar outros anexos apenas para essa exportação. Um PDF idêntico entra uma vez. O índice `manifest.csv` identifica cada original e o seu estado. `registos.csv` contém apenas dados confirmados, uma linha por registo. Uma alteração após a prévia ou um original selecionado em falta ou adulterado impede a entrega parcial. O ZIP é criado e testado numa pasta temporária privada. O ZIP é descarregado no navegador. A aplicação só envia códigos de acesso por email.

### Usar resultados já calculados

Para quem tem a amostra privada completa, `pnpm app:import` carrega as mensagens, os originais e as sugestões da versão 2. Usa `MTB_CORPUS` como origem e `MTB_HOME` como destino. Repetir este comando preserva escolhas e correções existentes. Não requer chave nem envia PDFs. Uma instalação nova também funciona sem esta amostra.

## Leitura e conferência

A [versão 2](poc/gemini-v2.md) usa a amostra privada já recolhida. Os comandos seguintes exigem os originais, o índice das mensagens, a divisão selada e as leituras locais de QR. O diretório `MTB_CORPUS` fica fora do projeto e aponta por omissão para `~/.local/share/mailtobills-rebuild`.

```sh
pnpm extract
pnpm archive
pnpm archive:score
```

- `pnpm extract` confirma a identidade dos 200 originais e mostra quantas respostas faltam, sem consultar a chave ou usar a rede. Nesta prova, `pnpm extract --send` envia os PDFs em falta ao Gemini. Exige autorização para a amostra e pode consumir quota ou gerar custos. Cada pedido inclui apenas as instruções e o PDF integral. A [configuração da chave](#chave-do-gemini) é comum às duas versões.
- `pnpm archive` cria a página de conferência e os registos privados a partir das respostas locais. Abre `gemini-v2/<revisão>/review.html` no navegador. **A conferir** reúne conflitos, campos por preencher, anexos duvidosos e leituras por concluir. O original está acessível em cada linha. A página só permite consulta.
- `pnpm archive:score` mede a execução completa, guarda os resultados agregados em `metrics.json` e recusa lotes parciais. A referência dos 50 originais já conhecidos está separada das anotações parciais dos 74 PDFs de desenvolvimento sem QR. Nos outros 76 compara-se a quantidade de registos com os QR.

O pedido ao Gemini e a validação vivem em [src](src). A revisão da cache depende do modelo, instruções e esquema. Os ensaios históricos continuam isolados em [poc](poc). Nenhum comando da versão 2 utiliza Tesseract ou um classificador adicional.

## Desenho

Abre a pasta [design](design) no Elyx. A [referência do sistema](design/flows/system.elyx) mostra as cores, a tipografia, as pastas mensais, as ações e uma linha da coleção.

- [Percurso original](design/flows/arquivo.elyx) liga os cinco ecrãs Arquivo do Pen.dev. Mantém o texto original em inglês, o mês de receção e os exemplos fictícios.
- [Experiência de extração](design/flows/extraction.elyx) compara a coleção original com a nova leitura. As linhas 006 e 005 mostram como verificar uma fatura e como apresentar várias faturas no mesmo PDF. A última linha exemplifica a ausência de campos.
- Edita os ecrãs em [screens](design/screens), os elementos partilhados em [controls](design/controls) e [blocks](design/blocks) e as escolhas visuais em [tokens](design/tokens). A página de conferência usa os tokens, o símbolo e as fontes do desenho. Volta a gerar a página depois de editar os tokens.

## Execução

Node 24.22.2, pnpm 12.30.1 e Elyx CLI 1.0.2. A CLI está nas dependências locais. O teste usa apenas exemplos inventados.

```sh
pnpm install --frozen-lockfile
pnpm test
# Ensaios de recuperação isolados com restic, rclone e sftp-server
MTB_TEST_R2=1 MTB_TEST_RESTIC=1 pnpm test
```

Os documentos e os resultados contêm dados pessoais. Mantém o diretório com permissões 0700 e os ficheiros com 0600. Não publiques a página local, os originais, o índice das mensagens ou os resultados individuais.

### Chave do Gemini

Cria uma chave no [Google AI Studio](https://aistudio.google.com/api-keys). Guarda uma linha com `GEMINI_API_KEY=` seguida da chave em `~/.config/mailtobills-rebuild/gemini.env` (pasta 0700, ficheiro 0600). A variável de ambiente `GEMINI_API_KEY` tem precedência. Mantém a chave fora do repositório.

## Ensaios anteriores

```sh
pnpm poc
pnpm review
pnpm ocr
```

1. `poc` percorre `pdf/<sha256>.pdf`, confirma a identidade de cada ficheiro, lê o texto e tenta descodificar os QR em cada página a 180 ppp. Grava `baseline.jsonl` com resultados por ficheiro. Não segue ligações dos códigos. O limite do ensaio é de 50 páginas por ficheiro e 12 megapíxeis por página.
2. `review` cria `review.html` para abrir localmente com acesso aos originais por caminhos relativos. Com `split.jsonl`, apenas a parte `dev` aparece. Na ausência de divisão, o comando mostra todos os documentos do ensaio.
3. `ocr` mede a transcrição com o Tesseract em português na primeira página de um exemplo por domínio. Precisa de `sources.jsonl` (campos `senderDomain` e `sha256`) e de `split.jsonl` (campos `sha256` e `split`). Escolhe o primeiro hash por domínio, renderiza a 150 ppp e grava apenas pontuações em `word-recall.jsonl`. O modelo de idioma está instalado localmente.

Os três comandos acima funcionam localmente. O OCR é um ensaio separado. A leitura de faturas usa o QR e as respostas locais do Gemini. Lê os [resultados e limites da prova](poc/README.md) antes de tomar decisões de produto.

### Primeira integração com Gemini

- `pnpm gemini` verifica os ficheiros sem usar a chave nem a rede. Seleciona três PDFs de desenvolvimento pela ordem de `baseline.jsonl`, um com um registo fiscal, outro com vários e outro sem registo fiscal reconhecido. Exige `split.jsonl` e exclui a avaliação.
- `pnpm gemini --send` envia esses PDFs completos ao Gemini 3.1 Flash-Lite. Só executar com autorização para os documentos em causa. Pode consumir quota ou gerar custos. O pedido inclui o original, que pode conter dados pessoais, sem cabeçalhos do email ou ficheiros de índice. O modelo recebe instruções para omitir os dados do cliente nas respostas.
- `pnpm gemini --text` prepara os mesmos documentos com o texto incorporado, separado por página. Com `--send`, o texto integral também é enviado ao Gemini e pode conter dados pessoais.
- As respostas por ficheiro ficam em `<MTB_CORPUS>/gemini-3.1-flash-lite/` para o PDF e `<MTB_CORPUS>/gemini-3.1-flash-lite-text/` para o texto, fora do Git. O ensaio retoma onde parou. As tentativas após uma indisponibilidade, limite temporário ou demora excessiva são limitadas. Uma repetição após um pedido sem resposta pode ter custo. Os três exemplos testam a integração. A avaliação da qualidade exige referências revistas separadamente.

### Conferir o lote de desenvolvimento

Com os resultados já guardados, bastam `pnpm review` e `pnpm measure`. Ambos correm sem chave e sem rede.

1. `pnpm gemini --dev` prepara os PDFs de desenvolvimento sem um QR fiscal reconhecido. `pnpm gemini --issuers` seleciona um exemplo por NIF nos restantes, dando preferência a originais já analisados. Ambos exigem `split.jsonl`. Acrescentar `--send` envia os PDFs em falta ao Gemini e exige autorização para esse lote.
2. `pnpm review` cruza os resultados guardados com os QR e o texto local. Cria `review.html` para conferência e `readings.jsonl` para análise. Cada linha contém o hash do original, a fonte principal, zero ou mais registos e avisos. Nos registos fiscais do QR, o nome é uma sugestão do Gemini corroborada no texto. O filtro **Sem total** destaca valores em falta ou incompatíveis com o original. Não soma valores nem altera a data de receção.
3. `pnpm measure` exige uma referência privada em `reference-dev.jsonl` por PDF de desenvolvimento sem QR. Cada linha inclui `sha256`, `count` (0 ou 1) e, quando verificados, `total`, `issued` e `number` como texto. Não fornece essas referências ao modelo ou à seleção dos campos. A contagem considera cada PDF uma vez. Em documentos com várias propostas, o teste não escolhe a mais favorável. A estimativa usa tokens das respostas PDF guardadas, excluindo o ensaio de texto e eventuais pedidos sem resposta.

### Teste cego concluído

O [protocolo e os resultados](poc/holdout.md) descrevem a avaliação dos 50 PDFs que ficaram de fora do desenvolvimento. A versão da extração foi fixada no commit `790eb1f`. Os comandos abaixo destinam-se a este ensaio privado, na pasta `holdout-v1` do corpus. Os documentos e as referências não são distribuídos com o código.

- `pnpm holdout` verifica a versão, a divisão, os originais e a referência selada. Mostra quantas respostas faltam sem contactar o modelo. A opção `--send` destinou-se à execução autorizada e apenas envia ficheiros em falta. A execução fechada exige que as respostas originais continuem intactas.
- `pnpm holdout:score` usa as respostas locais, confere o registo de execução e reproduz `metrics.json`, `readings.jsonl` e `review.html` da avaliação sem alterar o lote de desenvolvimento. Na página, **Divergências** mostra valores que diferem da referência e **Completar** mostra dados omitidos. Um PDF pode aparecer nos dois filtros.

O programa mantém o protocolo de avaliação separado da lógica de extração. A pontuação considera apenas os campos com referência. Novos ajustes devem ser testados como outra versão.
