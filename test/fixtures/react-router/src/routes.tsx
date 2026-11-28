import { createBrowserRouter, Route } from 'react-router-dom';
export const router = createBrowserRouter([
  { path: '/', element: null },
  { path: '/orders/:orderId', element: null },
]);
export const extra = <Route path="/settings" element={null} />;
