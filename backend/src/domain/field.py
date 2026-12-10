"""Field report rules (RFC 0005): join codes, session tokens, names and expiry. Pure functions, no I/O."""
from datetime import datetime, timedelta, UTC
import base64
import binascii
import hashlib
import math
import re
import secrets
from uuid import UUID

# 32 symbols without 0/O and 1/I, which look alike on paper and sound alike on the radio.
ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
CODE_LENGTH = 8
NEW_OPERATION_TTL = timedelta(days=7)
RETENTION = timedelta(days=90)  # after the last point or report; the RFC's "apagar_em"
POINT_NAME_MAX, TEXT_MAX, PEOPLE_MAX = 40, 280, 5000
MAX_POINTS = 500  # per operation, so one session cannot fill the database (RFC 0005)
OLDEST = datetime(2020, 1, 1, tzinfo=UTC)
CLOCK_AHEAD = timedelta(days=1)  # a phone clock may be wrong; a whole day ahead is not a real report
# A slow hash with a fixed salt: the lookup needs the same digest every time, and a stolen table of 8-symbol
# codes (2^40 of them) stays expensive to reverse. Tokens are 256 random bits, so a plain SHA-256 is enough.
CODE_SALT = b'firesync-campo-codigo'


def new_code(randbelow=secrets.randbelow) -> str:
    return ''.join(ALPHABET[randbelow(len(ALPHABET))] for _ in range(CODE_LENGTH))


def normalize_code(typed) -> str | None:
    """Accept what people type or dictate: lower case, spaces and hyphens. None when it cannot be a code."""
    if not isinstance(typed, str):
        return None
    code = typed.replace(' ', '').replace('-', '').upper()
    return code if len(code) == CODE_LENGTH and all(symbol in ALPHABET for symbol in code) else None


def display_code(code: str) -> str:
    return f'{code[:4]} {code[4:]}'


