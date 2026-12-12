import http from 'node:http';
import { router } from './routes.js';

http.createServer(router.handle).listen(4573, '127.0.0.1');
