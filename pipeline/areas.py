"""Read OpenStreetMap shapes (land use, woods, buildings...) as SVY21 shapes, once."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import osmium
import shapely

from . import geo
from .osm_clip import CLIP


def to_metres(g):
    return shapely.transform(g, lambda a: np.column_stack(geo._forward().transform(a[:, 0], a[:, 1])))


def read(keys: tuple[str, ...], want, src: Path = CLIP) -> list[tuple[dict, object, int]]:
    """Every closed shape with one of these keys for which want(tags) is true: (tags, shape, id). Even ids are ways, odd ids are relations."""
    make = osmium.geom.WKBFactory()
    tags, wkb, ids = [], [], []
    for o in osmium.FileProcessor(str(src)).with_areas().with_filter(osmium.filter.KeyFilter(*keys)):
        if not o.is_area():
            continue
        t = dict(o.tags)
        if not want(t):
            continue
        try:
            wkb.append(make.create_multipolygon(o))
        except RuntimeError:
            continue  # a broken outline in the source file
        tags.append(t)
        ids.append(o.id)
    if not wkb:
        return []
    shapes = shapely.make_valid(to_metres(shapely.from_wkb(wkb)))
    return [(t, s, i) for t, s, i in zip(tags, shapes, ids) if not s.is_empty]
