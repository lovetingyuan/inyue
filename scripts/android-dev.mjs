import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs } from "node:util";
import { androidDevUserAgent, devOrigin, devPort } from "../shared/dev-server.mjs";
import { isRunning, lockAndroidBuild } from "./android-build-lock.mjs";

const require = createRequire(import.meta.url);
const capacitor = require.resolve("@capacitor/cli/bin/capacitor");
const windows = process.platform === "win32";
const host = new URL(devOrigin).hostname;
const port = String(devPort);
const args = process.argv.slice(2);
const liveReloadApk = "temp/android-live-reload/outputs/apk/debug/app-debug.apk";
const startupTimeoutMs = 180_000;
const readinessTimeoutMs = 60_000;
const postInstallTimeoutMs = 30_000;
const probeTimeoutMs = 30_000;
const pollIntervalMs = 500;
const probeUserAgent = `inYue-Android-Dev-Probe ${androidDevUserAgent}`;

try {
  if (args.includes("--list") || args.includes("--version") || args.includes("-V")) {
    run(process.execPath, [capacitor, "run", "android", ...args]);
  } else if (args.includes("--help") || args.includes("-h")) {
    console.log("用法：npm run android [-- --target <ID>]，查看设备：npm run android:devices");
  } else {
    const { values } = parseArgs({
      args,
      options: {
        target: { type: "string" },
        port: { type: "string", default: port },
        forwardPorts: { type: "string", default: `${port}:${port}` },
      },
    });
    if (values.port !== port || values.forwardPorts !== `${port}:${port}`) {
      throw new Error(`Android 开发端口固定为 ${port}。`);
    }
    await develop(values.target ?? process.env.ANDROID_SERIAL);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

async function develop(target) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const adb = sdk ? join(sdk, "platform-tools", windows ? "adb.exe" : "adb") : "adb";
  const devices = execFileSync(adb, ["devices"], { encoding: "utf8" })
    .split(/\r?\n/)
    .flatMap((line) => /^(\S+)\s+device$/.exec(line.trim())?.slice(1) ?? []);
  if (devices.length === 0 || (target && !devices.includes(target))) {
    throw new Error("未找到可用的 Android 设备。请连接并授权真机，或启动模拟器。");
  }
  if (devices.length > 1 && !target) {
    throw new Error(`检测到多个设备，请用 --target 指定设备：${devices.join("、")}`);
  }

  let release = lockAndroidBuild();
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  let server;
  let exited;
  try {
    if (hasProjectServer()) {
      console.log(`复用 Nuxt 开发服务 ${devOrigin}`);
    } else {
      const nuxt = join(dirname(require.resolve("nuxt/package.json")), "bin/nuxt.mjs");
      server = spawn(
        process.execPath,
        [nuxt, "dev", "--host", host, "--port", port, "--strictPort", "--no-takeover", "--no-fork"],
        { stdio: "inherit" },
      );
      exited = new Promise((resolve) => {
        server.once("error", resolve);
        server.once("exit", () => resolve(new Error(`Nuxt 开发服务已退出（${devOrigin}）。`)));
      });
    }

    await waitForServer(server, exited, shutdown.signal);
    await installApp(adb, target ?? devices[0], server, exited, shutdown.signal);
    release();
    release = undefined;
    console.log(`Web 和 Android 开发已就绪：${devOrigin}`);

    if (exited) {
      const stopped = new Promise((resolve) =>
        shutdown.signal.addEventListener("abort", resolve, { once: true }),
      );
      const error = await Promise.race([exited, stopped]);
      if (error && !shutdown.signal.aborted) {
        throw error;
      }
    }
  } catch (error) {
    if (!shutdown.signal.aborted) {
      throw error;
    }
  } finally {
    release?.();
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    if (server?.exitCode === null && server.signalCode === null) {
      server.kill();
    }
  }
}

function sameDirectory(left, right) {
  const normalizedLeft = resolve(left);
  const normalizedRight = resolve(right);
  return windows
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

function hasProjectServer(pid) {
  try {
    const lock = JSON.parse(readFileSync(".nuxt/nuxt.lock", "utf8"));
    return (
      lock.command === "dev" &&
      new URL(lock.url).origin === devOrigin &&
      sameDirectory(lock.cwd, process.cwd()) &&
      (pid === undefined || lock.pid === pid) &&
      isRunning(lock.pid)
    );
  } catch {
    return false;
  }
}

function watchServerExit(exited) {
  const controller = new AbortController();
  exited?.then((error) => {
    controller.abort(error);
  });
  return controller.signal;
}

async function waitForServer(server, exited, signal) {
  const exitSignal = watchServerExit(exited);
  const startupSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(startupTimeoutMs),
    exitSignal,
  ]);
  try {
    while (!startupSignal.aborted) {
      if (hasProjectServer(server?.pid)) {
        break;
      }
      await setTimeout(pollIntervalMs, undefined, { signal: startupSignal });
    }
  } catch (error) {
    if (!startupSignal.aborted) {
      throw error;
    }
  }
  exitSignal.throwIfAborted();
  signal.throwIfAborted();
  if (!hasProjectServer(server?.pid)) {
    throw new Error(`Nuxt 开发服务未在 ${devOrigin} 启动（等待 .nuxt/nuxt.lock 超时）。`);
  }

  await waitForReady(
    server,
    exited,
    signal,
    readinessTimeoutMs,
    `Nuxt 开发服务未在 ${devOrigin} 就绪`,
  );
}

