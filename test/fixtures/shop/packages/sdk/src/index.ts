// Read one order. The comment mentions import('./nothing') and must not become an edge.
export async function readOrder(id: string) {
  const response = await fetch(`/api/orders/${id}`);
  if (!response.ok) throw new Error('order unavailable');
  return response.json();
}
