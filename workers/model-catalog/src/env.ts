export type CatalogSyncTask = 'all' | 'vision' | 'any-to-any' | 'unfiltered';

export type CatalogSyncMessage =
  | { kind: 'refresh-featured'; query?: string }
  | { kind: 'hydrate-model'; repoId: string }
  | { kind: 'sync-page'; page: number; task?: CatalogSyncTask };

type SecretsStoreSecret = {
  get(): Promise<string | null>;
};

export type CatalogEnv = Env & {
  MODEL_CATALOG_ADMIN_TOKEN?: string;
  MODEL_SCOPE_TOKEN_BUNDLE?: SecretsStoreSecret | string;
};
