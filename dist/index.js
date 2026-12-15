"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const EventSource = require("eventsource");
const https = require("https");
class HuePushClient extends EventSource {
    /**
     *
     * @param {Bridge} bridge
     */
    constructor(bridge) {
        super(`https://${bridge.ip}:443/eventstream/clip/v2`, {
            https: {
                rejectUnauthorized: false
            },
            headers: {
                'Accept': 'text/event-stream',
                'hue-application-key': bridge.user
            }
        });
        this.bridge = bridge;
    }
    /**
     *
     * @param {ResourceParser} resourceParser
     * @returns {Promise<any|Error>}
     */
    resources(resourceParser = defaultResourceParser) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const settle = (fn, val) => {
                if (!settled) {
                    settled = true;
                    fn(val);
                }
            };
            https.get({
                host: this.bridge.ip,
                port: 443,
                path: '/clip/v2/resource',
                method: 'GET',
                protocol: 'https:',
                rejectUnauthorized: false,
                headers: { 'hue-application-key': this.bridge.user }
            }, (res) => {
                if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
                    res.resume();
                    settle(reject, new Error(`Hue Bridge responded with HTTP ${res.statusCode ?? 'unknown'}`));
                    return;
                }
                res.setEncoding('utf8');
                let body = '';
                res.on('data', (chunk) => {
                    body += chunk;
                });
                res.on('error', (e) => {
                    settle(reject, e);
                });
                res.on('aborted', () => {
                    settle(reject, new Error('Hue Bridge response aborted'));
                });
                res.on('end', () => {
                    let result;
                    try {
                        result = resourceParser(body);
                    }
                    catch (e) {
                        settle(reject, e instanceof Error ? e : new Error(String(e)));
                        return;
                    }
                    if (result instanceof Error) {
                        settle(reject, result);
                    }
                    else {
                        settle(resolve, result);
                    }
                });
            }).on('error', (e) => {
                settle(reject, e);
            });
        });
    }
    /**
     *
     * @returns {Promise<Object<Resource>|Error>}
     */
    uuids() {
        return this.resources(uuidResourceParser);
    }
    /**
     *  closes all open connections to Hue Bridge
     */
    close() {
        super.close();
    }
}
module.exports = HuePushClient;
/**
 * returns Hue Bridge's resources output as object
 * @param {string} resources
 * @returns {Object|SyntaxError}
 */
const defaultResourceParser = (resources) => {
    let jsonObject = { 'asd': 'asd' };
    try {
        jsonObject = JSON.parse(resources);
    }
    catch (e) {
        return e instanceof SyntaxError ? e : new Error('unknown error');
    }
    return jsonObject;
};
/**
 * returns Hue Bridge's resources output as object with UUIDs as keys
 * @param {string} resources
 * @returns {Object|SyntaxError}
 */
const uuidResourceParser = (resources) => {
    let parsed;
    try {
        parsed = JSON.parse(resources);
    }
    catch (e) {
        return e instanceof Error ? e : new Error(String(e));
    }
    const data = parsed && parsed.data;
    if (!Array.isArray(data)) {
        return new Error('Invalid resources response: data is not an array');
    }
    if (data.length === 0 && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
        const desc = parsed.errors.map((err) => err && err.description).filter(Boolean).join('; ');
        return new Error(`Hue Bridge returned errors: ${desc || 'unknown error'}`);
    }
    const UUIDs = {};
    for (const uuid of data) {
        if (uuid && typeof uuid.id === 'string' && uuid.id.length > 0 && uuid.id !== '__proto__') {
            UUIDs[uuid.id] = uuid;
        }
    }
    return UUIDs;
};
