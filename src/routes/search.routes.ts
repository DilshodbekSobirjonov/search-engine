import express from 'express';
import { ask, askStream, search } from '../controllers/search.controller.ts';

export const searchRouter = express.Router();
const parseJson = express.json({ limit: '1mb' });

searchRouter.post('/search', parseJson, search);
searchRouter.post('/ask', parseJson, ask);
searchRouter.post('/ask/stream', parseJson, askStream);
