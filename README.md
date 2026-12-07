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

## Usar no iPhone

Hospede o processo Node em um servidor com HTTPS e disco persistente. Mantenha todos os acessos apontando para a mesma instância e inclua o banco SQLite nos backups do servidor. Abra a URL no Safari e escolha **Compartilhar → Adicionar à Tela de Início**. A mesma conta acessa os registros de qualquer aparelho conectado a essa URL.

## Composição das refeições

Busque o alimento na tabela brasileira e selecione o preparo correspondente. A composição da porção é calculada a partir dos valores por 100 g, com a fonte indicada no formulário. Para alimentos fora do catálogo, preencha os valores da porção pelo rótulo.

Para alimentos embalados, toque em **Analisar foto da embalagem** no registro da refeição. Tire uma foto nítida com o nome do produto e a tabela nutricional ou selecione uma da galeria. A foto é enviada ao Gemini. Confira os campos extraídos e preencha pelo rótulo os dados que ficaram em branco.

Use **Salvar produto nos favoritos** para cadastrar o produto analisado e sua porção na sua conta. Em **Favoritos**, selecione um item para preencher o formulário. Ao mudar os gramas, o app recalcula os nutrientes.

Configure `GEMINI_API_KEY` no ambiente do servidor ou em um arquivo `.env` na pasta do projeto para o Docker Compose. A chave fica no servidor. Use `GEMINI_MODEL` para selecionar outro modelo Gemini compatível com imagens e saída JSON.

Se desejar usar a estimativa por IA, configure a variável de ambiente `AI_API_KEY` no servidor para habilitar **Estimar com IA**. A chave fica no servidor. O alimento e as gramas informados são enviados ao provedor para sugerir os valores da porção. Você revisa esses valores antes de registrar a refeição.

## Importar JSON

Selecione um arquivo `.json` na aba **Treino** ou **Dieta** e revise os dados antes de aplicar.

O treino também aceita o formato em português, com `semana`, `dia`, `exercicios`, `nome`, `series` e `repeticoes`. Indique intervalos com `{"min":8,"max":12}` e dias livres com `"descanso":true`. Dias de descanso importados substituem o treino programado nesses dias.

Exemplo de treino. Os dias vão de 0 (domingo) a 6 (sábado).

```json
{"days":[{"day":1,"exercises":[{"name":"Supino reto","sets":3,"reps":10}]}]}
```

Exemplo de metas diárias de dieta. Informe calorias em kcal e macros em gramas.

```json
{"kcal":2000,"carbs":200,"protein":140,"fat":60}
```

A dieta também aceita planos com `calorias_diarias_kcal` e `macronutrientes_diarios_aproximados_g` contendo `carboidratos`, `proteinas` e `gorduras`. Apenas as metas são importadas.

### Catálogo nutricional

Configure `USDA_API_KEY` no servidor ou no `.env` do Docker Compose. A chave gratuita pode ser solicitada na [página da API do USDA FoodData Central](https://fdc.nal.usda.gov/api-key-signup/). Em Dieta, digite o alimento e selecione **Buscar no USDA**. A busca traduz termos comuns em português e aceita buscas em inglês.

Para produtos de marca, use **Consultar código de barras**. A consulta ao [Open Food Facts](https://openfoodfacts.github.io/openfoodfacts-server/api/) funciona sem chave e aceita código digitado ou lido de uma foto. Se o produto estiver sem dados nutricionais completos, use o rótulo para preencher os valores.
