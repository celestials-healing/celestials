import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createAdminCourse,
  createAdminProduct,
  deleteAdminCourse,
  deleteAdminProduct,
  fetchAdminCourseById,
  fetchAdminProductById,
  fetchAllAdminCourses,
  fetchAllAdminProducts,
  formatAdminApiError,
  setAdminCourseArchiveState,
  setAdminProductArchiveState,
  updateAdminCourse,
  updateAdminProduct,
  validateSelectedImageFiles,
  type FetchLike,
} from '../lib/admin-catalogue-client';
import { getProductDisplayPrice } from '../lib/pricing';

function mockJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('CH-15 Admin Product & Course Management Client Helpers', () => {
  it('fetches paginated active + archived products with includeArchived=true', async () => {
    const calls: string[] = [];
    const fetchMock: FetchLike = async (url, init) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url)} [creds=${init?.credentials}]`);
      if (String(url).includes('page=1')) {
        return mockJsonResponse(200, {
          success: true,
          products: [
            {
              _id: 'p1',
              name: 'Amethyst',
              price: 900,
              onSale: 'No',
              priceDrop: 0,
              imageUrls: ['https://res.cloudinary.com/c/image/upload/v1/products/p1.png'],
              isArchived: false,
            },
          ],
          pagination: { page: 1, limit: 100, totalCount: 2, totalPages: 2 },
        });
      }
      return mockJsonResponse(200, {
        success: true,
        products: [
          {
            _id: 'p2',
            name: 'Old Crystal',
            price: 700,
            onSale: 'Yes',
            priceDrop: 550,
            imageUrls: [],
            isArchived: true,
            archivedAt: '2026-12-20T00:00:00.000Z',
          },
        ],
        pagination: { page: 2, limit: 100, totalCount: 2, totalPages: 2 },
      });
    };

    const result = await fetchAllAdminProducts(fetchMock);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.length, 2);
      assert.equal(result.data[0].isArchived, false);
      assert.equal(result.data[1].isArchived, true);
      assert.equal(result.data[1].archivedAt, '2026-12-20T00:00:00.000Z');
    }
    assert.equal(calls.length, 2);
    assert.match(calls[0], /includeArchived=true/);
    assert.match(calls[0], /creds=include/);
  });

  it('fetches paginated active + archived courses and handles single-item includeArchived lookups', async () => {
    const courseListRes = await fetchAllAdminCourses(async (url) => {
      assert.match(String(url), /\/api\/courses\?includeArchived=true/);
      return mockJsonResponse(200, {
        courses: [
          {
            _id: 'c1',
            title: 'Reiki 1',
            description: 'Basics',
            originalPrice: 3000,
            discountedPrice: 2000,
            isArchived: true,
          },
        ],
        pagination: { page: 1, totalPages: 1 },
      });
    });

    assert.equal(courseListRes.ok, true);
    if (courseListRes.ok) {
      assert.equal(courseListRes.data.length, 1);
      assert.equal(courseListRes.data[0].isArchived, true);
    }

    const singleCourseRes = await fetchAdminCourseById('c1', async (url) => {
      assert.equal(String(url), '/api/courses/c1?includeArchived=true');
      return mockJsonResponse(200, {
        course: { _id: 'c1', title: 'Reiki 1', description: 'Basics', isArchived: true },
      });
    });
    assert.equal(singleCourseRes.ok, true);

    const singleProductRes = await fetchAdminProductById('p1', async (url) => {
      assert.equal(String(url), '/api/products/p1?includeArchived=true');
      return mockJsonResponse(404, { success: false, message: 'Product not found' });
    });
    assert.equal(singleProductRes.ok, false);
    if (!singleProductRes.ok) {
      assert.equal(singleProductRes.status, 404);
      assert.equal(singleProductRes.error, 'Product not found');
    }
  });

  it('submits create and edit PATCH requests and reports backend validation errors clearly', async () => {
    const seenRequests: { url: string; method: string; body: string }[] = [];
    const fetchMock: FetchLike = async (url, init) => {
      seenRequests.push({
        url: String(url),
        method: init?.method ?? 'GET',
        body: String(init?.body ?? ''),
      });
      if (String(url).includes('/api/products/add')) {
        return mockJsonResponse(201, {
          success: true,
          product: { _id: 'p_new', name: 'Gemstone', price: 500, onSale: 'No', priceDrop: 0 },
        });
      }
      if (String(url).includes('/api/courses/add')) {
        return mockJsonResponse(400, {
          success: false,
          error: 'Discounted price cannot exceed original price',
        });
      }
      if (String(url).includes('/api/products/p1')) {
        return mockJsonResponse(200, {
          success: true,
          product: { _id: 'p1', name: 'Gemstone v2', price: 650, onSale: 'No', priceDrop: 0 },
        });
      }
      return mockJsonResponse(200, {
        success: true,
        course: {
          _id: 'c1',
          title: 'Reiki v2',
          description: 'Updated',
          originalPrice: 4000,
          discountedPrice: 3000,
        },
      });
    };

    const prodCreate = await createAdminProduct(
      {
        name: 'Gemstone',
        description: 'Desc',
        deliveryInfo: '3 days',
        onSale: 'No',
        price: 500,
        priceDrop: 0,
        fields: ['Reiki'],
        images: ['data:image/png;base64,abc'],
      },
      fetchMock
    );
    assert.equal(prodCreate.ok, true);

    const courseBadCreate = await createAdminCourse(
      {
        title: 'Bad Course',
        description: 'Desc',
        bulletPoints: ['A'],
        originalPrice: 1000,
        discountedPrice: 2000,
        fields: ['Yoga'],
        images: [],
      },
      fetchMock
    );
    assert.equal(courseBadCreate.ok, false);
    if (!courseBadCreate.ok) {
      assert.equal(courseBadCreate.status, 400);
      assert.match(courseBadCreate.error, /Discounted price cannot exceed original price/);
    }

    const prodUpdate = await updateAdminProduct(
      'p1',
      {
        name: 'Gemstone v2',
        description: 'Desc',
        deliveryInfo: '3 days',
        onSale: 'No',
        price: 650,
        priceDrop: 0,
        fields: ['Reiki'],
        images: ['https://res.cloudinary.com/c/image/upload/v1/products/p1.png'],
      },
      fetchMock
    );
    assert.equal(prodUpdate.ok, true);

    const courseUpdate = await updateAdminCourse(
      'c1',
      {
        title: 'Reiki v2',
        description: 'Updated',
        bulletPoints: ['Attunement'],
        originalPrice: 4000,
        discountedPrice: 3000,
        fields: ['Reiki'],
        images: ['https://res.cloudinary.com/c/image/upload/v1/courses/c1.png'],
      },
      fetchMock
    );
    assert.equal(courseUpdate.ok, true);

    assert.equal(seenRequests[2].method, 'PATCH');
    assert.equal(seenRequests[2].url, '/api/products/p1');
    assert.equal(seenRequests[3].method, 'PATCH');
    assert.equal(seenRequests[3].url, '/api/courses/c1');
  });

  it('sends archive/restore PATCH actions and handles HTTP 409 delete conflict clearly', async () => {
    const archiveProd = await setAdminProductArchiveState('p1', 'archive', async (_url, init) => {
      assert.equal(init?.method, 'PATCH');
      assert.deepEqual(JSON.parse(String(init?.body)), { action: 'archive' });
      return mockJsonResponse(200, {
        success: true,
        product: { _id: 'p1', name: 'P1', price: 500, isArchived: true },
      });
    });
    assert.equal(archiveProd.ok, true);
    if (archiveProd.ok) {
      assert.equal(archiveProd.data.isArchived, true);
    }

    const restoreCourse = await setAdminCourseArchiveState('c1', 'restore', async (_url, init) => {
      assert.equal(init?.method, 'PATCH');
      assert.deepEqual(JSON.parse(String(init?.body)), { action: 'restore' });
      return mockJsonResponse(200, {
        success: true,
        course: { _id: 'c1', title: 'C1', description: 'D', isArchived: false },
      });
    });
    assert.equal(restoreCourse.ok, true);
    if (restoreCourse.ok) {
      assert.equal(restoreCourse.data.isArchived, false);
    }

    const conflictDelete = await deleteAdminCourse('c1', async (_url, init) => {
      assert.equal(init?.method, 'DELETE');
      return mockJsonResponse(409, {
        success: false,
        error:
          'Cannot permanently delete this course because it is referenced by existing payment or order records. Archive it instead.',
        code: 'ITEM_REFERENCED_BY_PAYMENTS',
      });
    });
    assert.equal(conflictDelete.ok, false);
    if (!conflictDelete.ok) {
      assert.equal(conflictDelete.status, 409);
      assert.equal(conflictDelete.code, 'ITEM_REFERENCED_BY_PAYMENTS');
      assert.match(conflictDelete.error, /referenced by existing payment/i);
    }

    const conflictProductDelete = await deleteAdminProduct('p1', async (url, init) => {
      assert.equal(String(url), '/api/products/p1');
      assert.equal(init?.method, 'DELETE');
      return mockJsonResponse(409, {
        success: false,
        error:
          'Cannot permanently delete this product because it is referenced by existing payment or order records. Archive it instead.',
        code: 'ITEM_REFERENCED_BY_PAYMENTS',
      });
    });
    assert.equal(conflictProductDelete.ok, false);
    if (!conflictProductDelete.ok) {
      assert.equal(conflictProductDelete.status, 409);
      assert.equal(conflictProductDelete.code, 'ITEM_REFERENCED_BY_PAYMENTS');
      assert.match(conflictProductDelete.error, /Archive it instead/);
    }

    const okDeleteProduct = await deleteAdminProduct('p2', async () =>
      mockJsonResponse(200, {
        success: true,
        deletedId: 'p2',
        message: 'Product permanently deleted',
      })
    );
    assert.equal(okDeleteProduct.ok, true);

    const okDeleteCourse = await deleteAdminCourse('c2', async (url, init) => {
      assert.equal(String(url), '/api/courses/c2');
      assert.equal(init?.method, 'DELETE');
      return mockJsonResponse(200, {
        success: true,
        deletedId: 'c2',
        message: 'Course permanently deleted',
      });
    });
    assert.equal(okDeleteCourse.ok, true);
  });

  it('validates client image selection limits and computes accurate admin product display pricing', () => {
    assert.equal(
      validateSelectedImageFiles(
        [{ name: 'photo.webp', type: 'image/webp', size: 1024 }],
        9
      ),
      null
    );
    assert.match(
      validateSelectedImageFiles(
        [{ name: 'photo.png', type: 'image/png', size: 1024 }],
        10
      ) ?? '',
      /up to 10 images/
    );
    assert.match(
      validateSelectedImageFiles(
        [{ name: 'xss.svg', type: 'image/svg+xml', size: 256 }],
        0
      ) ?? '',
      /Only JPEG, PNG, and WebP/
    );
    assert.match(
      validateSelectedImageFiles(
        [{ name: 'huge.jpg', type: 'image/jpeg', size: 6 * 1024 * 1024 }],
        0
      ) ?? '',
      /5 MB/
    );

    const nonSaleDisplay = getProductDisplayPrice({
      onSale: 'No',
      price: 850,
      priceDrop: 0,
    });
    assert.equal(nonSaleDisplay.isOnSale, false);
    assert.equal(nonSaleDisplay.sellingPrice, 850);
    assert.equal(nonSaleDisplay.originalPrice, null);

    const saleDisplay = getProductDisplayPrice({
      onSale: 'Yes',
      price: 1200,
      priceDrop: 999,
    });
    assert.equal(saleDisplay.isOnSale, true);
    assert.equal(saleDisplay.sellingPrice, 999);
    assert.equal(saleDisplay.originalPrice, 1200);

    const formatted409 = formatAdminApiError(409, null, 'Failed');
    assert.equal(formatted409.code, 'ITEM_REFERENCED_BY_PAYMENTS');
    assert.match(formatted409.error, /Archive it instead/);
  });
});
