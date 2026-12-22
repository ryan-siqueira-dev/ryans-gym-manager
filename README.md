# RyansGym

Web app pessoal para acompanhar treinos, metas de alimentação e peso. A interface é em português e foi desenhada para o iPhone.

## Rodar localmente

Com Node.js 26, execute `npm ci`, `npm run build` e `npm start`. Abra [localhost:3000](http://localhost:3000). Crie uma conta na tela inicial. O SQLite guarda as contas e os registros no servidor.

Para verificar os tipos, gerar os arquivos React e executar os testes, use `npm test`.

## Rodar com Docker

Com Docker e o plugin Docker Compose, execute na pasta do projeto:

```sh
mkdir -p data
docker compose up -d --build
```

Abra [localhost:3000](http://localhost:3000). No iPhone, na mesma rede, abra `http://IP-DO-COMPUTADOR:3000`. Por padrão, a porta fica acessível na rede local. Para limitar o acesso ao computador ou a um proxy local, defina `RYANSGYM_HOST=127.0.0.1`.

O contêiner usa o SQLite de `data/gym-manager.sqlite`. Se estiver migrando da execução com Node, pare o processo anterior antes de subir o contêiner. As contas e os registros ficam na pasta `data/` quando o contêiner é reconstruído ou removido. Faça backup dessa pasta com o serviço parado.

Se a porta 3000 estiver ocupada por outro serviço, use `RYANSGYM_PORT=3001 docker compose up -d --build` e abra a porta 3001. No Linux, se o usuário do computador tiver UID ou GID diferente de 1000, use `RYANSGYM_UID=$(id -u) RYANSGYM_GID=$(id -g) docker compose up -d --build` para permitir a gravação no banco.

Para acompanhar os logs, use `docker compose logs -f ryansgym`. Para parar e remover o contêiner, use `docker compose down`. Se usar estimativas com IA, configure `AI_API_KEY` no ambiente ou em um arquivo `.env` na pasta do projeto.

## Hospedar na Vercel com Supabase

Para uso pessoal, o [plano Hobby da Vercel](https://vercel.com/docs/plans/hobby) hospeda a interface e a API. O Postgres do Supabase guarda as contas, sessões e registros em um esquema privado.

1. Em um projeto Supabase dedicado, aplique [db/schema.sql](db/schema.sql) com acesso administrativo.
2. Crie uma credencial Postgres de aplicação com acesso ao esquema `ryansgym`. Conceda `SELECT, INSERT` em `users`, `SELECT, INSERT, DELETE` em `sessions`, `SELECT, INSERT, UPDATE` em `user_state`, `SELECT, INSERT, UPDATE, DELETE` em `push_subscriptions` e `notification_preferences`, `SELECT, INSERT, DELETE` em `notification_deliveries`, `SELECT, INSERT, UPDATE` em `notification_conflicts` e `USAGE` na sequência de usuários.
3. Na Vercel, defina `DATABASE_URL` como variável sensível de produção com a [URL do pool em modo transação](https://supabase.com/docs/guides/database/connecting-to-postgres). Use a URL sem parâmetros TLS e configure `DATABASE_CA` com o [certificado CA oficial do Supabase](https://supabase.com/docs/guides/platform/ssl-enforcement), em formato PEM.
4. Aplique também as tabelas atuais de `db/schema.sql` para notificações. Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` no servidor. Gere um par VAPID com `npx web-push generate-vapid-keys` e use um endereço `mailto:` de suporte como assunto. Configure `CRON_SECRET` como segredo aleatório.
5. Configure um agendador externo para chamar `GET /api/notifications/dispatch` a cada cinco minutos com `Authorization: Bearer <CRON_SECRET>`. A Vercel Hobby permite apenas uma execução diária, então este endpoint não é cadastrado em `vercel.json`. Você pode usar Supabase Cron com Vault ou um agendador compatível. Os lembretes são enviados na janela de cinco minutos após o horário escolhido.
6. Faça o deploy com `vercel --prod`. Abra a URL HTTPS no Safari, adicione o RyansGym à Tela de Início e abra o ícone instalado. Em **Notificações**, ative o push e escolha categorias e horários.

## Hospedar numa VM com Docker

O [guia de hospedagem](deploy/README.md) mostra como subir o app numa VM Oracle Cloud Always Free com HTTPS automático e disco persistente para o SQLite.

## Usar no iPhone

Abra a URL HTTPS da sua instalação no Safari e escolha **Compartilhar → Adicionar à Tela de Início**. A mesma conta acessa os registros de qualquer aparelho conectado a essa URL.

As notificações push no iPhone exigem que o app esteja instalado na Tela de Início e que você aceite a permissão. O servidor guarda uma inscrição push por conta, então ativar em outro aparelho substitui a inscrição anterior. Sair remove a inscrição e mantém as preferências da conta. Em instalações com SQLite, as tabelas são criadas automaticamente. Em Postgres, aplique `db/schema.sql` antes de ativar o recurso. Login e logout continuam disponíveis se as tabelas ainda não tiverem sido aplicadas.

## Uso offline

Depois de entrar com conexão e carregar o app uma vez, abra-o pelo mesmo ícone no iPhone. Os registros ficam no IndexedDB, separados por conta. O app guarda rascunhos e preferências de navegação no armazenamento local. Ao sair, o acesso local é bloqueado. Volte a entrar na mesma conta para recuperar as pendências. Use em um aparelho pessoal e evite apagar os dados do site antes da sincronização.

Se o app estiver fechado quando a internet voltar, abra-o para sincronizar. O botão Sincronizar tenta novamente. Se dois aparelhos editarem o mesmo campo, confira as duas versões antes de escolher. O calendário segue o fuso de São Paulo.

Sem internet, use os catálogos locais ou informe os valores manualmente. Produtos novos ficam pendentes até a consulta por código de barras. Revise dados incompletos antes de contabilizá-los. A estimativa por IA e a análise de fotos exigem conexão.

## Composição das refeições

Digite o nome do alimento e selecione o preparo correspondente. O catálogo local reúne dados da [TACO, 4ª edição (NEPA/Unicamp, 2011)](https://nepa.unicamp.br/tabela-brasileira-de-composicao-de-alimentos-4a-edicao/) e uma seleção da [TBCA](https://www.tbca.net.br/). A busca funciona sem IA e a porção é calculada a partir dos valores por 100 g. O formulário indica a fonte de cada alimento. Para alimentos fora do catálogo, preencha os valores da porção pelo rótulo.

Para regenerar os dados da TACO, execute `python3 scripts/import-taco.py` na raiz do projeto. O script baixa a planilha oficial e inclui as entradas com valores numéricos de calorias, carboidratos, proteínas e lipídios.

Para alimentos embalados, abra o leitor de código de barras no registro da refeição. Aponte a câmera para as barras, selecione uma imagem do código ou digite o número impresso na embalagem. A câmera ao vivo requer HTTPS ou localhost. O app procura o código nos favoritos da sua conta e, se necessário, consulta o [Open Food Facts](https://world.openfoodfacts.org/).

Se o produto estiver ausente ou incompleto, preencha os dados pelo rótulo ou use **Analisar foto da embalagem**. Tire uma foto nítida com o nome do produto e a tabela nutricional ou selecione uma da galeria. Essa foto é enviada ao Gemini. Confira os dados e informe os gramas consumidos. Ao salvar a refeição, o produto identificado pelo código fica nos favoritos para a próxima leitura.

Use **Salvar produto nos favoritos** para cadastrar o produto analisado e sua porção na sua conta. Em **Favoritos**, selecione um item para preencher o formulário. Ao mudar os gramas, o app recalcula os nutrientes.

Configure `GEMINI_API_KEY` no ambiente do servidor ou em um arquivo `.env` na pasta do projeto. O Docker Compose e `npm start` carregam esse arquivo. Na Vercel, cadastre a chave como variável sensível de produção e faça um novo deploy. O modelo padrão é `gemini-3.1-flash-lite`. Use `GEMINI_MODEL` para selecionar outro modelo Gemini compatível com imagens e saída JSON.

Se desejar usar a estimativa por IA, configure a variável de ambiente `AI_API_KEY` no servidor para habilitar **Estimar com IA**. A chave fica no servidor. O alimento e as gramas informados são enviados ao provedor para sugerir os valores da porção. Você revisa esses valores antes de registrar a refeição.

## Importar JSON

Na aba **Treino**, selecione um ou mais arquivos `.json` para montar uma semana. Cada dia pode aparecer uma única vez no conjunto. Se houver conflito ou arquivo inválido, corrija a seleção e tente novamente. Revise os dias antes de aplicar. Na aba **Dieta**, selecione um arquivo por vez.

Você pode importar um dia avulso, uma lista de dias ou uma ficha semanal. Por exemplo, esta lista programa um exercício na segunda e descanso no sábado.

```json
[
  {"dia":"Segunda","tipo":"Push","exercicios":[{"nome":"Supino reto","series":3,"repeticoes":{"min":8,"max":10}}]},
  {"dia":"Sábado","tipo":"Descanso","exercicios":[]}
]
```

O treino também aceita o formato em português, com `semana`, `dia`, `exercicios`, `nome`, `series` e `repeticoes`. Indique intervalos com `{"min":8,"max":12}` e dias livres com `"descanso":true`. Dias de descanso importados substituem o treino programado nesses dias.

Outra opção é usar `treinos` no lugar de `semana`, com intervalos como `"repeticoes":"8-12"` e os dias livres em `"descanso":{"dias":["Sábado","Domingo"]}` na raiz do JSON. Ao confirmar, os dias livres indicados ficam sem exercícios. Dias omitidos mantêm a programação anterior. A importação salva apenas os dias, exercícios, séries e repetições.

Exemplo de treino. Os dias vão de 0 (domingo) a 6 (sábado).

```json
{"days":[{"day":1,"exercises":[{"name":"Supino reto","sets":3,"reps":10}]}]}
```

Exemplo de metas diárias de dieta. Informe calorias em kcal e macros em gramas.

```json
{"kcal":2000,"carbs":200,"protein":140,"fat":60}
```

A dieta também aceita planos com `calorias_diarias_kcal` e `macronutrientes_diarios_aproximados_g` contendo `carboidratos`, `proteinas` e `gorduras`. Apenas as metas são importadas.
