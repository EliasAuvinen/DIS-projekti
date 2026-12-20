// Run by the one-shot `mongo-init` container (mongosh) against mongo-1.
//
// 1. Creates replica set rs0 (mongo-1 preferred primary, mongo-2 and mongo-3 secondaries).
//    Every catalogue document is stored on all three nodes (Part 1, section 3.4).
// 2. Creates the `titles` collection with a schema validator and the indexes the API needs.
//
// Input (env):  MONGO_REPLICA_SET (default "rs0"), MONGO_DB (default "nordflix")
// Output:       an initiated replica set and an indexed, validated `titles` collection.
// Safe to run again: every step checks whether it was already done.

const replicaSetName = process.env.MONGO_REPLICA_SET || 'rs0';
const databaseName = process.env.MONGO_DB || 'nordflix';

/**
 * Tells whether the replica set has been initiated on the node we are connected to.
 * Uses `hello` (never throws) instead of `rs.status()`: when mongosh runs a script file,
 * the NotYetInitialized error of `rs.status()` escapes a try/catch, so the first run crashed.
 * @returns true if the node already has a replica-set config (hello reports a setName)
 */
function isReplicaSetInitiated() {
  return Boolean(db.hello().setName);
}

if (!isReplicaSetInitiated()) {
  print(`Initiating replica set ${replicaSetName} ...`);
  rs.initiate({
    _id: replicaSetName,
    members: [
      { _id: 0, host: 'mongo-1:27017', priority: 2 },
      { _id: 1, host: 'mongo-2:27017', priority: 1 },
      { _id: 2, host: 'mongo-3:27017', priority: 1 },
    ],
  });
} else {
  print(`Replica set ${replicaSetName} already initiated.`);
}

// Wait until this node (mongo-1, highest priority) has become primary.
for (let attempt = 0; attempt < 60 && !db.hello().isWritablePrimary; attempt++) {
  sleep(1000);
}
if (!db.hello().isWritablePrimary) {
  throw new Error('mongo-1 did not become primary within 60 s');
}
print('Primary elected: ' + db.hello().primary);

const catalogue = db.getSiblingDB(databaseName);

// ------------------------------------------------------------------ titles collection
// One document per title (Part 1, section 3.2). Example:
// {
//   _id: "t-000123", slug: "frozen-lake", title: "Frozen Lake", type: "series",
//   description: "...", year: 2025, ageRating: 16, genres: ["Crime", "Drama"],
//   actors: ["..."], directors: ["..."], audioLanguages: ["fi", "en"], subtitleLanguages: ["fi", "sv", "en"],
//   durationMin: 52,                       // movies only
//   seasons: [{ season: 1, episodes: [{ episodeId: "t-000123-s1e1", episode: 1, title: "...",
//               durationMin: 52, video: { bucket: "media", key: "videos/..." } }] }],
//   video: { bucket: "media", key: "videos/clip-1.mp4" },   // movies only
//   artwork: { poster: "artwork/t-000123-poster.jpg", backdrop: "artwork/t-000123-backdrop.jpg" },
//   availability: [{ country: "FI", from: ISODate("2026-01-01"), until: ISODate("2028-12-31") }],
//   popularity: { FI: 87, SE: 40, NO: 12, DK: 5, IS: 0 },
//   status: "published", createdAt: ISODate(...), updatedAt: ISODate(...)
// }
const titleSchema = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['_id', 'title', 'type', 'genres', 'year', 'availability', 'status'],
    properties: {
      _id: { bsonType: 'string', pattern: '^t-[0-9]{6}$' },
      title: { bsonType: 'string', minLength: 1 },
      type: { enum: ['movie', 'series'] },
      year: { bsonType: 'int', minimum: 1900, maximum: 2100 },
      ageRating: { bsonType: 'int', minimum: 0, maximum: 18 },
      genres: { bsonType: 'array', minItems: 1, items: { bsonType: 'string' } },
      status: { enum: ['draft', 'published', 'withdrawn'] },
      availability: {
        bsonType: 'array',
        items: {
          bsonType: 'object',
          required: ['country', 'from'],
          properties: {
            country: { enum: ['FI', 'SE', 'NO', 'DK', 'IS'] },
            from: { bsonType: 'date' },
            until: { bsonType: ['date', 'null'] },
          },
        },
      },
    },
  },
};

const existing = catalogue.getCollectionNames();
if (!existing.includes('titles')) {
  catalogue.createCollection('titles', {
    validator: titleSchema,
    validationLevel: 'strict',
    writeConcern: { w: 'majority' },
  });
  print('Created collection titles.');
} else {
  catalogue.runCommand({ collMod: 'titles', validator: titleSchema, validationLevel: 'strict' });
  print('Updated validator of titles.');
}

const titles = catalogue.getCollection('titles');

// Search box (Fig 3): title weighs most, then actors.
titles.createIndex(
  { title: 'text', actors: 'text', directors: 'text', description: 'text' },
  { name: 'search_text', weights: { title: 10, actors: 5, directors: 3, description: 1 } },
);
// "Licensed in this country today" filter, used by every catalogue query.
titles.createIndex(
  { 'availability.country': 1, 'availability.from': 1, 'availability.until': 1 },
  { name: 'availability_country_window' },
);
// Filter chips: type, genre, year.
titles.createIndex({ type: 1, genres: 1, year: -1 }, { name: 'type_genre_year' });
titles.createIndex({ slug: 1 }, { name: 'slug_unique', unique: true, sparse: true });
// "Popular in <country>" rows.
for (const country of ['FI', 'SE', 'NO', 'DK', 'IS']) {
  titles.createIndex({ [`popularity.${country}`]: -1 }, { name: `popularity_${country}` });
}

print('Indexes on titles: ' + titles.getIndexes().map((index) => index.name).join(', '));
print('MongoDB init done.');
