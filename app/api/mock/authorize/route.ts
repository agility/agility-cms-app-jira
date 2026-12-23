import type { NextRequest } from "next/server"

/** The mock provider's "consent screen": straight back to this app's callback with a code. WORK_PROVIDER=mock only. */
export async function GET(req: NextRequest) {
	if (process.env.WORK_PROVIDER !== "mock") return new Response("Not found", { status: 404 })
	// Only ever back to this app's own callback, on the origin it was asked for.
	const asked = URL.parse(req.nextUrl.searchParams.get("redirect_uri") ?? "", req.nextUrl.origin)
	const back = new URL("/api/connect/callback", asked?.pathname === "/api/connect/callback" && sameSite(asked, req) ? asked.origin : req.nextUrl.origin)
	back.searchParams.set("code", "mock-code")
	back.searchParams.set("state", req.nextUrl.searchParams.get("state") ?? "")
	return new Response(null, { status: 307, headers: { Location: back.toString() } })
}

/** The asked-for origin is this app's: the request's own, or the configured APP_URL (they differ behind a proxy). */
const sameSite = (asked: URL, req: NextRequest) => {
	const own = [req.nextUrl.origin, URL.parse(process.env.APP_URL ?? "")?.origin, process.env.WEBSITE_HOSTNAME && `https://${process.env.WEBSITE_HOSTNAME}`]
	return own.includes(asked.origin)
}
