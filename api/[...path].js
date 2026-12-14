import { createRequestHandler } from '../server.mjs';

const handleRequest = createRequestHandler();

export default async function apiHandler(request, response) {
  try {
    await handleRequest(request, response);
  } catch (error) {
    console.error('Vercel API request failed', error);
    if (!response.headersSent) {
      response.statusCode = 500;
      response.setHeader('content-type', 'application/json; charset=utf-8');
      response.end(JSON.stringify({ error: 'Não foi possível concluir a solicitação.' }));
    } else {
      response.destroy(error);
    }
  }
}
