import express, { Router } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env, frontendOrigins } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { apiLimiter } from './middleware/rateLimits.js';
import { requireAdmin, requireAuth } from './middleware/auth.js';
import { publicRouter } from './routes/public.js';
import { meRouter } from './routes/me.js';
import { ordersRouter } from './routes/orders.js';
import { paymentsRouter } from './routes/payments.js';
import { downloadsRouter } from './routes/downloads.js';
import { submissionsRouter } from './routes/submissions.js';
import { adminCatalogueRouter } from './routes/admin/catalogue.js';
import { adminOpsRouter } from './routes/admin/operations.js';
import { adminSubmissionsRouter } from './routes/admin/submissions.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Proxies trusted for req.ip / HTTPS detection. Rate limits pick the visitor address in lib/clientIp.ts.
  if (env().TRUST_PROXY > 0) app.set('trust proxy', env().TRUST_PROXY);

  app.use(helmet());
  const origins = frontendOrigins();
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || origins.includes(origin)),
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type'],
      maxAge: 600,
    }),
  );
  // Keep the raw body for webhook signature checks.
  app.use(
    express.json({
      limit: '100kb',
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: '10kb' }));

  const api = Router();
  api.use(apiLimiter);
  api.use('/', publicRouter);
  api.use('/me', meRouter);
  api.use('/orders', ordersRouter);
  api.use('/payments', paymentsRouter);
  api.use('/downloads', downloadsRouter);
  api.use('/submissions', submissionsRouter);
  // Every admin route: valid session AND role = admin in the database.
  api.use('/admin', requireAuth, requireAdmin, adminCatalogueRouter, adminOpsRouter, adminSubmissionsRouter);

  app.get('/', (_req, res) => res.json({ name: 'Pageora API', docs: '/api/health' }));
  app.use('/api', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
