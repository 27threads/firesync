"""Field report rules (RFC 0005): join codes, names and the expiry of a new operation."""
from datetime import datetime, timedelta, UTC

import pytest

from backend.domain.field import (ALPHABET, clean_name, code_digest, display_code, new_code, new_operation_expiry,
                                  normalize_code, token_digest)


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
