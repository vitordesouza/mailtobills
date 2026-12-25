# Operação do Arquivo

O serviço vive na VPS da Boomich em `/opt/mailtobills`, como projeto Compose `mailtobills`. O túnel gerido `mtb-arquivo` da Cloudflare liga exclusivamente `arquivo.mailtobills.com` a `http://arquivo:4317`. A última regra devolve 404. Só o conector e a aplicação partilham a rede do projeto. Nenhuma porta é publicada. O Caddy e os serviços anteriores são independentes.

O modo alojado exige `MTB_PUBLIC_ORIGIN` com HTTPS, Host correspondente e o protocolo indicado pelo túnel. **Mantém o processo inacessível a ligações diretas**. O cookie é exclusivo do domínio, Secure, HttpOnly e SameSite Strict. Há um processo de aplicação, uma base SQLite por conta e códigos temporários em memória. Pede outro código se o processo reiniciar durante a entrada.

## Estado privado

- `data/` contém SQLite e os originais, fora da imagem e dos diretórios de versões. O Compose recusa arrancar se faltar a pasta. O diretório pertence ao uid 1000, com modo 700. Os ficheiros usam 600.
- `config/app/correio.env` contém `RESEND_API_KEY`, `MTB_OWNER`, o remetente adicional verificado em `MTB_OWNER_SENDER` e, durante a transição, `MTB_PREVIOUS_DOMAIN` com o antigo subdomínio do Resend. `config/app/gemini.env` contém `GEMINI_API_KEY`. O conector recebe apenas `config/connector`, com o token do túnel. Fornece os ficheiros por SSH e monta-os em modo de leitura. Nunca coloques as chaves na imagem, no controlo de versões ou na linha de comandos.
- O Resend usa o subdomínio `in.mailtobills.com` para envio e receção. Os registos de email desse subdomínio seguem os valores do painel do Resend. Mantém o MX de `mailtobills.com` inalterado. A consulta inclui o endereço anterior do titular quando configurado. A verificação do remetente e do destinatário também se aplica a esse endereço.
- A instalação não cria backups externos automáticos. A cópia no Mac corresponde ao momento da migração. O utilitário desta versão inclui todas as contas. A ativação externa é separada da publicação do site.

## Preparar a beta privada

Esta versão mantém a autenticação em `/` e `/#conta`. Acrescenta `/exemplo` e `/privacidade` no mesmo serviço, com a diretiva de não indexação. Não alterar o domínio principal, o site anterior, a sua caixa de correio nem os registos de DNS. A receção automática não constitui uma autorização de leitura.

Antes de admitir documentos reais de convidados, validar no ambiente de destino os pontos seguintes.

