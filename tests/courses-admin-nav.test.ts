import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COURSE_CATEGORIES,
  courseMatchesCategory,
  courseMatchesSubcategory,
  getCourseCategoryBySlugOrLabel,
  getCourseSubcategoryByKeyOrTitle,
} from '../app/admin/Courses/categories';
import type { Product as AdminCourseItem } from '../app/types/product2';

const repoRoot = process.cwd();

function makeCourse(id: string, fields: string[]): AdminCourseItem {
  return {
    _id: id,
    title: `Course ${id}`,
    description: 'Description',
    imageUrls: [],
    originalPrice: 2000,
    discountedPrice: 1500,
    fields,
  };
}

describe('Admin Courses 3-Level Category -> Subcategory -> Courses Navigation', () => {
  it('exposes the three existing categories and their project-backed subcategories', () => {
    assert.deepEqual(
      COURSE_CATEGORIES.map((c) => c.label),
      ['Reiki', 'Astrology', 'Yoga']
    );

    const astrology = getCourseCategoryBySlugOrLabel('astrology');
    assert.ok(astrology);
    assert.equal(astrology.subcategories.length, 5);
    assert.ok(
      astrology.subcategories.some((s) => s.key === 'core' && s.title === 'Core Astrology Services')
    );

    const reiki = getCourseCategoryBySlugOrLabel('Reiki');
    assert.ok(reiki);
    assert.equal(reiki.subcategories.length, 5);
    assert.ok(
      reiki.subcategories.some((s) => s.key === 'training' && s.title === 'Reiki Training & Certification')
    );

    const yoga = getCourseCategoryBySlugOrLabel('yoga');
    assert.ok(yoga);
    assert.equal(yoga.subcategories.length, 6);
    assert.ok(
      yoga.subcategories.some((s) => s.key === 'core' && s.title === 'Core Yoga Teaching')
    );
  });

  it('strictly filters courses to the selected category and subcategory without cross-leaking', () => {
    const astrology = getCourseCategoryBySlugOrLabel('astrology')!;
    const coreAstrology = getCourseSubcategoryByKeyOrTitle(astrology, 'core')!;
    const specAstrology = getCourseSubcategoryByKeyOrTitle(astrology, 'specialized')!;

    const reiki = getCourseCategoryBySlugOrLabel('reiki')!;
    const reikiTraining = getCourseSubcategoryByKeyOrTitle(reiki, 'training')!;

    const courses: AdminCourseItem[] = [
      makeCourse('c1', ['Astrology', 'Core Astrology Services']),
      makeCourse('c2', ['Astrology', 'Specialized Astrology Services']),
      makeCourse('c3', ['Reiki', 'Reiki Training & Certification']),
      makeCourse('c4', ['Astrology']), // legacy category-only item without subcategory tag
    ];

    const matchingCoreAstrology = courses.filter(
      (c) => courseMatchesCategory(c, astrology.label) && courseMatchesSubcategory(c, coreAstrology)
    );
    assert.deepEqual(
      matchingCoreAstrology.map((c) => c._id),
      ['c1']
    );

    const matchingSpecAstrology = courses.filter(
      (c) => courseMatchesCategory(c, astrology.label) && courseMatchesSubcategory(c, specAstrology)
    );
    assert.deepEqual(
      matchingSpecAstrology.map((c) => c._id),
      ['c2']
    );

    const matchingReikiTraining = courses.filter(
      (c) => courseMatchesCategory(c, reiki.label) && courseMatchesSubcategory(c, reikiTraining)
    );
    assert.deepEqual(
      matchingReikiTraining.map((c) => c._id),
      ['c3']
    );
  });

  it('keeps Level 1 and Level 2 free of Add Course buttons and individual courses while preserving Level 3 management', () => {
    const level1Src = fs.readFileSync(
      path.join(repoRoot, 'app/admin/Courses/CourseCategoriesView.tsx'),
      'utf8'
    );
    assert.doesNotMatch(level1Src, /AddCourse|\+ Add Course/);
    assert.doesNotMatch(level1Src, /CourseCard/);
    assert.match(level1Src, /\/admin\/Courses\/\$\{category\.slug\}/);

    const level2Src = fs.readFileSync(
      path.join(repoRoot, 'app/admin/Courses/CourseSubcategoriesView.tsx'),
      'utf8'
    );
    assert.doesNotMatch(level2Src, /AddCourse|\+ Add Course/);
    assert.doesNotMatch(level2Src, /CourseCard/);
    assert.match(level2Src, /\/admin\/Courses\/\$\{category\.slug\}\/\$\{subcategory\.key\}/);
    assert.match(level2Src, /href="\/admin\/Courses"/);

    const level3Src = fs.readFileSync(
      path.join(repoRoot, 'app/admin/Courses/CourseSection.tsx'),
      'utf8'
    );
    assert.match(level3Src, /\+ Add Course/);
    assert.match(level3Src, /CourseCard/);
    assert.match(level3Src, /CourseForm/);
    assert.match(level3Src, /deleteAdminCourse/);
    assert.match(level3Src, /setAdminCourseArchiveState/);
  });
});
