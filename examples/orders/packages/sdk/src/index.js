/** Read one order. Returns null when the service has no details for it. */
export async function readOrder(id) {
  const response = await fetch(`/api/orders/${encodeURIComponent(id)}`);
  if (response.status === 204) return null;
  if (!response.ok) throw Object.assign(new Error('Order unavailable'), { status: response.status });
  return response.json();
}
