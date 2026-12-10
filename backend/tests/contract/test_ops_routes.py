"""Field report routes (RFC 0005, step 3): create an operation, join with a code, teams and new codes."""
import re
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from tests.fakes.api import NOW, FakeApiRepository
from tests.fakes.field import FakeFieldRepository

LIMITS = {'general': 1000, 'calendar': 1000, 'export': 1000}
CODE = re.compile(r'^[2-9A-HJ-NP-Z]{4} [2-9A-HJ-NP-Z]{4}$')


class Clock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now


def make_client(field=None, **options):
    from backend.adapters.inbound.http.app import create_app
    return TestClient(create_app(repository=FakeApiRepository(), clock=lambda: NOW,
                                 limits=options.pop('limits', LIMITS), field_repository=field, **options))


@pytest.fixture
def field():
    return FakeFieldRepository()


@pytest.fixture
def client(field):
    with make_client(field) as test_client:
        yield test_client


def auth(token):
    return {'Authorization': f'Bearer {token}'}


def create(client, name='Serra do Rio Preto'):
    response = client.post('/api/v1/ops', json={'name': name})
    assert response.status_code == 201, response.text
    return response.json()


def add_team(client, command, name='Equipe 3', **extra):
    response = client.post(f"/api/v1/ops/{command['operation']['id']}/equipes", json={'name': name, **extra},
                           headers=auth(command['token']))
    assert response.status_code == 201, response.text
    return response.json()


def join(client, code):
    return client.post('/api/v1/ops/entrar', json={'code': code})


def test_creating_an_operation_returns_the_command_session_and_a_code(client):
    response = client.post('/api/v1/ops', json={'name': '  Serra do  Rio Preto '})
    assert response.status_code == 201
    assert response.headers['cache-control'] == 'no-store'
    body = response.json()
    assert body['operation']['name'] == 'Serra do Rio Preto'
    UUID(body['operation']['id'])
    assert body['team']['name'] == 'Comando' and body['team']['role'] == 'command'
    assert len(body['token']) >= 40 and CODE.match(body['code'])


@pytest.mark.parametrize('payload', [{}, {'name': ''}, {'name': 'x' * 81}, {'name': 3}, [], 'texto'])
def test_an_operation_needs_a_name(client, payload):
    response = client.post('/api/v1/ops', json=payload)
    assert response.status_code == 400
    assert response.json()['error']['code'] == 'invalid_request'


def test_the_command_code_joins_another_phone_as_command(client):
    command = create(client)
    typed = command['code'].lower().replace(' ', '-')
    response = join(client, typed)
    assert response.status_code == 200
    body = response.json()
    assert body['team'] == command['team'] and body['operation'] == command['operation']
    assert body['token'] != command['token']


@pytest.mark.parametrize('code', ['ZZZZ ZZZZ', 'RPT0K4XQ', '', None])
def test_a_wrong_code_does_not_join(client, code):
    create(client)
    response = join(client, code)
    assert response.status_code == 401
    assert response.json()['error']['code'] == 'invalid_code'


def test_command_adds_a_crew_that_joins_with_its_own_code(client):
    command = create(client)
    added = add_team(client, command, '  Equipe 3 ')
    assert added['team']['name'] == 'Equipe 3' and added['team']['role'] == 'crew' and CODE.match(added['code'])
    crew = join(client, added['code']).json()
    assert crew['team'] == added['team'] and crew['operation'] == command['operation']


def test_command_can_add_a_second_command_team(client):
    command = create(client)
    assert add_team(client, command, 'Comando 2', role='command')['team']['role'] == 'command'


@pytest.mark.parametrize('payload', [{'name': ''}, {'name': 'x' * 41}, {'name': 'Equipe', 'role': 'chefe'}, []])
def test_a_team_needs_a_valid_name_and_role(client, payload):
    command = create(client)
    response = client.post(f"/api/v1/ops/{command['operation']['id']}/equipes", json=payload,
                           headers=auth(command['token']))
    assert response.status_code == 400 and response.json()['error']['code'] == 'invalid_request'


def test_a_crew_cannot_add_teams(client):
    command = create(client)
    crew = join(client, add_team(client, command)['code']).json()
    response = client.post(f"/api/v1/ops/{command['operation']['id']}/equipes", json={'name': 'Equipe 4'},
                           headers=auth(crew['token']))
    assert response.status_code == 403 and response.json()['error']['code'] == 'forbidden'


def test_every_member_lists_the_teams_without_codes(client):
    command = create(client)
    added = add_team(client, command)
    crew = join(client, added['code']).json()
    response = client.get(f"/api/v1/ops/{command['operation']['id']}/equipes", headers=auth(crew['token']))
    assert response.status_code == 200
    assert response.json() == {'teams': [command['team'], added['team']]}


@pytest.mark.parametrize('headers', [{}, {'Authorization': 'Bearer '}, {'Authorization': 'Basic abc'},
                                     {'Authorization': 'Bearer nao-existe'}])
def test_routes_of_an_operation_need_a_valid_session(client, headers):
    command = create(client)
    response = client.get(f"/api/v1/ops/{command['operation']['id']}/equipes", headers=headers)
    assert response.status_code == 401 and response.json()['error']['code'] == 'unauthorized'


def test_a_session_only_opens_its_own_operation(client):
    first, second = create(client), create(client, 'Outra')
    response = client.get(f"/api/v1/ops/{second['operation']['id']}/equipes", headers=auth(first['token']))
    assert response.status_code == 403 and response.json()['error']['code'] == 'forbidden'


def test_an_operation_id_that_is_not_an_id_is_not_found(client):
    command = create(client)
    response = client.get('/api/v1/ops/nao-e-id/equipes', headers=auth(command['token']))
    assert response.status_code == 404 and response.json()['error']['code'] == 'operation_not_found'


