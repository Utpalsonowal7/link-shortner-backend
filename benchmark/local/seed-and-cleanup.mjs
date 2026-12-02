import { randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../dist/generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required.");

const parsedDatabaseUrl = new URL(databaseUrl);
if (!["127.0.0.1", "localhost", "[::1]"].includes(parsedDatabaseUrl.hostname)) {
     throw new Error("Benchmark fixtures may only use a loopback database.");
}
if (!/benchmark/i.test(parsedDatabaseUrl.pathname)) {
     throw new Error("DATABASE_URL must use a database with 'benchmark' in its name.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 5 }) });
const action = process.argv[2];

try {
     if (action === "seed") {
          const linkCount = Number(process.argv[3] || 256);
          if (!Number.isSafeInteger(linkCount) || linkCount < 1 || linkCount > 10_000) {
               throw new Error("Link count must be an integer from 1 to 10000.");
          }

          const runId = randomBytes(6).toString("hex");
          const linkPrefix = `bench-${runId}-`;
          const destinationPrefix = `https://example.test/redirect/${runId}/`;
          const user = await prisma.user.create({
               data: { email: `benchmark-${runId}@example.test`, isEmailVerified: true },
               select: { id: true },
          });

          await prisma.link.createMany({
               data: Array.from({ length: linkCount }, (_, index) => ({
                    userId: user.id,
                    shortCode: `${linkPrefix}${index}`,
                    longUrl: `${destinationPrefix}${index}`,
               })),
          });

          console.log(JSON.stringify({
               runId,
               linkPrefix,
               destinationPrefix,
               linkCount,
               benchmarkUserEmail: `benchmark-${runId}@example.test`,
          }, null, 2));
     } else if (action === "verify") {
          const runId = process.argv[3];
          const expectedRequests = Number(process.argv[4]);
          if (!/^[a-f0-9]{12}$/.test(runId || "")) throw new Error("Supply the 12-character run ID from seed.");
          if (!Number.isSafeInteger(expectedRequests) || expectedRequests < 0) {
               throw new Error("Expected request count must be a non-negative integer.");
          }

          const linkPrefix = `bench-${runId}-`;
          const deadline = Date.now() + 120_000;
          let persistedEvents = 0;
          let totalClicks = 0;
          let linkIds = [];

          while (Date.now() < deadline) {
               const links = await prisma.link.findMany({
                    where: { shortCode: { startsWith: linkPrefix } },
                    select: { id: true, totalClicks: true },
               });
               linkIds = links.map(({ id }) => id);
               totalClicks = links.reduce((sum, link) => sum + link.totalClicks, 0);
               persistedEvents = linkIds.length
                    ? await prisma.clickEvent.count({ where: { linkId: { in: linkIds } } })
                    : 0;

               if (persistedEvents >= expectedRequests && totalClicks >= expectedRequests) break;
               await new Promise((resolve) => setTimeout(resolve, 1000));
          }

          const result = {
               expectedRequests,
               persistedClickEvents: persistedEvents,
               incrementedLinkClicks: totalClicks,
               missingClickEvents: Math.max(expectedRequests - persistedEvents, 0),
               missingLinkClickIncrements: Math.max(expectedRequests - totalClicks, 0),
               extraClickEvents: Math.max(persistedEvents - expectedRequests, 0),
               extraLinkClickIncrements: Math.max(totalClicks - expectedRequests, 0),
          };
          console.log(JSON.stringify(result, null, 2));
          if (persistedEvents !== expectedRequests || totalClicks !== expectedRequests) process.exitCode = 1;
     } else if (action === "cleanup") {
          const runId = process.argv[3];
          if (!/^[a-f0-9]{12}$/.test(runId || "")) throw new Error("Supply the 12-character run ID from seed.");

          const { count } = await prisma.user.deleteMany({
               where: { email: `benchmark-${runId}@example.test` },
          });
          console.log(`Removed ${count} benchmark user and its related test data.`);
     } else {
          throw new Error("Usage: seed-and-cleanup.mjs seed [link-count] | verify <run-id> <requests> | cleanup <run-id>");
     }
} finally {
     await prisma.$disconnect();
}
