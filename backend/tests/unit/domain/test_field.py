"""Field report rules (RFC 0005): join codes, names, expiry, points, reports and the compact report."""
import base64
from datetime import datetime, timedelta, UTC
from uuid import UUID

import pytest

from backend.domain.field import (ALPHABET, clean_name, code_digest, display_code, new_code, new_operation_expiry,
                                  normalize_code, parse_compact, parse_point, parse_report, token_digest)


def test_alphabet_has_32_symbols_without_the_ones_that_look_alike():
    assert len(ALPHABET) == len(set(ALPHABET)) == 32
    assert not set('01IO') & set(ALPHABET)


def test_new_code_has_8_symbols_of_the_alphabet():
    picks = iter(range(8))
    assert new_code(lambda size: next(picks)) == ALPHABET[:8]
    assert all(symbol in ALPHABET for symbol in new_code())


@pytest.mark.parametrize('typed, expected', [
    ('RPT7K4XQ', 'RPT7K4XQ'), (' rpt7-k4xq ', 'RPT7K4XQ'), ('RPT7 K4XQ', 'RPT7K4XQ'),
    ('RPT0K4XQ', None), ('RPT7K4X', None), ('RPT7K4XQ2', None), ('', None), (None, None), (12345678, None),
])
def test_codes_are_read_as_people_type_them(typed, expected):
    assert normalize_code(typed) == expected


def test_display_code_splits_in_two_groups_for_the_radio():
    assert display_code('RPT7K4XQ') == 'RPT7 K4XQ'


def test_digests_are_stable_and_different_for_codes_and_tokens():
    assert code_digest('RPT7K4XQ') == code_digest('RPT7K4XQ') != code_digest('RPT7K4XR')
    assert token_digest('abc') == token_digest('abc') != token_digest('abd')
    assert len(code_digest('RPT7K4XQ')) == len(token_digest('abc')) == 32


@pytest.mark.parametrize('value, limit, expected', [
    ('  Equipe   3 ', 40, 'Equipe 3'), ('Serra do Rio Preto', 80, 'Serra do Rio Preto'), ('x' * 40, 40, 'x' * 40),
    ('x' * 41, 40, None), ('   ', 40, None), ('', 40, None), (None, 40, None), (3, 40, None),
])
def test_names_are_trimmed_and_limited(value, limit, expected):
    assert clean_name(value, limit) == expected


def test_a_new_operation_expires_in_7_days():
    now = datetime(2026, 12, 10, 12, tzinfo=UTC)
    assert new_operation_expiry(now) == now + timedelta(days=7)


POINT = {'id': '3f2a7c1e-9d4b-4e2a-8c1f-0a1b2c3d4e5f', 'type': 'team', 'name': ' Equipe  3 ',
         'lat': -15.79123, 'lon': -47.88231, 'at': '2026-12-10T14:10:00-03:00'}
REPORT = {'id': '7b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e', 'point_id': POINT['id'], 'at': '2026-12-10T17:12:00Z',
          'status': 'em_combate', 'behavior': 'rapido', 'spread': 'alta', 'size': '10_100', 'vegetation': 'cerrado',
          'threatened': ['casas', 'estrada'], 'threatened_distance': 'lt500', 'reinforcement': ['agua'],
          'people': 12, 'extinguished_by': 'aceiro', 'cause': 'nao_sabe', 'structures': ['cerca'],
          'text': 'Aceiro pronto na face norte'}
NOW = datetime(2026, 12, 10, 18, tzinfo=UTC)


def test_a_point_from_the_phone_is_read_with_its_own_time():
    point, reason = parse_point(POINT, 'crew', NOW)
    assert reason is None
    assert point == {'id': UUID(POINT['id']), 'type': 'team', 'name': 'Equipe 3', 'lat': -15.79123, 'lon': -47.88231,
                     'at': datetime(2026, 12, 10, 17, 10, tzinfo=UTC)}


@pytest.mark.parametrize('change', [
    {'id': 'x'}, {'id': None}, {'type': 'base'}, {'lat': 91}, {'lon': -181}, {'lat': 'a'}, {'lat': True},
    {'lat': float('nan')}, {'at': '2026-12-10T14:10:00'}, {'at': 'ontem'}, {'at': '2019-12-31T23:59:00Z'},
    {'at': '2026-12-12T18:00:01Z'}, {'name': 'x' * 41},
])
def test_a_point_out_of_the_rules_is_invalid(change):
    assert parse_point({**POINT, **change}, 'command', NOW) == (None, 'invalid')


def test_only_the_command_marks_command_posts_and_planned_fronts():
    for kind in ('command', 'planned_front'):
        assert parse_point({**POINT, 'type': kind}, 'crew', NOW) == (None, 'forbidden')
        assert parse_point({**POINT, 'type': kind}, 'command', NOW)[0]['type'] == kind


