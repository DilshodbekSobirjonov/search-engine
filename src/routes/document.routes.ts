import { Router } from 'express';
import { getDocuments, removeDocument, uploadDocument } from '../controllers/document.controller.ts';

export const documentRouter = Router();

documentRouter.get('/', getDocuments);
documentRouter.post('/', uploadDocument);
documentRouter.delete('/:id', removeDocument);
