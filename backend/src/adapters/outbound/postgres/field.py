"""Field report storage in PostGIS (migration 008, RFC 0005). Uses the firesync_campo role, never firesync_api."""
from uuid import UUID

from backend.domain.field import COLUMNS, MAX_POINTS, POINT_TYPE_FROM_DB, POINT_TYPES, iso, report_fields

ROLE_TO_DB = {'command': 'comando', 'crew': 'equipe'}
ROLE_FROM_DB = {value: key for key, value in ROLE_TO_DB.items()}
MEMBERSHIP = 'o.id, o.nome, e.id, e.nome, e.papel'


def membership(row):
    if row is None:
        return None
    operation_id, operation_name, *team = row
    return {'operation': {'id': str(operation_id), 'name': operation_name}, 'team': as_team(team)}


def as_team(row):
    team_id, name, role = row
    return {'id': str(team_id), 'name': name, 'role': ROLE_FROM_DB[role]}


class PostgresFieldRepository:
    def __init__(self, pool):
        self.pool = pool

    def create_operation(self, operation_id, name, now, expires, team_name, code_hash, token_hash) -> UUID:
        with self.pool.connection() as conn:
            conn.execute('INSERT INTO operacao (id, nome, criada_em, apagar_em) VALUES (%s, %s, %s, %s)',
                         (operation_id, name, now, expires))
            team_id = conn.execute("""INSERT INTO equipe (operacao_id, nome, papel, codigo_hash)
                                      VALUES (%s, %s, 'comando', %s) RETURNING id""",
                                   (operation_id, team_name, code_hash)).fetchone()[0]
            conn.execute('INSERT INTO sessao (token_hash, equipe_id, criada_em, ultimo_uso) VALUES (%s, %s, %s, %s)',
                         (token_hash, team_id, now, now))
        return team_id

    def team_by_code(self, code_hash):
        with self.pool.connection() as conn:
            return membership(conn.execute(f"""SELECT {MEMBERSHIP} FROM equipe e JOIN operacao o ON o.id = e.operacao_id
                                               WHERE e.codigo_hash = %s AND o.encerrada_em IS NULL""",
                                           (code_hash,)).fetchone())

    def add_session(self, token_hash, team_id, now):
        with self.pool.connection() as conn:
            conn.execute('INSERT INTO sessao (token_hash, equipe_id, criada_em, ultimo_uso) VALUES (%s, %s, %s, %s)',
                         (token_hash, team_id, now, now))

    def session(self, token_hash, now):
        with self.pool.connection() as conn:
            return membership(conn.execute(f"""UPDATE sessao s SET ultimo_uso = %s
                                               FROM equipe e JOIN operacao o ON o.id = e.operacao_id
                                               WHERE s.token_hash = %s AND e.id = s.equipe_id
                                                 AND o.encerrada_em IS NULL
                                               RETURNING {MEMBERSHIP}""", (now, token_hash)).fetchone())

    def report_session(self, token_hash, now):
        with self.pool.connection() as conn:
            row = conn.execute(f"""UPDATE sessao s SET ultimo_uso = %s
                                   FROM equipe e JOIN operacao o ON o.id = e.operacao_id
                                   WHERE s.token_hash = %s AND e.id = s.equipe_id
                                   RETURNING {MEMBERSHIP}, o.criada_em, o.encerrada_em""", (now, token_hash)).fetchone()
        if row is None:
            return None
        found = membership(row[:5])
        found['operation'] |= {'created': iso(row[5]), 'closed': iso(row[6]) if row[6] else None}
        return found

    def close_operation(self, operation_id, now, expires):
        with self.pool.connection() as conn:
            conn.execute('UPDATE operacao SET encerrada_em = %s, apagar_em = %s WHERE id = %s',
                         (now, expires, operation_id))
            conn.execute("""DELETE FROM sessao s USING equipe e
                            WHERE e.id = s.equipe_id AND e.operacao_id = %s AND e.papel <> 'comando'""",
                         (operation_id,))

    def add_team(self, operation_id, name, role, code_hash) -> UUID:
        with self.pool.connection() as conn:
            return conn.execute('INSERT INTO equipe (operacao_id, nome, papel, codigo_hash) VALUES (%s, %s, %s, %s) '
                                'RETURNING id', (operation_id, name, ROLE_TO_DB[role], code_hash)).fetchone()[0]

    def teams(self, operation_id):
        with self.pool.connection() as conn:
            rows = conn.execute("""SELECT id, nome, papel FROM equipe WHERE operacao_id = %s
                                   ORDER BY papel <> 'comando', nome""", (operation_id,)).fetchall()
        return [as_team(row) for row in rows]

    def rotate_code(self, operation_id, team_id, code_hash):
        with self.pool.connection() as conn:
            row = conn.execute("""UPDATE equipe SET codigo_hash = %s WHERE id = %s AND operacao_id = %s
                                  RETURNING id, nome, papel""", (code_hash, team_id, operation_id)).fetchone()
            if row is None:
                return None
            conn.execute('DELETE FROM sessao WHERE equipe_id = %s', (team_id,))
        return as_team(row)

    def save_points(self, operation_id, team_id, may_move_any, points, now, expires):
        results = {}
        with self.pool.connection() as conn:
            # One batch at a time per operation, so the point cap holds with two phones sending together.
            conn.execute('SELECT id FROM operacao WHERE id = %s FOR UPDATE', (operation_id,))
            count = conn.execute('SELECT count(*) FROM ponto WHERE operacao_id = %s', (operation_id,)).fetchone()[0]
            for point in points:
                stored = conn.execute('SELECT operacao_id, equipe_id FROM ponto WHERE id = %s',
                                      (point['id'],)).fetchone()
                if stored is None and count >= MAX_POINTS:
                    results[point['id']] = 'limit'
                elif stored is None:
                    conn.execute("""INSERT INTO ponto (id, operacao_id, equipe_id, tipo, nome, geom, momento, recebido_em)
                                    VALUES (%s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s)""",
                                 (point['id'], operation_id, team_id, POINT_TYPES[point['type']], point['name'],
                                  point['lon'], point['lat'], point['at'], now))
                    count += 1
                    results[point['id']] = None
                elif stored[0] != operation_id or (stored[1] != team_id and not may_move_any):
                    results[point['id']] = 'forbidden'
                else:  # an older phone time changes nothing: the newest position wins; no name keeps the name
                    conn.execute("""UPDATE ponto SET nome = COALESCE(%s, nome), geom = ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                                    momento = %s, recebido_em = %s WHERE id = %s AND momento < %s""",
                                 (point['name'], point['lon'], point['lat'], point['at'], now, point['id'],
                                  point['at']))
                    results[point['id']] = None
            push(conn, operation_id, results, expires)
        return results

    def save_reports(self, operation_id, team_id, reports, now, expires):
        results = {}
        names = ', '.join(COLUMNS)
        with self.pool.connection() as conn:
            for report in reports:
                stored = conn.execute("""SELECT p.operacao_id FROM informe i JOIN ponto p ON p.id = i.ponto_id
                                         WHERE i.id = %s""", (report['id'],)).fetchone()
                if stored is None:
                    stored = conn.execute(f"""INSERT INTO informe (id, ponto_id, equipe_id, momento, recebido_em, {names})
                                              SELECT %s, p.id, %s, %s, %s, {', '.join(['%s'] * len(COLUMNS))}
                                              FROM ponto p WHERE p.id = %s AND p.operacao_id = %s
                                              ON CONFLICT (id) DO NOTHING RETURNING %s""",
                                          (report['id'], team_id, report['at'], now,
                                           *[report[column] for column in COLUMNS], report['point_id'],
                                           operation_id, operation_id)).fetchone()
                    if stored is None:  # the same report from two paths at once: the other one stored it
                        stored = conn.execute("""SELECT p.operacao_id FROM informe i JOIN ponto p ON p.id = i.ponto_id
                                                 WHERE i.id = %s""", (report['id'],)).fetchone()
                ok = stored is not None and stored[0] == operation_id
                results[report['id']] = None if ok else 'point_not_found'
            push(conn, operation_id, results, expires)
        return results

    def changes(self, operation_id, since):
        names = ', '.join(f'i.{column}' for column in COLUMNS)
        with self.pool.connection() as conn:
            points = conn.execute("""SELECT id, equipe_id, tipo, nome, ST_Y(geom), ST_X(geom), momento, recebido_em
                                     FROM ponto WHERE operacao_id = %(op)s
                                       AND (%(since)s::timestamptz IS NULL OR recebido_em > %(since)s)
                                     ORDER BY recebido_em, id::text""", {'op': operation_id, 'since': since}).fetchall()
            reports = conn.execute(f"""SELECT i.id, i.ponto_id, i.equipe_id, i.momento, i.recebido_em, {names}
                                       FROM informe i JOIN ponto p ON p.id = i.ponto_id
                                       WHERE p.operacao_id = %(op)s
                                         AND (%(since)s::timestamptz IS NULL OR i.recebido_em > %(since)s)
                                       ORDER BY i.recebido_em, i.momento, i.id::text""",
                                   {'op': operation_id, 'since': since}).fetchall()
        return {'points': [{'id': str(key), 'team_id': str(team), 'type': POINT_TYPE_FROM_DB[kind], 'name': name,
                            'lat': lat, 'lon': lon, 'at': iso(at), 'received_at': iso(received)}
                           for key, team, kind, name, lat, lon, at, received in points],
                'reports': [{'id': str(key), 'point_id': str(point), 'team_id': str(team), 'at': iso(at),
                             'received_at': iso(received), **report_fields(dict(zip(COLUMNS, values)))}
                            for key, point, team, at, received, *values in reports]}


def push(conn, operation_id, results, expires):
    """Any stored item pushes the deletion 90 days past the last activity (RFC 0005)."""
    if None in results.values():
        conn.execute('UPDATE operacao SET apagar_em = GREATEST(apagar_em, %s) WHERE id = %s', (expires, operation_id))
