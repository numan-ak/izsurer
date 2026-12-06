"""Geometri yardımcıları."""
from __future__ import annotations

import numpy as np
import shapely


def shp_transform(fn, geom):
    """Geometriyi (x, y) → (x', y') dönüşümüyle yeniden projeksiyonlar (pyproj ile vektörel)."""
    return shapely.transform(geom, lambda c: np.column_stack(fn(c[:, 0], c[:, 1])))
