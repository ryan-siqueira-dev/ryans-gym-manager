const API_BASE = 'https://world.openfoodfacts.org/api/v2/product/';
const REQUEST_TIMEOUT_MS = 5000;

function nonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export async function lookupBarcode(barcode, fetchImpl = fetch) {
  if (!/^\d{8,14}$/.test(barcode)) {
    throw new TypeError('Informe um código de barras numérico com 8 a 14 dígitos.');
  }

  const fields = 'code,product_name,product_name_pt,product_name_en,nutriments';
  const response = await fetchImpl(
    `${API_BASE}${barcode}.json?fields=${fields}`,
    {
      headers: { 'User-Agent': 'RyansGymManager/0.1 (nutrition lookup)' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Open Food Facts respondeu com HTTP ${response.status}.`);
  }

  const result = await response.json();
  const product = result?.status === 1 ? result.product : null;
  const name = [product?.product_name_pt, product?.product_name, product?.product_name_en]
    .find((value) => typeof value === 'string' && value.trim())?.trim();
  const nutriments = product?.nutriments;
  const kcal = nonNegativeNumber(nutriments?.['energy-kcal_100g']);
  const carbs = nonNegativeNumber(nutriments?.carbohydrates_100g);
  const protein = nonNegativeNumber(nutriments?.proteins_100g);
  const fat = nonNegativeNumber(nutriments?.fat_100g);

  if (!name || [kcal, carbs, protein, fat].some((value) => value === undefined)) return null;

  return {
    name,
    barcode,
    sourceUrl: `https://world.openfoodfacts.org/product/${barcode}`,
    per100: { kcal, carbs, protein, fat },
  };
}
