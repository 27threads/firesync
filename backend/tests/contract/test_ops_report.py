"""Field report routes (RFC 0005, step 8): the report in PDF and CSV, sending it by email and closing the operation."""
from datetime import datetime, timedelta, UTC

import pytest

from tests.contract.test_ops_routes import add_team, auth, create, join, make_client
from tests.fakes.field import FakeFieldRepository

T0 = datetime(2026, 12, 10, 14, tzinfo=UTC)
POINT = {'id': '3f2a7c1e-9d4b-4e2a-8c1f-0a1b2c3d4e5f', 'type': 'team', 'name': None, 'lat': -15.7, 'lon': -47.9,
         'at': '2026-12-10T13:00:00Z'}
REPORT = {'id': '7b1c2d3e-4f50-4617-8899-aabbccddeeff', 'point_id': POINT['id'], 'at': '2026-12-10T13:05:00Z',
          'status': 'em_combate', 'behavior': 'rapido', 'people': 9}


class Clock:
    def __init__(self):
        self.now = T0

    def __call__(self):
        return self.now


class FakeMailer:
    def __init__(self, fail=False):
        self.sent, self.fail = [], fail

    def send(self, to, subject, text, attachments):
        if self.fail:
            raise OSError('Resend is down')
        self.sent.append({'to': to, 'subject': subject, 'text': text, 'attachments': attachments})


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def mailer():
    return FakeMailer()


@pytest.fixture
def client(clock, mailer):
    with make_client(FakeFieldRepository(), clock=clock, mailer=mailer) as test_client:
        yield test_client


def operation_with_a_report(client):
    command = create(client)
    crew = join(client, add_team(client, command)['code']).json()
    sent = client.post(f"/api/v1/ops/{command['operation']['id']}/lote",
                       json={'points': [POINT], 'reports': [REPORT]}, headers=auth(crew['token']))
    assert len(sent.json()['accepted']) == 2
    return command, crew


def url(command, path):
    return f"/api/v1/ops/{command['operation']['id']}/{path}"


def test_the_command_downloads_the_report_in_csv_and_pdf(client):
    command, crew = operation_with_a_report(client)
    csv = client.get(url(command, 'relatorio.csv'), headers=auth(command['token']))
    assert csv.status_code == 200 and csv.headers['content-type'] == 'text/csv; charset=utf-8'
    assert csv.headers['cache-control'] == 'no-store'
    assert csv.headers['content-disposition'] == 'attachment; filename="firesync-operacao-2026-12-10.csv"'
    lines = csv.content.decode('utf-8-sig').splitlines()
    assert len(lines) == 2 and 'Equipe 3;Equipe;Equipe de combate' in lines[1] and 'Avançando rápido' in lines[1]
    pdf = client.get(url(command, 'relatorio.pdf'), headers=auth(command['token']))
    assert pdf.status_code == 200 and pdf.headers['content-type'] == 'application/pdf'
    assert pdf.content.startswith(b'%PDF-1.4') and 'Serra do Rio Preto'.encode('cp1252') in pdf.content
    assert client.get(url(command, 'relatorio.pdf'), headers=auth(crew['token'])).status_code == 403
    assert client.get(url(command, 'relatorio.csv')).status_code == 401


def test_closing_ends_the_crews_and_keeps_the_report_for_the_command(client, clock):
    command, crew = operation_with_a_report(client)
    assert client.post(url(command, 'encerrar'), headers=auth(crew['token'])).status_code == 403
    clock.now = T0 + timedelta(hours=5)
    closed = client.post(url(command, 'encerrar'), headers=auth(command['token']))
    assert closed.status_code == 200 and closed.headers['cache-control'] == 'no-store'
    assert closed.json() == {'closed_at': '2026-12-10T19:00:00Z', 'delete_after': '2027-03-10T19:00:00Z'}
    assert client.get(url(command, 'estado'), headers=auth(crew['token'])).status_code == 401
    assert client.get(url(command, 'estado'), headers=auth(command['token'])).status_code == 401
    assert client.post(url(command, 'encerrar'), headers=auth(command['token'])).status_code == 401
    pdf = client.get(url(command, 'relatorio.pdf'), headers=auth(command['token']))
    assert pdf.status_code == 200 and 'encerrada em 10/12/2026 16:00'.encode('cp1252') in pdf.content
    assert client.get(url(command, 'relatorio.csv'), headers=auth(crew['token'])).status_code == 401


