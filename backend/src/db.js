import { MongoClient } from 'mongodb';

let client;
let cols;

export async function connect() {
  if (cols) return cols;
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.includes('<DB_PASSWORD>')) throw new Error('MONGODB_URI is not set in .env');
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'Tutorial');
  cols = {
    login: db.collection(process.env.MONGODB_LOGIN_COLLECTION || 'login'),
    student: db.collection(process.env.MONGODB_STUDENT_COLLECTION || 'student'),
    tutor: db.collection(process.env.MONGODB_TUTOR_COLLECTION || 'tutor'),
  };

  await cols.login.createIndex({ username: 1 }, { unique: true, name: 'login_username' });
  await cols.tutor.createIndex({ tutorId: 1, clientId: 1 }, { unique: true, name: 'tutor_client' });
  await cols.tutor.createIndex({ status: 1, week: 1 }, { name: 'tutor_status_week' });
  await cols.student.createIndex(
    { studentUserId: 1, week: -1, _id: -1 },
    { name: 'student_feed' }
  );
  await cols.student.createIndex({ tutorId: 1, week: 1, status: 1 }, { name: 'student_tutor_week' });
  await cols.student.createIndex(
    { sourceImageId: 1, sourceReviewIndex: 1 },
    {
      unique: true,
      partialFilterExpression: { sourceImageId: { $exists: true } },
      name: 'student_ocr_source',
    }
  );
  return cols;
}

export function collections() {
  if (!cols) throw new Error('Database not connected');
  return cols;
}
