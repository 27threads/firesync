"""Field report routes (RFC 0005, step 3): create an operation, join with a code, teams and new codes."""
import base64
from datetime import datetime, timedelta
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
    return TestClient(create_app(repository=FakeApiRepository(), clock=options.pop('clock', lambda: NOW),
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



class WallClock:
    def __init__(self):
        self.now = NOW

    def __call__(self):
        return self.now


def point(kind='team', **extra):
    return {'id': str(uuid4()), 'type': kind, 'name': 'Equipe 3', 'lat': -15.79, 'lon': -47.88,
            'at': '2026-11-14T14:00:00Z', **extra}


def a_report(point_id, **extra):
    return {'id': str(uuid4()), 'point_id': point_id, 'at': '2026-11-14T14:05:00Z', 'status': 'em_combate', **extra}


def send(client, member, points=(), reports=()):
    return client.post(f"/api/v1/ops/{member['operation']['id']}/lote", headers=auth(member['token']),
                       json={'points': list(points), 'reports': list(reports)})


def state(client, member, since=None):
    query = f'?desde={since}' if since else ''
    response = client.get(f"/api/v1/ops/{member['operation']['id']}/estado{query}", headers=auth(member['token']))
    assert response.status_code == 200, response.text
    return response.json()


def crew_of(client, command):
    return join(client, add_team(client, command)['code']).json()


def test_a_crew_report_reaches_the_command(client):
    command = create(client)
    crew = crew_of(client, command)
    marked = point()
    sent = a_report(marked['id'], threatened=['casas'], people=12, text='Aceiro pronto')
    response = send(client, crew, [marked], [sent])
    assert response.status_code == 200 and response.headers['cache-control'] == 'no-store'
    assert response.json() == {'server_time': '2026-11-14T15:00:00Z', 'accepted': [marked['id'], sent['id']],
                                'rejected': []}
    seen = state(client, command)
    assert seen['server_time'] == '2026-11-14T15:00:00Z'
    assert [team['name'] for team in seen['teams']] == ['Comando', 'Equipe 3']
    assert seen['points'] == [{'id': marked['id'], 'team_id': crew['team']['id'], 'type': 'team', 'name': 'Equipe 3',
                               'lat': -15.79, 'lon': -47.88, 'at': '2026-11-14T14:00:00Z',
                               'received_at': '2026-11-14T15:00:00Z'}]
    assert seen['reports'] == [{'id': sent['id'], 'point_id': marked['id'], 'team_id': crew['team']['id'],
                                'at': '2026-11-14T14:05:00Z', 'received_at': '2026-11-14T15:00:00Z',
                                'status': 'em_combate', 'threatened': ['casas'], 'people': 12,
                                'text': 'Aceiro pronto'}]


def test_the_same_batch_twice_is_stored_once(client):
    crew = crew_of(client, command := create(client))
    marked = point()
    sent = a_report(marked['id'])
    for _ in range(2):
        assert send(client, crew, [marked], [sent]).json()['accepted'] == [marked['id'], sent['id']]
    assert len(state(client, command)['reports']) == 1


def test_since_returns_only_what_changed_after_the_last_look():
    clock = WallClock()
    with make_client(FakeFieldRepository(), clock=clock) as client:
        command = create(client)
        crew = crew_of(client, command)
        first = point()
        send(client, crew, [first], [a_report(first['id'])])
        clock.now += timedelta(minutes=1)
        last_look = state(client, command)['server_time']
        clock.now += timedelta(minutes=1)
        later = a_report(first['id'], status='controlado')
        send(client, crew, reports=[later])
        seen = state(client, command, last_look)
        assert seen['points'] == [] and [report['id'] for report in seen['reports']] == [later['id']]


def test_bad_items_are_refused_one_by_one(client):
    crew = crew_of(client, command := create(client))
    good, bad = point(), point(lat=200)
    response = send(client, crew, [good, bad, 'ponto'], [a_report(good['id'], status='apagado'),
                                                       a_report(str(uuid4())), a_report(good['id'])])
    body = response.json()
    assert len(body['accepted']) == 2 and body['accepted'][0] == good['id']
    assert [item['reason'] for item in body['rejected']] == ['invalid', 'invalid', 'invalid', 'point_not_found']
    assert body['rejected'][0]['id'] == bad['id'] and body['rejected'][1]['id'] is None
    other = create(client, 'Outra')
    foreign = point()
    send(client, other, [{**foreign, 'type': 'command'}])
    refused = send(client, crew, reports=[a_report(foreign['id'])]).json()
    assert refused['rejected'][0]['reason'] == 'point_not_found'
    assert len(state(client, command)['reports']) == 1


def test_who_may_mark_and_move_each_point(client):
    command = create(client)
    crew = crew_of(client, command)
    assert send(client, crew, [point('planned_front')]).json()['rejected'][0]['reason'] == 'forbidden'
    post = point('command', name='Base')
    send(client, command, [post])
    moved = send(client, crew, [{**post, 'type': 'team', 'at': '2026-11-14T14:30:00Z'}]).json()
    assert moved['rejected'] == [{'id': post['id'], 'reason': 'forbidden'}]
    mine = point()
    send(client, crew, [mine])
    by_command = send(client, command, [{**mine, 'lat': -15.8, 'at': '2026-11-14T14:30:00Z'}]).json()
    assert by_command['accepted'] == [mine['id']]
    [seen] = [item for item in state(client, crew)['points'] if item['id'] == mine['id']]
    assert seen['lat'] == -15.8 and seen['team_id'] == crew['team']['id']


def test_an_older_position_from_a_late_phone_does_not_win(client):
    crew = crew_of(client, create(client))
    mine = point(at='2026-11-14T14:30:00Z')
    send(client, crew, [mine])
    late = send(client, crew, [{**mine, 'lat': -10.0, 'at': '2026-11-14T14:00:00Z'}]).json()
    assert late['accepted'] == [mine['id']]  # nothing left to send, even though it changed nothing
    assert state(client, crew)['points'][0]['lat'] == -15.79


def test_every_accepted_item_pushes_the_deletion_to_90_days_later(client, field):
    crew = crew_of(client, command := create(client))
    send(client, crew, [point()])
    assert field.operations[UUID(command['operation']['id'])]['expires'] == NOW + timedelta(days=90)


def test_an_operation_holds_at_most_500_points(client, field):
    crew = crew_of(client, command := create(client))
    operation = UUID(command['operation']['id'])
    for _ in range(500):
        field.points[uuid4()] = {'operation': operation, 'team': UUID(crew['team']['id']), 'type': 'team',
                                 'name': None, 'lat': 0.0, 'lon': 0.0, 'at': NOW, 'received': NOW}
    assert send(client, crew, [point()]).json()['rejected'][0]['reason'] == 'limit'


@pytest.mark.parametrize('payload', [[], {'points': 'x'}, {'reports': {}}, {'points': [{}] * 201},
                                     {'points': [{}] * 100, 'reports': [{}] * 101}])
def test_a_batch_has_lists_and_at_most_200_items(client, payload):
    crew = crew_of(client, command := create(client))
    response = client.post(f"/api/v1/ops/{command['operation']['id']}/lote", json=payload, headers=auth(crew['token']))
    assert response.status_code == 400 and response.json()['error']['code'] == 'invalid_request'


@pytest.mark.parametrize('since', ['ontem', '2026-11-14T14:00:00'])
def test_since_must_be_a_time_with_zone(client, since):
    command = create(client)
    response = client.get(f"/api/v1/ops/{command['operation']['id']}/estado?desde={since}",
                          headers=auth(command['token']))
    assert response.status_code == 400 and response.json()['error']['code'] == 'invalid_request'


def test_state_and_batch_need_a_session(client):
    command = create(client)
    assert client.get(f"/api/v1/ops/{command['operation']['id']}/estado").status_code == 401
    assert client.post(f"/api/v1/ops/{command['operation']['id']}/lote", json={}).status_code == 401


def short(author, point_id, report_id, fields='s2', text='Controlado', at='2026-11-14T14:20:00+00:00'):
    def b64(value):
        return base64.urlsafe_b64encode(UUID(value).bytes).decode().rstrip('=')
    seconds, digits, out = int(datetime.fromisoformat(at).timestamp()), '0123456789abcdefghijklmnopqrstuvwxyz', ''
    while seconds:
        seconds, rest = divmod(seconds, 36)
        out = digits[rest] + out
    tag = UUID(author['team']['id']).hex[:6]
    return '|'.join(['F1', tag, b64(point_id), b64(report_id), out, '-15.8', '-47.9', fields, text])


def test_a_relayed_compact_report_counts_for_its_author_and_only_once(client):
    command = create(client)
    crew = crew_of(client, command)
    marked = point()
    send(client, crew, [marked])
    report_id = str(uuid4())
    relayed = client.post(
        f"/api/v1/ops/{command['operation']['id']}/lote", headers=auth(command['token']),
        json={'compact': [short(crew, marked['id'], report_id)]}).json()
    assert relayed['accepted'] == [report_id] and relayed['rejected'] == []
    again = send(client, crew, reports=[a_report(marked['id'], id=report_id, status='controlado')]).json()
    assert again['accepted'] == [report_id]
    seen = state(client, command)
    assert [(item['team_id'], item['status'], item['text']) for item in seen['reports']] == [
        (crew['team']['id'], 'controlado', 'Controlado')]
    [moved] = seen['points']
    assert (moved['lat'], moved['name'], moved['team_id']) == (-15.8, 'Equipe 3', crew['team']['id'])


def test_a_compact_report_needs_a_known_author_with_the_right_role(client):
    command = create(client)
    crew = crew_of(client, command)
    stranger = {'team': {'id': str(uuid4())}}
    body = client.post(f"/api/v1/ops/{command['operation']['id']}/lote", headers=auth(crew['token']),
                       json={'compact': [short(stranger, str(uuid4()), str(uuid4())),
                                         short(crew, str(uuid4()), str(uuid4()), fields='k2'),
                                         'F1|curto']}).json()
    assert [item['reason'] for item in body['rejected']] == ['team_not_found', 'forbidden', 'invalid']
    assert body['accepted'] == [] and body['rejected'][2]['id'] is None


def test_compact_reports_count_in_the_batch_limit(client):
    crew = crew_of(client, command := create(client))
    response = client.post(f"/api/v1/ops/{command['operation']['id']}/lote", headers=auth(crew['token']),
                           json={'points': [{}] * 100, 'compact': ['x'] * 101})
    assert response.status_code == 400
