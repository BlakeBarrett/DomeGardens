// Recipe definitions shared by client and server.
// The mutual-aid mechanic lives here: `minGardens` is the number of *distinct*
// neighbors whose gardens must contribute. No single player can complete an
// advanced recipe alone.

export const RECIPES = [
  {
    id: 'neighborhood-soup',
    name: 'Neighborhood Soup',
    description: 'A gentle start: tomatoes and wheat from two gardens, simmered together.',
    minGardens: 2,
    ingredients: [
      { crop: 'tomato', count: 3 },
      { crop: 'wheat', count: 3 },
    ],
    feastSeconds: 60,
  },
  {
    id: 'garden-pot-pie',
    name: 'Garden Pot Pie',
    description: 'Carrots, pumpkins and herbs — a golden pie from three gardens.',
    minGardens: 3,
    ingredients: [
      { crop: 'carrot', count: 4 },
      { crop: 'pumpkin', count: 2 },
      { crop: 'herb', count: 2 },
    ],
    feastSeconds: 75,
  },
  {
    id: 'harvest-feast',
    name: 'Harvest Feast',
    description:
      'The big one: wheat, tomatoes and carrots from every garden, shared at the long table.',
    minGardens: 3,
    ingredients: [
      { crop: 'wheat', count: 5 },
      { crop: 'tomato', count: 4 },
      { crop: 'carrot', count: 4 },
    ],
    feastSeconds: 90,
  },
  {
    id: 'harbor-chowder',
    name: 'Harbor Chowder',
    description: 'Fish from the pier and tomatoes from the garden — a briny hug in a bowl.',
    minGardens: 2,
    ingredients: [
      { crop: 'fish', count: 3 },
      { crop: 'tomato', count: 2 },
    ],
    feastSeconds: 70,
  },
  {
    id: 'riverside-rice',
    name: 'Riverside Rice Bowl',
    description: 'Fish, herbs and wheat simmered together beside the stream.',
    minGardens: 2,
    ingredients: [
      { crop: 'fish', count: 2 },
      { crop: 'herb', count: 2 },
      { crop: 'wheat', count: 2 },
    ],
    feastSeconds: 80,
  },
];

export function getRecipe(id) {
  return RECIPES.find((r) => r.id === id) || null;
}
