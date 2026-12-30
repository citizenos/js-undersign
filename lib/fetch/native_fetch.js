"use strict"

function nativeFetch(url, opts) {
	var fetchOpts = opts ? Object.assign({}, opts) : {}
	if (fetchOpts.timeout > 0 && !fetchOpts.signal) {
		fetchOpts.signal = AbortSignal.timeout(fetchOpts.timeout)
	}
	delete fetchOpts.timeout
	return globalThis.fetch(url, fetchOpts)
}

nativeFetch.Headers = globalThis.Headers
nativeFetch.Request = globalThis.Request
nativeFetch.Response = globalThis.Response

module.exports = nativeFetch
