// The six steps of the studio, what comes after each, and the graph path each one walks.
export const STEPS = ['brief', 'taste', 'audience', 'design', 'true', 'ship'];

export const NEXT = {
  brief: 'Next: say how your brand should feel',
  taste: 'Next: pick who reads the page',
  audience: 'Next: design the page on the map',
  design: 'Next: open Facts and try one change',
  true: 'Next: ship the page and its copy',
};

export const BECAUSE = {
  taste: 'Client -LEANS-> TasteDim -POLE-> TastePole -NAMES-> Technique',
  audience: 'Viewer -WORRIES-> Concern and Viewer -AVOIDS-> Allergen',
  design: 'Embedding -EMBEDS-> Section -IS-> Pattern -FITS-> PageSlot',
  true: 'Product -CONTAINS-> Ingredient -IS_A-> Ingredient -CARRIES-> Allergen',
  ship: 'Claim -USES-> Fact',
};

// Output that belongs to the old market or reader, emptied when either changes: the catalogue run and the real-bar panel.
export const STALE = ['#catCount', '#catPath', '#catRipple', '#barOut', '#barList'];
export function clearStale($) {
  for (const sel of STALE) $(sel).replaceChildren();
  $('#barSearch').value = '';
}
