-- Migration 007: validação dos focos recentes do VIIRS pelo GOES-19 (job `job_goes.py`, a cada 10 min).
-- Uma linha por foco do VIIRS das últimas 48 h: a última leitura do GOES no mesmo lugar e o que ela viu. Não guarda
-- o GOES inteiro nem entra em contagem, fator ou calendário; a API só lê, para dizer se o fogo ainda está ativo.
-- Idempotente.
CREATE TABLE IF NOT EXISTS validacao_goes (
    foco_id             BIGINT      PRIMARY KEY REFERENCES focos (id) ON DELETE CASCADE,
    ultima_leitura_utc  TIMESTAMPTZ NOT NULL,   -- início da última varredura do GOES que olhou o lugar
    ultimo_fogo_utc     TIMESTAMPTZ,            -- última varredura com fogo a até ~1 pixel do GOES (~2 a 3 km)
    ultimo_fogo_mw      REAL,                   -- potência dessa leitura (MW); vazia quando o GOES não estima
    ultimo_limpo_utc    TIMESTAMPTZ,            -- última varredura que viu o lugar, sem nuvem e sem fogo
    ultima_nuvem_utc    TIMESTAMPTZ             -- última varredura com nuvem sobre o lugar
);
