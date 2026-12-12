import { readOrder } from '@orders/sdk';
import { StatusBadge } from '@orders/ui';

/** Order detail. It shows loading, empty, denied and failed states as well as the order. */
export default function OrderDetail({ id }) {
  const section = document.createElement('section');
  const show = (state, ...nodes) => { section.dataset.state = state; section.replaceChildren(...nodes); };
  const text = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });
  show('loading', text('h1', `Order ${id}`), text('p', 'Loading the order…'));
  readOrder(id).then((order) => {
    if (!order) return show('empty', text('h1', `Order ${id}`), text('p', 'This order has no details yet.'));
    const items = document.createElement('ul');
    items.append(...(order.items ?? []).map((item) => text('li', `${item.quantity} × ${item.name}`)));
    const title = text('h1', order.title);
    title.className = 'order-title';
    const back = Object.assign(text('a', 'All orders'), { href: '/' });
    return show('ready', title, StatusBadge(order.status), items, back);
  }).catch((error) => {
    const denied = error.status === 403;
    const retry = text('button', 'Try again');
    retry.onclick = () => location.reload();
    show(denied ? 'denied' : 'failed', text('h1', `Order ${id}`), text('p', denied ? 'You cannot see this order.' : 'The order could not be loaded.'), retry);
  });
  return section;
}
