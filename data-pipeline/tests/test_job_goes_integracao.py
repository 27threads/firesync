"""Integração do job GOES com um Postgres de verdade, com o bucket da NOAA simulado.

Precisa de um banco DESCARTÁVEL em TEST_DATABASE_URL (o nome precisa ter "teste"); sem ele, os testes são pulados.
"""
import os
from datetime import datetime, timedelta, timezone

import h3
import numpy as np
import pytest

URL = os.environ.get("TEST_DATABASE_URL", "")
pytestmark = pytest.mark.skipif("teste" not in URL, reason="defina TEST_DATABASE_URL com um banco descartável")

AGORA = datetime.now(timezone.utc).replace(microsecond=0)
A, B = (-3.0, -60.0), (-3.5, -60.5)


def varredura_em_volta(goes, lat, lon, inicio, n=101):
    """Grade com o tamanho real do pixel do GOES, centrada no ponto."""
    from pyproj import Proj

    params = dict(h=35786023.0, a=6378137.0, b=6356752.31414, lon0=-75.0)
    proj = Proj(proj="geos", h=params["h"], a=params["a"], b=params["b"], lon_0=-75.0, sweep="x")
    mx, my = proj(lon, lat)
    dx, dy = 5.6e-05, -5.6e-05
    return goes.Scan(start=inicio, mask=np.full((n, n), goes.CLEAR, dtype=np.int16),
                     power=np.full((n, n), np.nan, np.float32), x0=mx / params["h"] - (n // 2) * dx, dx=dx,
                     y0=my / params["h"] - (n // 2) * dy, dy=dy, **params)


@pytest.fixture()
def banco():
    os.environ["DATABASE_URL"] = URL
    import pipeline as p

    conn = p.db()
    for m in sorted((p.ROOT / "migrations").glob("*.sql")):
        conn.execute(m.read_text(encoding="utf-8"))
    conn.execute("TRUNCATE focos, validacao_goes CASCADE")
    conn.execute("DELETE FROM config WHERE chave = 'goes_ultima_leitura'")
    ids = {}
    for nome, (lat, lon), horas in (("A", A, 3), ("B", B, 3), ("velho", A, 60)):
        ids[nome] = conn.execute("""INSERT INTO focos (sensor, satelite, lat, lon, datahora_utc, confianca, frp, periodo,
            qualidade, arquivo_origem, h3) VALUES ('VIIRS', 'N20', %s, %s, %s, 'nominal', 5, 'D', 'NRT', 'teste.csv', %s)
            RETURNING id""", (lat, lon, AGORA - timedelta(hours=horas),
                              h3.str_to_int(h3.latlng_to_cell(lat, lon, 6)))).fetchone()[0]
    yield conn, ids
    conn.close()


def test_job_grava_fogo_ceu_limpo_e_nuvem_de_cada_foco_e_nao_repete_varredura(banco):
    import goes
    import job_goes

    conn, ids = banco
    t1, t2 = AGORA - timedelta(minutes=20), AGORA - timedelta(minutes=10)
    chaves = [f"ABI-L2-FDCF/x/OR_ABI-L2-FDCF-M6_G19_s{t:%Y%j%H%M%S}0_e.nc" for t in (t1, t2)]

    def ler(caminho, inicio):
        s = varredura_em_volta(goes, *A, inicio)
        rb, cb = (int(v) for v in goes.to_index(s, *B))
        s.mask[rb, cb] = 210  # nuvem sobre B nas duas varreduras
        if inicio == t1:  # fogo em A só na primeira
            s.mask[50, 51] = 13
            s.power[50, 51] = 40.0
        return s

    hora_atual = goes.hour_prefixes(AGORA)[1]
    simulado = dict(listar=lambda prefixo: chaves if prefixo == hora_atual else [],
                    baixar=lambda chave, destino: destino, ler=ler)
    resultado = job_goes.executar(conn, AGORA, **simulado)
    assert resultado["scans"] == 2 and resultado["detections"] == 2

    linhas = {r[0]: r[1:] for r in conn.execute("""SELECT foco_id, ultima_leitura_utc, ultimo_fogo_utc, ultimo_fogo_mw,
        ultimo_limpo_utc, ultima_nuvem_utc FROM validacao_goes""").fetchall()}
    assert set(linhas) == {ids["A"], ids["B"]}  # o foco de 60 h fica fora da janela de 24 h
    assert linhas[ids["A"]] == (t2, t1, 40.0, t2, None)  # fogo às t1 (40 MW), céu limpo às t2
    assert linhas[ids["B"]] == (t2, None, None, None, t2)
    assert job_goes.ultima_leitura(conn) == t2

    assert job_goes.executar(conn, AGORA, **simulado)["scans"] == 0  # nada novo no bucket


def test_job_apaga_a_validacao_de_focos_com_mais_de_48_horas(banco):
    import job_goes

    conn, ids = banco
    conn.execute("INSERT INTO validacao_goes (foco_id, ultima_leitura_utc) VALUES (%s, %s)", (ids["velho"], AGORA))
    job_goes.executar(conn, AGORA, listar=lambda prefixo: [], baixar=None, ler=None)
    assert conn.execute("SELECT count(*) FROM validacao_goes").fetchone()[0] == 0
