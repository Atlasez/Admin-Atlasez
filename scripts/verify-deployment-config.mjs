import { readFile } from "node:fs/promises";
import { getNodeValue, parseTree, printParseErrorCode } from "jsonc-parser";

const accountId = "812021e62fa20465950b61be55dfe064";
const domain = "atlasez.org";
const database = {
  binding: "REPORTS",
  database_name: "atlasez-reports",
  database_id: "d5112a62-7ed6-49c8-b6a2-18ee2dbab678",
};
const collaboration = {
  name: "EDITORIAL_COLLABORATION",
  class_name: "EditorialCollaborationRoom",
  script_name: "atlasez-editorial-collaboration",
};
const collaborationExport = {
  EditorialCollaborationRoom: {
    type: "durable-object",
    storage: "sqlite",
  },
};
const targets = [
  {
    file: "wrangler.jsonc",
    name: "atlasez01",
    main: "src/worker.ts",
    routes: [
      { pattern: domain + "/*", zone_name: domain },
      { pattern: "www." + domain + "/*", zone_name: domain },
    ],
  },
  {
    file: "wrangler.admin.jsonc",
    name: "atlasez-admin",
    main: "src/admin-worker.ts",
    routes: [
      { pattern: "admin." + domain, zone_name: domain, custom_domain: true },
    ],
    workers_dev: false,
    preview_urls: false,
    assets: true,
    durableObjectBinding: collaboration,
    vars: {
      ADMIN_AUTH_MODE: "google-oauth",
      ADMIN_APPLICATION_INTAKE_MODE: "paused",
      ADMIN_APPLICATION_INTAKE_GO: "false",
      ADMIN_PUBLIC_ORIGIN: "https://admin." + domain,
      PUBLIC_ANALYTICS_ORIGIN: "https://" + domain,
      PUBLIC_SITE_ORIGIN: "https://" + domain,
    },
  },
  {
    file: "wrangler.editorial-collaboration.jsonc",
    name: collaboration.script_name,
    main: "src/editorial-collaboration-worker.ts",
    routes: [],
    workers_dev: false,
    preview_urls: false,
    exports: collaborationExport,
  },
];

function checkDuplicateKeys(node, path = "") {
  if (node.type === "object") {
    const seen = new Set();
    for (const {
      children: [key, value],
    } of node.children ?? []) {
      const property = path ? path + "." + key.value : key.value;
      if (seen.has(key.value)) throw new Error("重複キー " + property);
      seen.add(key.value);
      checkDuplicateKeys(value, property);
    }
  } else if (node.type === "array") {
    (node.children ?? []).forEach((child, index) =>
      checkDuplicateKeys(child, path + "[" + index + "]"),
    );
  }
}

function parseConfig(source) {
  const errors = [];
  const tree = parseTree(source, errors, { allowTrailingComma: true });
  if (errors.length) {
    const { error, offset } = errors[0];
    throw new Error(printParseErrorCode(error) + " (offset " + offset + ")");
  }
  if (tree?.type !== "object")
    throw new Error("設定はオブジェクトで指定してください");
  checkDuplicateKeys(tree);
  return getNodeValue(tree);
}

const matches = (actual, expected) =>
  actual !== null &&
  typeof actual === "object" &&
  Object.entries(expected).every(([key, value]) => actual[key] === value);

const matchesList = (actual, expected, predicate = matches) =>
  Array.isArray(actual) &&
  actual.length === expected.length &&
  expected.every((entry) => actual.some((item) => predicate(item, entry)));

function checkTarget(config, target) {
  const failures = [];
  const requireValue = (valid, field) => {
    if (!valid) failures.push(target.file + ": " + field);
  };
  requireValue(config.account_id === accountId, "account_id");
  requireValue(config.name === target.name, "name");
  requireValue(config.main === target.main, "main");
  requireValue(
    config.env === undefined,
    "env（本番の設定はトップレベルに固定）",
  );
  const routesMatch =
    target.routes.length === 0
      ? config.route === undefined && config.routes === undefined
      : config.route === undefined &&
        matchesList(
          config.routes,
          target.routes,
          (route, expected) =>
            matches(route, expected) &&
            route.zone_id === undefined &&
            route.custom_domain === expected.custom_domain,
        );
  requireValue(routesMatch, "routes");
  requireValue(
    matchesList(config.d1_databases, [database]),
    "d1_databases.REPORTS",
  );
  if (target.workers_dev === false)
    requireValue(config.workers_dev === false, "workers_dev");
  if (target.preview_urls === false)
    requireValue(config.preview_urls === false, "preview_urls");
  if (target.assets) {
    requireValue(
      matches(config.assets, { directory: "./dist", binding: "ASSETS" }) &&
        Array.isArray(config.assets.run_worker_first) &&
        config.assets.run_worker_first.length === 1 &&
        config.assets.run_worker_first[0] === "/*",
      "assets（ADMINの全経路をWorkerで処理）",
    );
  }
  if (target.vars)
    for (const [key, value] of Object.entries(target.vars))
      requireValue(config.vars?.[key] === value, "vars." + key);
  if (target.durableObjectBinding)
    requireValue(
      matchesList(config.durable_objects?.bindings, [
        target.durableObjectBinding,
      ]),
      "durable_objects.bindings.EDITORIAL_COLLABORATION",
    );
  if (target.exports) {
    const exportName = Object.keys(target.exports)[0];
    requireValue(
      Object.keys(config.exports ?? {}).length === 1 &&
        matches(config.exports?.[exportName], target.exports[exportName]),
      "exports",
    );
  }
  return failures;
}

const failures = [];
for (const target of targets) {
  try {
    const config = parseConfig(await readFile(target.file, "utf8"));
    failures.push(...checkTarget(config, target));
  } catch (error) {
    // Parser diagnostics name the field or offset without echoing config values.
    failures.push(target.file + ": " + error.message);
  }
}

if (failures.length) {
  console.error("Cloudflare本番ターゲットの検証に失敗しました。");
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log(
    "Cloudflare本番ターゲットを検証しました: atlasez01 / atlasez-admin / atlasez-editorial-collaboration",
  );
}
