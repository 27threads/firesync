"""Field report use cases (RFC 0005, step 3): create an operation, join with a code, add teams, new codes."""
from uuid import UUID, uuid4

from backend.domain.field import (clean_name, code_digest, display_code, new_code, new_operation_expiry,
                                  new_token, normalize_code, token_digest)
from backend.domain.models.error import CalendarError
from backend.ports.field import FieldRepository

OPERATION_NAME_MAX, TEAM_NAME_MAX = 80, 40
MAX_TEAMS = 50  # per operation, so one session cannot fill the database (RFC 0005)
COMMAND_TEAM = 'Comando'
ROLES = ('crew', 'command')


def parse_id(value, code, message):
    try:
        return UUID(value)
    except (TypeError, ValueError):
        raise CalendarError(code, message) from None


class FieldService:
    def __init__(self, repository: FieldRepository, clock, code=new_code, token=new_token):
        self.repository, self.clock, self.code, self.token = repository, clock, code, token

    def create_operation(self, payload) -> dict:
        name = clean_name(payload.get('name') if isinstance(payload, dict) else None, OPERATION_NAME_MAX)
        if not name:
            raise CalendarError('invalid_request', f'An operation needs a name of up to {OPERATION_NAME_MAX} characters.')
        now, operation_id, code, token = self.clock(), uuid4(), self.code(), self.token()
        team_id = self.repository.create_operation(operation_id, name, now, new_operation_expiry(now), COMMAND_TEAM,
                                                   code_digest(code), token_digest(token))
        return {'operation': {'id': str(operation_id), 'name': name},
                'team': {'id': str(team_id), 'name': COMMAND_TEAM, 'role': 'command'},
                'token': token, 'code': display_code(code)}

    def join(self, payload) -> dict:
        code = normalize_code(payload.get('code') if isinstance(payload, dict) else None)
        membership = code and self.repository.team_by_code(code_digest(code))
        if not membership:
            raise CalendarError('invalid_code', 'This code does not open any operation.')
        token = self.token()
        self.repository.add_session(token_digest(token), UUID(membership['team']['id']), self.clock())
        return {**membership, 'token': token}

    def member(self, authorization: str | None, operation_id: str) -> dict:
        operation = parse_id(operation_id, 'operation_not_found', 'Operation not found.')
        scheme, _, token = (authorization or '').partition(' ')
        membership = scheme == 'Bearer' and token and self.repository.session(token_digest(token), self.clock())
        if not membership:
            raise CalendarError('unauthorized', 'Join the operation with its code first.')
        if membership['operation']['id'] != str(operation):
            raise CalendarError('forbidden', 'This session belongs to another operation.')
        return {**membership, 'operation_id': operation}

    def command(self, authorization, operation_id) -> dict:
        membership = self.member(authorization, operation_id)
        if membership['team']['role'] != 'command':
            raise CalendarError('forbidden', 'Only the command post can do this.')
        return membership

    def add_team(self, authorization, operation_id, payload) -> dict:
        membership = self.command(authorization, operation_id)
        payload = payload if isinstance(payload, dict) else {}
        name, role = clean_name(payload.get('name'), TEAM_NAME_MAX), payload.get('role', 'crew')
        if not name or role not in ROLES:
            raise CalendarError('invalid_request', f'A team needs a name of up to {TEAM_NAME_MAX} characters '
                                                   'and the role crew or command.')
        if len(self.repository.teams(membership['operation_id'])) >= MAX_TEAMS:
            raise CalendarError('invalid_request', f'An operation has at most {MAX_TEAMS} teams.')
        code = self.code()
        team_id = self.repository.add_team(membership['operation_id'], name, role, code_digest(code))
        return {'team': {'id': str(team_id), 'name': name, 'role': role}, 'code': display_code(code)}

    def teams(self, authorization, operation_id) -> dict:
        return {'teams': self.repository.teams(self.member(authorization, operation_id)['operation_id'])}

    def rotate_code(self, authorization, operation_id, team_id) -> dict:
        membership = self.command(authorization, operation_id)
        team = parse_id(team_id, 'team_not_found', 'Team not found in this operation.')
        if str(team) == membership['team']['id']:
            raise CalendarError('invalid_request', 'A new code for your own team would log this phone out.')
        code = self.code()
        rotated = self.repository.rotate_code(membership['operation_id'], team, code_digest(code))
        if not rotated:
            raise CalendarError('team_not_found', 'Team not found in this operation.')
        return {'team': rotated, 'code': display_code(code)}
