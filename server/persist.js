import fs from 'node:fs';
import path from 'node:path';

// JSON snapshot + append-only action log. SQLite only if JSON ever proves
// insufficient (per PLAN). data/ is gitignored — tokens never leave the server.

export class Persist {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.snapshotPath = path.join(dataDir, 'world.json');
    this.logPath = path.join(dataDir, 'actions.log');
    fs.mkdirSync(dataDir, { recursive: true });
  }

  loadSnapshot() {
    try {
      return JSON.parse(fs.readFileSync(this.snapshotPath, 'utf8'));
    } catch {
      return null;
    }
  }

  saveSnapshot(snapshot) {
    const tmp = this.snapshotPath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(snapshot));
    fs.renameSync(tmp, this.snapshotPath);
  }

  appendAction(action) {
    fs.appendFileSync(this.logPath, JSON.stringify({ at: Date.now(), ...action }) + '\n');
  }
}
