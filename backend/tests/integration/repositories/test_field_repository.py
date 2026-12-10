"""PostgresFieldRepository against PostGIS (RFC 0005, steps 3 and 4), and the API reaching it through FIELD_DATABASE_URL."""
from datetime import datetime, timedelta, UTC
import os
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from backend.adapters.outbound.postgres.field import PostgresFieldRepository
from backend.domain.field import COLUMNS, MAX_POINTS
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


def test_closing_keeps_only_the_command_and_the_report_session(repository):
    repo, pool = repository
    operation, command, _, command_token = new_operation(repo)
    crew = repo.add_team(operation, 'Brigada Alfa', 'crew', uuid4().bytes)
    crew_token = uuid4().bytes
    repo.add_session(crew_token, crew, T0)
    other, _, _, other_token = new_operation(repo, 'Outra')
    other_crew_token = uuid4().bytes
    repo.add_session(other_crew_token, repo.add_team(other, 'Equipe 1', 'crew', uuid4().bytes), T0)
    open_session = repo.report_session(command_token, T0)
    assert open_session == {'operation': {'id': str(operation), 'name': 'Serra do Rio Preto',
                                          'created': '2026-12-10T12:00:00Z', 'closed': None},
                            'team': {'id': str(command), 'name': 'Comando', 'role': 'command'}}
    closed_at = T0 + timedelta(hours=5)
    repo.close_operation(operation, closed_at, closed_at + timedelta(days=90))
    assert repo.session(command_token, closed_at) is None  # the map stops; only the report goes on
    assert repo.report_session(command_token, closed_at)['operation']['closed'] == '2026-12-10T17:00:00Z'
    assert repo.report_session(crew_token, closed_at) is None and repo.report_session(uuid4().bytes, T0) is None
    assert repo.session(other_crew_token, T0) is not None and repo.session(other_token, T0) is not None
    with pool.connection() as conn:
        assert conn.execute('SELECT apagar_em FROM operacao WHERE id = %s', (operation,)).fetchone()[0] == \
            closed_at + timedelta(days=90)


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


def a_point(kind='team', at=T0, lat=-15.79, name='Equipe 3'):
    return {'id': uuid4(), 'type': kind, 'name': name, 'lat': lat, 'lon': -47.88, 'at': at}


def a_report(point_id, at=T0, **columns):
    return {'id': uuid4(), 'point_id': point_id, 'at': at, **dict.fromkeys(COLUMNS), **columns}


def test_points_and_reports_are_shared_once_and_pushed_to_90_days(repository):
    repo, pool = repository
    operation, command, _, _ = new_operation(repo)
    crew = repo.add_team(operation, 'Equipe 3', 'crew', uuid4().bytes)
    later = T0 + timedelta(hours=1)
    marked = a_point()
    assert repo.save_points(operation, crew, False, [marked], later, later + timedelta(days=90)) == {marked['id']: None}
    sent = a_report(marked['id'], status='em_combate', ameacado=['casas'], pessoas=12, texto='Aceiro pronto')
    for _ in range(2):
        assert repo.save_reports(operation, crew, [sent], later, later + timedelta(days=90)) == {sent['id']: None}
    assert repo.changes(operation, None) == {
        'points': [{'id': str(marked['id']), 'team_id': str(crew), 'type': 'team', 'name': 'Equipe 3',
                    'lat': -15.79, 'lon': -47.88, 'at': '2026-12-10T12:00:00Z', 'received_at': '2026-12-10T13:00:00Z'}],
        'reports': [{'id': str(sent['id']), 'point_id': str(marked['id']), 'team_id': str(crew),
                     'at': '2026-12-10T12:00:00Z', 'received_at': '2026-12-10T13:00:00Z', 'status': 'em_combate',
                     'threatened': ['casas'], 'people': 12, 'text': 'Aceiro pronto'}]}
    assert repo.changes(operation, later) == {'points': [], 'reports': []}
    with pool.connection() as conn:
        assert conn.execute('SELECT count(*) FROM informe').fetchone()[0] == 1
        assert conn.execute('SELECT apagar_em FROM operacao').fetchone()[0] == later + timedelta(days=90)
    command_post = a_point('command', name='Base')
    repo.save_points(operation, command, True, [command_post], later, later)
    # Os dois pontos chegaram no mesmo instante: a ordem entre eles é a do id, sorteado; procura pelo id.
    shown = {point['id']: point['type'] for point in repo.changes(operation, None)['points']}
    assert shown == {str(marked['id']): 'team', str(command_post['id']): 'command'}


def test_who_moves_a_point_and_the_newest_position_wins(repository):
    repo, _ = repository
    operation, command, _, _ = new_operation(repo)
    crew = repo.add_team(operation, 'Equipe 3', 'crew', uuid4().bytes)
    other = repo.add_team(operation, 'Equipe 4', 'crew', uuid4().bytes)
    mine = a_point(at=T0 + timedelta(minutes=30))
    repo.save_points(operation, crew, False, [mine], T0, T0)
    assert repo.save_points(operation, other, False, [{**mine, 'lat': -10.0}], T0, T0) == {mine['id']: 'forbidden'}
    assert repo.save_points(operation, crew, False, [{**mine, 'lat': -10.0, 'at': T0}], T0, T0) == {mine['id']: None}
    assert repo.changes(operation, None)['points'][0]['lat'] == -15.79
    moved = {**mine, 'name': None, 'lat': -15.8, 'at': T0 + timedelta(hours=1)}  # a compact report has no name
    assert repo.save_points(operation, command, True, [moved], T0, T0) == {mine['id']: None}
    [point] = repo.changes(operation, None)['points']
    assert (point['lat'], point['name'], point['team_id']) == (-15.8, 'Equipe 3', str(crew))
    elsewhere, _, _, _ = new_operation(repo, 'Outra')
    assert repo.save_points(elsewhere, command, True, [mine], T0, T0) == {mine['id']: 'forbidden'}
    assert list(repo.save_reports(elsewhere, command, [a_report(mine['id'])], T0, T0).values()) == ['point_not_found']


def test_an_operation_holds_at_most_the_point_cap(repository):
    repo, _ = repository
    operation, command, _, _ = new_operation(repo)
    points = [a_point() for _ in range(MAX_POINTS + 1)]
    results = repo.save_points(operation, command, True, points, T0, T0)
    assert list(results.values()).count(None) == MAX_POINTS and results[points[-1]['id']] == 'limit'
