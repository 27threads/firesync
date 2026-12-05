"""Job GOES: a cada 10 min, diz se os focos recentes do VIIRS ainda estão ativos (tabela `validacao_goes`).

Uso:
    python job_goes.py          # uma rodada (o container chama a cada 10 min)

Cada rodada:
    1. lista as varreduras do GOES-19 (ABI-L2-FDCF) da hora atual e da anterior no bucket público da NOAA e pega as
       que ainda não foram lidas (`config.goes_ultima_leitura`), no máximo MAX_SCANS, as mais novas;
    2. para cada varredura, da mais antiga à mais nova, olha cada foco NRT do VIIRS das últimas 24 h detectado antes
       dela (goes.classify) e atualiza a linha do foco: última leitura, último fogo (com o MW), último céu limpo,
       última nuvem;
    3. apaga as linhas de focos com mais de 48 h e grava `config.goes_ultima_leitura`.
Não mexe em `focos`, `agregados` nem em `atualizado_em`: o GOES não entra em contagem, só na validação.
"""
import tempfile
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import goes
import logs
import pipeline as p

LOCK = 5_4816  # trava no Postgres: só uma rodada por vez (a do job NRT é 5_4815)
MAX_SCANS = 6  # uma hora de varreduras: um job parado não tenta recuperar o dia inteiro
WINDOW_H = 24  # focos validados: os das últimas 24 h, como o mapa
KEEP_H = 48
MIGRATION = Path(__file__).resolve().parent / "migrations" / "007_validacao_goes.sql"

log = logs.logger("job_goes")

UPSERT = """INSERT INTO validacao_goes (foco_id, ultima_leitura_utc, ultimo_fogo_utc, ultimo_fogo_mw, ultimo_limpo_utc,
        ultima_nuvem_utc) VALUES (%s, %s, %s, %s, %s, %s)
    ON CONFLICT (foco_id) DO UPDATE SET
        ultima_leitura_utc = GREATEST(validacao_goes.ultima_leitura_utc, EXCLUDED.ultima_leitura_utc),
        ultimo_fogo_mw = CASE WHEN EXCLUDED.ultimo_fogo_utc IS NOT NULL
            AND EXCLUDED.ultimo_fogo_utc >= coalesce(validacao_goes.ultimo_fogo_utc, '-infinity')
            THEN EXCLUDED.ultimo_fogo_mw ELSE validacao_goes.ultimo_fogo_mw END,
        ultimo_fogo_utc = GREATEST(validacao_goes.ultimo_fogo_utc, EXCLUDED.ultimo_fogo_utc),
        ultimo_limpo_utc = GREATEST(validacao_goes.ultimo_limpo_utc, EXCLUDED.ultimo_limpo_utc),
        ultima_nuvem_utc = GREATEST(validacao_goes.ultima_nuvem_utc, EXCLUDED.ultima_nuvem_utc)"""


def novas_varreduras(chaves, ultima, maximo=MAX_SCANS):
    """As varreduras ainda não lidas, da mais antiga à mais nova, no máximo `maximo` (as mais novas)."""
    novas = sorted((goes.scan_start(k), k) for k in chaves if ultima is None or goes.scan_start(k) > ultima)
    return novas[-maximo:]


def linhas(focos, estados, inicio):
    """Linhas do upsert: (foco_id, leitura, fogo, MW, limpo, nuvem) para cada foco lido nesta varredura."""
    out = []
    for foco_id, (estado, mw) in zip(focos, estados):
        if estado == goes.NO_READING:
            continue
        out.append((foco_id, inicio, inicio if estado == goes.FIRE_STATUS else None, mw,
                    inicio if estado == goes.CLEAR_STATUS else None, inicio if estado == goes.CLOUD_STATUS else None))
    return out


def ultima_leitura(conn):
    row = conn.execute("SELECT valor FROM config WHERE chave = 'goes_ultima_leitura'").fetchone()
    return datetime.fromisoformat(row[0].replace("Z", "+00:00")) if row else None


def executar(conn, agora, listar=goes.list_keys, baixar=goes.download, ler=goes.read_scan):
    conn.execute(MIGRATION.read_text(encoding="utf-8"))
    chaves = [k for prefixo in goes.hour_prefixes(agora) for k in listar(prefixo)]
    fila = novas_varreduras(chaves, ultima_leitura(conn))
    focos = conn.execute("""SELECT id, lat, lon, datahora_utc FROM focos WHERE qualidade = 'NRT' AND sensor = 'VIIRS'
        AND datahora_utc >= %s AND confianca IN ('nominal', 'alta') AND (tipo = 0 OR tipo IS NULL) AND frp > 0""",
                         (agora - timedelta(hours=WINDOW_H),)).fetchall()
    gravadas = 0
    for inicio, chave in fila:
        antes = [f for f in focos if f[3] <= inicio]  # só confirma o que o VIIRS já tinha visto
        with tempfile.TemporaryDirectory() as pasta:
            varredura = ler(baixar(chave, Path(pasta) / "fdcf.nc"), inicio)
            estados = goes.classify(varredura, [f[1] for f in antes], [f[2] for f in antes]) if antes else []
        lote = linhas([f[0] for f in antes], estados, inicio)
        with conn.transaction():
            conn.cursor().executemany(UPSERT, lote)
            conn.execute("""INSERT INTO config (chave, valor) VALUES ('goes_ultima_leitura', %s)
                ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor""",
                         (inicio.isoformat().replace("+00:00", "Z"),))
        gravadas += len(lote)
        log.info("goes_scan_done", scan=chave.rsplit("/", 1)[-1], scan_start=inicio.isoformat(), detections=len(antes),
                 fire=sum(1 for e, _ in estados if e == goes.FIRE_STATUS))
    conn.execute("""DELETE FROM validacao_goes v USING focos f WHERE f.id = v.foco_id AND f.datahora_utc < %s""",
                 (agora - timedelta(hours=KEEP_H),))
    return {"scans": len(fila), "rows": gravadas, "detections": len(focos)}


def rodada():
    with logs.context(run_id=uuid.uuid4().hex[:12]):
        conn = p.db()
        if not conn.execute("SELECT pg_try_advisory_lock(%s)", (LOCK,)).fetchone()[0]:
            log.warning("goes_run_skipped", reason="lock_held")
            return
        inicio = time.monotonic()
        try:
            resultado = executar(conn, datetime.now(timezone.utc))
        except BaseException:
            log.exception("goes_run_failed", duration_ms=p.ms_desde(inicio))
            raise
        log.info("goes_run_finished", duration_ms=p.ms_desde(inicio), **resultado)


if __name__ == "__main__":
    rodada()
