import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

// Object storage through signed links (CW-ADR-027): the browser sends and reads the file directly,
// the API never handles the bytes, and the R2 keys never leave the server. The content type and
// the exact size are part of the signature, so R2 refuses any other file.

export type ObjectStorage = {
  signPut(key: string, contentType: string, sizeBytes: number): Promise<string>
  signGet(key: string): Promise<string>
}

export type StorageSettings = {
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

const PUT_SECONDS = 10 * 60
const GET_SECONDS = 5 * 60

export function createS3Storage(settings: StorageSettings): ObjectStorage {
  const client = new S3Client({
    endpoint: settings.endpoint,
    region: settings.region,
    credentials: { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey },
    forcePathStyle: true,
  })
  return {
    signPut: (key, contentType, sizeBytes) =>
      getSignedUrl(
        client,
        new PutObjectCommand({ Bucket: settings.bucket, Key: key, ContentType: contentType, ContentLength: sizeBytes }),
        { expiresIn: PUT_SECONDS, signableHeaders: new Set(['content-type', 'content-length']) },
      ),
    signGet: (key) => getSignedUrl(client, new GetObjectCommand({ Bucket: settings.bucket, Key: key }), { expiresIn: GET_SECONDS }),
  }
}

/**
 * Where the client app keeps a client's photo and its thumbnail (their `photoKeys` in apps/api/src/storage/mediaStorage.ts:
 * `meals/<user id>/<media id>.jpg` and `-thumb.jpg`, in a private bucket). Both ids must be UUIDs, so no key can leave
 * that folder; the key is never returned to a browser, only a link signed for a few minutes.
 */
export function clientPhotoKeys(userId: string, mediaId: string): [photo: string, thumbnail: string] {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  if (!uuid.test(userId) || !uuid.test(mediaId)) throw new Error('not a photo id')
  const base = `meals/${userId}/${mediaId}`
  return [`${base}.jpg`, `${base}-thumb.jpg`]
}
/** How long a signed link to a client's photo works, in seconds (storage.ts signGet). */
export const PHOTO_LINK_SECONDS = GET_SECONDS

/** Keys are made of ids only, never names or emails. */
export const avatarKey = (userId: string) => `coach-members/${userId}/avatar.jpg`
export const MAX_AVATAR_BYTES = 1024 * 1024
