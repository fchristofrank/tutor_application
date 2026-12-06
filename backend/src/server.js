import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { Binary, ObjectId } from 'mongodb';
import { connect, collections } from './db.js';

const { JWT_SECRET, PORT = 3000, JWT_EXPIRES = '30d', TRUST_PROXY = '1', MAX_UPLOAD_MB = '8' } = process.env;
if (!JWT_SECRET || JWT_SECRET === 'change-me') {
  console.error('Set a real JWT_SECRET in .env');
  process.exit(1);
}

const app = express();
app.set('trust proxy', Number(TRUST_PROXY) || 0);
app.use(express.json({ limit: '100kb' }));

const origins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: (o, cb) => cb(null, !o || origins.includes(o)), maxAge: 86400 }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(MAX_UPLOAD_MB) * 1024 * 1024, files: 1 },
});

// ---------- helpers ----------
const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/; // Monday of the week, e.g. 2026-11-30
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const fail = (res, status, code, message) => res.status(status).json({ code, message });
const oid = (s) => (ObjectId.isValid(s) ? new ObjectId(s) : null);
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const publicReview = (d) => ({
  id: String(d._id),
  week: d.week,
  studentUsername: d.studentUsername,
  studentName: d.studentName || d.studentUsername,
  className: d.className || '',
  text: d.text,
  studentUserId: d.studentUserId ? String(d.studentUserId) : null,
  status: d.status,
  source: d.source || 'ocr',
  publishedAt: d.publishedAt || null,
});

// ---------- auth ----------
const auth = (role) =>
  wrap(async (req, res, next) => {
    const raw = (req.headers.authorization || '').replace(/^Bearer /, '');
    let payload;
    try {
      payload = jwt.verify(raw, JWT_SECRET);
    } catch {
      return fail(res, 401, 'AUTH', 'Please log in again.');
    }
    const user = await collections().login.findOne({ _id: oid(payload.sub) });
    // tokenVersion changes whenever the admin resets a password, which logs the old phone out.
    if (!user || (user.tokenVersion || 0) !== (payload.tv || 0)) {
      return fail(res, 401, 'AUTH', 'Please log in again.');
    }
    if (role && user.role !== role) return fail(res, 403, 'ROLE', 'This account cannot do that.');
    req.user = { id: user._id, role: user.role, displayName: user.displayName || user.username };
    next();
  });

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) =>
    fail(res, 429, 'RATE', 'Too many tries. Please wait 15 minutes and try again.'),
});

app.get('/health', (req, res) => res.json({ ok: true }));

app.post(
  '/api/auth/login',
  loginLimiter,
  wrap(async (req, res) => {
    const username = clean(req.body?.username, 60).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const user = username && (await collections().login.findOne({ username }));
    // Always run bcrypt so response time does not reveal whether the username exists.
    const hash = user?.passwordHash || '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali';
    const ok = await bcrypt.compare(password, hash);
    if (!user || !ok) return fail(res, 401, 'BAD_LOGIN', 'Wrong username or password.');
    const token = jwt.sign({ sub: String(user._id), role: user.role, tv: user.tokenVersion || 0 }, JWT_SECRET, {
      expiresIn: JWT_EXPIRES,
    });
    res.json({ token, user: { id: String(user._id), role: user.role, name: user.displayName || user.username } });
  })
);

app.get('/api/me', auth(), (req, res) =>
  res.json({ id: String(req.user.id), role: req.user.role, name: req.user.displayName })
);

// ---------- tutor ----------
const tutor = express.Router();
tutor.use(auth('tutor'));

