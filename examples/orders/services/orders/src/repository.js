import { database } from './database.js';

export async function findOrder(id) {
  const { rows } = await database.query('select id, title, status, items from orders where id = $1', [id]);
  return rows[0] ?? null;
}
