import { BUILTIN_SCORE_CATALOG, type ScoreDifficultyLevel } from './score-catalog';
import { COURSES_CATALOG, findCourseLessonById, type CourseLessonItem, type CourseModule } from './courses';

export type CuratedLibraryFilter =
  | 'all'
  | 'favorites'
  | 'roman-1'
  | 'roman-2'
  | 'roman-3'
  | 'roman-4'
  | 'roman-5'
  | 'roman-adv'
  | 'custom';

export const ESSENTIAL_RAIL_IDS = [
  'builtin-moonlight-1',
  'builtin-clair-de-lune',
  'builtin-elise',
  'builtin-gymnopedie-1',
  'builtin-twinkle',
] as const;

export const CONCERT_RAIL_IDS = [
  'builtin-moonlight-3',
  'builtin-clair-de-lune',
  'builtin-alla-turca',
  'builtin-chopin-nocturne-eb',
  'builtin-moonlight-1',
] as const;

export interface MethodRailEntrySpec {
  courseId: string;
  lessonId: string;
  opusCode: string;
  accentHex: string;
}

export const METHOD_RAIL_SPECS: readonly MethodRailEntrySpec[] = [
  {
    courseId: 'course-beyer-101',
    lessonId: 'lesson-beyer-15',
    opusCode: 'OP.101-15',
    accentHex: '#3B6E8C',
  },
  {
    courseId: 'course-beyer-101',
    lessonId: 'lesson-beyer-66',
    opusCode: 'OP.101-66',
    accentHex: '#2E6F7E',
  },
  {
    courseId: 'course-czerny-velocity',
    lessonId: 'lesson-czerny-599-11',
    opusCode: 'OP.599-11',
    accentHex: '#B45309',
  },
  {
    courseId: 'course-burgmuller-lyric',
    lessonId: 'lesson-burgmuller-candeur',
    opusCode: 'OP.100-1',
    accentHex: '#9A3412',
  },
  {
    courseId: 'course-baroque-sonata',
    lessonId: 'lesson-bach-bwv847',
    opusCode: 'BWV 847',
    accentHex: '#C2410C',
  },
] as const;

export interface ResolvedMethodRailItem {
  course: CourseModule;
  lesson: CourseLessonItem;
  opusCode: string;
  accentHex: string;
}

export function buildEssentialRailItems() {
  const byId = new Map(BUILTIN_SCORE_CATALOG.map((item) => [item.id, item]));
  return ESSENTIAL_RAIL_IDS.map((id) => byId.get(id)).filter(
    (item): item is NonNullable<typeof item> => Boolean(item)
  );
}

export function buildConcertRailItems() {
  const byId = new Map(BUILTIN_SCORE_CATALOG.map((item) => [item.id, item]));
  return CONCERT_RAIL_IDS.map((id) => byId.get(id)).filter(
    (item): item is NonNullable<typeof item> => Boolean(item)
  );
}

export function buildMethodRailItems(): ResolvedMethodRailItem[] {
  const out: ResolvedMethodRailItem[] = [];
  for (const spec of METHOD_RAIL_SPECS) {
    const match = findCourseLessonById(spec.lessonId);
    if (match && match.course.id === spec.courseId) {
      out.push({
        course: match.course,
        lesson: match.lesson,
        opusCode: spec.opusCode,
        accentHex: spec.accentHex,
      });
    } else {
      const fallbackCourse = COURSES_CATALOG.find((c) => c.id === spec.courseId);
      const fallbackLesson = fallbackCourse?.lessons.find((l) => l.id === spec.lessonId);
      if (fallbackCourse && fallbackLesson) {
        out.push({
          course: fallbackCourse,
          lesson: fallbackLesson,
          opusCode: spec.opusCode,
          accentHex: spec.accentHex,
        });
      }
    }
  }
  return out;
}

export function matchesScoreFilter<
  T extends {
    id: string;
    sourceKind: 'builtin' | 'curriculum' | 'custom';
    difficultyLevel?: ScoreDifficultyLevel;
  },
>(item: T, filter: CuratedLibraryFilter, favoriteIds: ReadonlySet<string>): boolean {
  if (filter === 'all') return true;
  if (filter === 'favorites') return favoriteIds.has(item.id);
  if (filter === 'custom') return item.sourceKind === 'custom';
  if (filter === 'roman-adv') return (item.difficultyLevel ?? 0) >= 4;
  if (filter.startsWith('roman-')) {
    const targetLv = Number(filter.split('-')[1]);
    return item.difficultyLevel === targetLv;
  }
  return true;
}
