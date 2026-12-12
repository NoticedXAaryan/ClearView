// Types for clearview.config.mjs. Use: /** @type {import('clear-view').Config} */
export type Secret = string | { env: string } | { file: string; key?: string } | (() => string | undefined);

export interface Device {
  viewport: { width: number; height: number };
  screen?: { width: number; height: number };
  label?: string;
  category?: string;
  deviceScaleFactor?: number;
  isMobile?: boolean;
  hasTouch?: boolean;
  userAgent?: string;
  colorScheme?: 'light' | 'dark';
  locale?: string;
  timezoneId?: string;
}

export interface Screen {
  name?: string;
  path?: string;
  url?: string;
  auth?: string | null;
  devices?: string[];
  waitFor?: string;
  prepare?: (ctx: { page: any; screen: Screen; device: string }) => Promise<void> | void;
  settleMs?: number;
  idleTimeoutMs?: number;
  fullPage?: boolean;
  mask?: string[];
  notes?: string;
  /** Status this screen should answer with, for deliberate error pages (e.g. 404). */
  expectStatus?: number;
}

export interface FixtureResponse { path: string; method?: string; status?: number; contentType?: string; body?: string | Uint8Array; json?: unknown; delayMs?: number; hang?: boolean }

/** Record states and elements. The address can stay the same throughout. */
export interface ObserveOptions {
  /** State names this journey should show. Used for coverage, never invented. */
  declared?: string[];
  /** Attributes that hold a stable control name. data-cv-key and data-testid are always read. */
  keys?: string[];
  /** Attributes that identify a repeated row without naming a person. data-cv-item is always read. */
  itemKeys?: string[];
  ignore?: string[]; include?: string[]; origins?: string[];
  images?: boolean; quiet?: number; maxWait?: number; readyMs?: number; maxObservations?: number; maxImages?: number; maxElements?: number; maxNodes?: number; maxBytes?: number;
}

export interface App {
  observe?: boolean | ObserveOptions;
  /** Capture only this configured device and preserve its viewport aspect ratio. */
  nativeDevice?: string;
  /** Fulfil all browser HTTP requests from these public synthetic responses. */
  fixtures?: FixtureResponse[];
  /** Named states for the fixture responses above, for example empty, slow or failed. */
  scenarios?: Record<string, { label?: string; fixtures?: FixtureResponse[]; visible?: string; delayMs?: number; offline?: boolean }>;
  openapi?: { paths: Record<string, any>; [key: string]: unknown };
  name: string;
  id?: string;
  baseUrl: string;
  publicOrigin?: string;
  description?: string;
  devices?: string[];
  discover?: { dir: string; framework?: 'next' | 'react-router' | 'vue-router' | 'auto'; exclude?: (string | RegExp)[]; capture?: boolean };
  params?: Record<string, string | string[] | Record<string, string | string[]>>;
  public?: (string | RegExp)[];
  exclude?: (string | RegExp)[];
  auth?: string;
  screens?: Screen[];
}

export type AuthProfile =
  | { type?: 'form'; loginUrl: string; username: Secret; password: Secret; usernameSelector?: string; passwordSelector?: string; submitSelector?: string; twoStep?: boolean; success?: (page: any) => Promise<boolean> }
  | { type: 'storageState'; path: string }
  | { type: 'script'; run: (ctx: { page: any; context: any; secret: (s: Secret) => any; config: any }) => Promise<boolean | void> };

export interface FlowContext {
  page: any;
  context: any;
  step: (name?: string, opts?: { page?: any; device?: string; settleMs?: number; fullPage?: boolean; expect?: StepExpectation[]; mask?: string[]; ready?: string; readyMs?: number }) => Promise<any>;
  click: (patterns: RegExp | string | (RegExp | string)[], label?: string) => Promise<string | null>;
  clickText: (page: any, patterns: RegExp | string | (RegExp | string)[]) => Promise<string | null>;
  openPage: (opts?: { device?: string; auth?: string | null }) => Promise<any>;
  sleep: (ms: number) => Promise<void>;
  secret: (s: Secret) => any;
  log: (...args: any[]) => void;
  app: App | null;
  scenario: string | null;
  baseUrl?: string;
  device: string;
}

export type StepExpectation = { label?: string; state: string; withinMs?: number } | { label: string; phase?: string; maxMs?: number } & (
  { visible: string } | { operationId: string; status?: number; contract?: boolean } |
  { request: { route: string; method?: string; status?: number } }
);

export interface Flow {
  observe?: boolean | ObserveOptions;
  name: string;
  app?: string;
  device?: string;
  auth?: string | null;
  startPath?: string;
  startUrl?: string;
  /** true records when possible, 'required' fails before the first action if it cannot, false never records. */
  video?: boolean | 'required';
  /** Regions to cover in every step image. Turns video off unless allowUnmaskedVideo is set. */
  mask?: string[];
  allowUnmaskedVideo?: boolean;
  trace?: false | { routes?: string[]; phases?: string[]; /** Response header whose digest links a request to an imported trace. */ correlation?: string };
  description?: string;
  run: (ctx: FlowContext) => Promise<void>;
}

