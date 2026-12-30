import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import ReikiServicesShowcase from '../app/courses/Courses';
import AstrologyServicesShowcase from '../app/Astrology/Courses';
import YogaServicesShowcase from '../app/Yoga/courses';
import PublicServiceCard from '../app/components/PublicServiceCard';
import {
  getPublicServicesByCategory,
  groupPublicServicesBySubcategory,
  type PublicServicesLoadResult,
  type RawPublicServiceSource,
} from '../lib/public-services';
import { CENTRALIZED_SERVICES_CATALOG } from '../lib/service-seed-catalog';

const MOCK_ROUTER = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};

function renderWithRouter(element: React.ReactElement): string {
  return ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: MOCK_ROUTER as unknown as React.ContextType<typeof AppRouterContext> },
      element
    )
  );
}

type SortableTestServiceDoc = RawPublicServiceSource & { createdAt?: Date | string };

function buildSeededRawDocs(extraDocs: SortableTestServiceDoc[] = []): SortableTestServiceDoc[] {
  const baseDocs: SortableTestServiceDoc[] = CENTRALIZED_SERVICES_CATALOG.map((item, idx) => ({
    _id: `67600000000000000000${String(idx + 1).padStart(4, '0')}`,
    catalogId: item.catalogId,
    title: item.title,
    category: item.category,
    subcategory: item.subcategory,
    description: item.description,
    duration: item.duration,
    level: item.level,
    features: [...item.features],
    pricingMode: item.pricingMode,
    price: item.price,
    sortOrder: item.sortOrder,
    isActive: true,
    createdAt: new Date(1700000000000 + idx * 1000),
  }));
  return [...baseDocs, ...extraDocs];
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const found = haystack.indexOf(needle, pos);
    if (found === -1) break;
    count += 1;
    pos = found + needle.length;
  }
  return count;
}

