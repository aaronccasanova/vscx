import * as assert from "node:assert/strict";
import * as childProcess from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as nodeTest from "node:test";

import type { RuntimeRegistryOptions } from "./registry.js";

interface RegistryScenario {
  options?: RuntimeRegistryOptions;
  optionsAfterFirst?: RuntimeRegistryOptions[];
  platform?: NodeJS.Platform;
  processEnvironment?: NodeJS.ProcessEnv;
  runLifecycle?: boolean;
  userHomeDirPath?: string;
  userInfoFails?: boolean;
}

interface RegistryScenarioResult {
  runtimeRegistryDirPaths: string[];
  userInfoCallCount: number;
  lifecycle?: {
    activeWindowIdsAfterPruning: string[];
    legacyRecordExistsBeforeCleanup: boolean;
    liveRecordFilePath: string;
    liveRecordMode: number;
    registeredWindowIdsAfterPruning: string[];
    registeredWindowIdsAfterRemoval: string[];
    registeredWindowIdsAfterTemporaryCleanup: string[];
    runtimeDirectoryMode: number;
    stoppedRecordExistsAfterPruning: boolean;
    temporaryDirectoryExistsAfterCleanup: boolean;
  };
}

const userId = typeof process.getuid === "function" ? process.getuid() : os.userInfo().username;
const registryDirName = `vscx-${userId}`;
const userHomeDirPath = path.resolve("account-home");
const macRuntimeDirPath = path.join(userHomeDirPath, "Library", "Application Support", "vscx", "runtime");

nodeTest.test("preserves explicit runtime directory override priority on macOS", () => {
  const registryScenarioResult = runRegistryScenario({
    options: {
      environment: { VSCX_RUNTIME_DIR: "/environment-runtime", XDG_RUNTIME_DIR: "/xdg-runtime" },
      runtimeDirPath: "explicit-runtime",
    },
    userInfoFails: true,
  });

  assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [path.resolve("explicit-runtime")]);
  assert.equal(registryScenarioResult.userInfoCallCount, 0);
});

nodeTest.test("preserves VSCX_RUNTIME_DIR and XDG_RUNTIME_DIR before the macOS default", () => {
  const registryScenarioResult = runRegistryScenario({
    options: { environment: { VSCX_RUNTIME_DIR: "environment-runtime", XDG_RUNTIME_DIR: "/xdg-runtime" } },
    optionsAfterFirst: [{ environment: { XDG_RUNTIME_DIR: "/xdg-runtime", TMPDIR: "/custom-temporary" } }],
    userInfoFails: true,
  });

  assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [path.resolve("environment-runtime"), path.join("/xdg-runtime", "vscx")]);
  assert.equal(registryScenarioResult.userInfoCallCount, 0);
});

nodeTest.test("uses the macOS account home with cleared or conflicting environment values", () => {
  const registryScenarioResult = runRegistryScenario({
    options: { environment: {} },
    optionsAfterFirst: [
      { environment: { HOME: "", TMPDIR: "", TMP: "", TEMP: "", VSCX_RUNTIME_DIR: "", XDG_RUNTIME_DIR: "" } },
      { environment: { HOME: "/custom-home", TMPDIR: "/custom-temporary", TMP: "/tmp-value", TEMP: "/temp-value" } },
    ],
    processEnvironment: { HOME: "/host-home", TMPDIR: "/host-temporary", TMP: "/host-tmp", TEMP: "/host-temp" },
  });

  assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [macRuntimeDirPath, macRuntimeDirPath, macRuntimeDirPath]);
  assert.equal(registryScenarioResult.userInfoCallCount, 3);
});

nodeTest.test("uses the same macOS default without an explicit environment", () => {
  const registryScenarioResult = runRegistryScenario({
    processEnvironment: { HOME: "/host-home", TMPDIR: "/host-temporary", TMP: "/host-tmp", TEMP: "/host-temp" },
  });

  assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [macRuntimeDirPath]);
  assert.equal(registryScenarioResult.userInfoCallCount, 1);
});

nodeTest.test("honors process environment overrides without looking up the account home", () => {
  for (const [processEnvironment, runtimeDirPath] of [
    [{ VSCX_RUNTIME_DIR: "process-runtime", XDG_RUNTIME_DIR: "/xdg-runtime" }, path.resolve("process-runtime")],
    [{ XDG_RUNTIME_DIR: "/xdg-runtime" }, path.join("/xdg-runtime", "vscx")],
  ] as const) {
    const registryScenarioResult = runRegistryScenario({ processEnvironment, userInfoFails: true });

    assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [runtimeDirPath]);
    assert.equal(registryScenarioResult.userInfoCallCount, 0);
  }
});

