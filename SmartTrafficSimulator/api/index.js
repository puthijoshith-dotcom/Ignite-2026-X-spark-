import { createApp } from '../server/src/app.js';

const app = createApp();

export default function handler(req, res) {
  const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const apiPath = requestUrl.searchParams.get('__api_path');

  if (!apiPath || apiPath.split('/').some((segment) => segment === '..')) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Missing or invalid API path' }));
    return;
  }

  requestUrl.searchParams.delete('__api_path');
  const query = requestUrl.searchParams.toString();
  req.url = `/api/${apiPath.replace(/^\/+/, '')}${query ? `?${query}` : ''}`;

  app(req, res);
}
