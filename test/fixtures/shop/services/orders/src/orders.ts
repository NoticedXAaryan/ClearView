import { findOrder } from './repository';
export async function getOrder(req: any, res: any) { res.json(await findOrder(req.params.id)); }
export async function currentOrder(req: any, res: any) { res.json(await findOrder('current')); }
