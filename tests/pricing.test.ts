import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getProductDisplayPrice,
  PricingValidationError,
  resolveCoursePrice,
  resolveDbServicePrice,
  resolveProductPrice,
  resolveServicePrice,
  rupeesToPaise,
} from '../lib/pricing';
import {
  ASTROLOGY_SERVICE_CATALOG,
  REIKI_SERVICE_CATALOG,
  SERVICE_CATALOG,
  ServiceCatalogError,
  getServiceById,
} from '../lib/service-catalog';

describe('rupeesToPaise', () => {
  it('converts rupees to exact integer paise without floating-point drift', () => {
    assert.equal(rupeesToPaise(19.99), 1999);
    assert.equal(rupeesToPaise(0.1 + 0.2), 30);
    assert.equal(rupeesToPaise(10.5), 1050);
    assert.equal(rupeesToPaise(44000), 4400000);
    assert.equal(rupeesToPaise(1), 100);
  });

  it('rejects zero, negative, non-finite, sub-paise, and non-numeric values', () => {
    const invalidInputs: unknown[] = [0, -1, -19.99, NaN, Infinity, -Infinity, '100', null, undefined, 19.999, 0.001, 1e308];
    for (const input of invalidInputs) {
      assert.throws(
        () => rupeesToPaise(input),
        (err: unknown) => err instanceof PricingValidationError && err.code === 'INVALID_AMOUNT' && err.status === 400
      );
    }
  });
});

describe('resolveProductPrice', () => {
  it('uses priceDrop as final selling price when onSale is "Yes"', () => {
    const result = resolveProductPrice({
      onSale: 'Yes',
      price: 1500,
      priceDrop: 1199.5,
    });

    assert.deepEqual(result, {
      amountRupees: 1199.5,
      amountPaise: 119950,
      priceSource: 'priceDrop',
      onSale: 'Yes',
    });
  });

  it('uses price and ignores priceDrop when onSale is "No"', () => {
    const result = resolveProductPrice({
      onSale: 'No',
      price: 1500,
      priceDrop: 0,
    });

    assert.deepEqual(result, {
      amountRupees: 1500,
      amountPaise: 150000,
      priceSource: 'price',
      onSale: 'No',
    });

    const ignoredDrop = resolveProductPrice({
      onSale: 'No',
      price: 999,
      priceDrop: -50,
    });
    assert.equal(ignoredDrop.amountPaise, 99900);
    assert.equal(ignoredDrop.priceSource, 'price');
  });

  it('rejects invalid selected prices without silently falling back to another field', () => {
    assert.throws(
      () => resolveProductPrice({ onSale: 'Yes', price: 1500, priceDrop: 0 }),
      (err: unknown) => err instanceof PricingValidationError && err.code === 'INVALID_PRODUCT_PRICING'
    );
    assert.throws(
      () => resolveProductPrice({ onSale: 'Yes', price: 1500, priceDrop: -100 }),
      (err: unknown) => err instanceof PricingValidationError && err.code === 'INVALID_PRODUCT_PRICING'
    );
    assert.throws(
      () => resolveProductPrice({ onSale: 'Yes', price: 1500, priceDrop: undefined }),
      (err: unknown) => err instanceof PricingValidationError && err.code === 'INVALID_PRODUCT_PRICING'
    );
    assert.throws(
      () => resolveProductPrice({ onSale: 'No', price: 0, priceDrop: 500 }),
      (err: unknown) => err instanceof PricingValidationError && err.code === 'INVALID_PRODUCT_PRICING'
    );
    assert.throws(
      () => resolveProductPrice({ onSale: 'No', price: NaN, priceDrop: 500 }),
      (err: unknown) => err instanceof PricingValidationError && err.code === 'INVALID_PRODUCT_PRICING'
    );
    assert.throws(
      () => resolveProductPrice({ onSale: 'Maybe', price: 500, priceDrop: 400 }),
      (err: unknown) => err instanceof PricingValidationError && err.code === 'INVALID_PRODUCT_PRICING'
    );
  });
});

