import connect from 'connect';
import type { RealtimeServer } from '@officexr/realtime-server/server';
import { createStudioStorage, studioCatalogCharacters, studioMapExists, studioMapLoader, studioPlacementFootprint } from '@officexr/world/vite-plugin-storage';
import type { Store } from 'express-session';
import { apiMiddleware, type CreateOffice, type ResolveIdentity, type OfficeCharacters, type OfficeDeskClaims, type OfficePlacedProps, type QueryOffices, type UpdateOffice } from './api';
import { bearerIdentity, createAuth, parseAuthConfig, sessionIdentity, type AuthConfig, type GoogleStrategyFactory, type IsLoginAllowed } from './auth';
import { createCors } from './cors';
import { PreviewTokens } from './previewToken';
import { signJaasToken, type JaasConfig } from './jaasToken';
import { claimantDecorator, integrationsMiddleware, type CalendarIntegration, type SlackIntegration } from './integrations';
import { missionsMiddleware } from './missions';
import { safetyMiddleware } from './safety';
import type { BlocksStore, ReportsStore } from './safetyStore';
import { officeLookupMiddleware } from './officeLookup';
import type { MissionsStore } from './missionsStore';
import { configJsMiddleware } from './runtimeConfig';
import type { Identity } from './shared';
import { DEFAULT_MODELS_DIR, staticDirMiddleware } from './staticDir';

export interface AppOptions {
  queryOffices: QueryOffices;
  characters: OfficeCharacters;
  deskClaims: OfficeDeskClaims;
  placedProps: OfficePlacedProps;
  missions: MissionsStore;
  blocks: BlocksStore;
  reports: ReportsStore;
  createOffice: CreateOffice;
  updateOffice: UpdateOffice;
  isLoginAllowed: IsLoginAllowed;
  /** Required unless `dev` is set; in dev, sign-in is mounted only when every field is set. */
  auth: Partial<AuthConfig>;
  /** Called once per app, so building the options never connects to the database. */
  sessionStore: () => Store;
  googleStrategy?: GoogleStrategyFactory;
  /** Parsed `FRONTEND_ORIGINS`: allowed for credentialed CORS and as sign-in return targets. Empty is same-origin only. */
  frontendOrigins?: string[];
  /** Parsed `COOKIE_DOMAIN`, applied to the session cookie. */
  cookieDomain?: string;
  realtime: Pick<RealtimeServer, 'requestHandler' | 'pushOfficeProps' | 'hasLiveSession' | 'notifyLogin' | 'notifyOffice' | 'refreshBlocks'>;
  /** Must equal the realtime server's `OFFICEXR_REALTIME_TOKEN_SECRET`; unset disables `/api/realtime-token`. */
  realtimeTokenSecret?: string;
  /** Server-only JaaS signing settings (`jaasConfigFromEnv`); unset disables `/api/offices/:id/voice-token`. */
  jaas?: JaasConfig;
  calendar?: CalendarIntegration;
  slack?: SlackIntegration;
  /** Studio data dir served read-only under `/api`; the storage defaults when unset. */
  studioDataDir?: string;
  /** Character and object models served at `/models`. Default: the studio's `public/models`. */
  modelsDir?: string;
  /** Local dev only: `user` is the identity of every request, and `env` is served at `/config.js` too. */
  dev?: { user?: Identity; env?: Record<string, string> };
}

export async function createApp({
  queryOffices,
  characters,
  deskClaims,
  placedProps,
  missions,
  blocks,
  reports,
  createOffice,
  updateOffice,
  isLoginAllowed,
  auth,
  sessionStore,
  googleStrategy,
  frontendOrigins = [],
  cookieDomain,
  realtime,
  realtimeTokenSecret,
  jaas,
  calendar,
  slack,
  studioDataDir,
  modelsDir = DEFAULT_MODELS_DIR,
  dev,
}: AppOptions): Promise<connect.Server> {
  const parsedAuth = parseAuthConfig(auth);
  const devUser = dev?.user;
  if (parsedAuth.type === 'invalid' && !dev) {
    throw new Error(`Google sign-in is not configured; set a valid ${parsedAuth.envNames.join(', ')}`);
  }
  const app = connect();
  if (frontendOrigins.length) {
    app.use(createCors(frontendOrigins));
  }
  const storage = createStudioStorage({ dataDir: studioDataDir, readOnly: true });
  await storage.migrate();
  // Before `apiMiddleware`, which answers every other `/api/*` path with a 404.
  storage.mount(app);
  // The issuer is an origin so it matches the studio backend's `OFFICEXR_WEB_PUBLIC_URL`, which verifies these too.
  const previewTokens =
    parsedAuth.type === 'valid' ? new PreviewTokens({ sessionSecret: parsedAuth.config.sessionSecret, issuer: new URL(parsedAuth.config.publicUrl).origin }) : undefined;
  if (parsedAuth.type === 'valid') {
    for (const middleware of createAuth({ config: parsedAuth.config, sessionStore: sessionStore(), isLoginAllowed, googleStrategy, frontendOrigins, cookieDomain, previewTokens })) {
      app.use(middleware);
    }
  } else if (!devUser) {
    console.warn(`Neither OFFICEXR_DEV_USER_LOGIN nor Google sign-in (${parsedAuth.envNames.join(', ')}) is set; identity routes will return 401.`);
  }
  app.use(staticDirMiddleware('/models', modelsDir));
  app.use(configJsMiddleware(dev?.env));
  app.use(realtime.requestHandler);
  const cookieIdentity: ResolveIdentity = devUser ? () => devUser : sessionIdentity;
  const realtimeBearer = realtimeTokenSecret ? bearerIdentity(realtimeTokenSecret) : undefined;
  // A Bearer header replaces the cookie when this app verifies any: the realtime server's `api` token, else a preview token.
  const identity: ResolveIdentity = async (req) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    if (token === undefined || (!realtimeBearer && !previewTokens)) {
      return cookieIdentity(req);
    }
    return realtimeBearer?.(req) ?? (await previewTokens?.verify(token)) ?? null;
  };
  const integrations = parsedAuth.type === 'valid' ? { calendar, slack } : {};
  if (parsedAuth.type === 'valid' && (calendar || slack)) {
    app.use(
      integrationsMiddleware({
        identity,
        queryOffices,
        deskClaims,
        presence: realtime,
        publicUrl: parsedAuth.config.publicUrl,
        sessionSecret: parsedAuth.config.sessionSecret,
        frontendOrigins,
        ...integrations,
      }),
    );
  }
  app.use(officeLookupMiddleware({ queryOffices }));
  app.use(safetyMiddleware({ identity, blocks, reports, realtime }));
  app.use(missionsMiddleware({ identity, queryOffices, missions, presence: realtime }));
  app.use(
    apiMiddleware({
      queryOffices,
      characters,
      deskClaims,
      placedProps,
      placementFootprint: studioPlacementFootprint(studioDataDir),
      onPropsChanged: (officeId, props) => realtime.pushOfficeProps(officeId, props),
      createOffice,
      updateOffice,
      mapExists: studioMapExists(studioDataDir),
      loadMap: studioMapLoader(studioDataDir),
      loadCatalogCharacters: studioCatalogCharacters(studioDataDir),
      identity,
      decorateClaimants: claimantDecorator(integrations),
      realtimeTokenSecret,
      signVoiceToken: jaas && ((me, office) => signJaasToken(jaas, me, office)),
    }),
  );
  return app;
}
