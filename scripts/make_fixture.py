"""Cut the OFF taxonomy down to the ingredients the tests use, plus all their ancestors (ODbL, see NOTICE)."""
import re, sys
sys.path.insert(0, '.')
from whyform.off import parse, NAME, norm

IDS = ['en:oat-flakes', 'en:almond', 'en:date', 'en:coconut-sugar', 'en:sea-salt', 'en:cocoa-paste', 'en:cocoa-butter',
       'en:sunflower-lecithin', 'en:milk-solids', 'en:honey', 'en:ghee', 'en:wheat-flour', 'en:sugar', 'en:whey', 'en:coconut-oil', 'en:whey-protein', 'en:peanut', 'en:soya-lecithin',
       'en:pea-protein', 'en:whey-protein-isolate']
src = 'data/sources/off-ingredients/ingredients.txt'
nodes = parse(src)
keep, stack = set(), list(IDS)
while stack:
    x = stack.pop()
    if x in keep or x not in nodes:
        continue
    keep.add(x)
    stack += nodes[x]['parents']
out = []
for block in re.split(r'\n\s*\n', open(src, encoding='utf-8').read()):
    for line in block.splitlines():
        s = line.strip()
        if s and not s.startswith(('#', '<')) and not re.match(r'^[a-z_]+:[a-z]{2}:', s):
            m = NAME.match(s)
            if m and norm(m.group(1), m.group(2).split(',')[0]) in keep:
                out.append(block.strip())
            break
open('tests/fixtures/ingredients-min.txt', 'w', encoding='utf-8').write(
    '# Subset of Open Food Facts taxonomies/food/ingredients.txt (ODbL 1.0, see NOTICE)\n\n' + '\n\n'.join(out) + '\n')
print(len(keep), 'ids kept,', len(out), 'blocks written')
