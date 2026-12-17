// Phase 8 (study assignment by SKILL GROUP, Kamakshi 2026-12-17): related skills always go to the same arm.
// A fixed list of categories with the canonical skills (after the Module 2 alias map) they contain.
// Skills are listed as canonicalSkill() returns them (".NET" -> "net"). Skills not listed are put into ONE of these categories by a cached lite call (services/teach/taxonomy.js);
// "other" is a group of its own per skill. The category is stored with each assignment, so editing this list
// later never moves an assigned skill. Bump TAXONOMY_VERSION when editing.
export const TAXONOMY_VERSION = 't1';

export const CATEGORIES = {
  'web-frontend': ['javascript', 'typescript', 'html', 'css', 'react', 'angular', 'vue', 'next.js', 'redux', 'tailwind css', 'tailwind', 'jquery', 'sass', 'bootstrap', 'web accessibility', 'responsive design', 'dom'],
  backend: ['node.js', 'express.js', 'rest api', 'graphql', 'django', 'flask', 'fastapi', 'spring boot', 'spring', 'microservices', 'api design', 'asp.net', 'net', 'php', 'laravel', 'ruby on rails', 'websockets'],
  databases: ['sql', 'mysql', 'postgresql', 'mongodb', 'redis', 'database management systems', 'relational databases', 'database design', 'nosql', 'sqlite', 'oracle database', 'mongoose', 'orm'],
  'devops-cloud': ['docker', 'kubernetes', 'aws', 'azure', 'google cloud', 'ci/cd', 'linux', 'terraform', 'jenkins', 'github actions', 'nginx', 'cloud computing', 'shell scripting', 'bash', 'monitoring'],
  'version-control': ['git', 'version control'],
  'programming-languages': ['python', 'java', 'c', 'c++', 'c#', 'go', 'rust', 'kotlin', 'swift', 'scala', 'ruby'],
  'cs-fundamentals': ['data structures and algorithms', 'object-oriented programming', 'operating systems', 'computer networks', 'system design', 'design patterns', 'algorithms', 'computer architecture', 'concurrency', 'multithreading'],
  'data-ml': ['machine learning', 'deep learning', 'artificial intelligence', 'pandas', 'numpy', 'statistics', 'data analysis', 'natural language processing', 'computer vision', 'tensorflow', 'pytorch', 'scikit-learn', 'data visualization', 'power bi', 'tableau', 'excel'],
  security: ['authentication', 'authorization', 'oauth', 'oauth 2.0', 'jwt', 'web security', 'cybersecurity', 'encryption', 'owasp'],
  testing: ['unit testing', 'testing', 'jest', 'selenium', 'mocha', 'cypress', 'test-driven development', 'junit', 'pytest'],
  mobile: ['android', 'ios', 'flutter', 'react native', 'mobile development'],
  other: [],
};
export const CATEGORY_IDS = Object.keys(CATEGORIES);

const BY_SKILL = new Map(Object.entries(CATEGORIES).flatMap(([cat, skills]) => skills.map((s) => [s, cat])));

/** Category of a canonical skill from the fixed list, or null if the list does not name it */
export const listedCategory = (canonical) => BY_SKILL.get(canonical) || null;

/** The randomisation unit: the category, except "other", which is one group per skill */
export const groupOf = (category, canonical) => (category === 'other' ? `other:${canonical}` : category);
