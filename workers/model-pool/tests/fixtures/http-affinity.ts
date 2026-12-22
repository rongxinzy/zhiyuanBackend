import worker from '../../src/index.ts';
import { ModelPoolHeader, ModelPoolWorkload } from '../../src/routing.ts';

export async function exerciseHttpAffinity(env: Env, ctx: ExecutionContext) {
  let upstreamCalls = 0;
  let authCalls = 0;
  let dbCalls = 0;
  let kvCalls = 0;

  const testEnv = {
    ...env,
    ENVIRONMENT: 'production',
    AUTH_SERVICE: {
      authenticate: async () => {
        authCalls += 1;
        return { userId: 'test-user', kind: 'user' };
      },
    },
    MODEL_CONFIG: {
      get: async () => {
        kvCalls += 1;
        return null;
      },
    },
    DB: {
      prepare: () => {
        dbCalls += 1;
        throw new Error('Unexpected DB access');
      },
    },
    AI: {
      run: async () => {
        upstreamCalls += 1;
        throw new Error('Unexpected Workers AI call');
      },
      gateway: () => {
        upstreamCalls += 1;
        throw new Error('Unexpected AI Gateway call');
      },
    },
  } as unknown as Env;

  const health = await worker.fetch(new Request('https://test/health'), testEnv, ctx);
  const models = await worker.fetch(
    new Request('https://test/v1/models', {
      headers: { authorization: 'Bearer test' },
    }),
    testEnv,
    ctx,
  );
  const chat = await worker.fetch(
    new Request('https://test/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: 'Bearer test',
        'content-type': 'application/json',
        [ModelPoolHeader.ConversationId]: 'session-1',
        [ModelPoolHeader.Workload]: ModelPoolWorkload.Chat,
      },
      body: JSON.stringify({
        model: 'zhiyuan-free',
        messages: [{ role: 'user', content: 'test' }],
      }),
    }),
    testEnv,
    ctx,
  );
  const work = await worker.fetch(
    new Request('https://test/v1/chat/completions', {
      method: 'POST',
      headers: {
        authorization: 'Bearer test',
        'content-type': 'application/json',
        [ModelPoolHeader.ConversationId]: 'session-1',
        [ModelPoolHeader.Workload]: ModelPoolWorkload.Work,
      },
      body: JSON.stringify({
        model: 'zhiyuan-free',
        stream: true,
        messages: [{ role: 'user', content: 'test' }],
      }),
    }),
    testEnv,
    ctx,
  );

  const modelsBody = await models.json<{ error?: { code?: string } }>();
  const chatBody = await chat.json<{ error?: { code?: string } }>();
  const workBody = await work.json<{ error?: { code?: string } }>();

  return {
    health: health.status,
    models: models.status,
    modelsCode: modelsBody.error?.code,
    chat: chat.status,
    chatCode: chatBody.error?.code,
    work: work.status,
    workCode: workBody.error?.code,
    upstreamCalls,
    authCalls,
    dbCalls,
    kvCalls,
  };
}
