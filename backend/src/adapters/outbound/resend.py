"""Email through Resend's free plan (RFC 0005, step 8): one HTTPS call, no library. Off without RESEND_API_KEY."""
import base64
import json
import os
import urllib.request

DEFAULT_SENDER = 'firesync <relatorio@firesync.nogranlabs.com.br>'  # the domain must be verified in Resend


class ResendMailer:
    URL = 'https://api.resend.com/emails'

    def __init__(self, key: str, sender: str, opener=urllib.request.urlopen, timeout=20):
        self.key, self.sender, self.opener, self.timeout = key, sender, opener, timeout

    def send(self, to, subject, text, attachments):
        body = {'from': self.sender, 'to': to, 'subject': subject, 'text': text,
                'attachments': [{'filename': name, 'content': base64.b64encode(content).decode()}
                                for name, content in attachments]}
        request = urllib.request.Request(self.URL, data=json.dumps(body).encode(), method='POST', headers={
            'Authorization': f'Bearer {self.key}', 'Content-Type': 'application/json', 'User-Agent': 'firesync'})
        with self.opener(request, timeout=self.timeout) as response:  # 4xx and 5xx raise HTTPError
            if response.status >= 300:
                raise OSError(f'Resend answered {response.status}')


def mailer_from_env():
    key = os.environ.get('RESEND_API_KEY', '')
    return ResendMailer(key, os.environ.get('REPORT_EMAIL_FROM') or DEFAULT_SENDER) if key else None
