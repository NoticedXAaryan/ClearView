// Shared frame for every store page.
export default function StoreLayout(content) {
  const main = document.createElement('main');
  main.append(content);
  return main;
}
