import pg from 'pg';
const pool = new pg.Pool();
export async function findOrder(id: string) {
  const { rows } = await pool.query('select id, status from orders where id = $1', [id]);
  return rows[0];
}
