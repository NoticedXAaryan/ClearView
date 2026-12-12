<template><p>{{ badge.text }}</p></template>
<script setup lang="ts">
import { StatusBadge } from '@shop/ui';
import { readOrder } from '@shop/sdk';
const order = await readOrder('24');
const badge = StatusBadge(order.status);
</script>
