/**
 * MinIO access for videos and artwork (Part 1, sections 3.4, 4.2 and 5.3).
 *
 * - minio-a is the main site; a replication rule copies every object to minio-b.
 * - The browser never gets MinIO credentials: the backend hands out presigned GET URLs that
 *   expire after PRESIGNED_URL_TTL_SECONDS ("signed, expiring video links").
 * - If minio-a is down, URLs are signed for minio-b instead (failover).
 *
 * Presigned URLs are signed for a specific host, so they are created with clients pointing at the
 * PUBLIC URL of each site, while uploads and health checks use the internal Docker URL.
 */
import * as Minio from 'minio';
import { config } from '../config.js';
import { recordServedBy } from '../requestContext.js';

/** Fixed region: lets minio-js sign URLs locally without asking the server for the bucket region. */
const REGION = 'us-east-1';

interface Site {
  name: 'minio-a' | 'minio-b';
  internal: Minio.Client;
  public: Minio.Client;
}

/**
 * Creates a MinIO client from a URL such as "http://minio-a:9000".
 * @param url - endpoint URL (http or https, optional port)
 */
function clientFor(url: string): Minio.Client {
  const parsed = new URL(url);
  const useSSL = parsed.protocol === 'https:';
  return new Minio.Client({
    endPoint: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : useSSL ? 443 : 80,
    useSSL,
    accessKey: config.MINIO_ROOT_USER,
    secretKey: config.MINIO_ROOT_PASSWORD,
    region: REGION,
    pathStyle: true,
  });
}

const sites: Site[] = [
  { name: 'minio-a', internal: clientFor(config.MINIO_A_URL), public: clientFor(config.MINIO_A_PUBLIC_URL) },
  { name: 'minio-b', internal: clientFor(config.MINIO_B_URL), public: clientFor(config.MINIO_B_PUBLIC_URL) },
];

/** Health results are cached briefly so not every playback start pings MinIO. */
const HEALTH_CACHE_MS = 5000;
const healthCache = new Map<string, { healthy: boolean; checkedAt: number }>();

/**
 * Checks whether a site answers (bucket exists, within 1.5 s). Cached for a few seconds.
 * @returns true if the site is usable
 */
async function isHealthy(site: Site): Promise<boolean> {
  const cached = healthCache.get(site.name);
  if (cached && Date.now() - cached.checkedAt < HEALTH_CACHE_MS) return cached.healthy;
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500));
  const check = site.internal.bucketExists(config.MINIO_BUCKET).catch(() => false);
  const healthy = await Promise.race([check, timeout]);
  healthCache.set(site.name, { healthy, checkedAt: Date.now() });
  return healthy;
}

/** Compare a seeded file on both sites to show whether the copy reached minio-b. */
export async function minioStatus() {
  const checks = await Promise.all(sites.map(async (site) => {
    const up = await isHealthy(site);
    const file = up
      ? await site.internal.statObject(config.MINIO_BUCKET, 'videos/episode-45min.mp4').catch(() => null)
      : null;
    return { name: site.name, up, etag: file?.etag };
  }));
  const [a, b] = checks;
  const match = a?.etag && b?.etag && a.etag === b.etag;
  return checks.map(({ name, up, etag }) => {
    let detail = 'Sample present, copy unverified';
    if (!up) detail = 'Bucket unavailable';
    else if (!etag) detail = 'Sample episode missing';
    else if (match) detail = 'Sample episode matches on both sites';
    return { name, up, detail };
  });
}

/**
 * Creates a presigned, expiring GET URL for an object, preferring minio-a and falling back to minio-b.
 * @param key - object key inside the bucket, e.g. "videos/episode-45.mp4"
 * @param bucket - bucket name (defaults to MINIO_BUCKET)
 * @returns the URL, which site signed it, and when it expires
 */
export async function presignedGetUrl(
  key: string,
  bucket: string = config.MINIO_BUCKET,
): Promise<{ url: string; site: Site['name']; expiresAt: Date }> {
  for (const site of sites) {
    if (await isHealthy(site)) {
      const url = await site.public.presignedGetObject(bucket, key, config.PRESIGNED_URL_TTL_SECONDS);
      recordServedBy(site.name);
      return { url, site: site.name, expiresAt: new Date(Date.now() + config.PRESIGNED_URL_TTL_SECONDS * 1000) };
    }
  }
  throw new Error('No MinIO site is reachable');
}

/**
 * Uploads a local file to the main site (minio-a); replication copies it to minio-b.
 * @param key - object key to create or overwrite
 * @param filePath - local file to upload
 * @param contentType - MIME type, e.g. "video/mp4"
 */
export async function uploadFile(key: string, filePath: string, contentType: string): Promise<void> {
  await sites[0]!.internal.fPutObject(config.MINIO_BUCKET, key, filePath, { 'Content-Type': contentType });
}

/**
 * Uploads an in-memory object to the main site (minio-a).
 * @param key - object key to create or overwrite
 * @param body - content
 * @param contentType - MIME type, e.g. "image/svg+xml"
 */
export async function uploadBuffer(key: string, body: Buffer, contentType: string): Promise<void> {
  await sites[0]!.internal.putObject(config.MINIO_BUCKET, key, body, body.length, { 'Content-Type': contentType });
}

/**
 * Checks whether an object already exists on the main site (used to skip re-uploading videos).
 * @param key - object key
 */
export async function objectExists(key: string): Promise<boolean> {
  try {
    await sites[0]!.internal.statObject(config.MINIO_BUCKET, key);
    return true;
  } catch {
    return false;
  }
}
