"""Migration 008, the field report (RFC 0005): tables, checks, cascade, expiry and database roles."""
from datetime import datetime, timedelta, UTC
from pathlib import Path
from uuid import uuid4

import psycopg
import pytest

from tests.integration.repositories.test_history import database  # noqa: F401 - shared isolated PostGIS fixture

pytestmark = pytest.mark.integration

MIGRATION = Path(__file__).resolve().parents[4] / 'data-pipeline' / 'migrations' / '008_informe_campo.sql'
T0 = datetime(2026, 12, 10, 12, tzinfo=UTC)


def operation(conn, expires=T0 + timedelta(days=7)):
    op = uuid4()
    conn.execute('INSERT INTO operacao(id,nome,criada_em,apagar_em) VALUES (%s,%s,%s,%s)',
                 (op, 'Serra do Rio Preto', T0, expires))
    team = conn.execute("""INSERT INTO equipe(operacao_id,nome,papel,codigo_hash)
                           VALUES (%s,'Equipe 3','equipe',%s) RETURNING id""", (op, uuid4().bytes)).fetchone()[0]
    conn.execute('INSERT INTO sessao(token_hash,equipe_id,criada_em,ultimo_uso) VALUES (%s,%s,%s,%s)',
                 (uuid4().bytes, team, T0, T0))
    point = uuid4()
    conn.execute("""INSERT INTO ponto(id,operacao_id,equipe_id,tipo,nome,geom,momento,recebido_em)
                    VALUES (%s,%s,%s,'equipe','Equipe 3',ST_SetSRID(ST_MakePoint(-47.9,-15.8),4326),%s,%s)""",
                 (point, op, team, T0, T0))
    return op, team, point


def report(conn, point, team, report_id=None, **fields):
    columns = {'status': 'em_combate', 'texto': 'Aceiro pronto na face norte', **fields}
    names = ','.join(columns)
    marks = ','.join(['%s'] * len(columns))
    return conn.execute(f"""INSERT INTO informe(id,ponto_id,equipe_id,momento,recebido_em,{names})
                            VALUES (%s,%s,%s,%s,%s,{marks}) ON CONFLICT (id) DO NOTHING""",
                        (report_id or uuid4(), point, team, T0, T0, *columns.values())).rowcount


def test_a_report_sent_twice_is_stored_once(database):  # noqa: F811 - pytest injects the imported fixture
    pool, _, _ = database
    with pool.connection() as conn:
        _, team, point = operation(conn)
        report_id = uuid4()
        assert report(conn, point, team, report_id) == 1
        assert report(conn, point, team, report_id) == 0
        assert conn.execute('SELECT count(*) FROM informe').fetchone()[0] == 1


def test_a_full_report_keeps_every_field(database):  # noqa: F811 - pytest injects the imported fixture
    pool, _, _ = database
    with pool.connection() as conn:
        _, team, point = operation(conn)
        report(conn, point, team, comportamento='rapido', velocidade='alta', tamanho='10_100', vegetacao='cerrado',
               ameacado=['casas', 'estrada'], ameacado_dist='lt500', reforco=['agua', 'aviao'], pessoas=12,
               como_apagou='aceiro', causa='nao_sabe', estrutura=['cerca'])
        row = conn.execute('SELECT ameacado, reforco, pessoas, estrutura FROM informe').fetchone()
        assert row == (['casas', 'estrada'], ['agua', 'aviao'], 12, ['cerca'])


@pytest.mark.parametrize('field', [
    {'status': 'apagado'}, {'comportamento': 'forte'}, {'velocidade': 'lenta'}, {'tamanho': '5ha'},
    {'vegetacao': 'floresta'}, {'ameacado': ['escola']}, {'ameacado_dist': 'perto'}, {'reforco': ['helicoptero']},
    {'pessoas': -1}, {'como_apagou': 'agua'}, {'causa': 'balao'}, {'estrutura': ['ponte']}, {'texto': 'x' * 281},
])
def test_values_outside_the_report_options_are_refused(database, field):  # noqa: F811 - pytest injects the imported fixture
    pool, _, _ = database
    with pool.connection() as conn:
        _, team, point = operation(conn)
        with pytest.raises(psycopg.errors.CheckViolation), conn.transaction():
            report(conn, point, team, **field)


def test_names_and_roles_are_checked(database):  # noqa: F811 - pytest injects the imported fixture
    pool, _, _ = database
    with pool.connection() as conn:
        op, _, _ = operation(conn)
        with pytest.raises(psycopg.errors.CheckViolation), conn.transaction():
            conn.execute("INSERT INTO equipe(operacao_id,nome,papel,codigo_hash) VALUES (%s,'Equipe 4','chefe',%s)",
                         (op, uuid4().bytes))
    with pool.connection() as conn:
        with pytest.raises(psycopg.errors.CheckViolation), conn.transaction():
            conn.execute('INSERT INTO operacao(id,nome,criada_em,apagar_em) VALUES (%s,%s,%s,%s)',
                         (uuid4(), '', T0, T0))


def test_deleting_an_operation_deletes_everything_in_it(database):  # noqa: F811 - pytest injects the imported fixture
    pool, _, _ = database
    with pool.connection() as conn:
        op, team, point = operation(conn)
        report(conn, point, team)
        conn.execute('DELETE FROM operacao WHERE id = %s', (op,))
        for table in ('equipe', 'sessao', 'ponto', 'informe'):
            assert conn.execute(f'SELECT count(*) FROM {table}').fetchone()[0] == 0, table


def test_expired_operations_are_deleted_and_the_rest_kept(database):  # noqa: F811 - pytest injects the imported fixture
    pool, _, _ = database
    with pool.connection() as conn:
        expired, _, _ = operation(conn, expires=T0)
        kept, _, _ = operation(conn, expires=T0 + timedelta(seconds=1))
        assert conn.execute('SELECT apagar_operacoes_vencidas(%s)', (T0,)).fetchone()[0] == 1
        assert [row[0] for row in conn.execute('SELECT id FROM operacao')] == [kept]
        assert conn.execute('SELECT apagar_operacoes_vencidas(%s)', (T0,)).fetchone()[0] == 0
        assert expired != kept


def test_field_role_writes_only_field_tables_and_the_api_role_cannot_read_them(database):  # noqa: F811 - pytest injects the imported fixture
    pool, _, _ = database
    with pool.connection() as conn:
        for role in ('firesync_campo', 'firesync_api'):
            conn.execute(f"""DO $$ BEGIN
                               IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '{role}') THEN
                                 CREATE ROLE {role} NOLOGIN;
                               END IF;
                             END $$""")
        conn.execute('GRANT SELECT ON focos TO firesync_api')
        conn.execute('GRANT SELECT ON operacao, sessao TO firesync_api')  # as the default privileges would
        conn.execute(MIGRATION.read_text(encoding='utf-8'))  # rerun after the roles exist
        privilege = "SELECT has_table_privilege(%s, %s, %s)"
        for table in ('operacao', 'equipe', 'sessao', 'ponto', 'informe'):
            for action in ('SELECT', 'INSERT', 'UPDATE', 'DELETE'):
                assert conn.execute(privilege, ('firesync_campo', table, action)).fetchone()[0], (table, action)
            assert not conn.execute(privilege, ('firesync_api', table, 'SELECT')).fetchone()[0], table
        assert not conn.execute(privilege, ('firesync_campo', 'focos', 'INSERT')).fetchone()[0]
        assert conn.execute(privilege, ('firesync_api', 'focos', 'SELECT')).fetchone()[0]
