// Entry point of the Vercel Function (bundled by scripts/build-vercel.mjs into .vercel/output).
import { getRequestListener } from "@hono/node-server";
import { handleRequest } from "./fetch";

export default getRequestListener(handleRequest);
