// The seven steps of the studio, what comes after each, and the graph path each one walks.
export const STEPS = ['brief', 'graph', 'taste', 'audience', 'design', 'true', 'ship'];

export const NEXT = {
  brief: 'Next: see the plan and approve it',
  graph: 'Next: say how your brand should feel',
  taste: 'Next: pick who reads the page',
  audience: 'Next: design the page on the map',
  design: 'Next: open Facts and try one change',
  true: 'Next: ship the page and its copy',
};

export const BECAUSE = {
  graph: 'Run -PLANNED-> Need -MET_BY-> Source and Run -DECIDED-> Approval -OF-> Source',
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

// Is a try chip's change already in (recipe: wf.recipe)? Then it cannot run again, or would run twice; its story is shown
// instead. Read from the graph, not from the last edit, so it holds after a market round trip or another change in between.
// A fact chip ("Lower the price") counts as in while the value it set (done, from its last run) still stands.
export function applied(recipe, change, facts = {}, done = null) {
  if (change.fact) return Boolean(done) && facts[change.fact] === done.value;
  const where = change.part || null;
  const has = id => recipe.some(r => r.kind === 'part' ? r.name === where && r.children.some(c => c.id === id) : !where && r.id === id);
  if (change.swap) return !has(change.swap) && has(change.with);
  if (change.add) return has(change.add);
  return false;
}
