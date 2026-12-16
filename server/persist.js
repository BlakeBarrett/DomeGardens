import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// JSON snapshot + append-only action log. SQLite only if JSON ever proves
// insufficient (per PLAN). data/ is gitignored — tokens never leave the server.

export class Persist {
  constructor(dataDir) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      this.dataDir = dataDir;
    } catch {
      // Read-only or unwritable filesystem (e.g. Cloud Run without a volume):
      // run ephemeral in /tmp so the world still works, just doesn't persist.
      this.dataDir = path.join(os.tmpdir(), 'dome-gardens-data');
      fs.mkdirSync(this.dataDir, { recursive: true });
      console.warn(
        JSON.stringify({
          level: 'warn',
          msg: 'data dir unwritable, using ephemeral tmp',
          dir: this.dataDir,
        })
      );
    }
    this.snapshotPath = path.join(this.dataDir, 'world.json');
    this.logPath = path.join(this.dataDir, 'actions.log');
  }

  loadSnapshot() {
    try {
      return JSON.parse(fs.readFileSync(this.snapshotPath, 'utf8'));
    } catch {
      return null;
    }
  }

  saveSnapshot(snapshot) {
    try {
      const tmp = this.snapshotPath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(snapshot));
      fs.renameSync(tmp, this.snapshotPath);
    } catch {
      /* ephemeral mode: snapshots are best-effort */
    }
  }

  appendAction(action) {
    try {
      fs.appendFileSync(this.logPath, JSON.stringify({ at: Date.now(), ...action }) + '\n');
    } catch {
      /* ephemeral mode: the action log is best-effort */
    }
  }
}