// Upload one photo. clientId makes retries safe: the same photo is never stored twice.
tutor.post(
  '/images',
  (req, res, next) =>
    upload.single('photo')(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') return fail(res, 413, 'TOO_BIG', 'That photo is too large.');
      return fail(res, 400, 'UPLOAD', 'The photo could not be read.');
    }),
  wrap(async (req, res) => {
    const week = clean(req.body?.week, 10);
    const clientId = clean(req.body?.clientId, 80);
    if (!WEEK_RE.test(week)) return fail(res, 400, 'WEEK', 'Please choose a week.');
    if (!clientId || !req.file) return fail(res, 400, 'UPLOAD', 'No photo received.');
    if (!/^image\/(jpeg|png|webp)$/.test(req.file.mimetype)) {
      return fail(res, 400, 'TYPE', 'Only photos can be sent.');
    }
    const col = collections().tutor;
    const existing = await col.findOne({ tutorId: req.user.id, clientId }, { projection: { _id: 1 } });
    if (existing) return res.json({ ok: true, duplicate: true });
    try {
      await col.insertOne({
        tutorId: req.user.id,
        clientId,
        week,
        status: 'pending',
        mime: req.file.mimetype,
        size: req.file.size,
        data: new Binary(req.file.buffer),
        createdAt: new Date(),
      });
    } catch (e) {
      if (e.code === 11000) return res.json({ ok: true, duplicate: true }); // double-tap race
      throw e;
    }
    res.json({ ok: true });
  })
);

// Counts per week for the home/review screens.
tutor.get(
  '/summary',
  wrap(async (req, res) => {
    const { student, tutor: tutorPhotos } = collections();
    const [photoRows, reviewRows] = await Promise.all([
      tutorPhotos.aggregate([
        { $match: { tutorId: req.user.id, status: 'pending' } },
        { $group: { _id: '$week', n: { $sum: 1 } } },
      ]).toArray(),
      student.aggregate([
        { $match: { tutorId: req.user.id } },
        { $group: { _id: { week: '$week', status: '$status' }, n: { $sum: 1 } } },
      ]).toArray(),
    ]);
    const weeks = {};
    for (const r of photoRows) {
      (weeks[r._id] ||= { week: r._id, photosWaiting: 0, drafts: 0, published: 0 }).photosWaiting += r.n;
    }
    for (const r of reviewRows) {
      const w = (weeks[r._id.week] ||= { week: r._id.week, photosWaiting: 0, drafts: 0, published: 0 });
      if (r._id.status === 'published') w.published += r.n;
      else w.drafts += r.n;
    }
    res.json({ weeks: Object.values(weeks).sort((a, b) => b.week.localeCompare(a.week)) });
  })
);

tutor.get(
  '/students',
  wrap(async (req, res) => {
    const list = await collections().login
      .find({ role: 'student' }, { projection: { displayName: 1, username: 1 } })
      .sort({ displayName: 1 })
      .toArray();
    res.json({ students: list.map((u) => ({ id: String(u._id), name: u.displayName || u.username, username: u.username })) });
  })
);

tutor.get(
  '/reviews',
  wrap(async (req, res) => {
    const week = clean(req.query.week, 10);
    if (!WEEK_RE.test(week)) return fail(res, 400, 'WEEK', 'Please choose a week.');
    const docs = await collections().student
      .find({ tutorId: req.user.id, week })
      .sort({ studentUsername: 1, _id: 1 })
      .toArray();
    res.json({ reviews: docs.map(publicReview) });
  })
);

async function readReviewBody(body, res) {
  let studentUsername = clean(body?.studentUsername || body?.studentName, 60).toLowerCase();
  const text = clean(body?.text, 5000);
  const className = clean(body?.className, 60);
  if (!className) return void fail(res, 400, 'CLASS', 'Please type the student class or grade.');
  if (!text) return void fail(res, 400, 'TEXT', 'The review is empty. Please type something.');
  let studentUserId = null;
  let studentName = studentUsername;
  if (body?.studentUserId) {
    const id = oid(body.studentUserId);
    const stu = id && (await collections().login.findOne({ _id: id, role: 'student' }, { projection: { _id: 1, username: 1, displayName: 1 } }));
    if (!stu) return void fail(res, 400, 'STUDENT', 'That student account was not found.');
    if (studentUsername && studentUsername !== stu.username) {
      return void fail(res, 400, 'STUDENT', 'The username does not match the selected student account.');
    }
    studentUserId = stu._id;
    studentUsername = stu.username;
    studentName = stu.displayName || stu.username;
  }
  if (!studentUsername) return void fail(res, 400, 'USERNAME', 'Please type the student username.');
  return { studentUsername, studentName, className, text, studentUserId };
}

