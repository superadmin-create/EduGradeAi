import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "@shared/schema";

neonConfig.webSocketConstructor = ws;

// DATABASE_URL is environment-bound: it resolves to the development database in the
// workspace and to the production database in the published app. This is the only
// connection the application should ever open.
//
// Do NOT use the NEON_DATABASE_URL secret. Despite the name, it is not a spare or a
// backup — it is a fixed pointer to the PRODUCTION database, and it is present in the
// development environment too. Wiring it in here (or anywhere else) would make local
// development read and write live student data with no environment guard.
// It has already caused misdiagnoses: queries run against it return production counts
// that disagree with what the app sees in development.

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set. Did you forget to provision a database?");
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
// pg emits errors when an idle connection is closed by the database. Without
// a listener, EventEmitter treats this as fatal and disconnects every upload.
pool.on("error", (error) => {
  console.error("Idle database connection closed; the pool will replace it.", {
    code: (error as Error & { code?: string }).code,
  });
});
export const db = drizzle(pool, { schema });
