// Programmatic API. Everything the CLI does is available here.
export { defineConfig, loadConfig, normalizeConfig, resolveSecret, DEFAULT_DEVICES } from './config.mjs';
export { discoverNext, discoverReactRouter, discoverApp, planScreens, fillPattern, patternToRegExp, appRouterPattern, pagesRouterPattern } from './discover/index.mjs';
export { capture, planAll, loadManifest } from './capture/capture.mjs';
export { runFlows, clickText } from './capture/flows.mjs';
export { buildGallery } from './gallery/build.mjs';
export { createServer, serve } from './review/server.mjs';
export { loadReview, changeReview, recoverReview, addComment, updateComment, deleteComment, addAttachment, importComments, renderMarkdown } from './review/store.mjs';
export { computeCoverage, coverageMarkdown } from './coverage.mjs';
export { buildMap, mapMarkdown, detectDatabases } from './map/index.mjs';
export { applySql, schemaFromSqlDir } from './map/db/sql.mjs';
export { schemaFromPostgres, schemaFromPrisma, schemaFromDrizzle } from './map/db/sources.mjs';
export { erdMermaid, toDbml } from './map/db/model.mjs';
export { mapInfrastructure, infraMermaid, parseCaddyfile } from './map/infra.mjs';
export { exportImages, exportPdf, exportOpenDesign, openDesignCommand } from './export/index.mjs';
export { openProject, galleryProjection, OPERATIONS } from './project/index.mjs';
