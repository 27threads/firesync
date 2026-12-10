"""Field report rules (RFC 0005): join codes, session tokens, names and expiry. Pure functions, no I/O."""
from datetime import timedelta
import hashlib
import secrets

# 32 symbols without 0/O and 1/I, which look alike on paper and sound alike on the radio.
ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
CODE_LENGTH = 8
NEW_OPERATION_TTL = timedelta(days=7)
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
