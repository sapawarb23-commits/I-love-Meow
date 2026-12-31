// test/pawfind.test.mjs — isolated in-memory test suite verifying all 10
// Foster & Adopt (PawFind) workflow scenarios, authorization boundaries,
// privacy guarantees, and additive schema migration safety.
// Uses zero production data and never connects to Neon PostgreSQL.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createPawFindService } from '../pawfind.js';

function createIsolatedPawFindDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE pawfind_listings (
      id TEXT PRIMARY KEY,
      submitted_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      submitter_type TEXT NOT NULL DEFAULT 'foster_home',
      cat_name TEXT NOT NULL,
      age TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT 'unknown',
      breed TEXT DEFAULT '',
      locality TEXT NOT NULL,
      foster_name TEXT NOT NULL,
      description TEXT NOT NULL,
      health_info TEXT DEFAULT '',
      temperament TEXT DEFAULT '',
      adoption_requirements TEXT DEFAULT '',
      image_urls TEXT NOT NULL DEFAULT '[]',
      contact_name TEXT NOT NULL,
      contact_email TEXT NOT NULL,
      contact_phone TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'available',
      reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE pawfind_enquiries (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL REFERENCES pawfind_listings(id) ON DELETE CASCADE,
      adopter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      applicant_name TEXT DEFAULT '',
      contact_details TEXT DEFAULT '',
      message TEXT NOT NULL,
      phone TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(listing_id, adopter_id)
    );
  `);

  const adapter = {
    async run(sql, params = []) {
      const info = sqlite.prepare(sql).run(...params);
      return { lastInsertRowid: info.lastInsertRowid, changes: Number(info.changes) };
    },
    async get(sql, params = []) {
      return sqlite.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return sqlite.prepare(sql).all(...params);
    },
    async withTransaction(fn) {
      sqlite.exec('BEGIN');
      try {
        const res = await fn(adapter);
        sqlite.exec('COMMIT');
        return res;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    seedUser(id, username, email) {
      sqlite
        .prepare(`INSERT INTO users (id, username, email, password_hash, password_salt) VALUES (?, ?, ?, 'h', 's')`)
        .run(id, username, email);
      return { id, username, email };
    },
  };
  return adapter;
}

test('Scenarios 1-10: End-to-end Foster & Adopt workflow, authz, duplicate protection, and availability updates', async () => {
  const db = createIsolatedPawFindDb();
  const fosterOwner = db.seedUser('u_foster', 'bandra_foster', 'foster@example.test');
  const applicantA = db.seedUser('u_adopter_a', 'ananya_cats', 'ananya@example.test');
  const applicantB = db.seedUser('u_adopter_b', 'rohan_purr', 'rohan@example.test');
  const intruder = db.seedUser('u_intruder', 'random_user', 'intruder@example.test');

  const notifications = [];
  const svc = createPawFindService(db, {
    sendNotification: async (payload) => { notifications.push(payload); },
    requireApproval: false,
  });

  // Scenario 1: Foster home creates a listing with multiple photos, temperament & requirements
  const created = await svc.createListing(fosterOwner, {
    submitter_type: 'foster_home',
    cat_name: 'Mango',
    age: '5 months',
    gender: 'male',
    breed: 'Orange Tabby',
    locality: 'Bandra West',
    foster_name: 'Bandra Cozy Paws',
    description: 'Sweet rescued kitten who loves naps in sunbeams and chin scratches.',
    health_info: 'Dewormed and first vaccination done.',
    temperament: 'Gentle, playful, friendly with humans',
    adoption_requirements: 'Netted balcony/windows and indoor-only home.',
    contact_name: 'Meera',
    contact_email: 'meera.private@example.test',
    contact_phone: '+91 9876543210',
    image_urls: [
      'https://res.cloudinary.com/demo/image/upload/v1/ilovemeow/posts/mango1.jpg',
      'https://res.cloudinary.com/demo/image/upload/v1/ilovemeow/posts/mango2.jpg',
    ],
  });
  assert.equal(created.ok, true);
  assert.equal(created.status, 'available');
  assert.equal(created.listing.image_urls.length, 2);
  const listingId = created.id;

  // Scenario 2: Another account browses with filters and opens the listing; private contact details stay hidden
  const browsed = await svc.listPublicListings({ locality: 'Bandra', breed: 'Tabby' }, applicantA.id);
  assert.equal(browsed.length, 1);
  assert.equal(browsed[0].cat_name, 'Mango');
  assert.equal(browsed[0].contact_email, undefined, 'Private foster email must never leak publicly');
  assert.equal(browsed[0].contact_phone, undefined, 'Private foster phone must never leak publicly');

  const detail = await svc.getListingDetail(listingId, applicantA.id);
  assert.equal(detail.listing.cat_name, 'Mango');
  assert.equal(detail.listing.temperament, 'Gentle, playful, friendly with humans');
  assert.equal(detail.listing.adoption_requirements, 'Netted balcony/windows and indoor-only home.');
  assert.equal(detail.listing.contact_email, undefined);
  assert.equal(detail.listing.is_owner, false);
  assert.equal(detail.my_enquiry, null);

  // Scenario 3: Interested user A submits an adoption enquiry
  const enqA = await svc.submitEnquiry(applicantA, listingId, {
    applicant_name: 'Ananya Sharma',
    contact_details: '+91 9123456789 / ananya@example.test',
    message: 'We have netted windows and work from home — Mango would have tons of company!',
  });
  assert.equal(enqA.ok, true);
  assert.equal(enqA.status, 'pending');
  assert.equal(notifications.length, 1);

  // Scenario 9: Duplicate enquiry from same user A is prevented
  await assert.rejects(
    () => svc.submitEnquiry(applicantA, listingId, {
      applicant_name: 'Ananya Sharma',
      contact_details: '+91 9123456789',
      message: 'Sending a duplicate enquiry!',
    }),
    (err) => err.status === 409 && err.code === 'ALREADY_ENQUIRED'
  );

  // Also submit an enquiry from user B so we can test Decline in Scenario 7
  const enqB = await svc.submitEnquiry(applicantB, listingId, {
    applicant_name: 'Rohan Mehta',
    contact_details: '+91 9000011111',
    message: 'Looking for a playful kitten for our apartment.',
  });
  assert.equal(enqB.ok, true);

  // Scenario 4: Listing owner sees received enquiries with applicant message and contact details
  const ownerInbox = await svc.getInbox(fosterOwner);
  assert.equal(ownerInbox.received.length, 2);
  const receivedA = ownerInbox.received.find((e) => e.id === enqA.id);
  assert.equal(receivedA.applicant_name, 'Ananya Sharma');
  assert.match(receivedA.contact_details, /9123456789/);
  assert.match(receivedA.message, /netted windows/);
  assert.equal(receivedA.status, 'pending');

  // Scenario 5: Owner accepts enquiry A
  const accepted = await svc.updateEnquiryStatus(fosterOwner, enqA.id, 'accepted');
  assert.equal(accepted.ok, true);
  assert.equal(accepted.status, 'accepted');

  // Scenario 6: Applicant A sees the updated Accepted status in their inbox and on listing detail
  const inboxA = await svc.getInbox(applicantA);
  assert.equal(inboxA.sent.length, 1);
  assert.equal(inboxA.sent[0].status, 'accepted');
  const detailA = await svc.getListingDetail(listingId, applicantA.id);
  assert.equal(detailA.my_enquiry.status, 'accepted');

  // Scenario 7: Owner declines enquiry B; Applicant B sees Declined status
  const declined = await svc.updateEnquiryStatus(fosterOwner, enqB.id, 'declined');
  assert.equal(declined.ok, true);
  assert.equal(declined.status, 'declined');
  const inboxB = await svc.getInbox(applicantB);
  assert.equal(inboxB.sent[0].status, 'declined');

  // Scenario 8: Unauthorized users cannot edit, change status, delete, or respond to enquiries
  await assert.rejects(
    () => svc.updateOwnerListing(intruder, listingId, { cat_name: 'Hacked' }),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => svc.updateOwnerListingStatus(intruder, listingId, 'adopted'),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => svc.deleteOwnerListing(intruder, listingId),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );
  await assert.rejects(
    () => svc.updateEnquiryStatus(intruder, enqA.id, 'declined'),
    (err) => err.status === 403 && err.code === 'FORBIDDEN'
  );

  // Owner CAN edit their own listing cleanly
  const edited = await svc.updateOwnerListing(fosterOwner, listingId, {
    temperament: 'Super cuddly and purrs instantly',
  });
  assert.equal(edited.listing.temperament, 'Super cuddly and purrs instantly');

  // Scenario 10: Owner marks cat as adopted -> updates availability & blocks new enquiries
  const markedAdopted = await svc.updateOwnerListingStatus(fosterOwner, listingId, 'adopted');
  assert.equal(markedAdopted.status, 'adopted');
  const afterAdoptedDetail = await svc.getListingDetail(listingId, intruder.id);
  assert.equal(afterAdoptedDetail.listing.status, 'adopted');
  assert.equal(afterAdoptedDetail.listing.is_available, false);

  await assert.rejects(
    () => svc.submitEnquiry(intruder, listingId, {
      applicant_name: 'Late Applicant',
      contact_details: 'late@example.test',
      message: 'Is Mango still available?',
    }),
    (err) => err.status === 400 && err.code === 'LISTING_UNAVAILABLE'
  );

  // Owner can delete their own listing
  const deleted = await svc.deleteOwnerListing(fosterOwner, listingId);
  assert.equal(deleted.ok, true);
  await assert.rejects(
    () => svc.getListingDetail(listingId, applicantA.id),
    (err) => err.status === 404
  );
});

test('Schema migration safety: db.js reuses pawfind_listings & pawfind_enquiries additively with zero destructive SQL', () => {
  const dbSource = fs.readFileSync(new URL('../db.js', import.meta.url), 'utf8');
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS pawfind_listings\b/);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS pawfind_enquiries\b/);
  assert.match(dbSource, /ALTER TABLE pawfind_listings ADD COLUMN IF NOT EXISTS temperament\b/);
  assert.match(dbSource, /ALTER TABLE pawfind_listings ADD COLUMN IF NOT EXISTS adoption_requirements\b/);
  assert.match(dbSource, /ALTER TABLE pawfind_enquiries ADD COLUMN IF NOT EXISTS applicant_name\b/);
  assert.match(dbSource, /ALTER TABLE pawfind_enquiries ADD COLUMN IF NOT EXISTS contact_details\b/);
  assert.doesNotMatch(dbSource, /\bDROP\s+TABLE\b/i);
  assert.doesNotMatch(dbSource, /\bTRUNCATE\b/i);
});
