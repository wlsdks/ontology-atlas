import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { once } from 'node:events';
import { request } from 'node:http';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readCompassMaster } from './build-brand-assets.mjs';
import {
  RASTER_OUTPUT_NAMES,
  createBrandRasterServer,
  saveRasterPayload,
} from './build-brand-raster.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

describe('platform icon delivery', () => {
  it('ships the approved compass in the large platform icon', async () => {
    const master = readCompassMaster();
    const source = await sharp(Buffer.from(master.base64, 'base64')).ensureAlpha().raw().toBuffer();
    const icon = await sharp('src-tauri/icons/icon.png').ensureAlpha().raw().toBuffer();
    assert.equal(icon.length, source.length);
    let measured = 0, difference = 0;
    for (let i = 0; i < source.length; i += 4) {
      if (source[i + 3] < 250) continue;
      for (let channel = 0; channel < 4; channel++) difference += Math.abs(source[i + channel] - icon[i + channel]);
      measured++;
    }
    assert.ok(measured > 500_000, 'compass audit measured no substantial icon body');
    assert.ok(difference / measured < 1, 'platform icon no longer matches the approved compass');
  });
});

describe('brand raster save boundary', () => {
  const roots = [];

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function fixture() {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ontology-atlas-brand-test-')));
    roots.push(root);
    return {
      root,
      pngOut: path.join(root, 'png'),
    };
  }

  function completePayload() {
    const pngBytes = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    return {
      png: Object.fromEntries(RASTER_OUTPUT_NAMES.png.map((name) => [name, pngBytes])),
    };
  }

  it('writes only the exact output names declared by the render plan', () => {
    const paths = fixture();
    saveRasterPayload(completePayload(), paths);

    assert.equal(
      readFileSync(path.join(paths.pngOut, `${RASTER_OUTPUT_NAMES.png[0]}.png`)).subarray(0, 8).toString('hex'),
      '89504e470d0a1a0a',
    );
  });

  it('rejects path-like output names before writing any file', () => {
    const paths = fixture();
    const payload = completePayload();
    payload.png['../../outside'] = payload.png[RASTER_OUTPUT_NAMES.png[0]];

    assert.throws(() => saveRasterPayload(payload, paths), /unexpected PNG output name/i);
    assert.equal(existsSync(path.join(paths.root, 'outside.png')), false);
    assert.equal(existsSync(paths.pngOut), false);
  });

  it('rejects loopback save requests that do not carry this run token', async () => {
    const paths = fixture();
    const server = createBrandRasterServer({
      saveToken: 'expected-token',
      pngOut: paths.pngOut,
    });
    server.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const address = server.address();
      assert.equal(typeof address, 'object');
      const response = await postJson(address.port, '/save', '{}');
      assert.equal(response.statusCode, 403);
      assert.equal(existsSync(paths.pngOut), false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

function postJson(port, requestPath, body) {
  return new Promise((resolve, reject) => {
    const outgoingRequest = request({
      host: '127.0.0.1',
      port,
      path: requestPath,
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, (response) => {
      response.resume();
      response.on('end', () => resolve(response));
    });
    outgoingRequest.on('error', reject);
    outgoingRequest.end(body);
  });
}
