import { describe, expect, it } from 'vitest';
import { extractSkillsFromText, normalizeSkill, normalizeSkills } from './skills.js';

describe('skills normalizer', () => {
  it('maps aliases', () => {
    expect(normalizeSkill('ReactJS')).toBe('react');
    expect(normalizeSkill('Node.js')).toBe('node');
    expect(normalizeSkill('GenAI')).toBe('generative ai');
    expect(normalizeSkill('LLMs')).toBe('llm');
  });
  it('dedupes and ignores junk', () => {
    expect(normalizeSkills(['React', 'reactjs', ' React.js ', 5, ''])).toEqual(['react']);
  });
  it('extracts from text', () => {
    const s = extractSkillsFromText('Built RAG pipelines with LangChain and PyTorch using Python.');
    expect(s).toEqual(expect.arrayContaining(['rag', 'langchain', 'pytorch', 'python']));
  });
});
