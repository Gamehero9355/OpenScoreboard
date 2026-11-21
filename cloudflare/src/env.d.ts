/**
 * Local augmentation of the Wrangler-generated `Env` interface.
 *
 * The ingest token is a Worker secret in production (`wrangler secret put
 * INGEST_TOKEN`) and comes from `.dev.vars` for `wrangler dev`. It is never
 * declared in the Worker config and is never returned to a client.
 */
interface Env {
  INGEST_TOKEN?: string;
}
