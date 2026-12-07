import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { env } from '../env.js';
import { AppError, ah } from '../lib/errors.js';
import { detectFileKind, expectedParserInfo, extractText, parseResumeText, sanitizeFilename } from '../services/resumeParser.js';
import { getProfile, ProfileInput, saveProfile, latestEducation } from '../services/profile.js';
import { recomputeSoon } from '../services/matcher.js';
import { parserInfo } from '../services/llm/index.js';
import { runTask } from '../services/tasks.js';

export const profileRouter = Router();
export const resumeRouter = Router();

profileRouter.get('/', ah(async (_req, res) => { res.json({ profile: getProfile() }); }));
profileRouter.put('/', ah(async (req, res) => {
  const input = ProfileInput.parse(req.body);
  const p = saveProfile(input);
  recomputeSoon(); // profile changed -> re-rank
  res.json({ profile: p });
}));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

resumeRouter.post('/parse', upload.single('file'), ah(async (req, res) => {
  const f = req.file;
  if (!f) throw new AppError(400, 'NO_FILE', 'Attach a resume as multipart field "file"');
  const kind = detectFileKind(f.buffer, f.originalname);
  if (!kind) throw new AppError(415, 'BAD_FILE_TYPE', 'Only real PDF, DOCX or TXT files are accepted (file contents must match the extension)');
  fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
  const stored = `${Date.now()}-${sanitizeFilename(f.originalname)}`;
  const dest = path.resolve(env.UPLOAD_DIR, stored);
  if (!dest.startsWith(env.UPLOAD_DIR + path.sep)) throw new AppError(400, 'BAD_FILENAME', 'Invalid filename');
  fs.writeFileSync(dest, f.buffer);
  const buf = f.buffer;
  const parser = expectedParserInfo();
  const label = parserInfo().label;
  // Parsing can take a while with a local model, so it runs in the background: the user can browse other tabs meanwhile.
  const taskId = runTask('resume_parse', `Reading resume (${label})`, async (h) => {
    h.progress(0, 4, 'Extracting text from the file');
    const text = await extractText(buf, kind);
    h.progress(1, 4, `Reading your resume with ${label}`);
    const parsed = await parseResumeText(text, (m) => h.message(m));
    h.progress(3, 4, 'Preparing the review screen');
    const x = parsed.extracted;
    const edu = latestEducation(x.education);
    return {
      summary: 'Resume read. Open Onboarding to review it',
      result: {
        extracted: { ...x, college: edu?.school ?? '', degree: edu?.degree ?? '', grad_year: edu ? parseInt(edu.year, 10) || null : null, past_companies: [...new Set(x.experience.map((e) => e.company).filter(Boolean))] },
        resume_filename: stored, resume_text: parsed.resume_text, truncated: parsed.truncated, llm_used: parsed.llm_used, parser: parsed.parser, removed_ungrounded: parsed.removed_ungrounded, warning: parsed.warning ?? null,
      },
    };
  }, { total: 4 });
  res.status(202).json({ task_id: taskId, resume_filename: stored, parser });
}));
