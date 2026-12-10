"""The Resend adapter (RFC 0005, step 8): one HTTPS call with the attachments in base64, nothing else stored."""
import base64
import json

import pytest

from backend.adapters.outbound.resend import ResendMailer, mailer_from_env


class Response:
    def __init__(self, status):
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def test_sends_one_request_with_the_key_and_the_files():
    calls = []

    def opener(request, timeout):
        calls.append((request, timeout))
        return Response(200)

    ResendMailer('re_test', 'firesync <relatorio@exemplo.org>', opener).send(
        ['a@b.org'], 'Assunto', 'Texto', [('r.pdf', b'%PDF'), ('r.csv', b'a;b')])
    [(request, timeout)] = calls
    assert request.full_url == 'https://api.resend.com/emails' and request.get_method() == 'POST'
    assert request.get_header('Authorization') == 'Bearer re_test' and timeout == 20
    body = json.loads(request.data)
    assert body['from'] == 'firesync <relatorio@exemplo.org>' and body['to'] == ['a@b.org']
    assert body['subject'] == 'Assunto' and body['text'] == 'Texto'
    assert body['attachments'] == [{'filename': 'r.pdf', 'content': base64.b64encode(b'%PDF').decode()},
                                   {'filename': 'r.csv', 'content': base64.b64encode(b'a;b').decode()}]


def test_an_unexpected_answer_is_an_error():
    with pytest.raises(OSError):
        ResendMailer('k', 'f', lambda request, timeout: Response(202 + 200)).send(['a@b.org'], 's', 't', [])


def test_the_key_comes_from_the_environment(monkeypatch):
    monkeypatch.delenv('RESEND_API_KEY', raising=False)
    assert mailer_from_env() is None
    monkeypatch.setenv('RESEND_API_KEY', 're_x')
    monkeypatch.delenv('REPORT_EMAIL_FROM', raising=False)
    mailer = mailer_from_env()
    assert mailer.key == 're_x' and mailer.sender == 'firesync <relatorio@firesync.nogranlabs.com.br>'
    monkeypatch.setenv('REPORT_EMAIL_FROM', 'Outro <o@exemplo.org>')
    assert mailer_from_env().sender == 'Outro <o@exemplo.org>'
