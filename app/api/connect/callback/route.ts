import type { NextRequest } from "next/server"

/**
 * Step 2: the provider sends the popup back here. Nothing is stored yet: this page hands the provider's code to the
 * panel that opened it (same origin only) and closes. The panel finishes through /api/connect/complete, where the
 * editor is verified. A browser that didn't start the connect has no panel to hand the code to.
 */
export async function GET(req: NextRequest) {
	const code = req.nextUrl.searchParams.get("code")
	const state = req.nextUrl.searchParams.get("state")
	const message = code && state ? { type: "agility-work:connect", ok: true, code, state } : { type: "agility-work:connect", ok: false }
	const html = `<!doctype html><meta charset="utf-8"><title>Connecting…</title>
<body style="font:14px system-ui;padding:24px">${message.ok ? "Finishing up…" : "Couldn't connect. Close this window and start again from Agility."}
<script>if(window.opener){try{window.opener.postMessage(${inlineJson(message)},window.location.origin)}catch(e){}setTimeout(()=>window.close(),400)}else{document.body.textContent="Open this from the panel in Agility to connect."}</script>`
	return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } })
}

/** JSON for an inline script: `<` is escaped so a value can't close the script element. */
const inlineJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")
