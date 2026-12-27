# Operação do Arquivo

O Dokploy mantém uma instância do Arquivo e o conector Cloudflare na mesma rede privada, sem publicar portas. A página pública em `mailtobills.com` serve apenas a apresentação, as políticas e os recursos públicos. A aplicação em `app.mailtobills.com` recebe os pedidos autenticados. Os endereços antigos `www` e `arquivo` redirecionam para os respetivos destinos. Os quatro nomes usam o mesmo túnel, com uma última regra de 404.

O modo alojado exige `MTB_PUBLIC_ORIGIN` com HTTPS, Host correspondente e o protocolo indicado pelo túnel. **Mantém o processo inacessível a ligações diretas**. O cookie é exclusivo do domínio, Secure, HttpOnly e SameSite Strict. Há um processo de aplicação, uma base SQLite por conta e códigos temporários em memória. Pede outro código se o processo reiniciar durante a entrada.

## Estado privado

- `data/` contém SQLite e os originais, fora da imagem e dos diretórios de versões. O Compose recusa arrancar se faltar a pasta. O diretório pertence ao uid 1000, com modo 700. Os ficheiros usam 600.
- `config/app/correio.env` contém `RESEND_API_KEY`, `MTB_OWNER`, o remetente adicional verificado em `MTB_OWNER_SENDER` e, durante a transição, `MTB_PREVIOUS_DOMAIN` com o antigo subdomínio do Resend. `config/app/gemini.env` contém `GEMINI_API_KEY`. O conector recebe apenas `config/connector`, com o token do túnel. Fornece os ficheiros por SSH e monta-os em modo de leitura. Nunca coloques as chaves na imagem, no controlo de versões ou na linha de comandos.
- O Resend usa o subdomínio `in.mailtobills.com` para envio e receção. Os registos de email desse subdomínio seguem os valores do painel do Resend. Mantém o MX de `mailtobills.com` inalterado. A consulta inclui o endereço anterior do titular quando configurado. A verificação do remetente e do destinatário também se aplica a esse endereço.
- A instalação não cria backups externos automáticos. A cópia no Mac corresponde ao momento da migração. O utilitário desta versão inclui todas as contas. A ativação externa é separada da publicação do site.

## Preparar o lançamento

A autenticação vive em `https://app.mailtobills.com/`. A demonstração pública usa documentos fictícios. A receção automática não constitui uma autorização de leitura.

Antes de admitir documentos reais de convidados, validar no ambiente de destino os pontos seguintes.

