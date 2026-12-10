"""Field report storage in PostGIS (migration 008, RFC 0005). Uses the firesync_campo role, never firesync_api."""
from uuid import UUID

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
