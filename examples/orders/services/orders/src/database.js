// Stands in for a database. It returns synthetic rows and never connects to anything.
const items = [{ name: 'Paper lantern', quantity: 2 }, { name: 'Linen tape', quantity: 1 }];
const orders = {
  24: { id: '24', title: 'Order 24', status: 'shipped', items },
  25: { id: '25', title: 'Order 25', status: 'packed', items, delayMs: 900 },
  28: { id: '28', title: 'Order 28', status: 3, items },
};
export const database = {
  async query(text, [id]) {
    const { delayMs = 0, ...row } = orders[id] ?? {};
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return { rows: row.id ? [row] : [] };
  },
};