describe('getProductDisplayPrice', () => {
  it('displays priceDrop with sale state when onSale is "Yes" and matches server pricing helper', () => {
    const saleProduct = { onSale: 'Yes', price: 1500, priceDrop: 1199 };
    const display = getProductDisplayPrice(saleProduct);
    const serverResolved = resolveProductPrice(saleProduct);

    assert.deepEqual(display, {
      sellingPrice: 1199,
      originalPrice: 1500,
      isOnSale: true,
    });
    assert.equal(display.sellingPrice, serverResolved.amountRupees);
  });

  it('displays price without sale presentation when onSale is "No" and matches server pricing helper', () => {
    const regularProduct = { onSale: 'No', price: 1500, priceDrop: 0 };
    const display = getProductDisplayPrice(regularProduct);
    const serverResolved = resolveProductPrice(regularProduct);

    assert.deepEqual(display, {
      sellingPrice: 1500,
      originalPrice: null,
      isOnSale: false,
    });
    assert.equal(display.sellingPrice, serverResolved.amountRupees);

    const ignoredDropDisplay = getProductDisplayPrice({
      onSale: 'No',
      price: 999,
      priceDrop: 499,
    });
    assert.deepEqual(ignoredDropDisplay, {
      sellingPrice: 999,
      originalPrice: null,
      isOnSale: false,
    });
  });

  it('returns null sellingPrice safely on invalid product pricing without falling back to the wrong field', () => {
    const invalidSale = getProductDisplayPrice({
      onSale: 'Yes',
      price: 1500,
      priceDrop: 0,
    });
    assert.deepEqual(invalidSale, {
      sellingPrice: null,
      originalPrice: null,
      isOnSale: true,
    });

    const invalidRegular = getProductDisplayPrice({
      onSale: 'No',
      price: 0,
      priceDrop: 500,
    });
    assert.deepEqual(invalidRegular, {
      sellingPrice: null,
      originalPrice: null,
      isOnSale: false,
    });
  });
});

describe('resolveCoursePrice', () => {
  it('validates and resolves valid course pricing', () => {
    const discounted = resolveCoursePrice({
      originalPrice: 5000,
      discountedPrice: 3499.99,
    });
    assert.deepEqual(discounted, {
      amountRupees: 3499.99,
      amountPaise: 349999,
      originalPriceRupees: 5000,
      originalPricePaise: 500000,
    });

    const equalPrice = resolveCoursePrice({
      originalPrice: 2500,
      discountedPrice: 2500,
    });
    assert.equal(equalPrice.amountPaise, 250000);
  });

  it('rejects discountedPrice exceeding originalPrice and invalid course prices', () => {
    assert.throws(
      () => resolveCoursePrice({ originalPrice: 2000, discountedPrice: 2500 }),
      (err: unknown) =>
        err instanceof PricingValidationError &&
        err.code === 'INVALID_COURSE_PRICING' &&
        err.message.includes('cannot exceed originalPrice')
    );

    const invalidCases = [
      { originalPrice: 0, discountedPrice: 100 },
      { originalPrice: 1000, discountedPrice: 0 },
      { originalPrice: -1000, discountedPrice: 500 },
      { originalPrice: 1000, discountedPrice: -10 },
      { originalPrice: Infinity, discountedPrice: 500 },
      { originalPrice: 1000, discountedPrice: NaN },
      { originalPrice: '1000', discountedPrice: 500 },
    ];
    for (const c of invalidCases) {
      assert.throws(
        () => resolveCoursePrice(c),
        (err: unknown) => err instanceof PricingValidationError && err.code === 'INVALID_COURSE_PRICING'
      );
    }
  });
});

describe('static service catalog and pricing lookup', () => {
  it('contains unique IDs across all extracted Reiki and Astrology services', () => {
    const reikiCount = Object.values(REIKI_SERVICE_CATALOG).reduce(
      (sum, cat) => sum + cat.services.length,
      0
    );
    const astrologyCount = Object.values(ASTROLOGY_SERVICE_CATALOG).reduce(
      (sum, cat) => sum + cat.services.length,
      0
    );

    assert.equal(reikiCount, 38);
    assert.equal(astrologyCount, 38);
    assert.equal(SERVICE_CATALOG.length, 76);

    const uniqueIds = new Set(SERVICE_CATALOG.map((service) => service.id));
    assert.equal(uniqueIds.size, SERVICE_CATALOG.length);
  });

  it('resolves valid Reiki and Astrology services with exact preserved prices', () => {
    const reiki = resolveServicePrice('reiki-training-reiki-level-1-2');
    assert.deepEqual(reiki, {
      serviceId: 'reiki-training-reiki-level-1-2',
      name: 'Reiki Level 1 & Foundation (Levels 1 & 2)',
      domain: 'reiki',
      categoryKey: 'training',
      amountRupees: 44000,
      amountPaise: 4400000,
    });

    const astrology = resolveServicePrice('astrology-specialized-electional-astrology');
    assert.deepEqual(astrology, {
      serviceId: 'astrology-specialized-electional-astrology',
      name: 'Electional Astrology',
      domain: 'astrology',
      categoryKey: 'specialized',
      amountRupees: 110000,
      amountPaise: 11000000,
    });

    const reikiRaw = getServiceById('reiki-healing-distance-healing-package');
    assert.equal(reikiRaw.description, '14 Sessions of Reiki Healing for 7 Days - complete healing bundle');
    assert.equal(reikiRaw.displayPrice, '₹14,000');
  });

  it('rejects non-purchasable (price 0), unknown, or malformed service IDs', () => {
    const contactOnly = getServiceById('reiki-holistic-crystal-healing-therapy');
    assert.equal(contactOnly.price, 0);
    assert.throws(
      () => resolveServicePrice('reiki-holistic-crystal-healing-therapy'),
      (err: unknown) => err instanceof PricingValidationError && err.code === 'SERVICE_NOT_PURCHASABLE'
    );

    assert.throws(
      () => getServiceById('nonexistent-service-id'),
      (err: unknown) => err instanceof ServiceCatalogError && err.code === 'SERVICE_NOT_FOUND' && err.status === 404
    );

    for (const invalidId of ['', '   ', null, undefined, 123]) {
      assert.throws(
        () => getServiceById(invalidId),
        (err: unknown) => err instanceof ServiceCatalogError && err.code === 'INVALID_SERVICE_ID' && err.status === 400
      );
    }
  });
});