describe('User Portal Rendered Service Cards Verification (All 3 Sections & 15 Subcategories)', () => {
  it('1. Renders all 38 Reiki, 38 Astrology, and 38 Yoga cards across their 15 updated subcategories with zero old titles, images, or duplicates', async () => {
    const allDocs = buildSeededRawDocs();

    async function loadMockedCategory(category: 'Reiki' | 'Astrology' | 'Yoga'): Promise<PublicServicesLoadResult> {
      return getPublicServicesByCategory(category, {
        connectDb: async () => undefined,
        findActiveByCategory: async (cat) =>
          allDocs.filter((doc) => doc.category === cat && doc.isActive === true),
      });
    }

    const [reikiData, astrologyData, yogaData] = await Promise.all([
      loadMockedCategory('Reiki'),
      loadMockedCategory('Astrology'),
      loadMockedCategory('Yoga'),
    ]);

    assert.equal(reikiData.ok, true);
    assert.equal(astrologyData.ok, true);
    assert.equal(yogaData.ok, true);
    assert.equal(reikiData.services.length, 38);
    assert.equal(astrologyData.services.length, 38);
    assert.equal(yogaData.services.length, 38);

    // --- REIKI (5 tabs, 38 cards) ---
    const reikiGrouped = groupPublicServicesBySubcategory('Reiki', reikiData.services);
    assert.deepEqual(Array.from(reikiGrouped.keys()), [
      'Training & Certification',
      'Healing Services',
      'Holistic & Integrative Services',
      'Specialized Reiki Programs',
      'Digital & Global Services',
    ]);

    let reikiRenderedCards = 0;
    let reikiBuyNow = 0;
    let reikiContact = 0;
    let reikiComingSoon = 0;
    const allReikiHtmlParts: string[] = [];

    for (const [subName, expectedItems] of reikiGrouped.entries()) {
      const html = renderWithRouter(
        React.createElement(ReikiServicesShowcase, {
          initialData: reikiData,
          initialSubcategory: subName,
        })
      );
      allReikiHtmlParts.push(html);

      const h3Count = countOccurrences(html, '<h3 class="text-xl font-bold text-[#4a1a11] mb-2"');
      assert.equal(h3Count, expectedItems.length, `Reiki tab "${subName}" card count mismatch`);
      reikiRenderedCards += h3Count;
      reikiBuyNow += countOccurrences(html, '>Buy Now<');
      reikiContact += countOccurrences(html, '>Contact for Details<');
      reikiComingSoon += countOccurrences(html, '>Coming Soon</button>');

      // Zero <img> inside PublicServiceCard grids and no duplicate titles within tab
      assert.doesNotMatch(html, /<img\b/i);
      for (const svc of expectedItems) {
        assert.ok(html.includes(svc.title.replace(/&/g, '&amp;')), `Missing Reiki title: ${svc.title}`);
        assert.ok(html.includes(svc.description.replace(/&/g, '&amp;').replace(/'/g, '&#x27;')));
        for (const feat of svc.features) {
          assert.ok(html.includes(feat.replace(/&/g, '&amp;').replace(/'/g, '&#x27;')));
        }
      }
    }

    assert.equal(reikiRenderedCards, 38);
    assert.equal(reikiBuyNow, 17);
    assert.equal(reikiContact, 14);
    assert.equal(reikiComingSoon, 7);

    const combinedReikiHtml = allReikiHtmlParts.join('\n');
    assert.ok(combinedReikiHtml.includes('Reiki Level 1 &amp; Foundation (Levels 1 &amp; 2)'));
    assert.ok(combinedReikiHtml.includes('In-Person Reiki Personal Healing'));
    assert.ok(combinedReikiHtml.includes('Children’s Reiki Classes'));
    assert.ok(!combinedReikiHtml.includes('>Reiki Level 1 &amp; 2<'));
    assert.ok(!combinedReikiHtml.includes('>In-Person Personal Healing<'));
    assert.ok(!combinedReikiHtml.includes('>Reiki for Children (Kids Classes)<'));
    assert.ok(!combinedReikiHtml.includes('>Reiki Training &amp; Certification<'));
    assert.ok(!combinedReikiHtml.includes('>Reiki Healing Services<'));

    // --- ASTROLOGY (5 tabs, 38 cards) ---
    const astroGrouped = groupPublicServicesBySubcategory('Astrology', astrologyData.services);
    assert.deepEqual(Array.from(astroGrouped.keys()), [
      'Core Consultations',
      'Specialized Astrology Services',
      'Digital Services',
      'Spiritual & Related Services',
      'Premium & Membership Services',
    ]);

    let astroRenderedCards = 0;
    let astroBuyNow = 0;
    let astroContact = 0;
    let astroComingSoon = 0;
    const allAstroHtmlParts: string[] = [];

    for (const [subName, expectedItems] of astroGrouped.entries()) {
      const html = renderWithRouter(
        React.createElement(AstrologyServicesShowcase, {
          initialData: astrologyData,
          initialSubcategory: subName,
        })
      );
      allAstroHtmlParts.push(html);

      const h3Count = countOccurrences(html, '<h3 class="text-xl font-bold text-[#4a1a11] mb-2"');
      assert.equal(h3Count, expectedItems.length, `Astrology tab "${subName}" card count mismatch`);
      astroRenderedCards += h3Count;
      astroBuyNow += countOccurrences(html, '>Buy Now<');
      astroContact += countOccurrences(html, '>Contact for Details<');
      astroComingSoon += countOccurrences(html, '>Coming Soon</button>');
      assert.doesNotMatch(html, /<img\b/i);

      for (const svc of expectedItems) {
        assert.ok(html.includes(svc.title.replace(/&/g, '&amp;')));
      }
    }

    assert.equal(astroRenderedCards, 38);
    assert.equal(astroBuyNow, 18);
    assert.equal(astroContact, 14);
    assert.equal(astroComingSoon, 6);

    const combinedAstroHtml = allAstroHtmlParts.join('\n');
    assert.ok(!combinedAstroHtml.includes('>Core Astrology Services<'));
    assert.ok(!combinedAstroHtml.includes('>Modern Digital Services<'));

    // --- YOGA & MEDITATION (5 tabs, 38 cards, all contact-only, zero Lifestyle & Merchandise) ---
    const yogaGrouped = groupPublicServicesBySubcategory('Yoga', yogaData.services);
    assert.deepEqual(Array.from(yogaGrouped.keys()), [
      'Core Yoga Classes',
      'Specialized & Therapeutic Yoga',
      'Holistic & Mindfulness',
      'Digital & Hybrid Services',
      'Retreats & Certifications',
    ]);

    let yogaRenderedCards = 0;
    let yogaBuyNow = 0;
    let yogaContact = 0;
    let yogaComingSoon = 0;
    const allYogaHtmlParts: string[] = [];

    for (const [subName, expectedItems] of yogaGrouped.entries()) {
      const html = renderWithRouter(
        React.createElement(YogaServicesShowcase, {
          initialData: yogaData,
          initialSubcategory: subName,
        })
      );
      allYogaHtmlParts.push(html);

      assert.ok(html.includes('Through Yoga &amp; Meditation'));
      const h3Count = countOccurrences(html, '<h3 class="text-xl font-bold text-[#4a1a11] mb-2"');
      assert.equal(h3Count, expectedItems.length, `Yoga tab "${subName}" card count mismatch`);
      yogaRenderedCards += h3Count;
      yogaBuyNow += countOccurrences(html, '>Buy Now<');
      yogaContact += countOccurrences(html, '>Contact for Details<');
      yogaComingSoon += countOccurrences(html, '>Coming Soon</button>');
      assert.doesNotMatch(html, /<img\b/i);

      for (const svc of expectedItems) {
        assert.ok(html.includes(svc.title.replace(/&/g, '&amp;')));
      }
    }

    assert.equal(yogaRenderedCards, 38);
    assert.equal(yogaBuyNow, 0);
    assert.equal(yogaContact, 38);
    assert.equal(yogaComingSoon, 0);

    const combinedYogaHtml = allYogaHtmlParts.join('\n');
    assert.ok(combinedYogaHtml.includes('Personalised 1-on-1 Coaching'));
    assert.ok(combinedYogaHtml.includes('7–14 Day Immersive Retreats'));
    assert.ok(combinedYogaHtml.includes('Yoga Teacher Training (200 hours)'));
    assert.ok(combinedYogaHtml.includes('Yoga Teacher Training (300 hours)'));
    assert.ok(!combinedYogaHtml.includes('Lifestyle &amp; Merchandise'));
    assert.ok(!combinedYogaHtml.includes('Yoga Mats, Props'));
    assert.ok(!combinedYogaHtml.includes('>1-on-1 Personalised Coaching<'));
    assert.ok(!combinedYogaHtml.includes('>200-Hour Yoga Teacher Training<'));
  });

  it('2. Renders admin-added custom services, ordered highlights, excludes archived services, and switches fixed Yoga/Reiki/Astrology to Buy Now', async () => {
    const customDocs = buildSeededRawDocs([
      {
        _id: '6760ffffffffffffffff0001',
        title: 'Rendered Custom Reiki Flow',
        category: 'Reiki',
        subcategory: 'Healing Services',
        description: 'Custom Reiki card from DB',
        duration: '50 Mins',
        level: 'Custom Level',
        features: ['First Highlight', 'Second Highlight', 'Third Highlight'],
        pricingMode: 'fixed',
        price: 6750,
        sortOrder: 999,
        isActive: true,
        createdAt: new Date(),
      },
      {
        _id: '6760ffffffffffffffff0002',
        title: 'Rendered Archived Reiki Hidden',
        category: 'Reiki',
        subcategory: 'Healing Services',
        description: 'Should not render when archived',
        duration: '30 Mins',
        level: 'Hidden',
        features: ['Never Visible'],
        pricingMode: 'fixed',
        price: 3000,
        sortOrder: 999,
        isActive: false,
        createdAt: new Date(),
      },
      {
        _id: '6760ffffffffffffffff0003',
        title: 'Rendered Custom Yoga Sanctuary',
        category: 'Yoga',
        subcategory: 'Holistic & Mindfulness',
        description: 'Custom Yoga card switched to fixed price renders Buy Now',
        duration: '60 Mins',
        level: 'Sanctuary',
        features: ['Mindful Breath', 'Gentle Flow'],
        pricingMode: 'fixed',
        price: 10000,
        sortOrder: 999,
        isActive: true,
        createdAt: new Date(),
      },
    ]);

    const reikiData = await getPublicServicesByCategory('Reiki', {
      connectDb: async () => undefined,
      findActiveByCategory: async (cat) =>
        customDocs.filter((doc) => doc.category === cat && doc.isActive === true),
    });
    const yogaData = await getPublicServicesByCategory('Yoga', {
      connectDb: async () => undefined,
      findActiveByCategory: async (cat) =>
        customDocs.filter((doc) => doc.category === cat && doc.isActive === true),
    });

    const reikiHtml = renderWithRouter(
      React.createElement(ReikiServicesShowcase, {
        initialData: reikiData,
        initialSubcategory: 'Healing Services',
      })
    );
    assert.ok(reikiHtml.includes('Rendered Custom Reiki Flow'));
    assert.ok(reikiHtml.includes('₹6,750'));
    assert.ok(!reikiHtml.includes('Rendered Archived Reiki Hidden'));
    assert.ok(!reikiHtml.includes('Rendered Custom Yoga Sanctuary'));

    const firstIdx = reikiHtml.indexOf('First Highlight');
    const secondIdx = reikiHtml.indexOf('Second Highlight');
    const thirdIdx = reikiHtml.indexOf('Third Highlight');
    assert.ok(firstIdx !== -1 && secondIdx > firstIdx && thirdIdx > secondIdx);

    const yogaHtml = renderWithRouter(
      React.createElement(YogaServicesShowcase, {
        initialData: yogaData,
        initialSubcategory: 'Holistic & Mindfulness',
      })
    );
    assert.ok(yogaHtml.includes('Rendered Custom Yoga Sanctuary'));
    assert.ok(yogaHtml.includes('₹10,000'));
    assert.ok(!yogaHtml.includes('Rendered Custom Reiki Flow'));
    assert.equal(countOccurrences(yogaHtml, '>Buy Now<'), 1);
    assert.equal(countOccurrences(yogaHtml, '>Contact for Details<'), 6);
  });

  it('3. Verifies Next.js dynamic opt-out directives, Navbar non-prefetch links, and Admin route revalidation', () => {
    const repoRoot = process.cwd();
    for (const rel of ['app/courses/page.tsx', 'app/Astrology/page.tsx', 'app/Yoga/page.tsx']) {
      const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
      assert.match(src, /export const dynamic\s*=\s*['"]force-dynamic['"]/);
      assert.match(src, /export const revalidate\s*=\s*0/);
      assert.match(src, /connection\(\)/);
    }

    const navSrc = fs.readFileSync(path.join(repoRoot, 'app/components/navbar.tsx'), 'utf8');
    assert.match(navSrc, /href="\/courses"[\s\S]*?prefetch=\{false\}/);
    assert.match(navSrc, /href="\/Yoga"[\s\S]*?prefetch=\{false\}/);
    assert.match(navSrc, /href="\/Astrology"[\s\S]*?prefetch=\{false\}/);

    const servicesSrc = fs.readFileSync(path.join(repoRoot, 'lib/services.ts'), 'utf8');
    assert.match(servicesSrc, /revalidatePublicServiceRoutes/);
  });

  it('4. Renders duration only under price and displays level badge only when level is non-empty', () => {
    const withLevelHtml = renderWithRouter(
      React.createElement(PublicServiceCard, {
        index: 0,
        service: {
          _id: '6760ffffffffffffffff0101',
          catalogId: null,
          title: 'Levelled Reiki Session',
          category: 'Reiki',
          subcategory: 'Healing Services',
          description: 'Guided healing support',
          duration: '7-Day Package',
          level: 'Practitioner',
          features: ['Feature One'],
          pricingMode: 'fixed',
          price: 14000,
          displayPrice: '₹14,000',
          sortOrder: 1,
        },
      })
    );

    assert.equal(countOccurrences(withLevelHtml, '7-Day Package'), 1);
    assert.equal(countOccurrences(withLevelHtml, 'Practitioner'), 1);
    assert.ok(withLevelHtml.includes('<svg'));

    const withoutLevelHtml = renderWithRouter(
      React.createElement(PublicServiceCard, {
        index: 0,
        service: {
          _id: '6760ffffffffffffffff0102',
          catalogId: null,
          title: 'No Level Reiki Session',
          category: 'Reiki',
          subcategory: 'Healing Services',
          description: 'Guided healing support',
          duration: '90 Mins',
          level: '   ',
          features: ['Feature One'],
          pricingMode: 'fixed',
          price: 5000,
          displayPrice: '₹5,000',
          sortOrder: 2,
        },
      })
    );

    assert.equal(countOccurrences(withoutLevelHtml, '90 Mins'), 1);
    assert.ok(!withoutLevelHtml.includes('bg-[#f6cf92]/45'));
    assert.ok(!withoutLevelHtml.includes('<svg'));

    const duplicateDurationAsLevelHtml = renderWithRouter(
      React.createElement(PublicServiceCard, {
        index: 0,
        service: {
          _id: '6760ffffffffffffffff0103',
          catalogId: null,
          title: 'Distance Reiki Healing',
          category: 'Reiki',
          subcategory: 'Healing Services',
          description: 'Via Zoom, phone, or Reiki grid',
          duration: 'Per Session',
          level: 'Per session',
          features: ['Remote healing'],
          pricingMode: 'fixed',
          price: 4000,
          displayPrice: '₹4,000',
          sortOrder: 3,
        },
      })
    );

    assert.equal(countOccurrences(duplicateDurationAsLevelHtml, 'Per Session'), 1);
    assert.equal(countOccurrences(duplicateDurationAsLevelHtml, 'Per session'), 0);
    assert.ok(!duplicateDurationAsLevelHtml.includes('bg-[#f6cf92]/45'));
    assert.ok(!duplicateDurationAsLevelHtml.includes('<svg'));

    const hrVariantDuplicateHtml = renderWithRouter(
      React.createElement(PublicServiceCard, {
        index: 0,
        service: {
          _id: '6760ffffffffffffffff0104',
          catalogId: null,
          title: 'Vedic Astrology Consultations',
          category: 'Astrology',
          subcategory: 'Core Consultations',
          description: 'Consultation',
          duration: '1 Hr Consultation',
          level: '1-hour consultation',
          features: ['Report'],
          pricingMode: 'fixed',
          price: 21000,
          displayPrice: '₹21,000',
          sortOrder: 4,
        },
      })
    );

    assert.equal(countOccurrences(hrVariantDuplicateHtml, '1 Hr Consultation'), 1);
    assert.equal(countOccurrences(hrVariantDuplicateHtml, '1-hour consultation'), 0);
    assert.ok(!hrVariantDuplicateHtml.includes('bg-[#f6cf92]/45'));

    const contactPerClassHtml = renderWithRouter(
      React.createElement(PublicServiceCard, {
        index: 0,
        service: {
          _id: '6760ffffffffffffffff0105',
          catalogId: null,
          title: 'Beginner Yoga Classes',
          category: 'Yoga',
          subcategory: 'Core Yoga Classes',
          description: 'Foundational poses',
          duration: 'Per Class',
          level: 'Beginner',
          features: ['Breathing'],
          pricingMode: 'contact',
          price: 0,
          displayPrice: 'Contact Us',
          sortOrder: 5,
        },
      })
    );
    assert.equal(countOccurrences(contactPerClassHtml, 'Per Class'), 0);
    assert.ok(contactPerClassHtml.includes('bg-[#f6cf92]/45'));
    assert.equal(countOccurrences(contactPerClassHtml, 'Beginner'), 2);

    const contactPerSessionHtml = renderWithRouter(
      React.createElement(PublicServiceCard, {
        index: 0,
        service: {
          _id: '6760ffffffffffffffff0106',
          catalogId: null,
          title: 'Hatha Yoga',
          category: 'Yoga',
          subcategory: 'Core Yoga Classes',
          description: 'Traditional balance',
          duration: 'Per Session',
          level: 'All levels',
          features: ['Alignment'],
          pricingMode: 'contact',
          price: 0,
          displayPrice: 'Contact Us',
          sortOrder: 6,
        },
      })
    );
    assert.equal(countOccurrences(contactPerSessionHtml, 'Per Session'), 0);
    assert.equal(countOccurrences(contactPerSessionHtml, 'All levels'), 1);

    const contactHoursKeptHtml = renderWithRouter(
      React.createElement(PublicServiceCard, {
        index: 0,
        service: {
          _id: '6760ffffffffffffffff0107',
          catalogId: null,
          title: 'Yoga Teacher Training (200 hours)',
          category: 'Yoga',
          subcategory: 'Retreats & Certifications',
          description: 'Foundational 200-hour YTT',
          duration: '200 Hours',
          level: 'Certification',
          features: ['Teaching methodology'],
          pricingMode: 'contact',
          price: 0,
          displayPrice: 'Contact Us',
          sortOrder: 7,
        },
      })
    );
    assert.equal(countOccurrences(contactHoursKeptHtml, '200 Hours'), 1);
  });
});
