"""Leitura do produto de fogo do GOES-19 (ABI-L2-FDCF, disco inteiro a cada 10 min, NOAA, domínio público).

O GOES não entra em contagem, fator nem calendário: serve só para dizer se um foco recente do VIIRS **ainda está
ativo**. Para cada foco, olha o pixel do GOES no mesmo lugar e os 8 vizinhos (o pixel do GOES tem ~2 a 3 km no
Brasil, e os dois satélites erram a posição em até ~1 pixel do GOES).

Códigos da máscara (atributos `flag_values` e `flag_meanings` do arquivo, conferidos em 05/12/2026):
- fogo: 10 a 14 e 30 a 34 (bom, saturado, com nuvem, probabilidade alta e média; 3x = filtrado no tempo).
  Ficam de fora 15 e 35 (probabilidade baixa), como o FIRMS faz com os dados geoestacionários;
- 100: processado, sem fogo (céu limpo);
- 200 a 245: nuvem;
- o resto: sem leitura (fora da Terra, ângulo, reflexo do sol, água, entrada inválida).
"""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import re
import urllib.request

import numpy as np

BUCKET = "https://noaa-goes19.s3.amazonaws.com"
PRODUCT = "ABI-L2-FDCF"
FIRE = frozenset({10, 11, 12, 13, 14, 30, 31, 32, 33, 34})
CLEAR = 100
CLOUD = range(200, 246)
FIRE_STATUS, CLEAR_STATUS, CLOUD_STATUS, NO_READING = "fogo", "limpo", "nuvem", "sem_leitura"


@dataclass
class Scan:
    start: datetime
    mask: np.ndarray
    power: np.ndarray
    x0: float
    dx: float
    y0: float
    dy: float
    h: float
    a: float
    b: float
    lon0: float


def hour_prefixes(now):
    """Prefixos das pastas da hora atual e da anterior (o bucket separa por ano/dia do ano/hora)."""
    return [f"{PRODUCT}/{t:%Y}/{t:%j}/{t:%H}/" for t in (now - timedelta(hours=1), now)]


def scan_start(key):
    """Início da varredura pelo nome do arquivo: ..._sAAAADDDHHMMSSs_... (ano, dia do ano, hora, décimo de s)."""
    m = re.search(r"_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})\d_", key)
    if not m:
        raise ValueError(f"nome inesperado: {key}")
    year, doy, hh, mm, ss = map(int, m.groups())
    return datetime(year, 1, 1, hh, mm, ss, tzinfo=timezone.utc) + timedelta(days=doy - 1)


def list_keys(prefix, get=None):
    get = get or (lambda url: urllib.request.urlopen(url, timeout=30).read().decode())
    return sorted(re.findall(r"<Key>([^<]+\.nc)</Key>", get(f"{BUCKET}/?list-type=2&prefix={prefix}")))


def download(key, dest):
    urllib.request.urlretrieve(f"{BUCKET}/{key}", dest)
    return dest


def read_scan(path, start):
    import h5py

    with h5py.File(path, "r") as f:
        proj = f["goes_imager_projection"].attrs
        x, y = f["x"], f["y"]
        power = f["Power"][:].astype(np.float32)
        power[power < 0] = np.nan  # _FillValue -9: sem estimativa
        return Scan(
            start=start,
            mask=f["Mask"][:],
            power=power,
            x0=float(x.attrs["add_offset"][0]),
            dx=float(x.attrs["scale_factor"][0]),
            y0=float(y.attrs["add_offset"][0]),
            dy=float(y.attrs["scale_factor"][0]),
            h=float(proj["perspective_point_height"][0]),
            a=float(proj["semi_major_axis"][0]),
            b=float(proj["semi_minor_axis"][0]),
            lon0=float(proj["longitude_of_projection_origin"][0]),
        )


def to_index(scan, lat, lon):
    """Linha e coluna da grade do GOES para cada ponto (projeção geoestacionária, varredura no eixo x)."""
    from pyproj import Proj

    proj = Proj(proj="geos", h=scan.h, a=scan.a, b=scan.b, lon_0=scan.lon0, sweep="x")
    mx, my = proj(np.asarray(lon, dtype=float), np.asarray(lat, dtype=float))
    col = np.rint((np.asarray(mx) / scan.h - scan.x0) / scan.dx)
    row = np.rint((np.asarray(my) / scan.h - scan.y0) / scan.dy)
    # Fora do disco visto pelo satélite a projeção devolve infinito: vira -1, fora da grade.
    return (np.where(np.isfinite(row), row, -1).astype(np.int64), np.where(np.isfinite(col), col, -1).astype(np.int64))


def classify(scan, lat, lon):
    """O que o GOES viu em cada ponto: (estado, potência em MW ou None). Fogo em qualquer pixel da janela 3x3 vale;
    nuvem e céu limpo valem só no pixel central."""
    rows, cols = to_index(scan, lat, lon)
    n, m = scan.mask.shape
    fire = np.isin(scan.mask, list(FIRE))
    out = []
    for r, c in zip(np.atleast_1d(rows), np.atleast_1d(cols)):
        if not (1 <= r < n - 1 and 1 <= c < m - 1):
            out.append((NO_READING, None))
            continue
        window = fire[r - 1:r + 2, c - 1:c + 2]
        if window.any():
            mw = scan.power[r - 1:r + 2, c - 1:c + 2][window]
            mw = mw[~np.isnan(mw)]
            out.append((FIRE_STATUS, float(mw.max()) if mw.size else None))
            continue
        centre = int(scan.mask[r, c])
        out.append((CLOUD_STATUS, None) if centre in CLOUD else (CLEAR_STATUS, None) if centre == CLEAR
                   else (NO_READING, None))
    return out
