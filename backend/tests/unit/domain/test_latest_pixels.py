from datetime import datetime, UTC

from backend.domain.calculations.latest_pixels import latest_pixels


def pixel(satellite, hour, lon, frp=10, minute=0, lat=-3.0):
    return {'satellite': satellite, 'acquired_utc': datetime(2026, 11, 14, hour, minute, tzinfo=UTC),
            'longitude': lon, 'latitude': lat, 'frp': frp}


def test_newer_pass_of_another_satellite_replaces_the_same_spot():
    kept = latest_pixels([pixel('N20', 4, -60.0, frp=5), pixel('N21', 5, -60.001, frp=40)])
    assert [(p['satellite'], p['frp']) for p in kept] == [('N21', 40)]


def test_later_pass_of_the_same_satellite_also_replaces_the_spot():
    kept = latest_pixels([pixel('N20', 4, -60.0), pixel('N20', 16, -60.0005, frp=2)])
    assert [p['acquired_utc'].hour for p in kept] == [16]


def test_pixels_of_one_pass_side_by_side_are_all_kept():
    front = [pixel('N20', 4, -60.0 + i * 0.0034, minute=0) for i in range(4)]
    assert len(latest_pixels(front)) == 4


def test_spots_farther_than_a_pixel_are_kept_from_every_satellite():
    kept = latest_pixels([pixel('N20', 4, -60.0), pixel('N21', 5, -60.01)])
    assert {p['satellite'] for p in kept} == {'N20', 'N21'}


def test_same_time_keeps_the_higher_power_and_returns_in_time_order():
    kept = latest_pixels([pixel('N21', 4, -60.0, frp=1), pixel('N20', 4, -60.0, frp=9), pixel('N20', 2, -61.0)])
    assert [(p['satellite'], p['frp']) for p in kept] == [('N20', 10), ('N20', 9)]
