-- Migration 008: informe de campo (RFC 0005). A operação, as equipes, as sessões dos celulares, os pontos e os informes.
-- Só a API grava aqui, com o papel `firesync_campo` (docs/banco.md); o papel `firesync_api` não lê estas tabelas.
-- Códigos e tokens ficam só como hash. Nada de nome de pessoa, telefone ou e-mail.
-- O job NRT chama apagar_operacoes_vencidas() no começo de cada rodada (o prazo está na RFC 0005).
-- Idempotente.
CREATE TABLE IF NOT EXISTS operacao (
    id           UUID        PRIMARY KEY,
    nome         TEXT        NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 1 AND 80),
    criada_em    TIMESTAMPTZ NOT NULL,
    encerrada_em TIMESTAMPTZ,
    apagar_em    TIMESTAMPTZ NOT NULL   -- 7 dias depois de criar; 90 dias depois do último informe ou do encerramento
);
CREATE INDEX IF NOT EXISTS operacao_apagar_em ON operacao (apagar_em);

CREATE TABLE IF NOT EXISTS equipe (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    operacao_id UUID        NOT NULL REFERENCES operacao (id) ON DELETE CASCADE,
    nome        TEXT        NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 1 AND 40),
    papel       TEXT        NOT NULL CHECK (papel IN ('equipe', 'comando')),
    codigo_hash BYTEA       NOT NULL UNIQUE,
    revogada_em TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS equipe_operacao ON equipe (operacao_id);

CREATE TABLE IF NOT EXISTS sessao (
    token_hash BYTEA       PRIMARY KEY,
    equipe_id  UUID        NOT NULL REFERENCES equipe (id) ON DELETE CASCADE,
    criada_em  TIMESTAMPTZ NOT NULL,
    ultimo_uso TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessao_equipe ON sessao (equipe_id);

CREATE TABLE IF NOT EXISTS ponto (
    id          UUID                  PRIMARY KEY,   -- gerado no celular: reenviar não duplica
    operacao_id UUID                  NOT NULL REFERENCES operacao (id) ON DELETE CASCADE,
    equipe_id   UUID                  NOT NULL REFERENCES equipe (id) ON DELETE CASCADE,
    tipo        TEXT                  NOT NULL CHECK (tipo IN ('equipe', 'comando', 'frente_prevista')),
    nome        TEXT                  CHECK (char_length(nome) <= 40),
    geom        geometry(Point, 4326) NOT NULL,
    momento     TIMESTAMPTZ           NOT NULL,      -- hora do celular
    recebido_em TIMESTAMPTZ           NOT NULL       -- hora do servidor, para o "o que mudou desde"
);
CREATE INDEX IF NOT EXISTS ponto_operacao ON ponto (operacao_id, recebido_em);

-- Os campos de um toque seguem a tabela "O que a equipe informa" da RFC 0005 (Anexo III da Resolução Comif nº 4/2025
-- e o size-up do combate a incêndio florestal). Todos opcionais.
CREATE TABLE IF NOT EXISTS informe (
    id            UUID        PRIMARY KEY,           -- gerado no celular: o mesmo informe por dois caminhos entra uma vez
    ponto_id      UUID        NOT NULL REFERENCES ponto (id) ON DELETE CASCADE,
    equipe_id     UUID        NOT NULL REFERENCES equipe (id) ON DELETE CASCADE,
    momento       TIMESTAMPTZ NOT NULL,              -- hora do celular
    recebido_em   TIMESTAMPTZ NOT NULL,              -- hora do servidor
    status        TEXT CHECK (status IN ('a_caminho', 'em_combate', 'controlado', 'extinto', 'falso_alarme')),
    comportamento TEXT CHECK (comportamento IN ('fumaca', 'rasteiro', 'rapido', 'copa', 'fagulhas')),
    velocidade    TEXT CHECK (velocidade IN ('baixa', 'moderada', 'alta', 'extrema')),
    tamanho       TEXT CHECK (tamanho IN ('lt1', '1_10', '10_100', '100_1000', 'gt1000')),   -- hectares
    vegetacao     TEXT CHECK (vegetacao IN ('campo', 'cerrado', 'mata', 'pasto', 'lavoura', 'outra')),
    ameacado      TEXT[] CHECK (ameacado <@ ARRAY['casas', 'estrada', 'rede_eletrica', 'lavoura_criacao',
                                                  'area_protegida', 'nada']),
    ameacado_dist TEXT CHECK (ameacado_dist IN ('lt500', '500_2000', 'gt2000')),             -- metros
    reforco       TEXT[] CHECK (reforco <@ ARRAY['pessoas', 'agua', 'aviao', 'maquina', 'nao']),
    pessoas       SMALLINT CHECK (pessoas BETWEEN 0 AND 5000),
    como_apagou   TEXT CHECK (como_apagou IN ('direto', 'aceiro', 'chuva', 'sozinho')),
    causa         TEXT CHECK (causa IN ('raio', 'queima_agricola', 'criminosa', 'nao_sabe')),
    estrutura     TEXT[] CHECK (estrutura <@ ARRAY['nenhuma', 'casa', 'cerca', 'rede_eletrica', 'outra']),
    texto         TEXT CHECK (char_length(texto) <= 280)
);
CREATE INDEX IF NOT EXISTS informe_ponto ON informe (ponto_id, recebido_em);

-- Apaga as operações com o prazo vencido (e, em cascata, tudo dentro delas). Devolve quantas apagou.
CREATE OR REPLACE FUNCTION apagar_operacoes_vencidas(agora TIMESTAMPTZ) RETURNS INTEGER
LANGUAGE sql AS $$
    WITH apagadas AS (DELETE FROM operacao WHERE apagar_em <= agora RETURNING 1)
    SELECT count(*)::INTEGER FROM apagadas;
$$;

-- Papéis: só quando já existem (o roteiro do docs/banco.md cria `firesync_campo` antes de rodar esta migration).
-- O `firesync_api` ganha SELECT em toda tabela nova pelo ALTER DEFAULT PRIVILEGES; aqui ele perde nestas.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'firesync_campo') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON operacao, equipe, sessao, ponto, informe TO firesync_campo;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'firesync_api') THEN
        REVOKE ALL ON operacao, equipe, sessao, ponto, informe FROM firesync_api;
    END IF;
END $$;
