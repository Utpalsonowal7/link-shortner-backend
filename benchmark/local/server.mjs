import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const runtimeDirectory = resolve(
     process.env.BENCHMARK_RUNTIME_DIR || "/tmp/lnkshrt-local-benchmark",
);
mkdirSync(runtimeDirectory, { recursive: true });
mkdirSync(resolve(runtimeDirectory, "logs"), { recursive: true });
process.chdir(runtimeDirectory);

function requireLocalService(name) {
     const value = process.env[name];
     if (!value) throw new Error(`${name} must point to a local benchmark service.`);

     const url = new URL(value);
     if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
          throw new Error(`${name} must use a loopback address.`);
     }
     if (name === "DATABASE_URL" && !/benchmark/i.test(url.pathname)) {
          throw new Error("DATABASE_URL must use a database with 'benchmark' in its name.");
     }
}

requireLocalService("DATABASE_URL");
requireLocalService("REDIS_URL");

const benchmarkPort = Number(process.env.PORT || 18080);
if (!Number.isInteger(benchmarkPort) || benchmarkPort < 1024 || benchmarkPort > 65535) {
     throw new Error("PORT must be an unprivileged port from 1024 to 65535.");
}
if (!process.env.BACK_END_URL) {
     throw new Error("BACK_END_URL must match the loopback API address and PORT.");
}
const redirectBaseUrl = new URL(process.env.BACK_END_URL);
if (redirectBaseUrl.hostname !== "127.0.0.1" || Number(redirectBaseUrl.port) !== benchmarkPort) {
     throw new Error("BACK_END_URL must match the loopback API address and PORT.");
}

await import("./no-geolocation.mjs");

const [{ default: app }, { prisma, disconnectDB }, { client }, { emailWorker }, { emailQueue }] =
     await Promise.all([
          import("../../dist/src/app.js"),
          import("../../dist/src/lib/db.js"),
          import("../../dist/src/lib/redis.js"),
          import("../../dist/src/lib/worker.js"),
          import("../../dist/src/lib/queqe.js"),
     ]);

await prisma.$connect();
await client.ping();

const server = app.listen(benchmarkPort, "127.0.0.1", () => {
     console.log(`Local benchmark API ready at http://127.0.0.1:${benchmarkPort}`);
});

let stopping = false;
async function shutdown() {
     if (stopping) return;
     stopping = true;

     try {
          await new Promise((resolveClose, rejectClose) => {
               server.close((error) => error ? rejectClose(error) : resolveClose());
          });
          await emailWorker.close();
          await emailQueue.close();
          client.disconnect();
          await disconnectDB();
     } catch (error) {
          console.error("Local benchmark server shutdown failed:", error);
          process.exitCode = 1;
     }
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
