import type { MacroValues } from './types';
import { tacoFoodCatalog } from './taco-food-data';

export interface CatalogFood {
  id: string;
  name: string;
  aliases?: readonly string[];
  sourceUrl: string;
  sourceName?: string;
  per100: MacroValues;
}

const tbca = 'https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=';

/**
 * Original TBCA entries with stable IDs used by saved meals and favorites.
 * Values are per 100 g of edible portion and use TBCA total carbohydrate.
 */
const tbcaFoodCatalog: readonly CatalogFood[] = [
  {
    id: 'BRC0018A',
    name: 'Arroz polido, cozido, sem óleo e sem sal',
    aliases: ['arroz cozido', 'arroz branco cozido', 'arroz polido cozido'],
    sourceUrl: `${tbca}2AzHNNWifINK%2Bp7xdNbzVA%3D%3D`,
    per100: { kcal: 131, carbs: 30, protein: 2.38, fat: 0.41 },
  },
  {
    id: 'BRC0001A',
    name: 'Arroz polido, cru',
    aliases: ['arroz cru', 'arroz branco cru', 'arroz polido cru'],
    sourceUrl: `${tbca}IuWNWJLGLyCVKxGOsgJTsg%3D%3D`,
    per100: { kcal: 346, carbs: 79.1, protein: 7.04, fat: 0.5 },
  },
  {
    id: 'BRC0001T',
    name: 'Feijão carioca, cozido, com caldo, sem óleo e sem sal',
    aliases: ['feijão carioca cozido', 'feijao carioca', 'feijão carioca'],
    sourceUrl: `${tbca}pIqRrKBm8h1amgooDYSLHw%3D%3D`,
    per100: { kcal: 71, carbs: 15.3, protein: 4.77, fat: 0.54 },
  },
  {
    id: 'BRC0008T',
    name: 'Feijão preto, cozido, com caldo, sem óleo e sem sal',
    aliases: ['feijão preto cozido', 'feijao preto', 'feijão preto'],
    sourceUrl: `${tbca}2IXAgzFwNLDYhSUsIuzR%2FQ%3D%3D`,
    per100: { kcal: 61, carbs: 14, protein: 4.48, fat: 0.54 },
  },
  {
    id: 'BRC0024A',
    name: 'Aveia em flocos finos',
    aliases: ['aveia', 'aveia em flocos', 'aveia flocos finos'],
    sourceUrl: `${tbca}bP3l70deMwVISrW6JYIzPg%3D%3D`,
    per100: { kcal: 379, carbs: 64.5, protein: 15.6, fat: 8.6 },
  },
  {
    id: 'BRC0834A',
    name: 'Macarrão de trigo refinado, cozido e drenado',
    aliases: ['macarrão cozido', 'macarrao cozido', 'macarrão comum'],
    sourceUrl: `${tbca}1qsVHBUOC1oeza6dJ4fzzQ%3D%3D`,
    per100: { kcal: 101, carbs: 20.9, protein: 3.71, fat: 0.48 },
  },
  {
    id: 'BRC0835A',
    name: 'Macarrão de trigo integral, cozido e drenado',
    aliases: ['macarrão integral cozido', 'macarrao integral cozido', 'macarrão integral'],
    sourceUrl: `${tbca}KXd282KKaWRQZFF56MJs%2Bg%3D%3D`,
    per100: { kcal: 123, carbs: 26.3, protein: 4.89, fat: 0.56 },
  },
  {
    id: 'BRC0011C',
    name: 'Banana-prata, crua',
    aliases: ['banana prata', 'banana crua'],
    sourceUrl: `${tbca}2TForHUFkQoNZIv4AIRJVA%3D%3D`,
    per100: { kcal: 107, carbs: 25.9, protein: 1.11, fat: 0.28 },
  },
  {
    id: 'BRC0042B',
    name: 'Batata-doce, cozida, sem óleo e sem sal',
    aliases: ['batata doce cozida', 'batata-doce cozida', 'batata doce'],
    sourceUrl: `${tbca}VQrZUXo%2BQv4hfrzitgAJbQ%3D%3D`,
    per100: { kcal: 92, carbs: 23.1, protein: 0.85, fat: 0.18 },
  },
  {
    id: 'BRC0041B',
    name: 'Batata inglesa, cozida, sem óleo e sem sal',
    aliases: ['batata cozida', 'batata inglesa cozida', 'batata inglesa'],
    sourceUrl: `${tbca}F4WtDgVyc5YY7uFLcpKzxg%3D%3D`,
    per100: { kcal: 52, carbs: 12.3, protein: 1.33, fat: 0.05 },
  },
  {
    id: 'BRC0114F',
    name: 'Peito de frango sem pele, grelhado, sem óleo e sem sal',
    aliases: ['frango grelhado', 'peito de frango grelhado', 'peito de frango'],
    sourceUrl: `${tbca}DP42TQ4ecxn47Ihwru2%2FQw%3D%3D`,
    per100: { kcal: 150, carbs: 0, protein: 32.1, fat: 2.45 },
  },
  {
    id: 'BRC0011J',
    name: 'Ovo inteiro, cru',
    aliases: ['ovo cru', 'ovo inteiro cru'],
    sourceUrl: `${tbca}Mifbz4bl31rmLqlyRxQirA%3D%3D`,
    per100: { kcal: 135, carbs: 2.13, protein: 11.3, fat: 9.05 },
  },
  {
    id: 'BRC0023J',
    name: 'Ovo inteiro, cozido, com sal',
    aliases: ['ovo cozido', 'ovo cozido com sal'],
    sourceUrl: `${tbca}sP2CXGaT24P7PJjezs9pLw%3D%3D`,
    per100: { kcal: 125, carbs: 1.38, protein: 10.3, fat: 8.66 },
  },
  {
    id: 'BRC0044G',
    name: 'Leite integral UHT',
    aliases: ['leite integral', 'leite uht', 'leite integral uht'],
    sourceUrl: `${tbca}qQZaSyea0xFzF6Wq279NzQ%3D%3D`,
    per100: { kcal: 65, carbs: 7.16, protein: 2.35, fat: 3.04 },
  },
  {
    id: 'BRC0020G',
    name: 'Iogurte natural integral',
    aliases: ['iogurte natural', 'iogurte integral'],
    sourceUrl: `${tbca}%2F%2BWDsZRcTIQKSS%2FOarmRAw%3D%3D`,
    per100: { kcal: 57, carbs: 4.76, protein: 4.02, fat: 2.43 },
  },
  {
    id: 'BRC0035B',
    name: 'Tomate cru',
    aliases: ['tomate', 'tomate fresco'],
    sourceUrl: `${tbca}0qP6TPuuLlp52oyveljmug%3D%3D`,
    per100: { kcal: 18, carbs: 3.82, protein: 1.04, fat: 0.17 },
  },
];

export const foodCatalog: readonly CatalogFood[] = [...tbcaFoodCatalog, ...tacoFoodCatalog];
