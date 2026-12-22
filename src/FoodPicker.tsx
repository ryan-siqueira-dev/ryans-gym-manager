import { useMemo, useState } from 'react';
import { foodCatalog } from './food-data';
import { favoriteFoodKey, findFoods, recentFoods, scalePortion } from './food-search';
import type { Food, Meal } from './types';
import { display } from './core';
import { Icon } from './ui';

export default function FoodPicker({ meals, favorites, choose, start }: {
  meals: Meal[];
  favorites: Food[];
  choose: (food: Food, quick: boolean) => void;
  start: (method: 'manual' | 'photo' | 'barcode', name: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('Recentes');
  const recent = useMemo(() => recentFoods(meals), [meals]);
  const searching = query.trim().length >= 2;
  const results = useMemo(() => {
    if (!searching) return tab === 'Recentes' ? recent.slice(0, 15) : favorites;
    const matches = new Map<string, Food>();
    for (const food of findFoods([...recent, ...favorites], query)) {
      const key = favoriteFoodKey(food);
      if (!matches.has(key)) matches.set(key, food);
    }
    for (const entry of findFoods(foodCatalog, query)) {
      const key = 'catalog:' + entry.id;
      if (matches.has(key)) continue;
      const grams = recent.find(item => item.catalogId === entry.id)?.grams ?? 100;
      matches.set(key, { name: entry.name, catalogId: entry.id, grams,
        per100: entry.per100, ...scalePortion(entry.per100, grams) });
    }
    return [...matches.values()];
  }, [query, searching, recent, favorites, tab]);

  return <div className="stack food-picker">
    <input type="search" aria-label="Buscar alimento" placeholder="Buscar alimento" value={query}
      onChange={event => setQuery(event.currentTarget.value)} />
    {!searching && <div className="segmented">
      {['Recentes', 'Favoritos'].map(option => <button type="button" key={option} aria-pressed={tab === option}
        onClick={() => setTab(option)}>{option}</button>)}
    </div>}
    <div className="food-tools">
      <button className="button button-secondary" type="button" onClick={() => start('barcode', '')}>Código de barras</button>
      <button className="button button-secondary" type="button" onClick={() => start('photo', '')}>Foto</button>
      <button className="button button-secondary" type="button" onClick={() => start('manual', query.trim())}>Manual</button>
    </div>
    <div>
      {!results.length && <p className="muted">{searching ? 'Nenhum resultado. Tente outro nome ou use o cadastro manual.' :
        tab === 'Recentes' ? 'Busque um alimento para começar.' : 'Você ainda não tem alimentos favoritos.'}</p>}
      {results.map(food => {
        const source = foodCatalog.find(entry => entry.id === food.catalogId);
        return <div className="food-result" key={favoriteFoodKey(food)}>
          <button type="button" onClick={() => choose(food, false)}>
            {food.name}
            <small>{display(food.grams)} g · {display(food.kcal)} kcal{source && ' · ' + (source.sourceName ?? 'TBCA')}</small>
          </button>
          <button type="button" className="button icon-button diary-plus" aria-label={`Adicionar ${display(food.grams)} g de ${food.name}`}
            onClick={() => { choose(food, true); setQuery(''); }}><Icon name="plus" /></button>
        </div>;
      })}
    </div>
  </div>;
}
