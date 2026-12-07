export type JobCategory = 'ai_ml' | 'backend' | 'frontend' | 'fullstack' | 'data' | 'devops' | 'mobile' | 'other';
export type RoleCategory = 'engineer' | 'eng_manager' | 'founder_cto' | 'recruiter' | 'other';

const NON_TECH =
  /\b(sales|marketing|account (executive|manager)|recruit\w*|talent|hr\b|human resources|finance|legal|counsel|accountant|customer (success|support)|support specialist|content writer|copywriter|business development|office manager|admin\w*|social media|seo|designer|product manager|program manager|operations manager)\b/i;
const TECH =
  /\b(engineer\w*|developer|sde|swe|programmer|architect|devops|sre|data scientist|research scientist|applied scientist|machine learning|ml|ai|genai|llm|nlp|full[- ]?stack|back[- ]?end|front[- ]?end|android|ios|mobile|platform|security|analytics engineer|data analyst|sdet|qa automation)\b/i;
const SALES_ENG = /\b(sales|solutions?|support|customer|field|pre-?sales)\s+engineer/i;

export function classifyJobTitle(title: string): JobCategory | null {
  const t = (title ?? '').trim();
  if (!t || t.length > 140) return null;
  if (SALES_ENG.test(t)) return null;
  if (NON_TECH.test(t) && !/\b(engineer|developer)\b/i.test(t)) return null;
  if (!TECH.test(t)) return null;
  if (/\b(machine learning|ml|ai|genai|llm|nlp|data scientist|research scientist|applied scientist|computer vision)\b/i.test(t)) return 'ai_ml';
  if (/\b(data engineer|analytics engineer|data analyst|etl|data platform)\b/i.test(t)) return 'data';
  if (/\b(devops|sre|site reliability|infrastructure|cloud|security|platform engineer)\b/i.test(t)) return 'devops';
  if (/\b(android|ios|mobile|react native|flutter)\b/i.test(t)) return 'mobile';
  if (/\bfull[- ]?stack\b/i.test(t)) return 'fullstack';
  if (/\bfront[- ]?end\b/i.test(t)) return 'frontend';
  if (/\bback[- ]?end\b/i.test(t)) return 'backend';
  return 'other';
}

export function classifyPersonRole(title?: string | null): RoleCategory {
  const t = (title ?? '').toLowerCase();
  if (!t) return 'other';
  if (/\b(founder|co-?founder|cto|chief technology|ceo|chief executive)\b/.test(t)) return 'founder_cto';
  if (/\b(recruit\w*|talent acquisition|talent partner|sourcer|technical hiring)\b/.test(t)) return 'recruiter';
  if (/(engineering manager|head of (engineering|ai|data|platform)|vp[, ]+(of )?engineering|director[^,]*engineering|engineering lead|tech(nical)? lead manager|\bem\b|staff engineering manager)/.test(t)) return 'eng_manager';
  if (/\b(engineer\w*|developer|sde|scientist|architect|researcher|programmer|member of technical staff|mts|swe)\b/.test(t)) return 'engineer';
  return 'other';
}
