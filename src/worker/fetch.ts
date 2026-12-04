import { app } from "./index";
import { getEnv } from "./runtime";

/**
 * Behind Vercel's proxy the function sees plain http. Restore the public scheme so that the
 * Origin/CSRF check and the Secure cookie flag behave as they do in the browser.
 */
const withPublicScheme = (req: Request): Request => {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const url = new URL(req.url);
  if (proto !== "https" || url.protocol === "https:") return req;
  url.protocol = "https:";
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(url.toString(), {
    method: req.method,
    headers: req.headers,
    body: hasBody ? req.body : undefined,
    ...(hasBody ? { duplex: "half" } : {}),
  } as RequestInit);
};

export const handleRequest = async (req: Request): Promise<Response> => app.fetch(withPublicScheme(req), await getEnv());
