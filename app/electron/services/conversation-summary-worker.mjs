import { parentPort, workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(workerData.databasePath, { readOnly: true });
try {
  db.exec("PRAGMA busy_timeout=5000");
  const counts = db.prepare(workerData.sql).get();
  parentPort.postMessage(counts);
} finally {
  db.close();
}
