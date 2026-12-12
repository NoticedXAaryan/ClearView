import { findOrder } from './repository.js';

export async function orderForReader(id) {
  const row = await findOrder(id);
  if (!row) return null;
  return { id: row.id, title: row.title, status: row.status, items: row.items };
}