tutor.post(
  '/reviews',
  wrap(async (req, res) => {
    const week = clean(req.body?.week, 10);
    if (!WEEK_RE.test(week)) return fail(res, 400, 'WEEK', 'Please choose a week.');
    const fields = await readReviewBody(req.body, res);
    if (!fields) return;
    const doc = { tutorId: req.user.id, week, status: 'draft', source: 'manual', createdAt: new Date(), ...fields };
    const r = await collections().student.insertOne(doc);
    res.status(201).json({ review: publicReview({ ...doc, _id: r.insertedId }) });
  })
);

tutor.put(
  '/reviews/:id',
  wrap(async (req, res) => {
    const id = oid(req.params.id);
    if (!id) return fail(res, 404, 'NOT_FOUND', 'Review not found.');
    const fields = await readReviewBody(req.body, res);
    if (!fields) return;
    const r = await collections().student.findOneAndUpdate(
      { _id: id, tutorId: req.user.id },
      { $set: { ...fields, editedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!r) return fail(res, 404, 'NOT_FOUND', 'Review not found.');
    res.json({ review: publicReview(r) });
  })
);

tutor.delete(
  '/reviews/:id',
  wrap(async (req, res) => {
    const id = oid(req.params.id);
    const r = id && (await collections().student.deleteOne({ _id: id, tutorId: req.user.id }));
    if (!r?.deletedCount) return fail(res, 404, 'NOT_FOUND', 'Review not found.');
    res.json({ ok: true });
  })
);

// Publish every draft of the week. Refuses if any draft has no student account yet,
// because an unassigned review would never be seen by anyone.
tutor.post(
  '/weeks/:week/publish',
  wrap(async (req, res) => {
    const week = req.params.week;
    if (!WEEK_RE.test(week)) return fail(res, 400, 'WEEK', 'Please choose a week.');
    const col = collections().student;
    const base = { tutorId: req.user.id, week, status: 'draft' };
    const missingClass = await col.countDocuments({ ...base, className: { $in: ['', null] } });
    if (missingClass) {
      return res.status(409).json({
        code: 'NEEDS_CLASS',
        count: missingClass,
        message: `${missingClass} review(s) have no class or grade. Please enter it before sending.`,
      });
    }
    const missing = await col.countDocuments({ ...base, studentUserId: null });
    if (missing) {
      return res.status(409).json({
        code: 'NEEDS_STUDENT',
        count: missing,
        message: `${missing} review(s) have no student account. Please pick a student for each one.`,
      });
    }
    const r = await col.updateMany(base, { $set: { status: 'published', publishedAt: new Date() } });
    res.json({ published: r.modifiedCount });
  })
);
app.use('/api/tutor', tutor);

// ---------- student ----------
// Cursor = "<week>|<id>". `before` pages to older weeks, `after` fetches newer ones (pull-to-refresh).
function parseCursor(c) {
  const [week, id] = String(c || '').split('|');
  return WEEK_RE.test(week) && oid(id) ? { week, id: oid(id) } : null;
}

app.get(
  '/api/student/reviews',
  auth('student'),
  wrap(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 8, 1), 30);
    const q = { status: 'published', studentUserId: req.user.id };
    const before = parseCursor(req.query.before);
    const after = parseCursor(req.query.after);
    let sort = { week: -1, _id: -1 };
    if (before) {
      q.$or = [{ week: { $lt: before.week } }, { week: before.week, _id: { $lt: before.id } }];
    } else if (after) {
      q.$or = [{ week: { $gt: after.week } }, { week: after.week, _id: { $gt: after.id } }];
      sort = { week: 1, _id: 1 };
    }
    let docs = await collections().student.find(q).sort(sort).limit(limit + 1).toArray();
    const hasMore = docs.length > limit;
    docs = docs.slice(0, limit);
    if (after) docs.reverse();
    res.json({
      items: docs.map((d) => ({ ...publicReview(d), cursor: `${d.week}|${d._id}` })),
      hasMore,
    });
  })
);

// ---------- errors ----------
app.use('/api', (req, res) => fail(res, 404, 'NOT_FOUND', 'Not found.'));
app.use((err, req, res, next) => {
  console.error(err);
  fail(res, 500, 'SERVER', 'Something went wrong on our side. Please try again in a minute.');
});

connect()
  .then(() => app.listen(PORT, () => console.log(`API listening on :${PORT}`)))
  .catch((e) => {
    console.error('Startup failed:', e.message);
    process.exit(1);
  });
