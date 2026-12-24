import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

describe('CH-29C Homepage Offerings Cards', () => {
  it('renders permanently visible clickable cards linking to approved destinations without Learn More buttons', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'app', 'components', 'offerings.tsx'),
      'utf8'
    );

    // Three required cards and destinations
    assert.match(src, /title:\s*'Celestials Academy'[\s\S]*href:\s*'\/courses'/);
    assert.match(src, /title:\s*'Community'[\s\S]*href:\s*'\/about'/);
    assert.match(src, /title:\s*'Corporate'[\s\S]*href:\s*'\/ContactUs'/);

    // Entire card wrapped in Next.js Link
    assert.match(src, /import Link from ["']next\/link["']/);
    assert.match(src, /<Link\s+href=\{href\}/);

    // Descriptions visible permanently; Learn More and hover-only reveal removed
    assert.doesNotMatch(src, /Learn more/i);
    assert.doesNotMatch(src, /max-h-0\s+opacity-0/);
    assert.doesNotMatch(src, /onMouseEnter|onMouseLeave/);

    // Main Reiki/Astrology/Yoga carousel and Explore navigation preserved
    assert.match(src, /route:\s*"\/courses"/);
    assert.match(src, /route:\s*"\/Astrology"/);
    assert.match(src, /route:\s*"\/Yoga"/);
    assert.match(src, /router\.push\(products\[activeIndex\]\.route\)/);
  });
});
