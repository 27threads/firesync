"""PostgresFieldRepository against PostGIS (RFC 0005, step 3), and the API reaching it through FIELD_DATABASE_URL."""
from datetime import datetime, timedelta, UTC
import os
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from backend.adapters.outbound.postgres.field import PostgresFieldRepository
from tests.fakes.api import FakeApiRepository
from tests.integration.repositories.test_history import database  # noqa: F401 - shared isolated PostGIS fixture

pytestmark = pytest.mark.integration
T0 = datetime(2026, 12, 10, 12, tzinfo=UTC)


@pytest.fixture
def repository(database):  # noqa: F811 - pytest injects the imported fixture
    pool, _, _ = database
    return PostgresFieldRepository(pool), pool


def new_operation(repo, name='Serra do Rio Preto'):
    operation, code, token = uuid4(), uuid4().bytes, uuid4().bytes
    team = repo.create_operation(operation, name, T0, T0 + timedelta(days=7), 'Comando', code, token)
    return operation, team, code, token


def test_create_join_and_session(repository):
    repo, pool = repository
    operation, team, code, token = new_operation(repo)
    expected = {'operation': {'id': str(operation), 'name': 'Serra do Rio Preto'},
                'team': {'id': str(team), 'name': 'Comando', 'role': 'command'}}
    assert repo.team_by_code(code) == expected
    assert repo.team_by_code(uuid4().bytes) is None
    assert repo.session(token, T0 + timedelta(hours=1)) == expected
    assert repo.session(uuid4().bytes, T0) is None
    with pool.connection() as conn:
        assert conn.execute('SELECT ultimo_uso FROM sessao').fetchone()[0] == T0 + timedelta(hours=1)
        assert conn.execute('SELECT apagar_em FROM operacao').fetchone()[0] == T0 + timedelta(days=7)
    second = uuid4().bytes
    repo.add_session(second, team, T0)
    assert repo.session(second, T0) == expected


def test_teams_command_first_and_new_codes_end_sessions(repository):
    repo, _ = repository
    operation, command, _, command_token = new_operation(repo)
    crew_code = uuid4().bytes
    crew = repo.add_team(operation, 'Brigada Alfa', 'crew', crew_code)
    repo.add_team(operation, 'Comando 2', 'command', uuid4().bytes)
    assert [(team['name'], team['role']) for team in repo.teams(operation)] == [
        ('Comando', 'command'), ('Comando 2', 'command'), ('Brigada Alfa', 'crew')]
    crew_token = uuid4().bytes
    repo.add_session(crew_token, crew, T0)
    new_code = uuid4().bytes
    assert repo.rotate_code(operation, crew, new_code) == {'id': str(crew), 'name': 'Brigada Alfa', 'role': 'crew'}
    assert repo.session(crew_token, T0) is None
    assert repo.team_by_code(crew_code) is None and repo.team_by_code(new_code)['team']['id'] == str(crew)
    assert repo.session(command_token, T0)['team']['id'] == str(command)
    other, *_ = new_operation(repo, 'Outra')
    assert repo.rotate_code(other, crew, uuid4().bytes) is None


def test_a_closed_operation_opens_nothing(repository):
    repo, pool = repository
    operation, _, code, token = new_operation(repo)
    with pool.connection() as conn:
        conn.execute('UPDATE operacao SET encerrada_em = %s WHERE id = %s', (T0, operation))
    assert repo.team_by_code(code) is None and repo.session(token, T0) is None


def test_the_api_reaches_the_field_database_from_the_environment(database, monkeypatch):  # noqa: F811
    from backend.adapters.inbound.http.app import create_app
    pool, _, _ = database
    with pool.connection() as conn:
        schema = conn.execute('SELECT current_schema()').fetchone()[0]
    url = os.environ['TEST_DATABASE_URL']
    # The API refuses a URL without password; with trust auth (CI) any password is accepted.
    password = conninfo_to_dict(url).get('password') or 'trust'
    monkeypatch.setenv('FIELD_DATABASE_URL', make_conninfo(url, password=password,
                                                           options=f'-c search_path={schema},public'))
    with TestClient(create_app(repository=FakeApiRepository(), limits={'general': 1000})) as client:
        created = client.post('/api/v1/ops', json={'name': 'Serra'})
        assert created.status_code == 201, created.text
        joined = client.post('/api/v1/ops/entrar', json={'code': created.json()['code']})
        assert joined.status_code == 200 and joined.json()['team']['role'] == 'command'
        UUID(joined.json()['operation']['id'])