- **Dados pessoais.** Rever [o texto público](src/web/privacy.html), a identificação e o contacto do responsável, finalidades e fundamentos jurídicos, direitos, condições de subcontratação, transferências, locais de tratamento, prazos e eliminação. Confirmar o plano, a retenção e o modo de receção do [Resend](https://resend.com/security/gdpr). Usamos a API [Receiving](https://resend.com/docs/api-reference/emails/retrieve-received-email). O produto Inboxes tem regras próprias. Rever também o alojamento e a [Cloudflare](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/). Um pedido de leitura na interface não resolve por si só estas questões. Consultar os artigos 13.º e 14.º do [RGPD](https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX%3A32016R0679). Só publicar um endereço de contacto confirmado e adicionar pedidos de convite com um canal acompanhado.
- **Google.** Para a beta manual, deixar `MTB_GEMINI_GUESTS` e `MTB_GEMINI_PAID` por definir. O arquivo, o preenchimento manual e a exportação funcionam sem autorizar leituras. Para disponibilizar a leitura aos convidados, seguir as verificações abaixo.
- **Recuperação.** Ativar o destino privado aprovado, ensaiar o restauro isoladamente, verificar o alarme de falha e atualizar a secção sobre cópias na página de privacidade antes de abrir o acesso. Confirmar que os pedidos de eliminação são reaplicados em caso de restauro. Retirar o email das listas só suspende o acesso. Não existe eliminação automática de uma conta.

### Contacto para privacidade e convites

A [política do serviço anterior](https://mailtobills.com/privacy) indica `support@mailtobills.com`. Na verificação de 25 de dezembro de 2026, esse endereço não tinha uma regra ativa na Cloudflare e a regra geral estava desligada. O endereço publicado não basta para concluir que os pedidos chegam.

Antes de o usar no Arquivo, confirmar quem acompanha os pedidos. Com autorização para alterar o correio, criar apenas a [regra de encaminhamento](https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/) para esse endereço e um destino verificado. Preservar as regras existentes, o MX e o subdomínio do Resend. Verificar receção e remetente da resposta com uma mensagem fictícia autorizada. [Responder diretamente da caixa de destino pode revelar esse endereço](https://developers.cloudflare.com/email-service/reference/postmaster/). Não solicitar PDFs ou códigos de acesso por este canal.

### Verificar o Gemini para convidados em Portugal

1. Limitar o acesso à leitura a profissionais adultos. [Portugal é uma região disponível](https://ai.google.dev/gemini-api/docs/available-regions). Os [termos da API](https://ai.google.dev/gemini-api/terms#use-restrictions) exigem o serviço pago para disponibilizar a aplicação a utilizadores no Espaço Económico Europeu, mesmo que o convite seja gratuito. A regra europeia sobre o tratamento de dados na quota gratuita não dispensa este requisito.
2. No [AI Studio](https://aistudio.google.com/api-keys), identificar o projeto da chave usada pela instalação. Confirmar no [projeto](https://aistudio.google.com/projects) que está associado a uma conta Cloud Billing ativa. Se houver acesso administrativo por linha de comandos, `gcloud billing projects describe "$PROJECT_ID" --format='value(billingEnabled)'` deve devolver `True` para esse mesmo projeto. Registar o resultado e a data em privado, sem copiar chaves. A mera existência da chave e a variável `MTB_GEMINI_PAID` não demonstram o estado da faturação.
3. Rever o [acordo de tratamento](https://business.safety.google/processorterms/) e as transferências. No serviço pago, os [termos](https://ai.google.dev/gemini-api/terms#data-use-paid) excluem o uso normal de pedidos e respostas para melhorar os produtos da Google. A Google admite processamento temporário fora do EEE. Para [monitorização de abusos](https://ai.google.dev/gemini-api/docs/usage-policies), indica retenção de 55 dias e possível revisão de conteúdo sinalizado.
4. Verificar no [AI Studio](https://aistudio.google.com/logs) se o registo de conteúdo de `generateContent` está desligado. A Google ativa-o por omissão nos projetos criados a partir de 26 de outubro de 2026. A aplicação envia [`store: false` por pedido](https://ai.google.dev/gemini-api/docs/logs-datasets#request-logging), independentemente da configuração do projeto. Esta escolha não elimina o controlo de abusos nem o histórico anterior. Não incluir dados de clientes em conjuntos de dados, partilhas ou comentários à Google. Consultar a [política de registos](https://ai.google.dev/gemini-api/docs/logs-policy).
5. Ensaiar com contas fictícias e respostas simuladas. Um envio real à Google precisa de autorização própria. Só após as verificações anteriores, autorizar individualmente os endereços conforme o [README](README.md). Repetir a verificação ao mudar de projeto ou chave. Se a faturação deixar de estar confirmada, remover a declaração e a lista de leitura e reiniciar a aplicação.

## Publicar uma versão

Na raiz do rebuild, usa um commit limpo para o código e os recursos da versão. O Elyx e o compilador ficam no Mac. Só os recursos usados em execução, o código de servidor, as dependências de produção e os ficheiros de lançamento seguem para a VPS. Define `DEPLOY_HOST` como o destino SSH autorizado na rede privada e verifica a chave do servidor.

```sh
set -eo pipefail
pnpm install --frozen-lockfile
pnpm test
rev=$(git rev-parse HEAD)
git diff --exit-code HEAD -- src poc/fields.ts poc/pdf.ts design/resources design/tokens scripts ops package.json pnpm-lock.yaml pnpm-workspace.yaml Dockerfile .dockerignore compose.yaml
COPYFILE_DISABLE=1 tar --no-xattrs -cf - Dockerfile .dockerignore compose.yaml package.json pnpm-lock.yaml pnpm-workspace.yaml src/*.ts src/web/*.html poc/fields.ts poc/pdf.ts scripts/snapshot.ts scripts/backup.ts ops/mailtobills-*.{service,timer} design/resources/assets/*.{png,svg,txt} design/resources/fonts/*.{woff2,txt} dist/app.js dist/login.js dist/app.css dist/example/{index.html,tour.js,folheto.pdf,fatura.jpg,recibo.jpg,folheto.jpg,2026-01-001.pdf,2026-01-002.pdf,2026-01.zip} |
  ssh "$DEPLOY_HOST" "set -eu; cd /opt/mailtobills/releases; mkdir -m700 $rev; cd $rev; tar -xf -; export GIT_SHA=$rev; docker compose config --quiet; docker compose build arquivo"
```

Na VPS, define `rev` com o mesmo identificador de commit e ativa a versão após validar a imagem. Em caso de falha, conserva os dados e volta à versão anterior compatível através da mesma sequência com o identificador anterior. Uma alteração de esquema incompatível exige restaurar uma cópia correspondente antes de voltar.

```sh
set -eu
cd "/opt/mailtobills/releases/$rev"
export GIT_SHA="$rev"
docker compose up -d --wait --wait-timeout 90
docker compose ps
curl -fsS https://arquivo.mailtobills.com/ | grep 'Entrar no Arquivo'
curl -fsS https://arquivo.mailtobills.com/exemplo | grep 'Ver um exemplo'
curl -fsS https://arquivo.mailtobills.com/privacidade | grep 'Privacidade no Arquivo'
ln -sfn "releases/$rev" /opt/mailtobills/current
```

Para suspender o acesso público, para apenas o serviço `connector` neste projeto. Confirmar sempre a página de entrada, a rejeição de um pedido sem sessão, a receção e os dados da conta. Não imprimir sessões, emails, códigos ou PDFs nos relatórios.

## Cópia local de todas as contas

Com a imagem em execução, cria um diretório de cópia privado, fora da pasta de dados, e executa o utilitário da mesma imagem. Para uma mudança definitiva, para as escritas na origem antes da cópia. O utilitário usa a API de backup do SQLite, remove sessões na cópia, verifica integridade, referências e bytes de todos os originais e calcula um resumo dos registos. O registo do titular determina quais as pastas de convidados, mesmo de contas suspensas. A consistência é por base. Para um corte simultâneo, suspende as escritas em todas. O destino tem de ser novo. Uma cópia local contém dados em claro. Protege-a e elimina-a quando deixar de ser necessária.

```sh
cd /opt/mailtobills
umask 077
mkdir -p snapshots
rev=$(basename "$(readlink current)")
docker run --rm --network none --read-only --cap-drop=ALL \
  -v "$PWD/data:/data:ro" -v "$PWD/snapshots:/snapshots" -e MTB_HOME=/data \
  "mailtobills:$rev" node scripts/snapshot.ts "/snapshots/$(date -u +%Y%m%dT%H%M%SZ)"
```

Guarda a cópia em armazenamento privado. Para restaurar, valida a pasta candidata com a mesma imagem, montando-a em `/data:ro` e executando `node scripts/snapshot.ts` sem argumento com `MTB_HOME=/data`. Confere contagens, resumo e zero sessões. Para a aplicação e o conector, conserva a pasta atual sob outro nome, move a candidata para `data` e reativa os serviços. Usa o mesmo titular e chave de domínio do Resend. O restauro não reativa sessões anteriores.

## Cópia externa automática

A solução preparada usa um [repositório Restic por SFTP](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html), dedicado ao Arquivo e fora da VPS. A infraestrutura existente prevê SFTP e B2, com cópias desligadas por omissão. O plano existente para outras aplicações não inclui este diretório. A ligação local do Mac ao OneDrive não confirma disponibilidade, contrato ou permissão para o usar com documentos de clientes. Não foram usados destinos reais. Este utilitário aceita apenas SFTP. Não reutilizar credenciais de sincronização pessoal na VPS.

**Escolha do destino.** A opção com menor alteração ao código é uma [Storage Box com SFTP](https://www.hetzner.com/storage/storage-box/) na Alemanha ou na Finlândia. Para reduzir custos fixos na beta, a alternativa proposta é o [R2 Standard](https://developers.cloudflare.com/r2/pricing/) da Cloudflare. A franquia mensal inclui 10 GB-mês, um milhão de operações de classe A e dez milhões de classe B por conta. Acima desses limites há cobrança. Em 25 de dezembro de 2026 o R2 estava desativado nesta conta.

Se for escolhido o R2, adaptar o utilitário ao protocolo S3 antes de ativar as unidades abaixo. Usar um bucket privado exclusivo com [restrição de jurisdição UE](https://developers.cloudflare.com/r2/reference/data-location/#jurisdictional-restrictions), [endpoint europeu e credenciais limitadas ao bucket](https://developers.cloudflare.com/r2/api/tokens/). Preservar a cifra Restic antes do envio e uma chave de recuperação fora da VPS. Ensaiar primeiro com três contas fictícias. Um ensaio S3 local não confirma a região, a faturação, as permissões nem a recuperação no destino real.

### Ensaio sem rede nem contas reais

Com Node 24, Restic (ensaiado com 0.20.0) e o servidor SFTP do OpenSSH disponíveis, executar na raiz.

```sh
MTB_TEST_RESTIC=1 pnpm test
```

O teste cria um repositório descartável e substitui apenas o transporte SSH pelo processo local `sftp-server`. Guarda e recupera três contas fictícias, compara PDFs byte a byte, mensagens, registos e sessões, testa retenção, permissões, falta de originais, chave errada e atraso. Não valida o par de chaves SSH, a rede externa, o calendário do sistema nem o espaço disponível na VPS.

### Ativação pelo operador após aprovação

1. Confirmar destino, localização, retenção, possibilidade de eliminação e acesso de recuperação. Criar uma conta SFTP exclusiva, limitada ao repositório, e verificar a chave pública do servidor por um segundo canal. A conta de escrita pode apagar cópias. Avaliar proteção contra eliminação no destino e guardar as credenciais de recuperação fora da VPS.
2. Instalar no anfitrião Linux Node 24.22.2 em `/usr/bin/node`, Restic, OpenSSH e systemd. O serviço de cópias lê SQLite com Node, sem carregar a aplicação nem depender de módulos npm. Verificar sob o uid 1000 a travessia das pastas da versão, a leitura de `data` e das credenciais. Manter a configuração externa em `/opt/mailtobills/config/backup` (700), separada de `config/app` e do conector. A chave SSH, a palavra-passe aleatória do Restic e a configuração usam 600. As credenciais do correio, da Google e do túnel não entram na cópia. Conservar ou recriar essas credenciais em separado.
3. Definir o alias `mtb-copias` num ficheiro de configuração do cliente SSH em `/etc/ssh/ssh_config.d/` com HostName, User e Port aprovados, `BatchMode yes`, `IdentitiesOnly yes`, `StrictHostKeyChecking yes`, `IdentityFile` e `UserKnownHostsFile` absolutos sob a pasta privada. O serviço não tem acesso a pastas pessoais. Confirmar a ligação sem interação antes da instalação.
4. Criar `restic.env` com as duas linhas seguintes, ajustando o caminho remoto. A palavra-passe fica num ficheiro próprio, sem argumentos ou valores secretos na unidade.

```dotenv
RESTIC_REPOSITORY=sftp:mtb-copias:/arquivo
RESTIC_PASSWORD_FILE=/opt/mailtobills/config/backup/password
```

5. Como utilizador da cópia, carregar as duas variáveis numa sessão privada. Executar `restic init` **só num destino novo**. Para um repositório existente, confirmar primeiro a identidade e o acesso com `restic snapshots`. As unidades criam pastas privadas em `/var/lib` para o estado e em `/run` para a cópia e o restauro temporários. Verificar espaço para pelo menos duas vezes o arquivo e a margem necessária ao SQLite. Se a memória temporária for insuficiente, adaptar o armazenamento de trabalho privado e a sua limpeza antes da ativação.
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

Num anfitrião isolado, disponibilizar a mesma versão de código, o acesso SFTP e a palavra-passe guardada fora da VPS. Carregar as duas variáveis de `restic.env`. Escolher o identificador completo de um ponto anterior ao incidente. Não usar uma pasta que contenha dados.

```sh
umask 077
export MTB_BACKUP_STATE="$(mktemp -d)"
restic snapshots --host mailtobills --tag arquivo --json
node scripts/backup.ts restore "$ID_COMPLETO" "$DESTINO_NOVO"
MTB_HOME="$DESTINO_NOVO/data" node scripts/snapshot.ts
```

Conferir a impressão digital com `summary.json`, as contagens, zero sessões, os PDFs e os registos de cada conta. As instruções de eliminação posteriores à cópia devem ficar num registo operacional separado e ser reaplicadas antes da abertura. Confirmar as listas de acesso vigentes e nunca arrancar outra instância com o mesmo correio. Na VPS, suspender os temporizadores e as escritas, parar conector e aplicação, reservar a pasta anterior para reversão e trocar apenas `data` pela candidata verificada. Confirmar proprietário e permissões, reiniciar, exigir códigos novos e testar o isolamento. Validar o próximo ciclo de cópia e remover as pastas temporárias privadas. A recuperação de mensagens posteriores depende da disponibilidade no Resend e da origem dos documentos.
