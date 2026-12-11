import { cookies } from "next/headers";
import { AUTH_COOKIE, authToken } from "@/lib/auth";

/** Server Actions are reachable by direct POST, so each one checks the password cookie itself (not only the proxy). */
export async function requireAuth() {
  const want = await authToken(process.env.DASHBOARD_PASSWORD);
  const got = (await cookies()).get(AUTH_COOKIE)?.value;
  if (!want || got !== want) throw new Error("Not signed in");
}