nodeTest.test("preserves later overrides after resolving the macOS default", () => {
  const registryScenarioResult = runRegistryScenario({
    options: { environment: {} },
    optionsAfterFirst: [
      { environment: { VSCX_RUNTIME_DIR: "/environment-runtime" } },
      { environment: { XDG_RUNTIME_DIR: "/xdg-runtime" } },
    ],
  });

  assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [
    macRuntimeDirPath,
    path.resolve("/environment-runtime"),
    path.join("/xdg-runtime", "vscx"),
  ]);
  assert.equal(registryScenarioResult.userInfoCallCount, 1);
});

nodeTest.test("surfaces a macOS account-home lookup failure without falling back to temporary storage", () => {
  assert.throws(
    () => runRegistryScenario({
      options: { environment: { TMPDIR: "/custom-temporary" } },
      userInfoFails: true,
    }),
    /Account home lookup failed/,
  );
});

nodeTest.test("keeps the Windows local app data registry path", () => {
  const registryScenarioResult = runRegistryScenario({
    options: { environment: { LOCALAPPDATA: "/local-app-data", XDG_RUNTIME_DIR: "/xdg-runtime" } },
    platform: "win32",
    userInfoFails: true,
  });

  assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [path.join("/local-app-data", "vscx", "runtime")]);
  assert.equal(registryScenarioResult.userInfoCallCount, 0);
});

nodeTest.test("keeps the Linux XDG runtime directory", () => {
  const registryScenarioResult = runRegistryScenario({
    options: { environment: { XDG_RUNTIME_DIR: "/xdg-runtime" } },
    platform: "linux",
    userInfoFails: true,
  });

  assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [path.join("/xdg-runtime", "vscx")]);
  assert.equal(registryScenarioResult.userInfoCallCount, 0);
});

nodeTest.test("keeps the existing non-macOS temporary-directory fallback", () => {
  const registryScenarioResult = runRegistryScenario({
    options: { environment: {} },
    platform: "linux",
    processEnvironment: { TEMP: "/host-temporary", TMPDIR: "/host-temporary" },
  });

  assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [path.join("/host-temporary", registryDirName)]);
});

nodeTest.test("keeps live macOS records after temporary cleanup and prunes stopped owners", () => {
  const temporaryDirPath = fs.mkdtempSync(path.join(os.tmpdir(), "vscx-registry-test-"));
  const userHomeDirPath = path.join(temporaryDirPath, "account-home");
  const macRuntimeDirPath = path.join(userHomeDirPath, "Library", "Application Support", "vscx", "runtime");

  try {
    const registryScenarioResult = runRegistryScenario({
      processEnvironment: { TMPDIR: path.join(temporaryDirPath, "temporary") },
      runLifecycle: true,
      userHomeDirPath,
    });

    assert.deepEqual(registryScenarioResult.runtimeRegistryDirPaths, [macRuntimeDirPath]);
    assert.ok(registryScenarioResult.lifecycle);
    assert.equal(registryScenarioResult.lifecycle.liveRecordFilePath, path.join(macRuntimeDirPath, "live-window.json"));
    assert.equal(registryScenarioResult.lifecycle.legacyRecordExistsBeforeCleanup, true);
    assert.equal(registryScenarioResult.lifecycle.temporaryDirectoryExistsAfterCleanup, false);
    assert.deepEqual(registryScenarioResult.lifecycle.registeredWindowIdsAfterTemporaryCleanup, ["live-window", "stopped-window"]);
    assert.deepEqual(registryScenarioResult.lifecycle.activeWindowIdsAfterPruning, ["live-window"]);
    assert.deepEqual(registryScenarioResult.lifecycle.registeredWindowIdsAfterPruning, ["live-window"]);
    assert.equal(registryScenarioResult.lifecycle.stoppedRecordExistsAfterPruning, false);
    assert.deepEqual(registryScenarioResult.lifecycle.registeredWindowIdsAfterRemoval, []);

    if (process.platform !== "win32") {
      assert.equal(registryScenarioResult.lifecycle.runtimeDirectoryMode, 0o700);
      assert.equal(registryScenarioResult.lifecycle.liveRecordMode, 0o600);
    }
  } finally {
    fs.rmSync(temporaryDirPath, { force: true, recursive: true });
  }
});

