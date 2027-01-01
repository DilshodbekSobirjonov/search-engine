import path from 'node:path';

export const projectRoot = path.resolve(import.meta.dirname, '..', '..');
export const storageDirectory = path.join(projectRoot, 'storage');
export const documentsDirectory = path.join(storageDirectory, 'documents');
export const uploadsDirectory = path.join(storageDirectory, 'uploads');
export const modelCacheDirectory = path.join(storageDirectory, 'models');
export const viewerDirectory = path.join(projectRoot, 'er modeling', 'viewer');
export const modelFile = path.join(projectRoot, 'src', 'models', 'schema.js');
export const viewsDirectory = path.join(projectRoot, 'src', 'views');
