import express from 'express';
import { requireStaff } from './auth';
import { getOrder, currentOrder } from './orders';

const app = express();
const api = express.Router();
api.get('/orders/current', requireStaff, currentOrder);
api.get('/orders/:id', requireStaff, getOrder);
app.use('/api', api);
app.listen(process.env.PORT ?? 4100);
