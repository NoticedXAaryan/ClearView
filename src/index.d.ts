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

export interface App {
  name: string;
  id?: string;
  baseUrl: string;
  publicOrigin?: string;
  description?: string;
  devices?: string[];
  discover?: { dir: string; framework?: 'next' | 'react-router' | 'auto'; exclude?: (string | RegExp)[]; capture?: boolean };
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
  step: (name?: string, opts?: { page?: any; device?: string; settleMs?: number; fullPage?: boolean }) => Promise<any>;
  click: (patterns: RegExp | string | (RegExp | string)[], label?: string) => Promise<string | null>;
  clickText: (page: any, patterns: RegExp | string | (RegExp | string)[]) => Promise<string | null>;
  openPage: (opts?: { device?: string; auth?: string | null }) => Promise<any>;
  sleep: (ms: number) => Promise<void>;
  secret: (s: Secret) => any;
  log: (...args: any[]) => void;
  app: App | null;
  baseUrl?: string;
  device: string;
}

export interface Flow {
  name: string;
  app?: string;
  device?: string;
  auth?: string | null;
  startPath?: string;
  startUrl?: string;
  video?: boolean;
  trace?: false | { routes?: string[]; phases?: string[] };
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
  capture?: { settleMs?: number; timeoutMs?: number; fullPage?: boolean; mask?: string[]; colorScheme?: 'light' | 'dark'; locale?: string; timezoneId?: string; reducedMotion?: 'reduce' | 'no-preference' };
  checks?: { a11y?: boolean; slowMs?: number; heavyKb?: number; overflow?: boolean; errorText?: string[]; errorTextScope?: 'body' | 'error-surface'; ignoreConsole?: (string | RegExp)[]; ignoreRequests?: (string | RegExp)[] };
  review?: { dir?: string; author?: string };
  agents?: { briefGuidance?: string; roles?: Partial<Record<'fix' | 'design' | 'asset' | 'motion' | 'copy' | 'idea', string>>; integrateAssetsWith?: string | null; agents?: Record<string, { label: string; strengths?: string }> };
  map?: false | { databases?: DatabaseSource[]; detect?: boolean; infra?: false | { root?: string; ignore?: string[]; exclude?: string[]; hideLibraries?: boolean; nodes?: { id: string; label?: string; kind?: string; detail?: string; ports?: number[] }[]; edges?: { from: string; to: string; label?: string; kind?: string }[] } };
  openDesign?: { project?: string; cli?: string; electron?: string; daemonUrl?: string };
  browser?: { headless?: boolean; channel?: string; executablePath?: string; args?: string[]; ignoreHTTPSErrors?: boolean };
  assets?: { models: Record<string, { label?: string; format?: 'png' | 'glb'; type?: 'comfyui'; url?: string; workflow?: string; textNode?: string; outputNode?: string; generate?: (input: { task: any; brief: string; format: 'png' | 'glb' }) => Buffer | Promise<Buffer> }> };
  plugins?: (string | Plugin)[];
}

export function defineConfig(config: Config): Config;
