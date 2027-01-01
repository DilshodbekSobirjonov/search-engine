import express, { type Request, type Response } from 'express';
import { viewsDirectory } from './config/paths.ts';
import { documentRouter } from './routes/document.routes.ts';
import { searchRouter } from './routes/search.routes.ts';
import { viewRouter } from './routes/view.routes.ts';
import { errorHandler, httpLogger } from './middleware/http.middleware.ts';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('views', viewsDirectory);
  app.set('view engine', 'ejs');
  app.use(httpLogger);

  app.get(['/health', '/api/health'], (_request: Request, response: Response) => {
    response.json({ status: 'ok' });
  });

  app.use('/api/documents', documentRouter);
  app.use('/api', searchRouter);
  app.use(viewRouter);

  app.use((_request: Request, response: Response) => {
    response.status(404).json({ error: 'Route not found' });
  });
  app.use(errorHandler);

  return app;
}