def test_the_report_goes_by_email_without_keeping_the_addresses(client, mailer):
    command, crew = operation_with_a_report(client)
    state = client.get(url(command, 'estado'), headers=auth(command['token'])).json()
    assert state['report_email'] is True
    sent = client.post(url(command, 'relatorio/email'), json={'to': [' Ana@Exemplo.org ', 'b@exemplo.org']},
                       headers=auth(command['token']))
    assert sent.status_code == 200 and sent.json() == {'sent': 2}
    [mail] = mailer.sent
    assert mail['to'] == ['ana@exemplo.org', 'b@exemplo.org']
    assert mail['subject'] == 'Relatório da operação Serra do Rio Preto'
    assert [name for name, _ in mail['attachments']] == ['firesync-operacao-2026-12-10.pdf',
                                                          'firesync-operacao-2026-12-10.csv']
    assert mail['attachments'][0][1].startswith(b'%PDF')
    assert client.post(url(command, 'relatorio/email'), json={'to': ['a@b.org']},
                       headers=auth(crew['token'])).status_code == 403


@pytest.mark.parametrize('to', [[], ['sem-arroba'], ['a@b'], ['a@b.org'] * 6, 'a@b.org', [7], ['a@b.org\nBcc: c@d.org']])
def test_the_addresses_must_be_one_to_five_emails(client, to):
    command = create(client)
    response = client.post(url(command, 'relatorio/email'), json={'to': to}, headers=auth(command['token']))
    assert response.status_code == 400 and response.json()['error']['code'] == 'invalid_request'


def test_at_most_twenty_emails_per_operation_per_day(client, clock, mailer):
    command = create(client)
    other = create(client, 'Outra')
    for _ in range(4):
        assert client.post(url(command, 'relatorio/email'), json={'to': [f'{n}@b.org' for n in range(5)]},
                           headers=auth(command['token'])).status_code == 200
    refused = client.post(url(command, 'relatorio/email'), json={'to': ['x@b.org']}, headers=auth(command['token']))
    assert refused.status_code == 429 and refused.json()['error']['code'] == 'too_many_emails'
    assert client.post(url(other, 'relatorio/email'), json={'to': ['x@b.org']},
                       headers=auth(other['token'])).status_code == 200
    clock.now = T0 + timedelta(days=1)
    assert client.post(url(command, 'relatorio/email'), json={'to': ['x@b.org']},
                       headers=auth(command['token'])).status_code == 200
    assert len(mailer.sent) == 6


def test_a_failed_email_says_so_and_does_not_count():
    failing = FakeMailer(fail=True)
    with make_client(FakeFieldRepository(), clock=Clock(), mailer=failing) as client:
        command = create(client)
        response = client.post(url(command, 'relatorio/email'), json={'to': ['a@b.org']},
                               headers=auth(command['token']))
        assert response.status_code == 502 and response.json()['error']['code'] == 'email_failed'


def test_without_an_email_key_the_button_goes_away(monkeypatch):
    monkeypatch.delenv('RESEND_API_KEY', raising=False)
    with make_client(FakeFieldRepository(), clock=Clock()) as client:
        command = create(client)
        state = client.get(url(command, 'estado'), headers=auth(command['token'])).json()
        assert state['report_email'] is False
        response = client.post(url(command, 'relatorio/email'), json={'to': ['a@b.org']},
                               headers=auth(command['token']))
        assert response.status_code == 503 and response.json()['error']['code'] == 'email_off'
        assert client.get(url(command, 'relatorio.csv'), headers=auth(command['token'])).status_code == 200
