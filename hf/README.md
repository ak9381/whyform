---
license: apache-2.0
library_name: whyform
tags:
- design
- web-design
- graph
- relate
- neo4j
- autoencoder
---

# Whyform design models (latent v1)

Two small linear autoencoders, one per market, that place real web page sections on a two-dimensional design map. They power the drag-to-design canvas in [Whyform](https://github.com/ak9381/whyform), an entry to the Relate by Neo4j Hackathon.

## What they are

- **Input:** for one page section, a 0/1 vector over 25 canonical visual technique ids from the Iris taxonomy (for example `maximal-density`, `scale-contrast`, `negative-space-figure`).
- **Model:** principal component analysis with two components, found by power iteration in plain Python. Encode: `z = (row - mean) . W`. Decode: `row' = mean + z . W^T`. That makes it a linear autoencoder with a 2-D latent space.
- **File:** `latent.json` holds, per market, the technique list, the mean, the two components, the explained variance, the axis descriptions and each training section's 2-D position.

| Model | Trained on | Explained variance (2 components) | Held-out reconstruction error vs predicting the average section |
|---|---|---|---|
| `whyform-latent-us` | 865 sections from 103 US and global English-language marketing pages (India and EU excluded) | 23% + 16% | 41% lower |
| `whyform-latent-in` | 978 sections from 113 India and global marketing pages (US and EU excluded) | 24% + 16% | 40% lower |

Held-out: 20% of sections, fixed seed, never seen in training.

## How Whyform uses them

The positions are loaded into a Relate graph as `Embedding` nodes linked to their `Section`, with a point index. When a person drags the cursor, one Cypher query anchored on that index finds the nearest real sections for every slot of a product page, and the page is rebuilt from those section patterns. The model never writes copy.

## Data

Training rows are structure only: which section pattern a captured public page uses and which techniques each section shows. No copy, headlines or images were used. Sections come from homepages, pricing pages and product pages captured for the Iris taxonomy (prior work).

## Limits

- Small and linear on purpose: it runs in a browser tab. It captures the two strongest directions of variation only.
- Layouts it retrieves have not been tested with people.
- Technique labels come from deterministic rules, so they share those rules' blind spots.

## Reproduce

```bash
git clone https://github.com/ak9381/whyform && cd whyform
python scripts/train_latent.py   # rewrites data/sections/latent.json from data/sections/slice.json
```