- **Dados pessoais.** Rever [o texto público](src/web/privacy.html), a identificação e o contacto do responsável, finalidades e fundamentos jurídicos, direitos, condições de subcontratação, transferências, locais de tratamento, prazos e eliminação. Confirmar o plano, a retenção e o modo de receção do [Resend](https://resend.com/security/gdpr). Usamos a API [Receiving](https://resend.com/docs/api-reference/emails/retrieve-received-email). O produto Inboxes tem regras próprias. Rever também o alojamento e a [Cloudflare](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/). Um pedido de leitura na interface não resolve por si só estas questões. Consultar os artigos 13.º e 14.º do [RGPD](https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX%3A32016R0679). Só publicar um endereço de contacto confirmado e adicionar pedidos de convite com um canal acompanhado.
- **Google.** Para manter o modo manual, deixar `MTB_GEMINI_GUESTS` e `MTB_GEMINI_PAID` por definir. O arquivo, o preenchimento manual e a exportação funcionam sem autorizar leituras. Para disponibilizar a leitura aos convidados, seguir as verificações abaixo.
- **Recuperação.** Ativar o destino privado aprovado, ensaiar o restauro isoladamente, verificar o alarme de falha e atualizar a secção sobre cópias na página de privacidade antes de abrir o acesso. Confirmar que os pedidos de eliminação são reaplicados em caso de restauro. Retirar o email das listas só suspende o acesso. Não existe eliminação automática de uma conta.

### Registo e ofertas no mesmo Arquivo

O serviço online continua privado. Manter `MTB_OPEN_SIGNUP` por definir. Só após autorização, validação do correio e revisão de privacidade, recuperação, custos e capacidade, definir `MTB_OPEN_SIGNUP=1` e reiniciar. A entrada e a criação de conta usam o mesmo código. A versão aberta de `/exemplo` mostra «Criar conta gratuita». Para fechar novas inscrições, retirar a variável e reiniciar. As contas criadas pelo registo permanecem ativas. Não existe ainda suspensão individual dessas contas pela interface.

Antes de abrir, dimensionar a receção a cada dois minutos por conta, os limites de armazenamento e a proteção contra abuso no envio de códigos. Os limites de leitura são partilhados, com 10 tentativas por conta e 50 no conjunto por dia e duas leituras simultâneas. Não garantir dez leituras diárias a cada cliente. Confirmar a capacidade disponível e a comunicação dos limites antes de vender Premium.

Para incluir os primeiros utilizadores, manter os convidados em `MTB_GUESTS` e atribuir a oferta em **Email e conta** após o primeiro acesso. Retirar a autorização antiga de leitura de `MTB_GEMINI_GUESTS` ao migrar cada conta. As permissões são independentes. Retirar uma oferta mantém o arquivo e a conta. Não há conversão automática numa subscrição.

### Preparar a revisão do domínio pelo Paddle

O [Paddle revê o domínio por HTTPS](https://www.paddle.com/help/start/account-verification/what-is-domain-verification). A página de apresentação deve funcionar sem sessão e sem pagamentos ativos. A aprovação do domínio é independente da abertura do registo e da ativação da cobrança.

1. Antes de publicar, confirmar a identidade do prestador nos [termos](src/web/terms.html) e do responsável na [privacidade](src/web/privacy.html), de acordo com o registo no Paddle. Para um empresário em nome individual, o Paddle aceita a marca nos termos. Publicar um canal acompanhado de apoio e privacidade. O canal de convite é provisório.
2. Rever a informação de privacidade com o responsável, incluindo fundamento jurídico, fornecedores, prazos, transferências e pedidos de eliminação. Validar o texto de [cancelamento e reembolso](src/web/refunds.html) com a [política do Paddle](https://www.paddle.com/legal/refund-policy) e os [termos do comprador](https://www.paddle.com/legal/checkout-buyer-terms). O texto não oferece uma garantia comercial adicional.
3. Executar `pnpm test` e `pnpm exemplo`. Verificar `output/MailToBills/index.html`, a demonstração, os limites diários e o preço de 5,99 € por mês com IVA incluído. A cópia local não serve para submeter o domínio.
4. Depois de autorizar e publicar a versão, sem ativar o registo ou as cobranças, verificar numa janela sem sessão os endereços públicos `https://mailtobills.com/`, `/#precos`, `/termos`, `/reembolsos` e `/privacidade#contactos`. Confirmar que «Entrar no Arquivo» abre o domínio da aplicação e que a página de preços informa que as compras estão fechadas.
5. Na conta live, em **My Account → Settings → Website approval**, indicar o domínio do produto `mailtobills.com` e cada domínio de onde se pretende iniciar a compra, incluindo `app.mailtobills.com` se a compra começar no Arquivo. Para o pagamento alojado há uma [aprovação adicional](https://developer.paddle.com/paddle-js/about/hosted-checkout/). Não submeter ficheiros de clientes.

Ao ativar as vendas, atualizar em conjunto o aviso de disponibilidade nos preços, os termos, a privacidade e os reembolsos. Conferir o preço e a modalidade de imposto no catálogo live. O registo gratuito, por si só, não ativa compras.

### Paddle em ambiente de teste

O [Paddle](https://developer.paddle.com/get-started/how-paddle-works/saas/) é o revendedor escolhido para o Premium. A aprovação e a configuração de produção continuam pendentes. O serviço habitual não carrega credenciais de pagamento. O servidor recusa a integração de teste com uma origem pública ou em modo de produção.

**Ensaio sem rede.** `pnpm test` simula a API do Paddle, as notificações, o correio e o Gemini com dados fictícios. Valida o preço mensal em euros, a ligação da transação à conta, a renovação, o cancelamento agendado, o fim do acesso, o reembolso integral e a independência das ofertas. O teste não comprova emissão de faturas, receção de mensagens, impostos nem aceitação pelo fornecedor.

**Catálogo da sandbox.** A conta de teste e a conta live são independentes. Para preparar o catálogo, usar uma chave de teste em `MTB_PADDLE_SANDBOX_KEY` com as [permissões](https://developer.paddle.com/api-reference/about/permissions/) `product.write`, `price.write` e `transaction.read`. As permissões de escrita incluem leitura. O comando recusa chaves live. Usar os mesmos 599 cêntimos da página de preços na simulação.

```sh
# Consulta o catálogo e pede uma simulação de IVA. Não cria produtos nem preços.
pnpm paddle:catalog 599

# Cria na sandbox apenas o produto e o preço em falta, se autorizado.
pnpm paddle:catalog 599 --create
```

O utilitário identifica o produto pelo campo `custom_data.mailtobills`, verifica se há conflitos de nomes e não altera preços existentes. Usa a categoria SaaS, quantidade fixa de uma unidade, ciclo mensal e [imposto incluído no preço](https://developer.paddle.com/api-reference/prices/create-price/). Recusa períodos experimentais e preços específicos por país. A [pré-visualização para Lisboa](https://developer.paddle.com/api-reference/pricing-preview/preview-prices/) verifica o total final em euros com IVA e sem desconto. É uma simulação sem NIF, sem cliente e sem transação. As condições para empresas com identificação fiscal podem ser diferentes. O resultado fornece `priceId` e `cents` para o ensaio seguinte.

**Ensaio do pagamento na sandbox.** Usar uma chave exclusiva do [ambiente de teste](https://developer.paddle.com/api-reference/about/authentication/) com permissões para criar e consultar transações e consultar subscrições. Guardar as variáveis seguintes fora do projeto, num ficheiro com permissões 600 carregado no ambiente do processo. Não incluir valores em comandos, registos ou ficheiros versionados.

| Variável | Valor no ambiente de teste |
| --- | --- |
| `MTB_PADDLE_SANDBOX_KEY` | Chave de servidor da sandbox |
| `MTB_PADDLE_SANDBOX_WEBHOOK_SECRET` | Segredo da notificação de teste |
| `MTB_PADDLE_SANDBOX_PRICE_ID` | Identificador do preço mensal |
| `MTB_PADDLE_SANDBOX_PRICE_CENTS` | Valor do catálogo em cêntimos, para conferir o preço |
| `MTB_PADDLE_SANDBOX_CHECKOUT_URL` | Endereço do [pagamento alojado](https://developer.paddle.com/paddle-js/about/hosted-checkout/) em `sandbox.pay.paddle.io`, sem parâmetros |
| `MTB_PADDLE_SANDBOX_PORTAL_URL` | Endereço público do [portal](https://developer.paddle.com/concepts/sell/customer-portal/) em `sandbox-customer-portal.paddle.com`, sem token |

1. Executar `pnpm paddle:sandbox`. O processo usa uma pasta temporária, escuta só em `127.0.0.1:4318` e mostra os códigos das duas contas fictícias no terminal. Não consulta o correio nem o Gemini. Usar apenas os dados de teste do fornecedor. Ao terminar normalmente, o processo apaga a pasta local. Cancelar primeiro a subscrição na sandbox, que tem estado próprio.
2. Em `/#conta`, iniciar a compra como `ana@example.test`. O servidor [cria uma transação](https://developer.paddle.com/api-reference/transactions/create-transaction/) com um identificador aleatório. A página do Paddle recebe o identificador da transação. Não copiar PDFs, remetentes nem dados de despesas para o pagamento. Confirmar o regresso ao Arquivo e usar «Verificar pagamento».
3. Usar o portal para autenticar o pagador, descarregar a fatura de teste e cancelar no fim do período. Conferir os dados fiscais e o valor da fatura. Verificar no Arquivo a data de fim e a preservação dos documentos. A conta gratuita não entra em cobrança sem uma compra.
4. Apenas num ensaio autorizado, encaminhar para `POST /paddle/webhook` os eventos de transação, subscrição e ajuste do ambiente de teste, sem expor o resto da aplicação. A [assinatura do corpo original](https://developer.paddle.com/webhooks/about/signature-verification/) tem uma tolerância de cinco segundos. Os eventos antecipam uma consulta à API. Notificações repetidas não prolongam o período. O servidor também verifica pagamentos pendentes a cada dois minutos e subscrições a cada hora enquanto está ligado.

**Antes de cobrar.** O pagamento alojado requer [aprovação adicional para utilização real](https://developer.paddle.com/paddle-js/about/hosted-checkout/). Confirmar a entidade vendedora, a relação com o revendedor, as obrigações contabilísticas próprias, os preços, termos, impostos, reembolsos, cancelamentos e a informação de privacidade sobre o Paddle. Resolver compras abandonadas, definir reconciliação após restauro e alertas de falhas. Preparar e testar separadamente a configuração de produção, com dados e chaves distintos. Não basta trocar a chave da sandbox. A cobrança ao cliente é independente da faturação da API Gemini.

### Contacto para privacidade e convites

O correio do domínio principal usa o Google Workspace. Antes de abrir os registos, confirmar o acompanhamento de `support@mailtobills.com` e o remetente das respostas. Nunca pedir PDFs ou códigos de acesso por este canal.

### Verificar o Gemini para convidados em Portugal

1. Limitar o acesso à leitura a profissionais adultos. [Portugal é uma região disponível](https://ai.google.dev/gemini-api/docs/available-regions). Os [termos da API](https://ai.google.dev/gemini-api/terms#use-restrictions) exigem o serviço pago para disponibilizar a aplicação a utilizadores no Espaço Económico Europeu, mesmo que o convite seja gratuito. A regra europeia sobre o tratamento de dados na quota gratuita não dispensa este requisito.
2. No [AI Studio](https://aistudio.google.com/api-keys), identificar o projeto da chave usada pela instalação. Confirmar no [projeto](https://aistudio.google.com/projects) que está associado a uma conta Cloud Billing ativa. Se houver acesso administrativo por linha de comandos, `gcloud billing projects describe "$PROJECT_ID" --format='value(billingEnabled)'` deve devolver `True` para esse mesmo projeto. Registar o resultado e a data em privado, sem copiar chaves. A mera existência da chave e a variável `MTB_GEMINI_PAID` não demonstram o estado da faturação.
3. Rever o [acordo de tratamento](https://business.safety.google/processorterms/) e as transferências. No serviço pago, os [termos](https://ai.google.dev/gemini-api/terms#data-use-paid) excluem o uso normal de pedidos e respostas para melhorar os produtos da Google. A Google admite processamento temporário fora do EEE. Para [monitorização de abusos](https://ai.google.dev/gemini-api/docs/usage-policies), indica retenção de 55 dias e possível revisão de conteúdo sinalizado.
4. Verificar no [AI Studio](https://aistudio.google.com/logs) se o registo de conteúdo de `generateContent` está desligado. A Google ativa-o por omissão nos projetos criados a partir de 26 de outubro de 2026. A aplicação envia [`store: false` por pedido](https://ai.google.dev/gemini-api/docs/logs-datasets#request-logging), independentemente da configuração do projeto. Esta escolha não elimina o controlo de abusos nem o histórico anterior. Não incluir dados de clientes em conjuntos de dados, partilhas ou comentários à Google. Consultar a [política de registos](https://ai.google.dev/gemini-api/docs/logs-policy).
5. Ensaiar com contas fictícias e respostas simuladas. Um envio real à Google precisa de autorização própria. Só após as verificações anteriores, ativar as permissões por conta conforme o [README](README.pt-PT.md). Repetir a verificação ao mudar de projeto ou chave. Se a faturação deixar de estar confirmada, remover a declaração e a lista de leitura e reiniciar a aplicação.

## Publicar uma versão

O [Dockerfile](Dockerfile) instala as dependências bloqueadas, valida os desenhos, verifica os tipos, gera a demonstração e executa os testes. A etapa final copia os recursos compilados para uma imagem de execução sem as ferramentas de desenvolvimento.

1. Validar o commit de `main` com `pnpm test` e `docker build --build-arg GIT_SHA="$(git rev-parse HEAD)" .`.
2. Rever e integrar a versão em `production`. O servidor verifica essa referência, compila a imagem exata e guarda uma cópia consistente antes da troca. O Dokploy aplica a configuração privada. O ficheiro Compose deste projeto serve de referência para uma instalação independente. Nunca iniciar outra instância com os mesmos dados ou destinatários.
3. Verificar a página pública, a entrada e os redirecionamentos. Confirmar a rejeição de um pedido sem sessão. Não imprimir sessões, emails, códigos ou PDFs nos relatórios.
4. Se a verificação falhar, confirmar que a imagem anterior foi reposta e que as publicações estão suspensas. Uma alteração de esquema incompatível exige restaurar uma cópia correspondente antes de voltar.

## Cópia local de todas as contas

Com a imagem em execução, cria um diretório de cópia privado, fora da pasta de dados, e executa o utilitário da mesma imagem. Para uma mudança definitiva, para as escritas na origem antes da cópia. O utilitário usa a API de backup do SQLite, remove sessões na cópia, verifica integridade, referências e bytes de todos os originais e calcula um resumo dos registos. O registo do titular determina quais as pastas de convidados, mesmo de contas suspensas. A consistência é por base. Para um corte simultâneo, suspende as escritas em todas. O destino tem de ser novo. Uma cópia local contém dados em claro. Protege-a e elimina-a quando deixar de ser necessária.

```sh
cd /opt/mailtobills
umask 077
mkdir -p snapshots
rev=${REVISION:?Indica a revisão em execução no Dokploy}
docker run --rm --network none --read-only --cap-drop=ALL \
  -v "$PWD/data:/data:ro" -v "$PWD/snapshots:/snapshots" -e MTB_HOME=/data \
  "mailtobills:$rev" node scripts/snapshot.ts "/snapshots/$(date -u +%Y%m%dT%H%M%SZ)"
```

Guarda a cópia em armazenamento privado. Para restaurar, valida a pasta candidata com a mesma imagem, montando-a em `/data:ro` e executando `node scripts/snapshot.ts` sem argumento com `MTB_HOME=/data`. Confere contagens, resumo e zero sessões. Para a aplicação e o conector, conserva a pasta atual sob outro nome, move a candidata para `data` e reativa os serviços. Usa o mesmo titular e chave de domínio do Resend. O restauro não reativa sessões anteriores.

## Cópia externa automática

O destino escolhido para o Arquivo é um bucket [R2 Standard](https://developers.cloudflare.com/r2/pricing/) privado e exclusivo, com [restrição de jurisdição UE](https://developers.cloudflare.com/r2/reference/data-location/#jurisdictional-restrictions). A integração está preparada localmente. Não há subscrição, destino ativo ou transferência de dados nesta preparação. A franquia mensal inclui 10 GB-mês, um milhão de operações de classe A e dez milhões de classe B por conta. Acima desses limites há cobrança.

### Ensaio local com dados fictícios

Usar Node 24, Restic (ensaiado com 0.20.0) e rclone (ensaiado com 1.76.0). O segundo teste opcional de compatibilidade com SFTP requer o `sftp-server` do OpenSSH.

```sh
MTB_TEST_R2=1 MTB_TEST_RESTIC=1 pnpm test
```

O teste R2 usa um servidor S3 descartável em 127.0.0.1 e credenciais fictícias. O cliente valida o destino europeu, lê as credenciais e configura o Restic. Só o transporte é redirecionado para o simulador. O teste SFTP usa um processo local. Ambos recuperam três contas fictícias, comparam PDFs byte a byte, mensagens e registos, verificam zero sessões e testam retenção, permissões, chave errada e atraso. Não validam a conta Cloudflare, TLS, a região do bucket, a faturação, a capacidade da VPS nem os temporizadores.

### Ativação pelo operador após aprovação

1. Só com autorização, ativar o R2 e criar o bucket com a restrição de jurisdição UE em vez de uma preferência de localização. Manter o acesso público desativado. Confirmar contrato, custos, monitorização e recuperação. Não configurar expiração automática de objetos individuais, pois várias cópias podem partilhar dados.
2. Criar [credenciais S3 de leitura e escrita](https://developers.cloudflare.com/r2/api/tokens/) limitadas a este bucket. Proteger também a conta Cloudflare. Quem possui o token de escrita pode apagar cópias. Guardar a palavra-passe aleatória do Restic num gestor de segredos fora da VPS e assegurar acesso independente à conta para recuperar o bucket.
3. Instalar no anfitrião Linux Node 24.22.2 em `/usr/bin/node`, Restic e systemd. O serviço lê SQLite sem carregar a aplicação. Confirmar que o uid 1000 consegue aceder à versão, a `data` e à configuração. Criar `/opt/mailtobills/config/backup` com modo 700, fora das pastas montadas na aplicação. Usar ficheiros 600. Guardar a palavra-passe do Restic em `password` e as duas variáveis `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY` num ficheiro separado `r2.env`. Não imprimir os valores. Só o processo Restic recebe estas credenciais.
4. Em `restic.env`, substituir os dois exemplos de identificadores. O utilitário só aceita R2 europeu via HTTPS, sem parâmetros nem subpastas. Configura a região S3 `auto`. O transporte SFTP anterior permanece disponível com `RESTIC_REPOSITORY=sftp:mtb-copias:/arquivo`, sem a variável de credenciais R2, exigindo chave de servidor verificada e autenticação SSH por chave.

```dotenv
RESTIC_REPOSITORY=s3:https://<ID_DA_CONTA>.eu.r2.cloudflarestorage.com/<BUCKET_PRIVADO>
RESTIC_PASSWORD_FILE=/opt/mailtobills/config/backup/password
MTB_R2_CREDENTIALS_FILE=/opt/mailtobills/config/backup/r2.env
```

5. Como utilizador da cópia, exportar essas três variáveis e definir `MTB_BACKUP_STATE` com uma pasta privada fora do repositório, de modo 700. Para um destino novo confirmado, executar uma vez `node scripts/backup.ts init`. Para um existente usar `node scripts/backup.ts list`. Fazer o primeiro ensaio de cópia e restauro num bucket de teste com dados fictícios. Verificar espaço em `/run` para pelo menos duas vezes o arquivo e a margem necessária ao SQLite. Se a memória temporária for insuficiente, adaptar o armazenamento privado e a limpeza antes da ativação.
6. Com a versão validada em `current`, instalar e ensaiar as unidades na VPS. Usar privilégios administrativos apenas para instalar e gerir as unidades.

```sh
cd /opt/mailtobills/current
install -m 644 ops/mailtobills-*.service ops/mailtobills-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl start mailtobills-backup.service
systemctl start mailtobills-status.service
systemctl enable --now mailtobills-backup.timer mailtobills-status.timer
systemctl list-timers 'mailtobills-*'
```

Às 05:30 UTC, o serviço copia as bases e os originais referenciados, elimina as sessões da cópia e verifica integridade, referências e resumos. O Restic cifra o conteúdo antes de o transferir. O serviço recupera o identificador exato recebido, compara o resultado, lê o repositório com `check --read-data` e só então aplica a [retenção](https://restic.readthedocs.io/en/stable/060_forget.html) das últimas 14 cópias do grupo dedicado. São 14 execuções, não um prazo garantido de 14 dias. A leitura completa consome tráfego. Rever custos, tempo e capacidade antes da ativação.

Às 09:00 UTC, a segunda unidade falha se a última tentativa ficou por verificar ou se não houve sucesso nas últimas 30 horas. Inspecionar `systemctl --failed` e `journalctl -u mailtobills-backup -u mailtobills-status`. Ligar estas falhas à monitorização do operador e verificar a ausência de sinal fora da VPS. Não há notificações externas configuradas. Numa falha, preservar o repositório e inspecionar acesso, espaço, última etapa e integridade antes de repetir. Não inicializar de novo nem executar limpeza manual para contornar erros.

### Recuperação externa

Num anfitrião isolado, disponibilizar a mesma versão de código, o acesso ao bucket e a palavra-passe guardada fora da VPS. Carregar as variáveis de `restic.env`. Escolher o identificador completo de um ponto anterior ao incidente. Não usar uma pasta que contenha dados.

```sh
umask 077
export MTB_BACKUP_STATE="$(mktemp -d)"
node scripts/backup.ts list
node scripts/backup.ts restore "$ID_COMPLETO" "$DESTINO_NOVO"
MTB_HOME="$DESTINO_NOVO/data" node scripts/snapshot.ts
```

Conferir a impressão digital com `summary.json`, as contagens, zero sessões, os PDFs e os registos de cada conta. As instruções de eliminação posteriores à cópia devem ficar num registo operacional separado e ser reaplicadas antes da abertura. Confirmar as listas de acesso vigentes e nunca arrancar outra instância com o mesmo correio. Na VPS, suspender os temporizadores e as escritas, parar conector e aplicação, reservar a pasta anterior para reversão e trocar apenas `data` pela candidata verificada. Confirmar proprietário e permissões, reiniciar, exigir códigos novos e testar o isolamento. Validar o próximo ciclo de cópia e remover as pastas temporárias privadas. A recuperação de mensagens posteriores depende da disponibilidade no Resend e da origem dos documentos.
