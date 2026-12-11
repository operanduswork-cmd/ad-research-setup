export const AUTH_COOKIE = "rv_auth";

/** Cookie value for the current password: sha256("rv:" + password), so the password itself never sits in a cookie. */
export async function authToken(password: string | undefined): Promise<string | null> {
  if (!password) return null;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`rv:${password}`));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
