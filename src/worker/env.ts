import type { SessionUser } from "../shared/types";

export type Env = {
  DB: D1Database;
  /** Public origin used in QR codes, PDFs and share links, e.g. https://verify.monarchplacements.in */
  PUBLIC_BASE_URL: string;
  /** Secret salt for hashing IP addresses (rate limits, verification events). */
  IP_HASH_SALT: string;
};

export type Variables = {
  user: SessionUser;
  csrfToken: string;
  ipHash: string;
};

export type AppEnv = { Bindings: Env; Variables: Variables };
