const { findMongoEnv, getMongoDb, getKvConfig, getStorageMode, sendJson } = require("./_lib");

module.exports = async function handler(req, res) {
  const mongo = findMongoEnv();
  const storage = getStorageMode();
  const result = {
    ok: true,
    storage,
    hasMongoEnv: Boolean(mongo.uri),
    mongoEnvKey: mongo.key || null,
    hasKvEnv: Boolean(getKvConfig()),
    mongoPingOk: false,
    mongoError: null
  };

  if (mongo.uri) {
    try {
      const db = await getMongoDb();
      await db.command({ ping: 1 });
      result.mongoPingOk = true;
    } catch (err) {
      result.ok = false;
      result.mongoError = String(err && err.message ? err.message : "MongoDB connection failed");
    }
  }

  return sendJson(res, 200, result);
};
