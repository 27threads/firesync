from uuid import uuid4


class FakeFieldRepository:
    """In-memory twin of PostgresFieldRepository; the PostGIS integration test checks the same behaviour."""

    def __init__(self):
        self.operations, self.teams_by_id, self.sessions = {}, {}, {}

    def create_operation(self, operation_id, name, now, expires, team_name, code_hash, token_hash):
        self.operations[operation_id] = {'name': name, 'created': now, 'expires': expires, 'closed': None}
        team_id = self.add_team(operation_id, team_name, 'command', code_hash)
        self.add_session(token_hash, team_id, now)
        return team_id

    def team_by_code(self, code_hash):
        for team_id, team in self.teams_by_id.items():
            if team['code'] == code_hash and not self.operations[team['operation']]['closed']:
                return self.membership(team_id)
        return None

    def add_session(self, token_hash, team_id, now):
        self.sessions[token_hash] = {'team': team_id, 'last_use': now}

    def session(self, token_hash, now):
        found = self.sessions.get(token_hash)
        if not found or self.operations[self.teams_by_id[found['team']]['operation']]['closed']:
            return None
        found['last_use'] = now
        return self.membership(found['team'])

    def add_team(self, operation_id, name, role, code_hash):
        team_id = uuid4()
        self.teams_by_id[team_id] = {'operation': operation_id, 'name': name, 'role': role, 'code': code_hash}
        return team_id

    def teams(self, operation_id):
        return sorted((self.team(team_id) for team_id, team in self.teams_by_id.items()
                       if team['operation'] == operation_id), key=lambda team: (team['role'] != 'command', team['name']))

    def rotate_code(self, operation_id, team_id, code_hash):
        team = self.teams_by_id.get(team_id)
        if not team or team['operation'] != operation_id:
            return None
        team['code'] = code_hash
        self.sessions = {token: session for token, session in self.sessions.items() if session['team'] != team_id}
        return self.team(team_id)

    def team(self, team_id):
        team = self.teams_by_id[team_id]
        return {'id': str(team_id), 'name': team['name'], 'role': team['role']}

    def membership(self, team_id):
        operation_id = self.teams_by_id[team_id]['operation']
        return {'operation': {'id': str(operation_id), 'name': self.operations[operation_id]['name']},
                'team': self.team(team_id)}
