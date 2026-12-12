// The order list. Each link opens the detail page through a click, so a journey can follow it.
export default function OrderList() {
  const section = document.createElement('section');
  section.innerHTML = `<h1>Orders</h1><p>Choose an order to see its status.</p>
    <ul class="list"><li><a href="/orders/24">Order 24</a></li><li><a href="/orders/25">Order 25</a></li><li><a href="/orders/26">Order 26</a></li></ul>`;
  return section;
}
