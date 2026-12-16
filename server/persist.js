import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';
import { log } from './log.js';

// JSON snapshot + append-only action log.
//
// Two tiers:
//  - LOCAL (dataDir): always tried first for saves; the dev/default store.
//  - GCS (WORLD_BUCKET env): on Cloud Run the instance disk is ephemeral,
//    so the authoritative snapshot lives in the bucket and survives
//    deploys/restarts. Falls back to local when the bucket is unreachable.
//
// The action log stays local (it's a debug/audit artifact, not world state).

const SNAPSHOT_FILE = 'world.json';

export class Persist {
  constructor(dataDir, { bucketName = process.env.WORLD_BUCKET || null } = {}) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      this.dataDir = dataDir;
    } catch {
      // Read-only or unwritable filesystem: run ephemeral in /tmp.
      this.dataDir = path.join(os.tmpdir(), 'dome-gardens-data');
      fs.mkdirSync(this.dataDir, { recursive: true });
      log.warn('data dir unwritable, using ephemeral tmp', { dir: this.dataDir });
    }
    this.snapshotPath = path.join(this.dataDir, SNAPSHOT_FILE);
    this.logPath = path.join(this.dataDir, 'actions.log');

    this.gcsFile = null;
    if (bucketName) {
      try {
        const storage = new Storage(); // ADC: metadata server on Cloud Run
        this.gcsFile = storage.bucket(bucketName).file(SNAPSHOT_FILE);
      } catch (err) {
        log.warn('GCS unavailable, local-only persistence', { error: String(err.message || err) });
      }
    }
    this.gcsBroken = false;
  }

  /** Load the newest snapshot: GCS wins when reachable, else local file. */
  async loadSnapshot() {
    if (this.gcsFile && !this.gcsBroken) {
      try {
        const [exists] = await this.gcsFile.exists();
        if (exists) {
          const [buf] = await this.gcsFile.download();
          log.info('world loaded from GCS');
          return JSON.parse(buf.toString('utf8'));
        }
      } catch (err) {
        this.gcsBroken = true;
        log.warn('GCS load failed, falling back to local', { error: String(err.message || err) });
      }
    }
    try {
      return JSON.parse(fs.readFileSync(this.snapshotPath, 'utf8'));
    } catch {
      return null;
    }
  }

  /** Save to both tiers; best-effort, never throws into the game loop. */
  async saveSnapshot(snapshot) {
    const json = JSON.stringify(snapshot);
    try {
      const tmp = this.snapshotPath + '.tmp';
      fs.writeFileSync(tmp, json);
      fs.renameSync(tmp, this.snapshotPath);
    } catch {
      /* ephemeral mode: local write is best-effort */
    }
    if (this.gcsFile && !this.gcsBroken) {
      try {
        await this.gcsFile.save(json, { contentType: 'application/json' });
      } catch (err) {
        this.gcsBroken = true;
        log.warn('GCS save failed (disabling GCS writes)', { error: String(err.message || err) });
      }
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
