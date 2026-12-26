# Operação do Arquivo

O serviço vive na VPS da Boomich em `/opt/mailtobills`, como projeto Compose `mailtobills`. O túnel gerido `mtb-arquivo` da Cloudflare liga exclusivamente `arquivo.mailtobills.com` a `http://arquivo:4317`. A última regra devolve 404. Só o conector e a aplicação partilham a rede do projeto. Nenhuma porta é publicada. O Caddy e os serviços anteriores são independentes.

O modo alojado exige `MTB_PUBLIC_ORIGIN` com HTTPS, Host correspondente e o protocolo indicado pelo túnel. **Mantém o processo inacessível a ligações diretas**. O cookie é exclusivo do domínio, Secure, HttpOnly e SameSite Strict. Há um processo de aplicação, uma base SQLite por conta e códigos temporários em memória. Pede outro código se o processo reiniciar durante a entrada.

## Estado privado

- `data/` contém SQLite e os originais, fora da imagem e dos diretórios de versões. O Compose recusa arrancar se faltar a pasta. O diretório pertence ao uid 1000, com modo 700. Os ficheiros usam 600.
- `config/app/correio.env` contém `RESEND_API_KEY`, `MTB_OWNER`, o remetente adicional verificado em `MTB_OWNER_SENDER` e, durante a transição, `MTB_PREVIOUS_DOMAIN` com o antigo subdomínio do Resend. `config/app/gemini.env` contém `GEMINI_API_KEY`. O conector recebe apenas `config/connector`, com o token do túnel. Fornece os ficheiros por SSH e monta-os em modo de leitura. Nunca coloques as chaves na imagem, no controlo de versões ou na linha de comandos.
- O Resend usa o subdomínio `in.mailtobills.com` para envio e receção. Os registos de email desse subdomínio seguem os valores do painel do Resend. Mantém o MX de `mailtobills.com` inalterado. A consulta inclui o endereço anterior do titular quando configurado. A verificação do remetente e do destinatário também se aplica a esse endereço.
- A instalação não cria backups externos automáticos. A cópia no Mac corresponde ao momento da migração. Para uma cópia posterior, com uma única conta, usa o procedimento abaixo antes de operações sobre os dados.

## Publicar uma versão

Na raiz do rebuild, usa um commit limpo para o código e os recursos da versão. O Elyx e o compilador ficam no Mac. Só os recursos usados em execução, o código de servidor, as dependências de produção e os ficheiros de lançamento seguem para a VPS. Define `DEPLOY_HOST` como o destino SSH autorizado na rede privada e verifica a chave do servidor.

```sh
set -eo pipefail
pnpm install --frozen-lockfile
pnpm test
rev=$(git rev-parse HEAD)
git diff --exit-code HEAD -- src poc/fields.ts poc/pdf.ts design/resources design/tokens scripts package.json pnpm-lock.yaml pnpm-workspace.yaml Dockerfile .dockerignore compose.yaml
COPYFILE_DISABLE=1 tar --no-xattrs -cf - Dockerfile .dockerignore compose.yaml package.json pnpm-lock.yaml pnpm-workspace.yaml src/*.ts src/web/*.html poc/fields.ts poc/pdf.ts scripts/snapshot.ts design/resources/assets/*.{png,svg,txt} design/resources/fonts/*.{woff2,txt} dist/app.js dist/login.js dist/app.css |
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
ln -sfn "releases/$rev" /opt/mailtobills/current
```

Para suspender o acesso público, para apenas o serviço `connector` neste projeto. Confirmar sempre a página de entrada, a rejeição de um pedido sem sessão, a receção e os dados da conta. Não imprimir sessões, emails, códigos ou PDFs nos relatórios.

## Cópia e restauro do titular

Com a imagem em execução, cria um diretório de cópia privado, fora da pasta de dados, e executa o utilitário da mesma imagem. Para uma mudança definitiva, para as escritas na origem antes da cópia. O utilitário usa a API de backup do SQLite, remove sessões na cópia, verifica integridade, referências e bytes de todos os originais e calcula um resumo dos registos. Recusa arquivos com convidados e destinos que já existam.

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
