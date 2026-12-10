"""Field report use cases (RFC 0005, steps 3 and 4): operation, join, teams, new codes, shared points and reports."""
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from backend.domain.field import (COMMAND_ONLY, RETENTION, clean_name, code_digest, display_code, iso, new_code,
                                  new_operation_expiry, new_token, normalize_code, parse_compact, parse_point,
                                  parse_report, token_digest)
from backend.domain.models.error import CalendarError
from backend.ports.field import FieldRepository

OPERATION_NAME_MAX, TEAM_NAME_MAX = 80, 40
MAX_BATCH = 200  # points and reports per request; a phone with a longer queue sends several
# Items received just before a look can commit just after it: look this far back again; ids drop the repeats.
SINCE_MARGIN = timedelta(seconds=10)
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

    def sync(self, authorization, operation_id, payload) -> dict:
        """Store a phone's queue. Each item is accepted or refused on its own, so one bad item never blocks the rest.
        `compact` holds compact reports (radio, SMS, QR) that any member relays; each counts for its author's team."""
        membership = self.member(authorization, operation_id)
        lists = [payload.get(key, []) if isinstance(payload, dict) else None for key in ('points', 'reports', 'compact')]
        if any(not isinstance(items, list) for items in lists) or sum(map(len, lists)) > MAX_BATCH:
            raise CalendarError('invalid_request', 'Send {"points": [...], "reports": [...], "compact": [...]} with up '
                                                   f'to {MAX_BATCH} items in all.')
        points, reports, compact = lists
        now, operation = self.clock(), membership['operation_id']
        sender = {'id': UUID(membership['team']['id']), 'role': membership['team']['role']}
        outcome = []  # (id shown to the phone, reason or None), in the order sent
        parsed = [(raw, *parse_point(raw, sender['role'], now)) for raw in points]
        stored = self.save(operation, sender, [item for _, item, _ in parsed if item], [], now)
        outcome += [(shown(raw), stored[item['id']] if item else reason) for raw, item, reason in parsed]
        parsed = [(raw, *parse_report(raw, now)) for raw in reports]
        stored = self.save(operation, sender, [], [item for _, item, _ in parsed if item], now)
        outcome += [(shown(raw), stored[item['id']] if item else reason) for raw, item, reason in parsed]
        teams = self.repository.teams(operation) if compact else []
        for message in compact:
            outcome.append(self.relay(operation, teams, *parse_compact(message, now), now))
        return {'server_time': iso(now), 'accepted': [key for key, reason in outcome if reason is None],
                'rejected': [{'id': key, 'reason': reason} for key, reason in outcome if reason is not None]}

    def relay(self, operation, teams, message, reason, now):
        if message is None:
            return None, reason
        report, point = message['report'], message['point']
        authors = [team for team in teams if UUID(team['id']).hex.startswith(message['team_tag'])]
        if len(authors) != 1:
            return str(report['id']), 'team_not_found'
        author = {'id': UUID(authors[0]['id']), 'role': authors[0]['role']}
        if point['type'] in COMMAND_ONLY and author['role'] != 'command':
            return str(report['id']), 'forbidden'
        moved = self.save(operation, author, [point], [], now)[point['id']]
        return str(report['id']), moved or self.save(operation, author, [], [report], now)[report['id']]

    def save(self, operation, team, points, reports, now):
        """Results by id; nothing to store makes no database call."""
        results, expires = {}, now + RETENTION
        if points:
            results |= self.repository.save_points(operation, team['id'], team['role'] == 'command', points, now,
                                                   expires)
        if reports:
            results |= self.repository.save_reports(operation, team['id'], reports, now, expires)
        return results

    def changes(self, authorization, operation_id, since) -> dict:
        membership = self.member(authorization, operation_id)
        start = None
        if since is not None:
            try:
                start = datetime.fromisoformat(since)
            except ValueError:
                start = None
            if start is None or start.tzinfo is None:
                raise CalendarError('invalid_request', 'desde must be the server_time of an earlier answer.')
            start -= SINCE_MARGIN
        now, operation = self.clock(), membership['operation_id']
        return {'server_time': iso(now), 'teams': self.repository.teams(operation),
                **self.repository.changes(operation, start)}


def shown(raw):
    """The id the phone sent, so it knows which item of its queue the answer is about."""
    return raw.get('id') if isinstance(raw, dict) and isinstance(raw.get('id'), str) else None
