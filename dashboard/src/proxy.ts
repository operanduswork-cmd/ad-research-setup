import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { AUTH_COOKIE, authToken } from "@/lib/auth";

/** One password for the whole dashboard (DASHBOARD_PASSWORD). Everything except /login needs the cookie. */
export async function proxy(request: NextRequest) {
  const want = await authToken(process.env.DASHBOARD_PASSWORD);
  const got = request.cookies.get(AUTH_COOKIE)?.value;
  if (want && got === want) return NextResponse.next();
  const url = new URL("/login", request.url);
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|icon.png|fonts/|brand/).*)"],
};
