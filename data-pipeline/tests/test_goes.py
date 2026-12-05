"""GOES-19 (validação dos focos recentes): leitura do arquivo, posição na grade e o que o GOES viu em cada ponto."""
from datetime import datetime, timezone

import numpy as np
import pytest

import goes

INICIO = datetime(2026, 12, 5, 18, 0, 21, tzinfo=timezone.utc)
PARAMS = dict(h=35786023.0, a=6378137.0, b=6356752.31414, lon0=-75.0)


def grade(n=41, valor=goes.CLEAR):
    """Grade pequena sobre o disco inteiro (pixels enormes): a lógica, não a geometria fina."""
    passo = 0.151844 * 2 / (n - 1)
    return goes.Scan(start=INICIO, mask=np.full((n, n), valor, dtype=np.int16), power=np.full((n, n), np.nan, np.float32),
                     x0=-0.151844, dx=passo, y0=0.151844, dy=-passo, **PARAMS)


def test_ponto_abaixo_do_satelite_cai_no_centro_da_grade_real():
    real = goes.Scan(start=INICIO, mask=np.zeros((1, 1)), power=np.zeros((1, 1)), x0=-0.151844, dx=5.6e-05,
                     y0=0.151844, dy=-5.6e-05, **PARAMS)
    # A grade tem 5.424 pixels: o ponto fica na divisa entre os dois do meio.
    assert {int(v) for v in goes.to_index(real, 0.0, -75.0)} <= {2711, 2712}


def test_fogo_em_qualquer_pixel_da_janela_vale_e_traz_a_maior_potencia():
    s = grade()
    r, c = (int(v) for v in goes.to_index(s, -3.0, -60.0))
    s.mask[r - 1, c + 1] = 13
    s.power[r - 1, c + 1] = 42.5
    s.mask[r + 1, c] = 30
    assert goes.classify(s, [-3.0], [-60.0]) == [(goes.FIRE_STATUS, 42.5)]


def test_fogo_sem_estimativa_de_potencia_e_probabilidade_baixa_fica_de_fora():
    s = grade()
    r, c = (int(v) for v in goes.to_index(s, -3.0, -60.0))
    s.mask[r, c] = 10
    assert goes.classify(s, [-3.0], [-60.0]) == [(goes.FIRE_STATUS, None)]
    for baixa in (15, 35):  # probabilidade baixa: não conta como fogo nem como céu limpo
        s.mask[r, c] = baixa
        assert goes.classify(s, [-3.0], [-60.0]) == [(goes.NO_READING, None)]


def test_nuvem_e_sem_leitura_valem_so_no_pixel_central():
    s = grade()
    r, c = (int(v) for v in goes.to_index(s, -3.0, -60.0))
    s.mask[r, c + 1] = 200  # nuvem ao lado não tira a visão do ponto
    assert goes.classify(s, [-3.0], [-60.0]) == [(goes.CLEAR_STATUS, None)]
    s.mask[r, c] = 215
    assert goes.classify(s, [-3.0], [-60.0]) == [(goes.CLOUD_STATUS, None)]
    s.mask[r, c] = 60  # reflexo do sol
    assert goes.classify(s, [-3.0], [-60.0]) == [(goes.NO_READING, None)]


def test_ponto_na_borda_ou_fora_do_disco_fica_sem_leitura():
    s = grade()
    assert goes.classify(s, [0.0, 0.0], [-75.0, 100.0])[1] == (goes.NO_READING, None)


def test_nome_do_arquivo_da_o_inicio_da_varredura_e_as_pastas_sao_por_hora():
    chave = "ABI-L2-FDCF/2026/339/18/OR_ABI-L2-FDCF-M6_G19_s20263391800214_e20263391809523_c20263391809595.nc"
    assert goes.scan_start(chave) == datetime(2026, 12, 5, 18, 0, 21, tzinfo=timezone.utc)
    assert goes.hour_prefixes(datetime(2026, 1, 1, 0, 5, tzinfo=timezone.utc)) == [
        "ABI-L2-FDCF/2025/365/23/", "ABI-L2-FDCF/2026/001/00/"]
    with pytest.raises(ValueError):
        goes.scan_start("outro.nc")


def test_lista_do_bucket_le_as_chaves_do_xml():
    xml = "<ListBucketResult><Contents><Key>a/b_2.nc</Key></Contents><Contents><Key>a/b_1.nc</Key></Contents></ListBucketResult>"
    assert goes.list_keys("a/", get=lambda url: xml) == ["a/b_1.nc", "a/b_2.nc"]


def test_le_o_arquivo_com_os_atributos_da_noaa(tmp_path):
    h5py = pytest.importorskip("h5py")
    path = tmp_path / "fdcf.nc"
    with h5py.File(path, "w") as f:
        f["Mask"] = np.array([[100, 13], [200, 40]], dtype=np.int16)
        f["Power"] = np.array([[-9, 51.5], [-9, -9]], dtype=np.float32)
        for nome, off, esc in (("x", -0.151844, 5.6e-05), ("y", 0.151844, -5.6e-05)):
            f[nome] = np.array([0, 1], dtype=np.int16)
            f[nome].attrs["add_offset"] = np.array([off], dtype=np.float32)
            f[nome].attrs["scale_factor"] = np.array([esc], dtype=np.float32)
        proj = f.create_dataset("goes_imager_projection", data=0)
        for k, v in (("perspective_point_height", 35786023.0), ("semi_major_axis", 6378137.0),
                     ("semi_minor_axis", 6356752.31414), ("longitude_of_projection_origin", -75.0)):
            proj.attrs[k] = np.array([v])
    s = goes.read_scan(path, INICIO)
    assert s.mask[0, 1] == 13 and s.power[0, 1] == pytest.approx(51.5) and np.isnan(s.power[0, 0])
    assert s.lon0 == -75.0 and s.dx == pytest.approx(5.6e-05)


def test_job_pega_so_as_varreduras_novas_e_no_maximo_uma_hora():
    import job_goes

    chaves = [f"p/x_s2026339{h:02d}{m:02d}214_e.nc" for h in (17, 18) for m in range(0, 60, 10)]
    fila = job_goes.novas_varreduras(chaves, datetime(2026, 12, 5, 17, 25, tzinfo=timezone.utc))
    assert [t.strftime("%H%M") for t, _ in fila] == ["1800", "1810", "1820", "1830", "1840", "1850"]
    assert len(job_goes.novas_varreduras(chaves, None)) == job_goes.MAX_SCANS


def test_job_monta_uma_linha_por_foco_lido():
    import job_goes

    t = INICIO
    estados = [(goes.FIRE_STATUS, 40.0), (goes.CLEAR_STATUS, None), (goes.CLOUD_STATUS, None), (goes.NO_READING, None)]
    assert job_goes.linhas([1, 2, 3, 4], estados, t) == [
        (1, t, t, 40.0, None, None), (2, t, None, None, t, None), (3, t, None, None, None, t)]
