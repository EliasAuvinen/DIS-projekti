/**
 * MongoDB catalogue access (Part 1, sections 3.2-3.4).
 *
 * One shared catalogue for all countries, stored on replica set rs0 (3 copies).
 * Reads use readPreference "nearest" (any healthy member); writes wait for a majority.
 * The driver follows primary elections by itself, so stopping mongo-1 only causes a short pause.
 */
import { MongoClient, type Collection, type Db } from 'mongodb';
import { config } from '../config.js';
import { recordServedBy } from '../requestContext.js';
import type { TitleDocument } from '../types/catalogue.js';

const client = new MongoClient(config.MONGO_URL, {
  readPreference: 'nearest',
  writeConcern: { w: 'majority' },
  serverSelectionTimeoutMS: 5000,
  monitorCommands: true, // needed to report which member answered (X-Served-By)
});

// Record the member that answered each command. Events fire inside the operation's async
// context, so recordServedBy attributes them to the right HTTP request.
client.on('commandSucceeded', (event) => {
  recordServedBy(event.address.split(':')[0] ?? event.address);
});

let connected: Promise<MongoClient> | null = null;

/**
 * Connects once (lazily) and returns the catalogue database.
 * @returns the `nordflix` database handle
 */
export async function catalogueDb(): Promise<Db> {
  connected ??= client.connect().catch((error) => {
    connected = null;
    throw error;
  });
  return (await connected).db(config.MONGO_DB);
}

/** @returns the `titles` collection (one document per movie or series). */
export async function titlesCollection(): Promise<Collection<TitleDocument>> {
  return (await catalogueDb()).collection<TitleDocument>('titles');
}

/** Closes the connection (graceful shutdown, end of seed). */
export async function closeMongo(): Promise<void> {
  if (connected) await client.close();
  connected = null;
}
