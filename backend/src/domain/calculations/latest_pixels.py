"""Where it is burning now: the latest pass over each spot, from every VIIRS satellite.

NOAA-20 and NOAA-21 see the same fire about 50 minutes apart. Showing both would draw the fire twice, and the older
pixel would hide that the newer one has a different power. Counts (hexagons, alert level, total) do not use this:
they keep the single satellite of the harmonized series.
"""
from datetime import datetime

# Two pixels closer than this (degrees, ~390 m at the equator, about one VIIRS 375 m pixel) are the same spot.
SAME_SPOT_DEG = 0.0035
# Detections of one satellite less than this many seconds apart belong to the same pass (one scan takes ~1.8 s).
SAME_PASS_SECONDS = 600


def _time(row):
    value = row['acquired_utc']
    return value if isinstance(value, datetime) else datetime.fromisoformat(value.replace('Z', '+00:00'))


def latest_pixels(rows):
    """Keep a detection unless a newer pass saw the same spot. Pixels of one pass are all kept: side by side, they
    are parts of the same fire front. Ties (same time) keep the higher power first."""
    ordered = sorted(rows, key=lambda r: (-_time(r).timestamp(), -(r['frp'] or 0)))
    grid = {}
    kept = []
    for row in ordered:
        when = _time(row)
        cx, cy = int(row['longitude'] // SAME_SPOT_DEG), int(row['latitude'] // SAME_SPOT_DEG)
        newer_pass = False
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for other in grid.get((cx + dx, cy + dy), ()):
                    near = (abs(other['longitude'] - row['longitude']) < SAME_SPOT_DEG
                            and abs(other['latitude'] - row['latitude']) < SAME_SPOT_DEG)
                    same_pass = (other['satellite'] == row['satellite']
                                 and abs((_time(other) - when).total_seconds()) < SAME_PASS_SECONDS)
                    if near and not same_pass:
                        newer_pass = True
                        break
                if newer_pass:
                    break
            if newer_pass:
                break
        if newer_pass:
            continue
        grid.setdefault((cx, cy), []).append(row)
        kept.append(row)
    return sorted(kept, key=lambda r: (_time(r), r['satellite'], r['latitude'], r['longitude']))
