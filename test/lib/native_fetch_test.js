"use strict"

const { describe, it, before, after } = require("node:test")
const assert = require("node:assert/strict")
const http = require("node:http")
const FetchError = require("fetch-error")
const fetch = require("../../lib/fetch")

describe("native fetch wrapper", () => {
	let server
	let baseUrl

	before(async () => {
		server = http.createServer((req, res) => {
			const chunks = []
			req.on("data", (c) => chunks.push(c))
			req.on("end", () => {
				const body = Buffer.concat(chunks)

				if (req.url === "/ocsp") {
					res.writeHead(200, {
						"Content-Type": "application/ocsp-response",
						"X-Seen-Content-Length": String(req.headers["content-length"] || ""),
						"X-Seen-Content-Type": String(req.headers["content-type"] || "")
					})
					res.end(body)
					return
				}

				if (req.url === "/timestamp") {
					res.writeHead(200, {
						"Content-Type": "application/timestamp-reply",
						"X-Seen-Content-Length": String(req.headers["content-length"] || "")
					})
					res.end(body)
					return
				}

				if (req.url === "/json") {
					res.writeHead(200, { "Content-Type": "application/json" })
					res.end(JSON.stringify({
						received: JSON.parse(body.toString("utf8")),
						contentType: req.headers["content-type"],
						contentLength: req.headers["content-length"]
					}))
					return
				}

				if (req.url === "/error400") {
					res.writeHead(400, "Bad Request", { "Content-Type": "application/json" })
					res.end(JSON.stringify({ error: "invalid request" }))
					return
				}

				if (req.url === "/error500") {
					res.writeHead(500, "Internal Server Error", { "Content-Type": "application/json" })
					res.end(JSON.stringify({ error: "server failure" }))
					return
				}

				if (req.url === "/slow") {
					setTimeout(() => {
						if (!res.writableEnded) {
							res.writeHead(200, { "Content-Type": "text/plain" })
							res.end("too late")
						}
					}, 1000).unref()
					return
				}

				res.writeHead(404)
				res.end()
			})
		})

		await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
		baseUrl = `http://127.0.0.1:${server.address().port}`
	})

	after(async () => {
		await new Promise((resolve) => server.close(resolve))
	})

	it("POST application/ocsp-request sends Content-Length and parses Buffer response", async () => {
		const payload = Buffer.from([0x30, 0x03, 0x02, 0x01, 0x00])
		const res = await fetch(`${baseUrl}/ocsp`, {
			method: "POST",
			headers: {
				Accept: "application/ocsp-response",
				"Content-Type": "application/ocsp-request"
			},
			body: payload
		})

		assert.equal(res.headers.get("x-seen-content-length"), String(payload.length))
		assert.equal(res.headers.get("x-seen-content-type"), "application/ocsp-request")
		assert.ok(Buffer.isBuffer(res.body))
		assert.deepEqual(res.body, payload)
	})

	it("POST application/timestamp-query parses Buffer response", async () => {
		const payload = Buffer.from([0x30, 0x04, 0x02, 0x02, 0x01, 0x02])
		const res = await fetch(`${baseUrl}/timestamp`, {
			method: "POST",
			headers: {
				Accept: "application/timestamp-reply",
				"Content-Type": "application/timestamp-query"
			},
			body: payload
		})

		assert.equal(res.headers.get("x-seen-content-length"), String(payload.length))
		assert.ok(Buffer.isBuffer(res.body))
		assert.deepEqual(res.body, payload)
	})

	it("POST json sends Content-Type, Content-Length, and parses JSON response", async () => {
		const data = { hello: "world" }
		const res = await fetch(`${baseUrl}/json`, {
			method: "POST",
			json: data
		})

		assert.deepEqual(res.body.received, data)
		assert.equal(res.body.contentType, "application/json")
		assert.equal(res.body.contentLength, String(Buffer.byteLength(JSON.stringify(data))))
	})

	it("rejects HTTP 400 and 500 with FetchError without mutating caller opts", async () => {
		for (const [path, expectedCode, expectedMsg] of [
			["/error400", 400, "invalid request"],
			["/error500", 500, "server failure"]
		]) {
			const opts = { method: "POST", json: { test: true }, timeout: 5000 }
			const snapshot = Object.assign({}, opts)
			await assert.rejects(
				() => fetch(`${baseUrl}${path}`, opts),
				(err) => {
					assert.ok(err instanceof FetchError)
					assert.equal(err.code, expectedCode)
					assert.deepEqual(err.response.body, { error: expectedMsg })
					return true
				}
			)
			assert.deepEqual(opts, snapshot)
		}
	})

	it("aborts stalled request on timeout and rejects with FetchError code 0", async () => {
		const opts = { method: "GET", timeout: 100 }
		await assert.rejects(
			() => fetch(`${baseUrl}/slow`, opts),
			(err) => {
				assert.ok(err instanceof FetchError)
				assert.equal(err.code, 0)
				return true
			}
		)
		assert.equal(opts.timeout, 100)
		assert.equal(opts.signal, undefined)
	})

	it("loads all core undersign modules cleanly", () => {
		assert.equal(typeof require("../../hades"), "function")
		assert.equal(typeof require("../../xades"), "function")
		assert.equal(typeof require("../../lib/asic"), "function")
		assert.equal(typeof require("../../lib/certificate"), "function")
		assert.equal(typeof require("../../lib/tsl").parse, "function")
		assert.equal(typeof require("../../lib/ocsp").read, "function")
		assert.equal(typeof require("../../lib/timestamp").read, "function")
	})
})
