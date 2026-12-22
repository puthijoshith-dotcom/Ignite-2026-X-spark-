import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import comparisonRoutes from './routes/comparisonRoutes.js';
import configRoutes from './routes/configRoutes.js';
import environmentRoutes from './routes/environmentRoutes.js';
import healthRoutes from './routes/healthRoutes.js';
import mlRoutes from './routes/mlRoutes.js';
import simulationRoutes from './routes/simulationRoutes.js';

export function createApp() {
  const app = express();

  const allowedOrigins = config.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (allowedOrigins.length > 0) {
    app.use(
      cors({
        origin(origin, callback) {
          // Allow same-origin / curl / automated tests without Origin header
          if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
            callback(null, true);
            return;
          }
          callback(null, false);
        },
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      })
    );
  }

  app.use(express.json({ limit: '8mb' }));

  app.use('/api/health', healthRoutes);
  app.use('/api/configs', configRoutes);
  app.use('/api/simulations', simulationRoutes);
  app.use('/api/comparisons', comparisonRoutes);
  app.use('/api/ml', mlRoutes);
  app.use('/api/environments', environmentRoutes);

  app.use('/api', notFoundHandler);

  if (config.nodeEnv === 'production') {
    const distPath = path.resolve(config.serverRoot, '..', 'dist');
    app.use(express.static(distPath, { dotfiles: 'deny', index: false }));
    app.get('*', (req, res, next) => {
      if (!req.accepts('html')) {
        next();
        return;
      }

      res.sendFile(path.join(distPath, 'index.html'), (error) => {
        if (error) next(error);
      });
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
