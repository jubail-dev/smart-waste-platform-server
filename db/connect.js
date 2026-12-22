import mongoose from "mongoose";

// Cached on globalThis so warm Vercel Function instances reuse one connection
// promise instead of opening a new connection for every request.
const CACHE_KEY = "__smartWasteMongooseConnection";
const SERVER_SELECTION_TIMEOUT_MS = 5000;
const MAX_POOL_SIZE = 5;

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI;

  if (!uri || !uri.trim()) {
    throw new Error("MONGODB_URI is not configured");
  }

  let cache = globalThis[CACHE_KEY];

  // A resolved promise may point to a connection that MongoDB closed between
  // serverless requests; only reconnect once the previous attempt has settled.
  if (!cache || (cache.settled && mongoose.connection.readyState !== 1)) {
    mongoose.set("bufferCommands", false);

    const promise = mongoose.connect(uri.trim(), {
      serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
      maxPoolSize: MAX_POOL_SIZE,
    });

    cache = { promise, settled: false };
    globalThis[CACHE_KEY] = cache;

    promise.then(
      () => {
        cache.settled = true;
      },
      () => {
        cache.settled = true;
        if (globalThis[CACHE_KEY] === cache) {
          globalThis[CACHE_KEY] = null;
        }
      }
    );
  }

  try {
    await cache.promise;
  } catch {
    // Never surface driver errors that might contain connection details.
    throw new Error("MongoDB connection failed");
  }

  if (mongoose.connection.readyState !== 1) {
    throw new Error("MongoDB connection is not ready");
  }

  return mongoose.connection;
}
