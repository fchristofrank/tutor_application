import { MongoClient } from 'mongodb';

// One collection, documents separated by a `kind` field: user | image | rawtext | review.
let client;
let col;

export async function connect() {
  if (col) return col;
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.includes('<DB_PASSWORD>')) throw new Error('MONGODB_URI is not set in .env');
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  col = client
    .db(process.env.MONGODB_DB || 'Tutorial')
    .collection(process.env.MONGODB_COLLECTION || 'FranklinClasses');

  await col.createIndex(
    { username: 1 },
    { unique: true, partialFilterExpression: { kind: 'user' }, name: 'user_username' }
  );
  await col.createIndex(
    { tutorId: 1, clientId: 1 },
    { unique: true, partialFilterExpression: { kind: 'image' }, name: 'image_client' }
  );
  await col.createIndex({ kind: 1, week: 1 }, { name: 'kind_week' });
  await col.createIndex(
    { studentUserId: 1, week: -1, _id: -1 },
    { partialFilterExpression: { kind: 'review' }, name: 'review_student_feed' }
  );
  return col;
}

export function collection() {
  if (!col) throw new Error('Database not connected');
  return col;
}
