import { createRouter, createWebHistory } from 'vue-router';
import OrderList from './OrderList.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: OrderList },
    { path: '/orders', children: [
      { path: ':id', component: () => import('./OrderDetail.vue') },
    ] },
  ],
});