def test_a_point_without_name_keeps_none():
    point, _ = parse_point({key: value for key, value in POINT.items() if key != 'name'}, 'crew', NOW)
    assert point['name'] is None


def test_a_full_report_maps_to_the_database_columns():
    report, reason = parse_report(REPORT, NOW)
    assert reason is None
    assert report == {'id': UUID(REPORT['id']), 'point_id': UUID(POINT['id']),
                      'at': datetime(2026, 12, 10, 17, 12, tzinfo=UTC),
                      'status': 'em_combate', 'comportamento': 'rapido', 'velocidade': 'alta', 'tamanho': '10_100',
                      'vegetacao': 'cerrado', 'ameacado': ['casas', 'estrada'], 'ameacado_dist': 'lt500',
                      'reforco': ['agua'], 'pessoas': 12, 'como_apagou': 'aceiro', 'causa': 'nao_sabe',
                      'estrutura': ['cerca'], 'texto': 'Aceiro pronto na face norte'}


def test_a_report_with_only_a_status_leaves_the_rest_empty():
    report, _ = parse_report({'id': REPORT['id'], 'point_id': POINT['id'], 'at': REPORT['at'], 'status': 'extinto'},
                             NOW)
    assert report['status'] == 'extinto' and report['texto'] is None and report['ameacado'] is None


@pytest.mark.parametrize('change', [
    {'status': 'apagado'}, {'status': ['em_combate']}, {'behavior': 'forte'}, {'threatened': ['escola']}, {'threatened': 'casas'},
    {'threatened': []}, {'people': -1}, {'people': 5001}, {'people': 2.5}, {'people': True}, {'text': 'x' * 281},
    {'text': 3}, {'point_id': 'x'}, {'at': None}, {'extra': 1},
])
def test_a_report_out_of_the_rules_is_invalid(change):
    assert parse_report({**REPORT, **change}, NOW) == (None, 'invalid')


def test_report_and_point_must_be_objects():
    assert parse_report([], NOW) == (None, 'invalid')
    assert parse_point('ponto', 'crew', NOW) == (None, 'invalid')


TEAM_HEX = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
PID, RID = UUID(POINT['id']), UUID(REPORT['id'])


def b64(value):
    return base64.urlsafe_b64encode(value.bytes).decode().rstrip('=')


def compact(fields='s1.b2.a01.r1.p12', text='Aceiro pronto | norte', moment=None, lat='-15.79123', lon='-47.88231'):
    seconds = int((moment or datetime(2026, 12, 10, 17, 12, tzinfo=UTC)).timestamp())
    return '|'.join(['F1', TEAM_HEX[:6], b64(PID), b64(RID), base36(seconds), lat, lon, fields, text])


def base36(number):
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    out = ''
    while number:
        number, rest = divmod(number, 36)
        out = digits[rest] + out
    return out


def test_a_compact_report_carries_team_point_report_and_fields():
    message, reason = parse_compact(compact(), NOW)
    assert reason is None and len(compact()) <= 160
    assert message['team_tag'] == 'a1b2c3'
    assert message['point'] == {'id': PID, 'type': 'team', 'name': None, 'lat': -15.79123, 'lon': -47.88231,
                                'at': datetime(2026, 12, 10, 17, 12, tzinfo=UTC)}
    report = message['report']
    assert (report['id'], report['point_id'], report['at']) == (RID, PID, datetime(2026, 12, 10, 17, 12, tzinfo=UTC))
    assert (report['status'], report['comportamento'], report['ameacado'], report['reforco'], report['pessoas']) == (
        'em_combate', 'rapido', ['casas', 'estrada'], ['agua'], 12)
    assert report['texto'] == 'Aceiro pronto | norte' and report['velocidade'] is None


def test_a_compact_report_may_be_only_a_position():
    message, _ = parse_compact(compact(fields='', text=''), NOW)
    assert message['report']['status'] is None and message['report']['texto'] is None
    assert parse_compact(compact(fields='k1'), NOW)[0]['point']['type'] == 'command'


@pytest.mark.parametrize('bad', [
    'F2' + compact()[2:], compact().replace('|a1b2c3|', '|a1b2|'), compact().replace(b64(PID), '!' * 22), compact().replace(b64(PID), b64(PID)[:21]), compact().replace(b64(PID), b64(PID)[:21] + '!'),
    compact(fields='s9'), compact(fields='s1.s2'), compact(fields='z1'), compact(fields='a07'), compact(fields='pX'),
    compact(fields='p5001'), compact(lat='91'), compact(lon='-47.8823100'), compact(lat='1e1'),
    compact(text='x' * 120), compact(moment=datetime(2019, 1, 1, tzinfo=UTC)), 'F1|curto', 3,
])
def test_a_compact_report_out_of_the_rules_is_invalid(bad):
    assert parse_compact(bad, NOW) == (None, 'invalid')
