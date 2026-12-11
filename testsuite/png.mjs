import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes) {
    let c = 0xffffffff;
    for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
}

const FONT = {
    ' ': [0, 0, 0, 0, 0, 0, 0], '?': [14, 17, 1, 2, 4, 0, 4], '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8], ':': [0, 12, 12, 0, 12, 12, 0],
    '-': [0, 0, 0, 31, 0, 0, 0], '+': [0, 4, 4, 31, 4, 4, 0], '=': [0, 0, 31, 0, 31, 0, 0], '/': [1, 2, 2, 4, 8, 8, 16],
    '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8], '>': [8, 4, 2, 1, 2, 4, 8], 'x': [0, 0, 17, 10, 4, 10, 17], '&': [12, 18, 20, 8, 21, 18, 13],
    '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31], '3': [31, 2, 4, 2, 1, 17, 14],
    '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14], '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8],
    '8': [14, 17, 17, 14, 17, 17, 14], '9': [14, 17, 17, 15, 1, 2, 12],
    'A': [14, 17, 17, 31, 17, 17, 17], 'B': [30, 17, 17, 30, 17, 17, 30], 'C': [14, 17, 16, 16, 16, 17, 14], 'D': [28, 18, 17, 17, 17, 18, 28],
    'E': [31, 16, 16, 30, 16, 16, 31], 'F': [31, 16, 16, 30, 16, 16, 16], 'G': [14, 17, 16, 23, 17, 17, 15], 'H': [17, 17, 17, 31, 17, 17, 17],
    'I': [14, 4, 4, 4, 4, 4, 14], 'J': [7, 2, 2, 2, 2, 18, 12], 'K': [17, 18, 20, 24, 20, 18, 17], 'L': [16, 16, 16, 16, 16, 16, 31],
    'M': [17, 27, 21, 21, 17, 17, 17], 'N': [17, 17, 25, 21, 19, 17, 17], 'O': [14, 17, 17, 17, 17, 17, 14], 'P': [30, 17, 17, 30, 16, 16, 16],
    'Q': [14, 17, 17, 17, 21, 18, 13], 'R': [30, 17, 17, 30, 20, 18, 17], 'S': [15, 16, 16, 14, 1, 1, 30], 'T': [31, 4, 4, 4, 4, 4, 4],
    'U': [17, 17, 17, 17, 17, 17, 14], 'V': [17, 17, 17, 17, 17, 10, 4], 'W': [17, 17, 17, 21, 21, 21, 10], 'X': [17, 17, 10, 4, 10, 17, 17],
    'Y': [17, 17, 10, 4, 4, 4, 4], 'Z': [31, 1, 2, 4, 8, 16, 31],
};

export class Image {
    constructor(width, height, background = [16, 18, 24]) {
        this.width = width;
        this.height = height;
        this.data = new Uint8Array(width * height * 4);
        for (let i = 0; i < width * height; i++) this.data.set([...background, 255], i * 4);
    }

    pixel(x, y, [r, g, b, alpha = 1]) {
        x = Math.floor(x);
        y = Math.floor(y);
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
        const i = (y * this.width + x) * 4;
        this.data[i] += (r - this.data[i]) * alpha;
        this.data[i + 1] += (g - this.data[i + 1]) * alpha;
        this.data[i + 2] += (b - this.data[i + 2]) * alpha;
    }

    rect(x0, y0, x1, y1, color) {
        for (let y = Math.floor(y0); y < Math.ceil(y1); y++) for (let x = Math.floor(x0); x < Math.ceil(x1); x++) this.pixel(x, y, color);
    }

    line(x0, y0, x1, y1, color, width = 1) {
        const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
        const half = (width - 1) / 2;
        let last = '';
        for (let i = 0; i <= steps; i++) {
            const x = Math.floor(x0 + ((x1 - x0) * i) / steps);
            const y = Math.floor(y0 + ((y1 - y0) * i) / steps);
            if (`${x},${y}` === last) continue;
            last = `${x},${y}`;
            this.rect(x - half, y - half, x + half + 1, y + half + 1, color);
        }
    }

    circle(cx, cy, radius, color) {
        const steps = Math.max(16, Math.ceil(radius * 6));
        for (let i = 0; i < steps; i++) {
            const a0 = (2 * Math.PI * i) / steps;
            const a1 = (2 * Math.PI * (i + 1)) / steps;
            this.line(cx + radius * Math.cos(a0), cy + radius * Math.sin(a0), cx + radius * Math.cos(a1), cy + radius * Math.sin(a1), color);
        }
    }

    text(x, y, string, color = [230, 230, 230], scale = 2) {
        for (const char of String(string)) {
            const glyph = FONT[char] ?? FONT[char.toUpperCase()] ?? FONT['?'];
            for (let row = 0; row < 7; row++) {
                for (let col = 0; col < 5; col++) {
                    if (glyph[row] & (1 << (4 - col))) this.rect(x + col * scale, y + row * scale, x + (col + 1) * scale, y + (row + 1) * scale, color);
                }
            }
            x += 6 * scale;
        }
        return x;
    }

    save(path) {
        const stride = this.width * 4 + 1;
        const raw = Buffer.alloc(stride * this.height);
        for (let y = 0; y < this.height; y++) Buffer.from(this.data.buffer, y * this.width * 4, this.width * 4).copy(raw, y * stride + 1);
        const header = Buffer.alloc(13);
        header.writeUInt32BE(this.width, 0);
        header.writeUInt32BE(this.height, 4);
        header[8] = 8;
        header[9] = 6;
        writeFileSync(path, Buffer.concat([
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
            pngChunk('IHDR', header),
            pngChunk('IDAT', deflateSync(raw)),
            pngChunk('IEND', Buffer.alloc(0)),
        ]));
    }
}
