/**
 * Zero-dependency RFC 6455 WebSocket + Chrome DevTools Protocol (CDP) client
 * built solely on Node 20 `node:http` and `node:crypto`.
 */

import http from "node:http";
import crypto from "node:crypto";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/**
 * Encode a client-to-server masked WebSocket frame per RFC 6455.
 * @param {number} opcode
 * @param {Buffer} payload
 * @returns {Buffer}
 */
function encodeFrame(opcode, payload) {
  const len = payload.length;
  let headerLen = 2;
  if (len >= 126 && len <= 65535) {
    headerLen = 4;
  } else if (len > 65535) {
    headerLen = 10;
  }

  const maskKey = crypto.randomBytes(4);
  const frame = Buffer.allocUnsafe(headerLen + 4 + len);
  frame[0] = 0x80 | (opcode & 0x0f); // FIN=1

  let offset = 2;
  if (len < 126) {
    frame[1] = 0x80 | len; // MASK=1
  } else if (len <= 65535) {
    frame[1] = 0x80 | 126;
    frame.writeUInt16BE(len, 2);
    offset = 4;
  } else {
    frame[1] = 0x80 | 127;
    frame.writeBigUInt64BE(BigInt(len), 2);
    offset = 10;
  }

  maskKey.copy(frame, offset);
  offset += 4;

  for (let i = 0; i < len; i += 1) {
    frame[offset + i] = payload[i] ^ maskKey[i & 3];
  }
  return frame;
}

export class CdpClient {
  /**
   * @param {import("node:net").Socket} socket
   * @param {Buffer} [initialChunk]
   */
  constructor(socket, initialChunk = Buffer.alloc(0)) {
    this.socket = socket;
    this.buffer = initialChunk;
    this.nextId = 1;
    this.closed = false;
    this.fragments = [];
    this.fragmentOpcode = 0;
    /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void, method: string }>} */
    this.pending = new Map();
    /** @type {Map<string, Set<(params: any, sessionId?: string) => void>>} */
    this.listeners = new Map();
    /** @type {Set<() => void>} */
    this.closeListeners = new Set();

    socket.on("data", (chunk) => {
      this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
      this.#drainFrames();
    });

    socket.on("close", () => {
      this.#handleSocketClosed(new Error("CDP WebSocket closed"));
    });

    socket.on("error", (err) => {
      this.#handleSocketClosed(err);
    });

    if (this.buffer.length > 0) {
      queueMicrotask(() => this.#drainFrames());
    }
  }

  /**
   * Connect to a ws:// Chrome DevTools WebSocket URL.
   * @param {string} wsUrl
   * @param {number} [timeoutMs=10000]
   * @returns {Promise<CdpClient>}
   */
  static connect(wsUrl, timeoutMs = 10000) {
    const parsed = new URL(wsUrl);
    if (parsed.protocol !== "ws:") {
      return Promise.reject(new Error(`Unsupported WebSocket protocol: ${parsed.protocol}`));
    }

    const key = crypto.randomBytes(16).toString("base64");
    const expectedAccept = crypto
      .createHash("sha1")
      .update(key + WS_GUID)
      .digest("base64");

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        req.destroy();
        reject(new Error(`Timed out connecting to CDP WebSocket: ${wsUrl}`));
      }, timeoutMs);

      const req = http.request({
        hostname: parsed.hostname,
        port: Number(parsed.port || 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: "GET",
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Key": key,
          "Sec-WebSocket-Version": "13",
        },
      });

      req.on("upgrade", (res, socket, head) => {
        clearTimeout(timer);
        const accept = res.headers["sec-websocket-accept"];
        if (accept !== expectedAccept) {
          socket.destroy();
          reject(new Error(`Invalid Sec-WebSocket-Accept from CDP: ${accept}`));
          return;
        }
        socket.setNoDelay(true);
        resolve(new CdpClient(socket, head));
      });

      req.on("response", (res) => {
        clearTimeout(timer);
        req.destroy();
        reject(new Error(`Unexpected HTTP status ${res.statusCode} upgrading CDP WebSocket`));
      });

      req.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });

      req.end();
    });
  }

  #handleSocketClosed(err) {
    if (this.closed) return;
    this.closed = true;
    for (const entry of this.pending.values()) {
      entry.reject(err);
    }
    this.pending.clear();
    for (const cb of this.closeListeners) {
      try {
        cb();
      } catch {
        // ignore
      }
    }
  }

  #drainFrames() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) return;

      let maskKey = null;
      if (masked) {
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const payload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i += 1) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (opcode === 0x8) {
        // Close frame
        if (!this.closed) {
          try {
            this.socket.write(encodeFrame(0x8, Buffer.alloc(0)));
          } catch {
            // ignore
          }
          this.socket.end();
        }
        this.#handleSocketClosed(new Error("CDP WebSocket closed by remote"));
        return;
      }

      if (opcode === 0x9) {
        // Ping -> Pong
        if (!this.closed) {
          this.socket.write(encodeFrame(0x0a, payload));
        }
        continue;
      }

      if (opcode === 0x0a) {
        // Pong
        continue;
      }

      if (opcode !== 0x0) {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      } else {
        this.fragments.push(payload);
      }

      if (fin) {
        const fullPayload = this.fragments.length === 1
          ? this.fragments[0]
          : Buffer.concat(this.fragments);
        const msgOpcode = this.fragmentOpcode;
        this.fragments = [];
        this.fragmentOpcode = 0;

        if (msgOpcode === 0x1) {
          this.#handleTextMessage(fullPayload.toString("utf8"));
        }
      }
    }
  }

  #handleTextMessage(text) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }

    if (typeof msg.id === "number") {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.error) {
        entry.reject(new Error(`CDP error (${entry.method}): ${msg.error.message || JSON.stringify(msg.error)}`));
      } else {
        entry.resolve(msg.result || {});
      }
      return;
    }

    if (msg.method) {
      const handlers = this.listeners.get(msg.method);
      if (handlers) {
        for (const fn of handlers) {
          try {
            fn(msg.params || {}, msg.sessionId);
          } catch {
            // ignore listener error
          }
        }
      }
    }
  }

  /**
   * @param {string} eventName
   * @param {(params: any, sessionId?: string) => void} handler
   * @returns {() => void} unsubscribe
   */
  on(eventName, handler) {
    let set = this.listeners.get(eventName);
    if (!set) {
      set = new Set();
      this.listeners.set(eventName, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  /**
   * Send a CDP command and await response.
   * @param {string} method
   * @param {Record<string, unknown>} [params={}]
   * @param {string} [sessionId]
   * @param {number} [timeoutMs=15000]
   * @returns {Promise<any>}
   */
  send(method, params = {}, sessionId = undefined, timeoutMs = 15000) {
    if (this.closed) {
      return Promise.reject(new Error(`Cannot send CDP command ${method}: connection closed`));
    }
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;

    const frame = encodeFrame(0x1, Buffer.from(JSON.stringify(payload), "utf8"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP command timed out (${method})`));
        }
      }, timeoutMs);

      this.pending.set(id, {
        method,
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      this.socket.write(frame);
    });
  }

  close() {
    if (this.closed) return;
    try {
      this.socket.write(encodeFrame(0x8, Buffer.alloc(0)));
      this.socket.end();
    } catch {
      this.socket.destroy();
    }
    this.#handleSocketClosed(new Error("CDP client closed"));
  }
}
