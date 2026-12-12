import { requireReader } from './auth.js';
import { checkOrderId } from './validate.js';
import { getOrder } from './handler.js';
import { createRouter } from './router.js';

export const router = createRouter();
router.get('/api/orders/:id', requireReader, checkOrderId, getOrder);