export type DatabaseSource =
  | { type: 'postgres'; name?: string; url: Secret; schemas?: string[]; groups?: Record<string, RegExp | string[]>; description?: string }
  | { type: 'sql' | 'migrations' | 'drizzle-sql'; name?: string; dir: string; dialect?: string; groups?: Record<string, RegExp | string[]> }
  | { type: 'prisma'; name?: string; file: string }
  | { type: 'drizzle'; name?: string; dir?: string; file?: string };

export interface Plugin {
  name?: string;
  checkScreen?: (ctx: { page: any; screen: any; device: string; shot: any; config: any }) => Promise<{ kind: string; severity: 'error' | 'warn' | 'info'; message: string }[] | void>;
  afterCapture?: (ctx: { manifest: any; config: any }) => Promise<void> | void;
  afterBuild?: (ctx: { outDir: string; config: any }) => Promise<void> | void;
  commands?: Record<string, (ctx: { config: any; args: string[]; options: any }) => Promise<number | void>>;
}

export interface Config {
  name?: string;
  root?: string;
  outDir?: string;
  devices?: Record<string, Device>;
  webServer?: { command: string; url: string; cwd?: string; env?: Record<string, string>; timeoutMs?: number; reuseExisting?: boolean } | { command: string; url: string }[];
  apps: App[];
  auth?: Record<string, AuthProfile>;
  flows?: Flow[];
  capture?: { settleMs?: number; timeoutMs?: number; fullPage?: boolean; mask?: string[]; allowUnmaskedVideo?: boolean; colorScheme?: 'light' | 'dark'; locale?: string; timezoneId?: string; reducedMotion?: 'reduce' | 'no-preference' };
  checks?: { a11y?: boolean; slowMs?: number; heavyKb?: number; overflow?: boolean; errorText?: string[]; errorTextScope?: 'body' | 'error-surface'; ignoreConsole?: (string | RegExp)[]; ignoreRequests?: (string | RegExp)[] };
  review?: { dir?: string; author?: string };
  agents?: { briefGuidance?: string; roles?: Partial<Record<'fix' | 'design' | 'asset' | 'motion' | 'copy' | 'idea', string>>; integrateAssetsWith?: string | null; agents?: Record<string, { label: string; strengths?: string }> };
  map?: false | { databases?: DatabaseSource[]; detect?: boolean; infra?: false | { root?: string; ignore?: string[]; exclude?: string[]; hideLibraries?: boolean; nodes?: { id: string; label?: string; kind?: string; detail?: string; ports?: number[] }[]; edges?: { from: string; to: string; label?: string; kind?: string }[] } };
  openDesign?: { project?: string; cli?: string; electron?: string; daemonUrl?: string };
  browser?: { engine?: 'chromium' | 'firefox' | 'webkit'; headless?: boolean; channel?: string; executablePath?: string; args?: string[]; ignoreHTTPSErrors?: boolean };
  assets?: { models: Record<string, { label?: string; format?: 'png' | 'glb'; type?: 'comfyui'; url?: string; workflow?: string; textNode?: string; outputNode?: string; generate?: (input: { task: any; brief: string; format: 'png' | 'glb' }) => Buffer | Promise<Buffer> }> };
  plugins?: (string | Plugin)[];
  /** Source index settings. `exclude` uses .gitignore syntax; `docs` chooses which guides the Documents view may show. */
  project?: { exclude?: string[]; maxFiles?: number; docs?: { include?: string[]; exclude?: string[] } };
}

export type ProjectOperation = 'states' | 'elements' | 'transitions' | 'diagnose' | 'compare' | 'summary' | 'find' | 'explain' | 'path' | 'impact' | 'changes' | 'why' | 'context' | 'step' | 'investigate' | 'working' | 'runbook' | 'docs' | 'tests';
export interface ProjectAnswer { schemaVersion: number; snapshot?: string | null; answer?: string; unknown?: string[]; truncated?: boolean; nextCursor?: string | null; error?: { code: string; message: string }; next?: { action: string; [key: string]: unknown } | null; [key: string]: unknown }
/** Read the source index. `scan` writes only inside Clear View's output folder. */
export function openProject(config: Config | null, options?: { root?: string }): {
  scan(options?: { signal?: AbortSignal; fresh?: boolean; write?: boolean; onProgress?: (progress: { stage: string; files: number }) => void }): Promise<{ index: any; stats: any }>;
  run(operation: ProjectOperation, args?: Record<string, unknown>): Promise<ProjectAnswer>;
  snapshot(): any | null;
};

export function defineConfig(config: Config): Config;
