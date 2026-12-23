import { strict as assert } from "node:assert"
import { test } from "node:test"

// lib/work.ts is server-only; the test script runs node with --conditions=react-server so it can be imported here.
process.env.WORK_PROVIDER = "mock"
process.env.WORK_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64")
process.env.APP_URL = "https://app.example"
delete process.env.AZURE_TABLE_ACCOUNT

const { GET: callback } = await import("../app/api/connect/callback/route.ts")
const { GET: mockAuthorize } = await import("../app/api/mock/authorize/route.ts")
const { applyProviderEvents, completeConnect, getSetup, signState, store } = await import("../lib/work.ts")
import type { AgilityCaller } from "../lib/agility/identity.ts"
import type { Link, Task } from "../lib/core/types.ts"

const caller = (instanceGuid: string, userId: number): AgilityCaller => ({ instanceGuid, userId, name: `User ${userId}`, token: "t" })
const get = (path: string) => ({ nextUrl: new URL(path, "https://app.example") }) as any

test("a connect is finished only by the editor who started it", async () => {
	const admin = caller("aaaa1111-u", 7)
	const state = signState(admin, "mock", "admin", "tracker.example")
	await assert.rejects(completeConnect("code", state, caller("aaaa1111-u", 8)), /different Agility user/)
	await assert.rejects(completeConnect("code", state, caller("bbbb2222-u", 7)), /different Agility user/)
	assert.equal(await getSetup("aaaa1111-u"), null)

	const c = await completeConnect("code", state, admin)
	assert.equal(c.agilityUserId, 7)
	assert.equal((await getSetup("aaaa1111-u"))?.authorizedByUserId, 7)
	await assert.rejects(completeConnect("code", `${state}x`, admin), /invalid/)
})

test("the callback page stores nothing and can't be made to run markup from the query string", async () => {
	const evil = encodeURIComponent(`</script><script>alert(1)</script>`)
	for (const path of [`/api/connect/callback?error_description=${evil}`, `/api/connect/callback?code=${evil}&state=${evil}`]) {
		const html = await (await callback(get(path))).text()
		assert.equal(html.split("</script>").length, 2, "one script element, closed once")
		assert.doesNotMatch(html, /alert\(1\)<|<script>alert/)
		assert.match(html, /postMessage\(\{.*\},window\.location\.origin\)/)
	}
	assert.doesNotMatch(await (await callback(get(`/api/connect/callback?error_description=boom`))).text(), /boom/)
})

test("the mock consent screen only returns to this app's callback", async () => {
	const to = async (redirectUri: string) => (await mockAuthorize(get(`/api/mock/authorize?state=s&redirect_uri=${encodeURIComponent(redirectUri)}`))).headers.get("location")
	assert.equal(await to("https://app.example/api/connect/callback"), "https://app.example/api/connect/callback?code=mock-code&state=s")
	for (const elsewhere of ["https://elsewhere.example/api/connect/callback", "https://elsewhere.example/x", "//elsewhere.example", "/dev-host"]) {
		assert.equal(await to(elsewhere), "https://app.example/api/connect/callback?code=mock-code&state=s")
	}
})

test("provider events only touch links on the site they came from", async () => {
	const s = store()
	const task = (title: string): Task => ({ provider: "mock", externalId: "10001", title, statusCategory: "todo", rawStatus: "To Do", url: "https://tracker.example/1", updatedAt: "" })
	const sites = { "cccc3333-u": "site-a", "dddd4444-u": "site-b" }
	for (const [instanceGuid, siteId] of Object.entries(sites)) {
		const base = { instanceGuid, provider: "mock" as const, siteId, siteName: siteId, siteUrl: "https://tracker.example" }
		await s.saveConnection({ ...base, id: `conn-${siteId}`, agilityUserId: 1, account: { externalId: "me", name: "Admin" }, connectedAt: "" }, { accessToken: "a", refreshToken: "r", expiresAt: Date.now() + 3600_000 })
		await s.saveSetup({ ...base, connectionId: `conn-${siteId}`, authorizedByUserId: 1, authorizedByName: "Admin", authorizedAt: "" })
	}
	const link = (id: string, instanceGuid: keyof typeof sites, withSite: boolean): Link => ({
		id,
		content: { instanceGuid, kind: "item", id: 5, locale: "en-us" },
		connectionId: `conn-${sites[instanceGuid]}`,
		provider: "mock",
		...(withSite ? { siteId: sites[instanceGuid] } : {}),
		taskExternalId: "10001",
		createdByUserId: 1,
		createdAt: "",
		lastSyncedAt: "",
		snapshot: task("Original")
	})
	// Same task id on both sites; on each, one link that names its site and one saved before links did.
	for (const l of [link("a-new", "cccc3333-u", true), link("a-old", "cccc3333-u", false), link("b-new", "dddd4444-u", true), link("b-old", "dddd4444-u", false)]) await s.saveLink(l)
	const byId = async () => Object.fromEntries((await s.listLinksForTask("mock", "10001")).map((l) => [l.id, l]))

	await applyProviderEvents([{ type: "task_updated", siteId: "site-a", taskExternalId: "10001", task: task("Changed on A") }])
	let now = await byId()
	assert.deepEqual([now["a-new"].snapshot.title, now["a-old"].snapshot.title], ["Changed on A", "Changed on A"])
	assert.deepEqual([now["b-new"].snapshot.title, now["b-old"].snapshot.title], ["Original", "Original"])
	assert.equal(now["a-old"].siteId, "site-a", "an older link learns its site when it's next saved")

	await applyProviderEvents([{ type: "task_deleted", siteId: "site-b", taskExternalId: "10001" }])
	now = await byId()
	assert.deepEqual([now["b-new"].snapshot.rawStatus, now["b-old"].snapshot.rawStatus], ["Deleted in Jira", "Deleted in Jira"])
	assert.deepEqual([now["a-new"].snapshot.rawStatus, now["a-old"].snapshot.rawStatus], ["To Do", "To Do"])

	await applyProviderEvents([{ type: "task_deleted", siteId: "", taskExternalId: "10001" }, { type: "task_deleted", siteId: "site-c", taskExternalId: "10001" }])
	assert.deepEqual((await byId())["a-new"].snapshot.rawStatus, "To Do")
})
