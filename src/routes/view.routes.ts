import { Router, type Request, type Response } from 'express';
import { serveAsset, showHome, viewAssets } from '../controllers/view.controller.ts';

export const viewRouter = Router({ strict: true });

viewRouter.get('/', showHome);
viewRouter.get('/er', (_request: Request, response: Response) => response.redirect('/er/'));
for (const asset of viewAssets) {
  viewRouter.get(asset.url, (_request: Request, response: Response) => serveAsset(response, asset.file, asset.type));
}
