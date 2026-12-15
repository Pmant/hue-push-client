import EventSource = require('eventsource');
import https = require('https');
import {IncomingMessage} from 'http';


declare interface Bridge {
    /** local IP of Hue Bridge, e.g. `10.0.0.1` */
    ip: string
    /** registered Hue Bridge user */
    user: string
}

class HuePushClient extends EventSource {
    bridge: Bridge;

    /**
     *
     * @param {Bridge} bridge
     */
    constructor(bridge: Bridge) {
        super(`https://${bridge.ip}:443/eventstream/clip/v2`, {
                https: {
                    rejectUnauthorized: false
                },
                headers: {
                    'Accept': 'text/event-stream',
                    'hue-application-key': bridge.user
                }
            }
        );
        this.bridge = bridge;
    }


    /**
     *
     * @param {ResourceParser} resourceParser
     * @returns {Promise<any|Error>}
     */
    resources(resourceParser: ResourceParser = defaultResourceParser): Promise<any | Error> {
        return new Promise((resolve, reject) => {
            let settled = false;
            const settle = (fn: (val: any) => void, val: any) => {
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
                    headers: {'hue-application-key': this.bridge.user}
                },
                (res: IncomingMessage) => {
                    if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
                        res.resume();
                        settle(reject, new Error(`Hue Bridge responded with HTTP ${res.statusCode ?? 'unknown'}`));
                        return;
                    }
                    res.setEncoding('utf8');
                    let body = '';
                    res.on('data', (chunk: string) => {
                        body += chunk;
                    });
                    res.on('error', (e: Error) => {
                        settle(reject, e);
                    });
                    res.on('aborted', () => {
                        settle(reject, new Error('Hue Bridge response aborted'));
                    });
                    res.on('end', () => {
                        let result: any;
                        try {
                            result = resourceParser(body);
                        } catch (e) {
                            settle(reject, e instanceof Error ? e : new Error(String(e)));
                            return;
                        }
                        if (result instanceof Error) {
                            settle(reject, result);
                        } else {
                            settle(resolve, result);
                        }
                    });
                }
            ).on('error', (e: Error) => {
                settle(reject, e);
            });
        });
    }

    /**
     *
     * @returns {Promise<Object<Resource>|Error>}
     */
    uuids(): Promise<{ [index: string]: Resource } | Error> {
        return this.resources(uuidResourceParser);
    }

    /**
     *  closes all open connections to Hue Bridge
     */
    close(): void {
        super.close();
    }
}

module.exports = HuePushClient;

interface Resource {
    id: string
}

type ResourceParser = (resources: string) => any;

/**
 * returns Hue Bridge's resources output as object
 * @param {string} resources
 * @returns {Object|SyntaxError}
 */
const defaultResourceParser: ResourceParser = (resources: string): any | Error => {
    let jsonObject: object = {'asd': 'asd'};
    try {
        jsonObject = JSON.parse(resources);
    } catch (e) {
        return e instanceof SyntaxError ? e : new Error('unknown error');
    }
    return jsonObject;
}

/**
 * returns Hue Bridge's resources output as object with UUIDs as keys
 * @param {string} resources
 * @returns {Object|SyntaxError}
 */
const uuidResourceParser: ResourceParser = (resources: string): { [index: string]: Resource } | Error => {
    let parsed: any;
    try {
        parsed = JSON.parse(resources);
    } catch (e) {
        return e instanceof Error ? e : new Error(String(e));
    }
    const data = parsed && parsed.data;
    if (!Array.isArray(data)) {
        return new Error('Invalid resources response: data is not an array');
    }
    if (data.length === 0 && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
        const desc = parsed.errors.map((err: any) => err && err.description).filter(Boolean).join('; ');
        return new Error(`Hue Bridge returned errors: ${desc || 'unknown error'}`);
    }
    const UUIDs: { [index: string]: Resource } = {};
    for (const uuid of data) {
        if (uuid && typeof uuid.id === 'string' && uuid.id.length > 0 && uuid.id !== '__proto__') {
            UUIDs[uuid.id] = uuid;
        }
    }
    return UUIDs;
}