function runRegistryScenario(registryScenario: RegistryScenario): RegistryScenarioResult {
  const registryModuleUrl = new URL("./registry.js", import.meta.url).href;
  const registryScenarioScript = `
    import * as childProcess from "node:child_process";
    import * as fs from "node:fs";
    import * as module from "node:module";
    import * as path from "node:path";

    const registryScenario = JSON.parse(process.argv[1]);
    const require = module.createRequire(import.meta.url);
    const os = require("node:os");
    let userInfoCallCount = 0;

    Object.defineProperty(process, "platform", { value: registryScenario.platform ?? "darwin" });

    os.userInfo = () => {
      userInfoCallCount += 1;

      if (registryScenario.userInfoFails) throw new Error("Account home lookup failed");

      return { homedir: registryScenario.userHomeDirPath ?? ${JSON.stringify(userHomeDirPath)}, username: ${JSON.stringify(os.userInfo().username)} };
    };

    module.syncBuiltinESMExports();

    const registry = await import(${JSON.stringify(registryModuleUrl)});
    const runtimeRegistryDirPaths = [registryScenario.options, ...(registryScenario.optionsAfterFirst ?? [])]
      .map((options) => registry.getRuntimeRegistryDirPath(options));
    let lifecycle;

    if (registryScenario.runLifecycle) {
      const stoppedProcessResult = childProcess.spawnSync(process.execPath, ["-e", "process.exit(0)"]);

      if (stoppedProcessResult.status !== 0 || !stoppedProcessResult.pid) {
        throw new Error("Could not create a stopped registry owner");
      }

      const liveRegistryEntry = {
        appHost: "desktop",
        appName: "Visual Studio Code",
        createdAt: "2000-01-01T00:00:00.000Z",
        endpoint: "http://127.0.0.1:12345",
        extensionHostKind: "local-ui",
        extensionVersion: "0.1.0",
        processId: process.pid,
        protocolVersion: 1,
        token: "test-token",
        updatedAt: "2000-01-01T00:00:00.000Z",
        vscodeVersion: "1.100.0",
        windowId: "live-window",
        workspaceFolders: [],
      };
      const liveRecordFilePath = registry.writeRuntimeRegistryEntry(liveRegistryEntry);
      const stoppedRecordFilePath = registry.writeRuntimeRegistryEntry({
        ...liveRegistryEntry,
        processId: stoppedProcessResult.pid,
        windowId: "stopped-window",
      });
      const runtimeDirectoryMode = fs.statSync(runtimeRegistryDirPaths[0]).mode & 0o777;
      const liveRecordMode = fs.statSync(liveRecordFilePath).mode & 0o777;
      const legacyDirPath = path.join(process.env.TMPDIR, ${JSON.stringify(registryDirName)});
      const legacyRecordFilePath = path.join(legacyDirPath, "legacy-window.json");

      fs.utimesSync(liveRecordFilePath, new Date("2000-01-01T00:00:00.000Z"), new Date("2000-01-01T00:00:00.000Z"));
      fs.mkdirSync(legacyDirPath, { recursive: true });
      fs.writeFileSync(legacyRecordFilePath, JSON.stringify({ ...liveRegistryEntry, windowId: "legacy-window" }));

      const legacyRecordExistsBeforeCleanup = fs.existsSync(legacyRecordFilePath);

      fs.rmSync(process.env.TMPDIR, { force: true, recursive: true });

      const temporaryDirectoryExistsAfterCleanup = fs.existsSync(process.env.TMPDIR);
      const registeredWindowIdsAfterTemporaryCleanup = registry.readRuntimeRegistryEntries().map((runtimeRegistryEntry) => runtimeRegistryEntry.windowId);
      const activeWindowIdsAfterPruning = registry.pruneStaleRuntimeRegistryEntries().map((runtimeRegistryEntry) => runtimeRegistryEntry.windowId);
      const registeredWindowIdsAfterPruning = registry.readRuntimeRegistryEntries().map((runtimeRegistryEntry) => runtimeRegistryEntry.windowId);
      const stoppedRecordExistsAfterPruning = fs.existsSync(stoppedRecordFilePath);

      registry.removeRuntimeRegistryEntry("live-window");

      lifecycle = {
        activeWindowIdsAfterPruning,
        legacyRecordExistsBeforeCleanup,
        liveRecordFilePath,
        liveRecordMode,
        registeredWindowIdsAfterPruning,
        registeredWindowIdsAfterRemoval: registry.readRuntimeRegistryEntries().map((runtimeRegistryEntry) => runtimeRegistryEntry.windowId),
        registeredWindowIdsAfterTemporaryCleanup,
        runtimeDirectoryMode,
        stoppedRecordExistsAfterPruning,
        temporaryDirectoryExistsAfterCleanup,
      };
    }

    process.stdout.write(JSON.stringify({ lifecycle, runtimeRegistryDirPaths, userInfoCallCount }));
  `;
  const registryScenarioOutput = childProcess.execFileSync(
    process.execPath,
    ["--input-type=module", "-e", registryScenarioScript, JSON.stringify(registryScenario)],
    {
      encoding: "utf8",
      env: registryScenario.processEnvironment ?? { TMPDIR: "/host-temporary" },
      maxBuffer: 64 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5_000,
    },
  );

  return JSON.parse(registryScenarioOutput) as RegistryScenarioResult;
}