def test_a_new_code_logs_the_old_phones_out_and_only_the_new_code_joins(client):
    command = create(client)
    added = add_team(client, command)
    crew = join(client, added['code']).json()
    path = f"/api/v1/ops/{command['operation']['id']}/equipes/{added['team']['id']}/trocar"
    response = client.post(path, headers=auth(command['token']))
    assert response.status_code == 200
    rotated = response.json()
    assert rotated['team'] == added['team'] and CODE.match(rotated['code']) and rotated['code'] != added['code']
    teams = f"/api/v1/ops/{command['operation']['id']}/equipes"
    assert client.get(teams, headers=auth(crew['token'])).status_code == 401
    assert join(client, added['code']).status_code == 401
    assert join(client, rotated['code']).json()['team'] == added['team']
    assert client.get(teams, headers=auth(command['token'])).status_code == 200


def test_new_codes_are_for_command_only_and_never_for_its_own_team(client):
    command = create(client)
    added = add_team(client, command)
    crew = join(client, added['code']).json()
    base = f"/api/v1/ops/{command['operation']['id']}/equipes"
    by_crew = client.post(f"{base}/{added['team']['id']}/trocar", headers=auth(crew['token']))
    assert by_crew.status_code == 403
    own = client.post(f"{base}/{command['team']['id']}/trocar", headers=auth(command['token']))
    assert own.status_code == 400 and own.json()['error']['code'] == 'invalid_request'


@pytest.mark.parametrize('team_id', [str(uuid4()), 'nao-e-id'])
def test_a_new_code_for_an_unknown_team_is_not_found(client, team_id):
    command = create(client)
    response = client.post(f"/api/v1/ops/{command['operation']['id']}/equipes/{team_id}/trocar",
                           headers=auth(command['token']))
    assert response.status_code == 404 and response.json()['error']['code'] == 'team_not_found'


def test_a_team_of_another_operation_is_not_found(client):
    command, other = create(client), create(client, 'Outra')
    response = client.post(f"/api/v1/ops/{command['operation']['id']}/equipes/{other['team']['id']}/trocar",
                           headers=auth(command['token']))
    assert response.status_code == 404


def test_a_closed_operation_no_longer_opens_or_joins(client, field):
    command = create(client)
    field.operations[UUID(command['operation']['id'])]['closed'] = NOW
    assert client.get(f"/api/v1/ops/{command['operation']['id']}/equipes",
                      headers=auth(command['token'])).status_code == 401
    assert join(client, command['code']).status_code == 401


def test_ten_wrong_codes_lock_the_address_for_an_hour():
    clock = Clock()
    with make_client(FakeFieldRepository(), monotonic=clock) as client:
        command = create(client)
        for _ in range(10):
            assert join(client, 'ZZZZ ZZZZ').status_code == 401
        locked = join(client, command['code'])
        assert locked.status_code == 429 and locked.json()['error']['code'] == 'too_many_attempts'
        assert 3500 <= int(locked.headers['retry-after']) <= 3600
        clock.now = 3601
        assert join(client, command['code']).status_code == 200


def test_creating_operations_has_its_own_rate_limit():
    with make_client(FakeFieldRepository(), limits={**LIMITS, 'ops': 1}) as client:
        create(client)
        response = client.post('/api/v1/ops', json={'name': 'Outra'})
        assert response.status_code == 429 and response.json()['error']['code'] == 'rate_limited'


def test_the_browser_may_send_the_session_header():
    with make_client(FakeFieldRepository(), frontend_origin='https://firesync.test') as client:
        response = client.options('/api/v1/ops/entrar', headers={
            'Origin': 'https://firesync.test', 'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'authorization,content-type'})
        assert response.status_code == 200
        assert 'authorization' in response.headers['access-control-allow-headers'].lower()


def test_without_a_field_database_the_routes_are_off_and_the_map_keeps_working(monkeypatch):
    monkeypatch.delenv('FIELD_DATABASE_URL', raising=False)
    with make_client() as client:
        response = client.post('/api/v1/ops', json={'name': 'Serra'})
        assert response.status_code == 503 and response.json()['error']['code'] == 'field_unavailable'
        assert join(client, 'RPT7K4XQ').status_code == 503
        assert client.get(f'/api/v1/ops/{uuid4()}/equipes').status_code == 503
        assert client.get('/api/v1/health').status_code == 200


def test_a_field_url_without_password_keeps_the_routes_off(monkeypatch):
    monkeypatch.setenv('FIELD_DATABASE_URL', 'postgresql://firesync_campo:@db:5432/firesync')
    with make_client() as client:
        assert client.post('/api/v1/ops', json={'name': 'Serra'}).status_code == 503


def test_an_unreachable_field_database_keeps_the_routes_off_and_the_map_up(monkeypatch):
    monkeypatch.setenv('FIELD_DATABASE_URL', 'postgresql://firesync_campo:senha@127.0.0.1:1/firesync')
    monkeypatch.setenv('FIELD_POOL_TIMEOUT', '0.5')
    with make_client() as client:
        assert client.post('/api/v1/ops', json={'name': 'Serra'}).status_code == 503
        assert client.get('/api/v1/health').status_code == 200


def test_an_operation_has_at_most_50_teams(client, field):
    command = create(client)
    for number in range(49):  # the command team is the first of the 50
        field.add_team(UUID(command['operation']['id']), f'Equipe {number}', 'crew', uuid4().bytes)
    response = client.post(f"/api/v1/ops/{command['operation']['id']}/equipes", json={'name': 'Equipe 50'},
                           headers=auth(command['token']))
    assert response.status_code == 400 and response.json()['error']['code'] == 'invalid_request'
