# Hospedar o RyansGym gratuitamente

O RyansGym roda em uma única VM com Docker. O banco SQLite já fica em `./data/` no disco da VM. Na configuração de hospedagem, o Caddy recebe o tráfego público e obtém e renova o certificado HTTPS automaticamente. [HTTPS automático no Caddy](https://caddyserver.com/docs/automatic-https).

## Preparar a VM e o domínio

1. Na região principal da sua conta Oracle Cloud, crie uma VM Linux com IPv4 público. Use a imagem Ubuntu e a forma **VM.Standard.A1.Flex** com **1 OCPU e 6 GB de RAM**, dentro da cota Always Free. Um disco de inicialização de 50 GB é suficiente. Confira no console se a VM e o disco estão dentro da cota gratuita. A capacidade depende da região e a Oracle pode recolher VMs ociosas, por isso mantenha um backup fora da VM. [Recursos Always Free da Oracle](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).
2. Libere entrada TCP nas portas **80** e **443** nas regras da rede da Oracle e no firewall da VM. Mantenha o SSH permitido para o seu acesso administrativo.
3. Aponte um registro **A** para o IPv4 público da VM. Você pode usar um domínio seu ou criar um subdomínio gratuito no [Duck DNS](https://www.duckdns.org/about.jsp).
4. Instale o Docker Engine com o plugin Compose **2.24.4 ou superior** e coloque o código do projeto na VM. [Instalação do Docker no Ubuntu](https://docs.docker.com/engine/install/ubuntu/).

## Subir o app

Na raiz do repositório, execute `mkdir -p data && chmod 700 data`. Se você já usa o RyansGym, pare a instância anterior e copie a pasta `data/` inteira para a VM antes de iniciar esta instância.

Crie ou edite o arquivo `.env` na raiz do projeto. Troque o domínio pelo seu, sem `https://` ou barra final. Use os valores de `id -u` e `id -g` nas duas últimas linhas para que o contêiner possa gravar na pasta `data/`.

```dotenv
RYANSGYM_DOMAIN=seu-subdominio.duckdns.org
RYANSGYM_UID=1000
RYANSGYM_GID=1000
```

Com o DNS apontando para a VM, execute:

```sh
docker compose -f compose.yaml -f compose.hosting.yaml up -d --build
docker compose -f compose.yaml -f compose.hosting.yaml ps
curl -fsS https://seu-subdominio.duckdns.org/api/health
```

A última chamada deve retornar `{"status":"ok"}`. Abra o domínio no navegador e crie sua conta. No iPhone, abra no Safari e escolha **Compartilhar → Adicionar à Tela de Início**.

O cadastro fica aberto a quem tem acesso à URL. As funções opcionais de IA só precisam de `AI_API_KEY` ou `GEMINI_API_KEY` se você for usá-las. Quando configuradas, as chaves são usadas nas solicitações de todas as contas autenticadas.

## Atualizar e fazer backup

Para aplicar uma nova versão, atualize o código na VM e repita o comando `up -d --build`. A pasta `data/` mantém as contas e os registros entre recriações do contêiner. Para acompanhar os logs, use `docker compose -f compose.yaml -f compose.hosting.yaml logs -f`.

Para copiar o banco com segurança, pare o serviço durante o backup:

```sh
docker compose -f compose.yaml -f compose.hosting.yaml stop ryansgym
(umask 077 && tar -czf "ryansgym-data-$(date +%Y%m%d-%H%M%S).tar.gz" data)
docker compose -f compose.yaml -f compose.hosting.yaml start ryansgym
```

Guarde o arquivo fora da VM. Para restaurar em uma nova VM, extraia o arquivo na raiz do projeto antes de subir o app e confira se a pasta `data/` e seus arquivos pertencem ao usuário configurado no `.env`.
