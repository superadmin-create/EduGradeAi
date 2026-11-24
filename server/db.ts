import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "@shared/schema";

neonConfig.webSocketConstructor = ws;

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
