import { NextResponse } from "next/server"

import { withCaller } from "@/lib/http"
import { completeConnect } from "@/lib/work"

/**
 * Step 3: the panel sends what the popup handed back. The connection is stored here, and only for the editor the
 * connect was started by (completeConnect compares the signed state with the verified caller).
 */
export const POST = withCaller(async (req, caller) => {
	const { code, state } = await req.json().catch(() => ({}))
	if (typeof code !== "string" || typeof state !== "string" || !code || !state) throw new Error("Missing code or state.")
	await completeConnect(code, state, caller)
	return NextResponse.json({ ok: true })
})
