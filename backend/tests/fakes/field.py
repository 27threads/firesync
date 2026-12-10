from uuid import uuid4

from backend.domain.field import MAX_POINTS, iso, report_fields


class FakeFieldRepository:
    """In-memory twin of PostgresFieldRepository; the PostGIS integration test checks the same behaviour."""

    def __init__(self):
        self.operations, self.teams_by_id, self.sessions, self.points, self.reports = {}, {}, {}, {}, {}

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

    def report_session(self, token_hash, now):
        found = self.sessions.get(token_hash)
        if not found:
            return None
        found['last_use'] = now
        membership = self.membership(found['team'])
        operation = self.operations[self.teams_by_id[found['team']]['operation']]
        membership['operation'] |= {'created': iso(operation['created']),
                                    'closed': iso(operation['closed']) if operation['closed'] else None}
        return membership

    def close_operation(self, operation_id, now, expires):
        self.operations[operation_id].update(closed=now, expires=expires)
        self.sessions = {token: session for token, session in self.sessions.items()
                         if self.teams_by_id[session['team']]['role'] == 'command'
                         or self.teams_by_id[session['team']]['operation'] != operation_id}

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

    def save_points(self, operation_id, team_id, may_move_any, points, now, expires):
        results = {}
        count = sum(point['operation'] == operation_id for point in self.points.values())
        for point in points:
            stored = self.points.get(point['id'])
            if stored is None and count >= MAX_POINTS:
                results[point['id']] = 'limit'
            elif stored is None:
                self.points[point['id']] = {'operation': operation_id, 'team': team_id, 'type': point['type'],
                                            'name': point['name'], 'lat': point['lat'], 'lon': point['lon'],
                                            'at': point['at'], 'received': now}
                count += 1
                results[point['id']] = None
            elif stored['operation'] != operation_id or (stored['team'] != team_id and not may_move_any):
                results[point['id']] = 'forbidden'
            else:
                if point['at'] > stored['at']:
                    stored.update(name=point['name'] or stored['name'], lat=point['lat'], lon=point['lon'], at=point['at'], received=now)
                results[point['id']] = None
        self.push(operation_id, results, expires)
        return results

    def save_reports(self, operation_id, team_id, reports, now, expires):
        results = {}
        for report in reports:
            stored = self.reports.get(report['id'])
            point = self.points.get(stored['point'] if stored else report['point_id'])
            if point is None or point['operation'] != operation_id:
                results[report['id']] = 'point_not_found'
                continue
            if stored is None:
                columns = {key: value for key, value in report.items() if key not in ('id', 'point_id', 'at')}
                self.reports[report['id']] = {'point': report['point_id'], 'team': team_id, 'at': report['at'],
                                              'received': now, 'columns': columns}
            results[report['id']] = None
        self.push(operation_id, results, expires)
        return results

    def push(self, operation_id, results, expires):
        if None in results.values():
            operation = self.operations[operation_id]
            operation['expires'] = max(operation['expires'], expires)

    def changes(self, operation_id, since):
        def fresh(item):
            return since is None or item['received'] > since
        points = sorted((item for item in self.points.items() if item[1]['operation'] == operation_id and fresh(item[1])),
                        key=lambda item: (item[1]['received'], str(item[0])))
        reports = sorted((item for item in self.reports.items()
                          if self.points[item[1]['point']]['operation'] == operation_id and fresh(item[1])),
                         key=lambda item: (item[1]['received'], item[1]['at'], str(item[0])))
        return {'points': [{'id': str(key), 'team_id': str(point['team']), 'type': point['type'], 'name': point['name'],
                            'lat': point['lat'], 'lon': point['lon'], 'at': iso(point['at']),
                            'received_at': iso(point['received'])} for key, point in points],
                'reports': [{'id': str(key), 'point_id': str(report['point']), 'team_id': str(report['team']),
                             'at': iso(report['at']), 'received_at': iso(report['received']),
                             **report_fields(report['columns'])} for key, report in reports]}
