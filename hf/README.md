---
license: apache-2.0
library_name: whyform
tags:
- design
- web-design
- pca
- graph
- relate
- neo4j
---

# Whyform design models (latent v1)

Two models, one per market, that place real web page sections on a two-dimensional design map. Each is a small linear model, PCA with two components, our autoencoder. They power the drag-to-design canvas in [Whyform](https://github.com/ak9381/whyform), an entry to the Relate by Neo4j Hackathon.

This repository holds one weights file. Whyform downloads it, checks its SHA-256 and does the arithmetic in the browser tab. Nothing here is called as a remote service.

## What they are

- **Input:** for one page section, a 0/1 vector over 25 canonical visual technique ids from the Iris taxonomy (for example `maximal-density`, `scale-contrast`, `negative-space-figure`).
- **Model:** principal component analysis with two components, found by power iteration in plain Python, standard library only. Encode: `z = (row - mean) . W`. Decode: `row' = mean + z . W^T`, clamped to 0..1. There is no hidden layer and no non-linearity.
- **File:** `latent.json` (65.8 KB) holds, per market, the technique list, the mean, the two components, the explained variance, the axis descriptions, the held-out result and each training section's 2-D position.
- **SHA-256 of `latent.json`:** `15a1225958795a28936b93c6c0eac07cd7c9ce4af20e131a30e117c86f614ff0`

| Model | Trained on | Variation the two axes explain | Held-out reconstruction error |
|---|---|---|---|
| `whyform-latent-us` | 865 sections from 103 US and global English-language marketing pages (India and EU excluded) | 23% and 16% | 41% lower than predicting the average section, on 173 held-out sections |
| `whyform-latent-in` | 978 sections from 113 India and global marketing pages (US and EU excluded) | 24% and 16% | 40% lower than predicting the average section, on 196 held-out sections |

Held-out: 20% of each market's sections, fixed seed. The error was measured on a model fit to the other 80%; the published weights were then fit again on all of the market's sections. The error is the mean squared reconstruction error per section (US: 0.797 against 1.344 for the average section; India: 0.804 against 1.350). The baseline is weak on purpose: it is the simplest fair one, and the result says only that two numbers keep some of the structure.

## How Whyform uses them

The positions are loaded into a Relate graph as `Embedding` nodes linked to their `Section`, with a point index. When a person drags the ring, one Cypher query anchored on that index finds the nearest real sections for every slot of a product page, and the page layout is rebuilt from those section patterns. The decoder gives the dial that says which technique the model reads at the ring. The model never writes copy.

## Data

Training rows are structure only: which section pattern a captured public page uses and which techniques each section shows. No copy, no headlines and no images were used, and none are in the file. The file does contain section ids of the form `site:position` (for example `oatly:3`), which name the public page a section came from.

## Limits

- Small and linear on purpose: it runs in a browser tab. It keeps the two strongest directions of variation only, about 39% of it in the US model and 40% in the India model; the rest is lost.
- Layouts it retrieves have not been tested with people.
- Technique labels come from deterministic rules, so they share those rules' blind spots.
- Marketing pages only, two markets only, captured once. It says nothing about other kinds of page.
- Not a generative model: it cannot produce a layout that is not near a real section.

## Prior work and credit

- The technique ids and the captured sections come from the Iris taxonomy, the author's own earlier project. This model was trained for Whyform on that data.
- PCA is a standard method (Pearson, 1901; Hotelling, 1933). Nothing about the method is new here.
- The canvas's tethered dials follow MIT Media Lab's "Realtime LLM vector steering" demo. That demo adjusts a language model; this one is a small linear model and no language model is involved.

## Reproduce

```bash
git clone https://github.com/ak9381/whyform && cd whyform
python scripts/train_latent.py   # rewrites data/sections/latent.json from data/sections/slice.json
shasum -a 256 data/sections/latent.json
```
