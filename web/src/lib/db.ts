import "server-only";
import postgres from "postgres";
import { env } from "./env";

// postgres.js tagged templates send every interpolated value as a bound parameter:
// user input never becomes SQL text.
const globalForDb = globalThis as unknown as { __sql?: postgres.Sql };

export const sql: postgres.Sql =
  globalForDb.__sql ??
  postgres(env.databaseUrl, {
    max: 10,
    idle_timeout: 30,
    onnotice: () => {},
    transform: { undefined: null },
  });

globalForDb.__sql = sql;