def code_digest(code: str) -> bytes:
    return hashlib.scrypt(code.encode(), salt=CODE_SALT, n=2 ** 14, r=8, p=1, dklen=32)


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_digest(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def clean_name(value, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    name = ' '.join(value.split())
    return name if 0 < len(name) <= limit else None


def new_operation_expiry(now):
    return now + NEW_OPERATION_TTL


POINT_TYPES = {'team': 'equipe', 'command': 'comando', 'planned_front': 'frente_prevista'}
COMMAND_ONLY = {'command', 'planned_front'}
# API key -> (database column, options). Options follow migration 008 and the RFC 0005 table, in a fixed order:
# the compact report sends an option's position, so new options only go at the end (or in a new version).
ONE_OF = {
    'status': ('status', ('a_caminho', 'em_combate', 'controlado', 'extinto', 'falso_alarme')),
    'behavior': ('comportamento', ('fumaca', 'rasteiro', 'rapido', 'copa', 'fagulhas')),
    'spread': ('velocidade', ('baixa', 'moderada', 'alta', 'extrema')),
    'size': ('tamanho', ('lt1', '1_10', '10_100', '100_1000', 'gt1000')),
    'vegetation': ('vegetacao', ('campo', 'cerrado', 'mata', 'pasto', 'lavoura', 'outra')),
    'threatened_distance': ('ameacado_dist', ('lt500', '500_2000', 'gt2000')),
    'extinguished_by': ('como_apagou', ('direto', 'aceiro', 'chuva', 'sozinho')),
    'cause': ('causa', ('raio', 'queima_agricola', 'criminosa', 'nao_sabe')),
}
MANY_OF = {
    'threatened': ('ameacado', ('casas', 'estrada', 'rede_eletrica', 'lavoura_criacao', 'area_protegida', 'nada')),
    'reinforcement': ('reforco', ('pessoas', 'agua', 'aviao', 'maquina', 'nao')),
    'structures': ('estrutura', ('nenhuma', 'casa', 'cerca', 'rede_eletrica', 'outra')),
}
REPORT_KEYS = {'id', 'point_id', 'at', 'people', 'text', *ONE_OF, *MANY_OF}
COLUMNS = [column for column, _ in ONE_OF.values()] + [column for column, _ in MANY_OF.values()] + ['pessoas', 'texto']


class Invalid(ValueError):
    """One point or report out of the rules; the rest of the batch still goes in."""


def as_uuid(value):
    try:
        return UUID(value)
    except (TypeError, ValueError, AttributeError):
        raise Invalid from None


def phone_time(value, now):
    try:
        moment = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        raise Invalid from None
    if moment.tzinfo is None or not OLDEST <= moment <= now + CLOCK_AHEAD:
        raise Invalid
    return moment.astimezone(UTC)


def coordinate(value, limit):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or abs(value) > limit:
        raise Invalid
    return float(value)


def parse_point(raw, role, now):
    """(point, None) or (None, 'invalid' | 'forbidden'). Only the command marks command posts and planned fronts."""
    try:
        if not isinstance(raw, dict) or raw.get('type') not in POINT_TYPES:
            raise Invalid
        name = raw.get('name')
        if name is not None and (name := clean_name(name, POINT_NAME_MAX)) is None:
            raise Invalid
        point = {'id': as_uuid(raw.get('id')), 'type': raw['type'], 'name': name,
                 'lat': coordinate(raw.get('lat'), 90), 'lon': coordinate(raw.get('lon'), 180),
                 'at': phone_time(raw.get('at'), now)}
    except Invalid:
        return None, 'invalid'
    if point['type'] in COMMAND_ONLY and role != 'command':
        return None, 'forbidden'
    return point, None


def parse_report(raw, now):
    """(report with database column names, None) or (None, 'invalid'). Every field but the ids and time is optional."""
    try:
        if not isinstance(raw, dict) or not set(raw) <= REPORT_KEYS:
            raise Invalid
        report = {'id': as_uuid(raw.get('id')), 'point_id': as_uuid(raw.get('point_id')),
                  'at': phone_time(raw.get('at'), now), **dict.fromkeys(COLUMNS)}
        for key, (column, options) in ONE_OF.items():
            if raw.get(key) is not None:
                report[column] = raw[key] if isinstance(raw[key], str) and raw[key] in options else invalid()
        for key, (column, options) in MANY_OF.items():
            value = raw.get(key)
            if value is not None:
                ok = isinstance(value, list) and value and all(isinstance(item, str) and item in options for item in value)
                report[column] = list(dict.fromkeys(value)) if ok else invalid()
        people, text = raw.get('people'), raw.get('text')
        if people is not None:
            ok = isinstance(people, int) and not isinstance(people, bool) and 0 <= people <= PEOPLE_MAX
            report['pessoas'] = people if ok else invalid()
        if text is not None:
            report['texto'] = text if isinstance(text, str) and len(text) <= TEXT_MAX else invalid()
    except Invalid:
        return None, 'invalid'
    return report, None


def invalid():
    raise Invalid


API_KEYS = {column: key for key, (column, _) in {**ONE_OF, **MANY_OF}.items()} | {'pessoas': 'people', 'texto': 'text'}
POINT_TYPE_FROM_DB = {column: key for key, column in POINT_TYPES.items()}


def iso(moment) -> str:
    return moment.astimezone(UTC).isoformat().replace('+00:00', 'Z')


def report_fields(columns: dict) -> dict:
    """The filled report fields, with the API names (only what the crew sent)."""
    return {API_KEYS[column]: value for column, value in columns.items() if value is not None}


# Compact report (RFC 0005, layers 5 and 6): one SMS or radio text message, sent or relayed by any member.
# F1|team tag|point id|report id|time|lat|lon|fields|text
#   team tag: first 6 hex digits of the author's team id; point and report ids: 16 bytes in base64url (22 symbols),
#   the same ids as on the phone, so a report that also arrives by 4G or QR is stored once;
#   time: Unix seconds in base 36; lat and lon: degrees with up to 5 decimals;
#   fields: tokens joined by "." with a letter and the option's position (digits for a list), "p" + people and
#   "k" + point type (team when absent); text: the rest of the message, cut so that it all fits in 160 characters.
COMPACT_VERSION, COMPACT_MAX = 'F1', 160
COMPACT_LETTERS = {'s': 'status', 'b': 'behavior', 'v': 'spread', 't': 'size', 'g': 'vegetation',
                   'd': 'threatened_distance', 'e': 'extinguished_by', 'c': 'cause', 'a': 'threatened',
                   'r': 'reinforcement', 'x': 'structures'}
POINT_TYPE_ORDER = ('team', 'command', 'planned_front')
COMPACT_TAG = re.compile(r'[0-9a-f]{6}')
COMPACT_DEGREES = re.compile(r'-?\d{1,3}(\.\d{1,5})?')
COMPACT_TOKEN = re.compile(r'([a-z])(\d+)')


def compact_id(value):
    try:
        raw = base64.urlsafe_b64decode(value + '==') if len(value) == 22 else b''
    except (binascii.Error, ValueError):
        raw = b''
    if len(raw) != 16:
        raise Invalid
    return str(UUID(bytes=raw))


def compact_degrees(value):
    if not COMPACT_DEGREES.fullmatch(value):
        raise Invalid
    return float(value)


def compact_fields(text):
    """The report fields as the API sends them, plus the point type."""
    raw, kind = {}, 'team'
    for token in filter(None, text.split('.')):
        match = COMPACT_TOKEN.fullmatch(token)
        if not match or match[1] in raw or (match[1] == 'k' and kind != 'team'):
            raise Invalid
        letter, digits = match.groups()
        if letter == 'p':
            raw[letter] = int(digits)
        elif letter == 'k':
            kind = POINT_TYPE_ORDER[int(digits)] if int(digits) < len(POINT_TYPE_ORDER) else invalid()
        elif letter in COMPACT_LETTERS:
            key = COMPACT_LETTERS[letter]
            options = {**ONE_OF, **MANY_OF}[key][1]
            picked = [options[int(digit)] if int(digit) < len(options) else invalid() for digit in digits]
            raw[letter] = picked if key in MANY_OF else (picked[0] if len(picked) == 1 else invalid())
        else:
            raise Invalid
    return {('people' if letter == 'p' else COMPACT_LETTERS[letter]): value for letter, value in raw.items()}, kind


def parse_compact(message, now):
    """({'team_tag', 'point', 'report'}, None) or (None, 'invalid')."""
    try:
        if not isinstance(message, str) or len(message) > COMPACT_MAX:
            raise Invalid
        parts = message.split('|', 8)
        if len(parts) != 9 or parts[0] != COMPACT_VERSION or not COMPACT_TAG.fullmatch(parts[1]):
            raise Invalid
        _, tag, point_id, report_id, seconds, lat, lon, fields, text = parts
        moment = datetime.fromtimestamp(int(seconds, 36), UTC).isoformat()
        fields, kind = compact_fields(fields)
        point = {'id': compact_id(point_id), 'type': kind, 'lat': compact_degrees(lat), 'lon': compact_degrees(lon),
                 'at': moment}
        report = {'id': compact_id(report_id), 'point_id': point['id'], 'at': moment, **fields,
                  **({'text': text} if text else {})}
    except (Invalid, ValueError, OverflowError):
        return None, 'invalid'
    point, reason = parse_point(point, 'command', now)  # the author's role is checked once the team is known
    report, reason = (parse_report(report, now) if point else (None, reason))
    return ({'team_tag': tag, 'point': point, 'report': report}, None) if report else (None, 'invalid')