async function waitForReady(server, exited, signal, timeoutMs, failurePrefix) {
  const exitSignal = watchServerExit(exited);
  const waiting = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs), exitSignal]);
  let lastReason = "";
  try {
    while (!waiting.aborted) {
      if (hasProjectServer(server?.pid)) {
        const probe = await probeNuxt(waiting);
        if (probe.ok) {
          return;
        }
        lastReason = probe.reason;
      } else {
        lastReason = "未检测到运行中的 .nuxt/nuxt.lock";
      }
      await setTimeout(pollIntervalMs, undefined, { signal: waiting });
    }
  } catch (error) {
    if (!waiting.aborted) {
      throw error;
    }
  }
  exitSignal.throwIfAborted();
  signal.throwIfAborted();
  const detail = lastReason ? `（${lastReason}）` : "";
  throw new Error(`${failurePrefix}${detail}。`);
}

async function probeNuxt(signal) {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(probeTimeoutMs)]);
  const checks = await Promise.all([
    probeEndpoint("/login", "text/html", { "user-agent": probeUserAgent }, requestSignal),
    probeEndpoint("/_nuxt/@vite/client", "javascript", {}, requestSignal),
  ]);
  const failed = checks.find((check) => !check.ok);
  return failed ?? { ok: true, reason: "" };
}

function probeEndpoint(path, expectedType, headers, signal) {
  return new Promise((resolveProbe) => {
    if (signal.aborted) {
      resolveProbe({ ok: false, reason: `HEAD ${path} 已中止` });
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (!settled) {
        settled = true;
        resolveProbe(result);
      }
    };

    const req = httpRequest(
      new URL(path, devOrigin),
      { method: "HEAD", headers, signal },
      (response) => {
        response.on("error", () => {});
        response.resume();
        const status = response.statusCode ?? 0;
        const rawType = response.headers["content-type"];
        const contentType = Array.isArray(rawType) ? rawType.join("; ") : (rawType ?? "");
        if (status >= 200 && status < 300 && contentType.includes(expectedType)) {
          finish({ ok: true, reason: "" });
        } else if (status >= 200 && status < 300) {
          finish({
            ok: false,
            reason: `HEAD ${path} 响应类型异常（${contentType || "空"}）`,
          });
        } else {
          finish({ ok: false, reason: `HEAD ${path} 返回 ${status}` });
        }
      },
    );

    req.on("error", (error) => {
      const detail =
        error?.name === "AbortError" ? "超时" : (error?.code ?? error?.message ?? "请求失败");
      finish({ ok: false, reason: `HEAD ${path} ${detail}` });
    });

    req.end();
  });
}

async function installApp(adb, device, server, exited, signal) {
  const configPath = "android/app/src/main/assets/capacitor.config.json";
  const original = existsSync(configPath) ? readFileSync(configPath) : undefined;
  try {
    run(process.execPath, [capacitor, "sync", "android"], {
      env: { ...process.env, INYUE_ANDROID_DEV: "1" },
    });
    const gradleArgs = ["assembleDebug", "-PinyueLiveReload"];
    if (windows) {
      run(process.env.ComSpec ?? "cmd.exe", ["/d", "/c", "gradlew.bat", ...gradleArgs], {
        cwd: "android",
      });
    } else {
      run("./gradlew", gradleArgs, { cwd: "android" });
    }
  } finally {
    if (original) {
      writeFileSync(configPath, original);
    } else {
      rmSync(configPath, { force: true });
    }
  }

  run(adb, ["-s", device, "install", "-r", liveReloadApk]);
  await waitForReady(
    server,
    exited,
    signal,
    postInstallTimeoutMs,
    `Android 安装完成，但 Nuxt 开发服务已断开（${devOrigin}）`,
  );
  run(adb, ["-s", device, "reverse", `tcp:${port}`, `tcp:${port}`]);
  // Start after forwarding and let the WebView render without blocking ADB.
  run(adb, [
    "-s",
    device,
    "shell",
    "am",
    "start",
    "-S",
    "-n",
    "com.tingyuan.inyue.debug/com.tingyuan.inyue.MainActivity",
  ]);
}

function run(command, args, options) {
  execFileSync(command, args, { stdio: "inherit", ...options });
}
