import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules enforces default-deny catch-all, email_verified, and all blueprint collections', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    firestore: Record<string, unknown>;
  };

  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /isValidId\(/);
  assert.match(rules, /request\.time/);

  const requiredCollections = [
    'match /users/{userId}',
    'match /steps/{dateId}',
    'match /foodLogs/{entryId}',
    'match /customFoods/{foodId}',
    'match /workouts/{dateId}',
    'match /routines/{routineId}',
    'match /customExercises/{exerciseId}',
    'match /weights/{entryId}',
    'match /cultAnalyses/{analysisId}',
    'match /dailySummaries/{dateId}',
    'match /transformations/{photoId}',
  ];

  for (const col of requiredCollections) {
    assert.ok(rules.includes(col), `Missing match block for ${col}`);
  }
  assert.equal(Object.keys(blueprint.firestore).length, requiredCollections.length);
});

test('Dirty Dozen security invariants are structurally guarded in firestore.rules', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // 1 & 2. Cross-user reads & list scraping blocked via isOwner + resource.data.userId check
  assert.match(rules, /allow list: if isOwner\(userId\) && existing\(\)\.userId == request\.auth\.uid;/);
  assert.ok(!/allow (read|list): if isSignedIn\(\);/.test(rules), 'Blanket isSignedIn read/list found');

  // 3 & 4. Identity spoofing & shadow fields blocked via keys().hasOnly() and affectedKeys().hasOnly()
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);

  // 5. Unverified email bypass blocked
  assert.match(rules, /function isOwner\(userId\)\s*\{\s*return isVerified\(\) && request\.auth\.uid == userId;/);

  // 6 & 7. Immutable createdAt + server request.time timestamps enforced
  assert.match(rules, /data\.createdAt == request\.time && data\.updatedAt == request\.time/);
  assert.match(rules, /newData\.createdAt == oldData\.createdAt && newData\.updatedAt == request\.time/);

  // 8. ID poisoning regex + max 128 size enforced
  assert.match(rules, /id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 9 & 10. Oversized strings and value poisoning blocked by validation helpers on every update
  assert.match(rules, /allow update: if isOwner\(userId\) &&[\s\S]*?isValidUserProfile\(incoming\(\), userId\)/);
  assert.match(rules, /allow update: if isOwner\(userId\) &&[\s\S]*?isValidTransformationPhoto\(incoming\(\), userId, photoId\)/);

  // 11. Unbounded arrays blocked
  assert.match(rules, /data\.sessions\.size\(\) <= 100/);
  assert.match(rules, /data\.exercises\.size\(\) <= 40/);

  // 12. Master Gate prevents orphaned subcollection writes
  assert.match(rules, /userDocExists\(userId\)/);
});
