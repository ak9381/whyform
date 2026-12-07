#!/usr/bin/env bash
# Download the Open Food Facts ingredient taxonomy (ODbL) at the pinned commit into data/off/.
set -euo pipefail
COMMIT=ebb4273df717e176456c15b48099d948163df6b9
mkdir -p "$(dirname "$0")/../data/off"
curl -sSfL "https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/$COMMIT/taxonomies/food/ingredients.txt" \
  -o "$(dirname "$0")/../data/off/ingredients.txt"
echo "saved data/off/ingredients.txt ($(wc -c < "$(dirname "$0")/../data/off/ingredients.txt") bytes)"