describe('resolveDbServicePrice (MongoDB authoritative service pricing)', () => {
  it('resolves valid active fixed-price Reiki and Astrology DB services with catalogId or _id', () => {
    const seededEdited = resolveDbServicePrice(
      {
        _id: '507f1f77bcf86cd799439111',
        catalogId: 'reiki-training-reiki-level-1-2',
        title: 'Reiki Level 1 & 2 (Updated)',
        category: 'Reiki',
        pricingMode: 'fixed',
        price: 51000,
        isActive: true,
      },
      { expectedCategory: 'Reiki' }
    );
    assert.deepEqual(seededEdited, {
      serviceId: 'reiki-training-reiki-level-1-2',
      name: 'Reiki Level 1 & 2 (Updated)',
      category: 'Reiki',
      categoryKey: 'reiki-service',
      amountRupees: 51000,
      amountPaise: 5100000,
    });

    const customMongoOnly = resolveDbServicePrice(
      {
        _id: '507f1f77bcf86cd799439222',
        catalogId: null,
        title: 'Bespoke Birth Chart Deep Dive',
        category: 'Astrology',
        pricingMode: 'fixed',
        price: 7500.5,
        isActive: true,
      },
      { expectedCategory: 'Astrology' }
    );
    assert.deepEqual(customMongoOnly, {
      serviceId: '507f1f77bcf86cd799439222',
      name: 'Bespoke Birth Chart Deep Dive',
      category: 'Astrology',
      categoryKey: 'astrology-service',
      amountRupees: 7500.5,
      amountPaise: 750050,
    });
    const yogaFixed = resolveDbServicePrice(
      {
        _id: '507f1f77bcf86cd799439223',
        title: 'Wellness Festivals & Collaborations',
        category: 'Yoga',
        pricingMode: 'fixed',
        price: 10000,
        isActive: true,
      },
      { expectedCategory: 'Yoga' }
    );
    assert.deepEqual(yogaFixed, {
      serviceId: '507f1f77bcf86cd799439223',
      name: 'Wellness Festivals & Collaborations',
      category: 'Yoga',
      categoryKey: 'yoga-service',
      amountRupees: 10000,
      amountPaise: 1000000,
    });
  });

  it('rejects inactive, wrong-category, contact, coming_soon, and non-positive DB services', () => {
    assert.throws(
      () =>
        resolveDbServicePrice(
          {
            _id: '507f1f77bcf86cd799439301',
            title: 'Archived Reiki',
            category: 'Reiki',
            pricingMode: 'fixed',
            price: 5000,
            isActive: false,
          },
          { expectedCategory: 'Reiki' }
        ),
      (err: unknown) => err instanceof PricingValidationError && err.code === 'SERVICE_NOT_PURCHASABLE'
    );

    // Historical settlement can pass requireActive: false
    const settledArchived = resolveDbServicePrice(
      {
        _id: '507f1f77bcf86cd799439301',
        title: 'Archived Reiki',
        category: 'Reiki',
        pricingMode: 'fixed',
        price: 5000,
        isActive: false,
      },
      { expectedCategory: 'Reiki', requireActive: false }
    );
    assert.equal(settledArchived.amountPaise, 500000);

    for (const invalidService of [
      {
        _id: '507f1f77bcf86cd799439302',
        title: 'Yoga Meditation',
        category: 'Yoga',
        pricingMode: 'fixed',
        price: 2000,
        isActive: true,
      },
      {
        _id: '507f1f77bcf86cd799439303',
        title: 'Crystal Healing',
        category: 'Reiki',
        pricingMode: 'contact',
        price: 0,
        isActive: true,
      },
      {
        _id: '507f1f77bcf86cd799439304',
        title: 'Mobile Astrology',
        category: 'Astrology',
        pricingMode: 'coming_soon',
        price: 0,
        isActive: true,
      },
      {
        _id: '507f1f77bcf86cd799439305',
        title: 'Broken Fixed Price',
        category: 'Reiki',
        pricingMode: 'fixed',
        price: 0,
        isActive: true,
      },
    ]) {
      assert.throws(
        () => resolveDbServicePrice(invalidService, { expectedCategory: 'Reiki' }),
        (err: unknown) => err instanceof PricingValidationError && err.code === 'SERVICE_NOT_PURCHASABLE'
      );
    }
  });
});
