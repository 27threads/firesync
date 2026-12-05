from datetime import datetime, timedelta, UTC

from backend.domain.calculations.goes_status import goes_status

NOW = datetime(2026, 12, 5, 18, 30, tzinfo=UTC)


def ago(minutes):
    return NOW - timedelta(minutes=minutes)


def test_fire_in_the_last_hour_is_active_even_if_a_later_scan_was_clear():
    s = goes_status(ago(5), ago(25), 41.26, ago(5), None, NOW)
    assert s == {'status': 'active', 'checked_utc': '2026-12-05T18:25:00Z', 'last_fire_utc': '2026-12-05T18:05:00Z',
                 'last_fire_mw': 41.3}


def test_clear_sky_without_fire_is_not_seen_and_keeps_the_last_fire_time():
    s = goes_status(ago(5), ago(180), None, ago(5), ago(40), NOW)
    assert s['status'] == 'not_seen' and s['last_fire_utc'] == '2026-12-05T15:30:00Z' and s['last_fire_mw'] is None


def test_only_cloud_in_the_last_hour():
    assert goes_status(ago(5), None, None, ago(90), ago(5), NOW)['status'] == 'cloud'


def test_old_or_missing_readings_are_no_reading():
    assert goes_status(ago(120), ago(120), 10.0, ago(120), ago(120), NOW)['status'] == 'no_reading'
    assert goes_status(None, None, None, None, None, NOW) == {
        'status': 'no_reading', 'checked_utc': None, 'last_fire_utc': None, 'last_fire_mw': None}
