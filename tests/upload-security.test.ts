import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { NextRequest, NextResponse } from 'next/server';
import {
  MAX_IMAGE_BYTES,
  MAX_IMAGE_COUNT,
  UploadValidationError,
  validateImageUpload,
  validateImageUploadBatch,
} from '../lib/image-validation';
import {
  CloudinaryUploadError,
  uploadImagesToCloudinary,
  uploadValidatedImageToCloudinary,
  type CloudinaryUploaderDeps,
} from '../lib/cloudinary';
import { handleAddCourse, handleAddProduct } from '../lib/catalogue-handlers';

let validPngUrl = '';
let validJpegUrl = '';
let validWebpUrl = '';
let rawPngBase64 = '';
let rawJpegBase64 = '';

function makeJsonReq(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify(body),
  });
}

const okAdminAuth = async () => ({
  authorized: true as const,
  user: {
    id: '507f1f77bcf86cd799439011',
    email: 'admin@example.com',
    firstName: 'Admin',
    lastName: 'User',
    isVerified: true,
  },
});

const mockCloudinaryConfig = () => ({
  cloudName: 'test-cloud',
  apiKey: 'test-key',
  apiSecret: 'super-secret-do-not-leak',
});

describe('Batch 5C Cloudinary & image upload security hardening', () => {
  before(async () => {
    const pixel = sharp({
      create: {
        width: 2,
        height: 2,
        channels: 3,
        background: { r: 246, g: 207, b: 146 },
      },
    });
    const pngBuf = await pixel.clone().png().toBuffer();
    const jpegBuf = await pixel.clone().jpeg().toBuffer();
    const webpBuf = await pixel.clone().webp().toBuffer();

    rawPngBase64 = pngBuf.toString('base64');
    rawJpegBase64 = jpegBuf.toString('base64');

    validPngUrl = `data:image/png;base64,${rawPngBase64}`;
    validJpegUrl = `data:image/jpeg;base64,${rawJpegBase64}`;
    validWebpUrl = `data:image/webp;base64,${webpBuf.toString('base64')}`;
  });

  it('accepts valid JPEG, PNG, and WebP uploads and uses safe server-generated UUID identifiers', async () => {
    const recordedOptions: Array<Record<string, unknown>> = [];
    const mockDeps: Partial<CloudinaryUploaderDeps> = {
      getConfig: mockCloudinaryConfig,
      uploadAsset: async (_dataUrl, options) => {
        recordedOptions.push(options as unknown as Record<string, unknown>);
        return {
          secure_url: `https://res.cloudinary.com/test-cloud/image/upload/${options.folder}/${options.public_id}.png`,
          public_id: `${options.folder}/${options.public_id}`,
        };
      },
    };

    const uploaded = await uploadImagesToCloudinary(
      [validPngUrl, validJpegUrl, validWebpUrl],
      { folder: 'products', deps: mockDeps }
    );

    assert.equal(uploaded.length, 3);
    assert.equal(recordedOptions.length, 3);
    for (const opts of recordedOptions) {
      assert.equal(opts.folder, 'products');
      assert.equal(opts.resource_type, 'image');
      assert.deepEqual(opts.allowed_formats, ['jpg', 'png', 'webp']);
      assert.equal(opts.use_filename, false);
      assert.equal(opts.unique_filename, false);
      assert.equal(opts.overwrite, false);
      assert.match(String(opts.public_id), /^[0-9a-f-]{36}$/i);
    }

    // Direct extension + MIME consistency check passes when all match
    const asset = validateImageUpload(validPngUrl, {
      filename: '../../evil/path/crystal.png',
      declaredMimeType: 'image/png',
    });
    assert.equal(asset.format, 'png');
    assert.equal(asset.mimeType, 'image/png');
  });

  it('rejects MIME spoofing, mismatched extensions, and incorrect MIME types without calling Cloudinary', async () => {
    let uploadCalls = 0;
    const mockDeps: Partial<CloudinaryUploaderDeps> = {
      getConfig: mockCloudinaryConfig,
      uploadAsset: async () => {
        uploadCalls += 1;
        return { secure_url: 'https://res.cloudinary.com/x.png', public_id: 'x' };
      },
    };

    // Spoofed MIME: declared PNG, actual JPEG bytes
    const spoofedPng = `data:image/png;base64,${rawJpegBase64}`;
    await assert.rejects(
      () => uploadValidatedImageToCloudinary(spoofedPng, { deps: mockDeps }),
      UploadValidationError
    );

    // Spoofed MIME: declared JPEG, actual PNG bytes
    const spoofedJpeg = `data:image/jpeg;base64,${rawPngBase64}`;
    await assert.rejects(
      () => uploadValidatedImageToCloudinary(spoofedJpeg, { deps: mockDeps }),
      UploadValidationError
    );

    // Valid extension but wrong declared MIME
    assert.throws(
      () =>
        validateImageUpload(validJpegUrl, {
          filename: 'photo.jpg',
          declaredMimeType: 'image/png',
        }),
      UploadValidationError
    );

    // Mismatched extension vs actual magic bytes (PNG bytes named .jpg or .php)
    assert.throws(
      () => validateImageUpload(validPngUrl, { filename: 'mismatch.jpg' }),
      UploadValidationError
    );
    assert.throws(
      () => validateImageUpload(validPngUrl, { filename: 'shell.php' }),
      UploadValidationError
    );

    assert.equal(uploadCalls, 0);
  });

  it('rejects SVG, HTML/XML polyglots, empty payloads, malformed base64, oversized files, and >10 images', async () => {
    let uploadCalls = 0;
    const mockDeps: Partial<CloudinaryUploaderDeps> = {
      getConfig: mockCloudinaryConfig,
      uploadAsset: async () => {
        uploadCalls += 1;
        return { secure_url: 'https://res.cloudinary.com/x.png', public_id: 'x' };
      },
    };

    const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
    const htmlPayload = Buffer.from('<html><body><script>alert(1)</script></body></html>').toString('base64');
    const truncatedPngStub = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
    const gifHeader = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;').toString('base64');

    const badInputs = [
      '',
      'data:image/png;base64,',
      'data:image/png;base64,not!valid*base64',
      `data:image/svg+xml;base64,${svgPayload}`,
      `data:image/png;base64,${svgPayload}`,
      `data:text/html;base64,${htmlPayload}`,
      `data:image/png;base64,${htmlPayload}`,
      `data:image/png;base64,${truncatedPngStub}`,
      `data:image/gif;base64,${gifHeader}`,
    ];

    for (const bad of badInputs) {
      await assert.rejects(
        () => uploadValidatedImageToCloudinary(bad, { deps: mockDeps }),
        UploadValidationError
      );
    }

    // Exceeds per-file limit (5 MiB + 16 bytes)
    const oversizedBuf = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
      Buffer.from('IHDR'),
      Buffer.alloc(MAX_IMAGE_BYTES + 16),
    ]);
    const oversizedUrl = `data:image/png;base64,${oversizedBuf.toString('base64')}`;
    assert.throws(() => validateImageUpload(oversizedUrl), UploadValidationError);

    // Too many images (> 10)
    const tooMany = new Array(MAX_IMAGE_COUNT + 1).fill(validPngUrl);
    assert.throws(() => validateImageUploadBatch(tooMany), UploadValidationError);

    assert.equal(uploadCalls, 0);
  });

  it('rejects external, localhost, loopback, private-network, metadata, and credentialed URLs before Cloudinary', async () => {
    let uploadCalls = 0;
    const mockDeps: Partial<CloudinaryUploaderDeps> = {
      getConfig: mockCloudinaryConfig,
      uploadAsset: async () => {
        uploadCalls += 1;
        return { secure_url: 'https://res.cloudinary.com/x.png', public_id: 'x' };
      },
    };

    const unsafeUrls = [
      'https://evil.example.com/payload.png',
      'http://localhost:3000/secret.png',
      'http://127.0.0.1:8080/admin.png',
      'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://10.0.0.12/internal.png',
      'http://192.168.1.10/router.png',
      'http://[::1]/loopback.png',
      'https://user:pass@example.com/image.png',
      'file:///etc/passwd',
      'ftp://files.example.com/image.png',
      '//evil.example.com/protocol-relative.png',
    ];

    for (const url of unsafeUrls) {
      await assert.rejects(
        () => uploadValidatedImageToCloudinary(url, { deps: mockDeps }),
        UploadValidationError
      );
    }

    assert.equal(uploadCalls, 0);
  });

  it('enforces admin auth before upload/DB and cleans up uploaded assets on partial upload or DB save failure', async () => {
    let uploadCalls = 0;
    const destroyedIds: string[] = [];

    // 1. Anonymous & non-admin blocked before any upload or DB call
    const anonProduct = await handleAddProduct(
      makeJsonReq('http://localhost:3000/api/products/add', {
        name: 'Crystal',
        price: 100,
        images: [validPngUrl],
      }),
      {
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }),
        }),
        uploadImages: async () => {
          uploadCalls += 1;
          return [];
        },
      }
    );
    assert.equal(anonProduct.status, 401);

    const nonAdminCourse = await handleAddCourse(
      makeJsonReq('http://localhost:3000/api/courses/add', {
        title: 'Reiki',
        description: 'Valid description',
        originalPrice: 1000,
        discountedPrice: 800,
        images: [validPngUrl],
      }),
      {
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 }),
        }),
        uploadImages: async () => {
          uploadCalls += 1;
          return [];
        },
      }
    );
    assert.equal(nonAdminCourse.status, 403);
    assert.equal(uploadCalls, 0);

    // 2. Partial batch upload failure: image 1 uploaded, image 2 fails with secret in error -> image 1 destroyed, secret sanitized
    let attempt = 0;
    await assert.rejects(
      () =>
        uploadImagesToCloudinary([validPngUrl, validJpegUrl], {
          folder: 'products',
          deps: {
            getConfig: mockCloudinaryConfig,
            uploadAsset: async (_dataUrl, options) => {
              attempt += 1;
              if (attempt === 2) {
                throw new Error('Upstream failure with super-secret-do-not-leak');
              }
              return {
                secure_url: `https://res.cloudinary.com/test-cloud/image/upload/products/${options.public_id}.png`,
                public_id: `products/${options.public_id}`,
              };
            },
            destroyAsset: async (publicId) => {
              destroyedIds.push(publicId);
            },
          },
        }),
      (err: unknown) =>
        err instanceof CloudinaryUploadError &&
        !err.message.includes('super-secret-do-not-leak')
    );
    assert.equal(destroyedIds.length, 1);

    // 3. DB save failure after uploads succeed triggers Cloudinary cleanup
    const routeCleanupIds: string[] = [];
    const failedSaveRes = await handleAddProduct(
      makeJsonReq('http://localhost:3000/api/products/add', {
        name: 'Valid Quartz',
        price: 500,
        onSale: 'No',
        images: [validPngUrl, validJpegUrl],
      }),
      {
        requireAdminAuth: okAdminAuth,
        connectDb: async () => {},
        enforceUploadRateLimit: async () => null,
        uploadImages: async () => [
          { secureUrl: 'https://res.cloudinary.com/test/1.png', publicId: 'products/uuid-1' },
          { secureUrl: 'https://res.cloudinary.com/test/2.jpg', publicId: 'products/uuid-2' },
        ],
        destroyImages: async (ids) => {
          routeCleanupIds.push(...ids);
        },
        saveProduct: async () => {
          throw new Error('Simulated DB error');
        },
      }
    );
    assert.equal(failedSaveRes.status, 500);
    assert.deepEqual(routeCleanupIds, ['products/uuid-1', 'products/uuid-2']);

    // 4. Route rejects spoofed SVG before calling uploadImages
    const svgRouteRes = await handleAddCourse(
      makeJsonReq('http://localhost:3000/api/courses/add', {
        title: 'Course Title',
        description: 'Valid description',
        originalPrice: 1000,
        discountedPrice: 800,
        images: [`data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`],
      }),
      {
        requireAdminAuth: okAdminAuth,
        connectDb: async () => {},
        enforceUploadRateLimit: async () => null,
        uploadImages: async () => {
          uploadCalls += 1;
          return [];
        },
      }
    );
    assert.equal(svgRouteRes.status, 400);
    assert.equal(uploadCalls, 0);
  });
});
