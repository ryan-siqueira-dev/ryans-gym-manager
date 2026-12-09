const SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const SOURCE_URL = 'https://fdc.nal.usda.gov/food-details/';
const DATA_TYPES = ['Foundation', 'SR Legacy', 'Survey (FNDDS)'];
const NUTRIENT_IDS = { kcal: 1008, carbs: 1005, protein: 1003, fat: 1004 };
const PORTUGUESE_TERMS = new Map([
  ['arroz', 'rice'], ['branco', 'white'], ['integral', 'brown'], ['feijao', 'beans'], ['preto', 'black'],
  ['carioca', 'pinto'], ['frango', 'chicken'], ['peito', 'breast'], ['carne', 'beef'], ['moida', 'ground'],
  ['ovo', 'egg'], ['ovos', 'eggs'], ['batata', 'potato'], ['doce', 'sweet'], ['mandioca', 'cassava'],
  ['macarrao', 'pasta'], ['pao', 'bread'], ['leite', 'milk'], ['banana', 'banana'], ['maca', 'apple'],
  ['aveia', 'oats'], ['queijo', 'cheese'], ['salmao', 'salmon'], ['atum', 'tuna'], ['cru', 'raw'],
  ['crua', 'raw'], ['cozido', 'cooked'], ['cozida', 'cooked'], ['grelhado', 'grilled'], ['grelhada', 'grilled'],
  ['assado', 'roasted'], ['assada', 'roasted'], ['frito', 'fried'], ['frita', 'fried'], ['sem', 'without'],
  ['pele', 'skin'], ['casca', 'skin'], ['oleo', 'oil'], ['sal', 'salt'],
  ['lentilha', 'lentils'], ['ervilha', 'peas'], ['milho', 'corn'], ['abobora', 'pumpkin'],
  ['abobrinha', 'zucchini'], ['cenoura', 'carrot'], ['beterraba', 'beet'], ['couve', 'collards'],
  ['brocolis', 'broccoli'], ['espinafre', 'spinach'], ['tomate', 'tomato'], ['alface', 'lettuce'],
  ['cebola', 'onion'], ['alho', 'garlic'], ['berinjela', 'eggplant'], ['abacate', 'avocado'],
  ['abacaxi', 'pineapple'], ['mamao', 'papaya'], ['manga', 'mango'], ['limao', 'lime'],
  ['laranja', 'orange'], ['pera', 'pear'], ['uva', 'grapes'], ['melancia', 'watermelon'],
  ['morango', 'strawberries'], ['iogurte', 'yogurt'], ['manteiga', 'butter'],
  ['azeite', 'olive oil'], ['amendoim', 'peanuts'], ['mel', 'honey'], ['camarao', 'shrimp'],
  ['sardinha', 'sardines'], ['tilapia', 'tilapia'], ['porco', 'pork'],
]);

function normalize(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function translateQuery(query) {
  const normalized = normalize(query);
  return normalized.replace(/[a-z0-9]+/g, (word) => PORTUGUESE_TERMS.get(word) ?? word);
}

function nutrientsById(record) {
  const values = new Map((record.foodNutrients ?? []).map(({ nutrientId, value }) => [nutrientId, value]));
  const per100 = {};
  for (const [key, nutrientId] of Object.entries(NUTRIENT_IDS)) {
    const value = values.get(nutrientId) ?? (key === 'kcal' ? values.get(2048) ?? values.get(2047) : undefined);
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    per100[key] = value;
  }
  return per100;
}

function toFood(record) {
  const per100 = nutrientsById(record);
  if (!per100 || !Number.isSafeInteger(record.fdcId) || record.fdcId <= 0 || typeof record.description !== 'string' || !record.description.trim()) return null;
  return {
    id: `usda:${record.fdcId}`,
    name: record.description,
    sourceUrl: `${SOURCE_URL}${record.fdcId}/nutrients`,
    per100,
  };
}

export async function searchUsdaFoods(query, apiKey, fetchImpl = fetch) {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  if (!apiKey?.trim()) throw new Error('Configure USDA_API_KEY para pesquisar no FoodData Central.');

  const url = new URL(SEARCH_URL);
  url.searchParams.set('api_key', apiKey.trim());
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: translateQuery(cleanQuery), dataType: DATA_TYPES, pageSize: 50 }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error('A busca no USDA excedeu o tempo limite.');
    }
    throw new Error('Não foi possível conectar ao USDA FoodData Central.');
  }
  if (!response.ok) throw new Error(`USDA FoodData Central respondeu com status ${response.status}.`);

  const body = await response.json();
  const ranks = new Map(DATA_TYPES.map((type, index) => [type, index]));
  return (body.foods ?? [])
    .filter(({ dataType }) => ranks.has(dataType))
    .sort((left, right) => ranks.get(left.dataType) - ranks.get(right.dataType))
    .map(toFood)
    .filter(Boolean)
    .slice(0, 8);
}
