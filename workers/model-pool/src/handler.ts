const ApiPath = {
  ChatCompletions: '/v1/chat/completions',
  Completions: '/v1/completions',
  Health: '/health',
  Models: '/v1/models',
  Responses: '/v1/responses',
} as const;

export const RETIRED_MODEL_ERROR = {
  error: {
    code: 'feature_retired',
    type: 'invalid_request_error',
    param: null,
    message:
      'The built-in free model (zhiyuan-free) has been retired. Please configure your own API key (BYOK) or a local model in the app.',
  },
} as const;

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
    },
  });
}

function isRetiredFreeModelEndpoint(method: string, pathname: string): boolean {
  if (method === 'GET' && (pathname === ApiPath.Models || pathname.startsWith(`${ApiPath.Models}/`))) {
    return true;
  }
  if (
    method === 'POST' &&
    (pathname === ApiPath.ChatCompletions ||
      pathname === ApiPath.Completions ||
      pathname === ApiPath.Responses)
  ) {
    return true;
  }
  return false;
}

export async function handleFetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === 'GET' && url.pathname === ApiPath.Health) {
    return json({
      service: 'zhiyuan-model-pool',
      environment: env.ENVIRONMENT,
      status: 'ok',
    });
  }

  if (isRetiredFreeModelEndpoint(request.method, url.pathname)) {
    return json(RETIRED_MODEL_ERROR, 410);
  }

  return json(
    {
      error: {
        code: 'not_implemented',
        message: 'The ZhiYuan Model Pool API is not implemented yet.',
      },
    },
    501,
  );
}
