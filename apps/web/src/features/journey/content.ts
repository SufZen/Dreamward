// Only data crosses this boundary. No remote URLs, executable templates or coach fields.
export const curriculumVersion = '0.1';
export const maxPackBytes = 8 * 1024 * 1024;
export interface Lesson {
  day: number;
  title: string;
  principle: string;
  question: string;
  exercise: string;
  artifact: string;
  script?: string;
  prompt: string;
  practiceHint: string;
  example: string;
  dialogue?: string[];
}
export interface Opening {
  video: string;
  poster: string;
  he: string;
  en: string;
}
export interface Course {
  course: 'journey-21';
  version: typeof curriculumVersion;
  he: Lesson[];
  en: Lesson[];
  openings: Opening[];
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid journey file');
}

function record(value: unknown, fields: string[]): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every(field => fields.includes(field)));
}

function line(value: unknown) {
  check(typeof value === 'string' && value.trim() && value.length <= 5000);
}

export function parseCourse(text: string): Course {
  check(text.length <= maxPackBytes);
  const data: unknown = JSON.parse(text);
  record(data, ['course', 'version', 'he', 'en', 'openings']);
  check(data.course === 'journey-21' && data.version === curriculumVersion);
  const required = ['title', 'principle', 'question', 'exercise', 'artifact', 'prompt', 'practiceHint', 'example'];
  for (const days of [data.he, data.en]) {
    check(Array.isArray(days) && days.length === 21);
    days.forEach((day: unknown, index) => {
      record(day, ['day', 'script', 'dialogue', ...required]);
      check(day.day === index + 1);
      for (const key of required) line(day[key]);
      if (index < 3 || day.script !== undefined) line(day.script);
      if (day.dialogue !== undefined) {
        check(Array.isArray(day.dialogue) && day.dialogue.length > 0 && day.dialogue.length <= 12);
        day.dialogue.forEach(line);
      }
    });
  }
  check(Array.isArray(data.openings) && data.openings.length === 3);
  for (const item of data.openings as unknown[]) {
    record(item, ['video', 'poster', 'he', 'en']);
    check(typeof item.video === 'string' && /^GkXfo[A-Za-z0-9+/]*={0,2}$/.test(item.video));
    check(typeof item.poster === 'string' && /^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(item.poster));
    for (const vtt of [item.he, item.en]) {
      line(vtt);
      check(typeof vtt === 'string' && /^WEBVTT\r?\n/.test(vtt) && vtt.includes(' --> '));
    }
  }
  return data as unknown as Course;
}
