#!/usr/bin/env node
// scripts/verify-staging.mjs
// End-to-end smoke test for an isolated I Love Meow staging deployment.
// Strictly refuses to run against production (ilovemeow.in).
//
// Usage:
//   node scripts/verify-staging.mjs https://<your-staging-service>.onrender.com

import assert from 'node:assert/strict';

const rawUrl = process.argv[2] || process.env.STAGING_URL || '';
if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
  console.error('Usage: node scripts/verify-staging.mjs https://<staging-service>.onrender.com');
  process.exit(1);
}

const BASE = rawUrl.trim().replace(/\/+$/, '');
const host = new URL(BASE).hostname.toLowerCase();

// Hard production safeguard: never allow running synthetic test writes against production.
if (host === 'ilovemeow.in' || host === 'www.ilovemeow.in' || host.endsWith('.ilovemeow.in')) {
  console.error(`REFUSED: "${BASE}" appears to be a production host. Run only against an isolated staging URL.`);
  process.exit(2);
}

async function req(path, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch {}
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  console.log(`\n=== Verifying I Love Meow Staging: ${BASE} ===\n`);

  // 1. Health & Neon staging DB readiness
  const health = await req('/health');
  assert.equal(health.status, 200, `/health failed: ${health.status}`);
  const ready = await req('/health/ready');
  assert.equal(ready.status, 200, `/health/ready failed: ${ready.status} (${JSON.stringify(ready.data)})`);
  console.log('✔ Health & Neon staging DB readiness (/health, /health/ready)');

  // 2. Register two isolated test accounts
  const suffix = Date.now().toString(36) + Math.floor(Math.random() * 900 + 100);
  const fosterReg = await req('/api/auth/register', {
    method: 'POST',
    body: {
      username: `stfoster_${suffix}`,
      email: `stfoster_${suffix}@example.com`,
      password: 'TestPassword123!',
    },
  });
  assert.ok(fosterReg.ok && fosterReg.data.token, `Foster register failed: ${fosterReg.status} ${JSON.stringify(fosterReg.data)}`);
  const fosterToken = fosterReg.data.token;

  const adopterReg = await req('/api/auth/register', {
    method: 'POST',
    body: {
      username: `stadopt_${suffix}`,
      email: `stadopt_${suffix}@example.com`,
      password: 'TestPassword123!',
    },
  });
  assert.ok(adopterReg.ok && adopterReg.data.token, `Adopter register failed: ${adopterReg.status} ${JSON.stringify(adopterReg.data)}`);
  const adopterToken = adopterReg.data.token;
  console.log(`✔ Registered isolated test accounts (stfoster_${suffix}, stadopt_${suffix})`);

  // 3. Virtual Cat end-to-end checks
  const vcState = await req('/api/virtual-cat/state', { token: fosterToken });
  assert.equal(vcState.status, 200, `GET /api/virtual-cat/state failed: ${vcState.status}`);
  assert.ok(Array.isArray(vcState.data.pets) && vcState.data.pets.some((p) => p.species_key === 'black'), 'Starter Black Mochi missing');
  assert.ok(Array.isArray(vcState.data.quests) && vcState.data.quests.length === 5, 'Expected 5 daily quests');

  const interact = await req('/api/virtual-cat/interact', {
    method: 'POST',
    token: fosterToken,
    body: { action: 'feed', species_key: 'black' },
  });
  assert.equal(interact.status, 200, `POST /api/virtual-cat/interact failed: ${interact.status}`);
  assert.equal(interact.data.state?.streak?.current_streak, 1, 'Expected streak to increment to 1');

  const claim = await req('/api/virtual-cat/quests/feed/claim', {
    method: 'POST',
    token: fosterToken,
    body: {},
  });
  assert.equal(claim.status, 200, `POST /api/virtual-cat/quests/feed/claim failed: ${claim.status}`);

  const dupClaim = await req('/api/virtual-cat/quests/feed/claim', {
    method: 'POST',
    token: fosterToken,
    body: {},
  });
  assert.equal(dupClaim.status, 409, `Duplicate quest claim should be 409, got ${dupClaim.status}`);

  const brokeBuy = await req('/api/virtual-cat/shop/purchase', {
    method: 'POST',
    token: fosterToken,
    body: { species_key: 'orange' },
  });
  assert.equal(brokeBuy.status, 400, `Insufficient-coins purchase should be 400, got ${brokeBuy.status}`);
  console.log('✔ Virtual Cat: state, interaction, streak, daily quest claim, duplicate-claim guard, and shop balance guard');

  // 4. Cloudinary upload signature check (optional)
  const uploadSig = await req('/api/uploads/sign', {
    method: 'POST',
    token: fosterToken,
    body: { type: 'post' },
  });
  if (uploadSig.status === 200) {
    console.log('✔ Cloudinary upload signing configured (/api/uploads/sign)');
  } else {
    console.log(`ℹ Cloudinary upload signing not configured on staging (HTTP ${uploadSig.status}) — listings will still work without uploads`);
  }

  // 5. Foster & Adopt end-to-end checks
  const created = await req('/api/pawfind/listings', {
    method: 'POST',
    token: fosterToken,
    body: {
      submitter_type: 'foster_home',
      cat_name: 'Staging Mochi Test',
      age: '6 months',
      gender: 'female',
      breed: 'Indian Domestic Shorthair',
      locality: 'Bandra West',
      foster_name: 'Staging Foster Home',
      description: 'Friendly playful kitten created by automated staging verification.',
      temperament: 'Affectionate and calm',
      health_info: 'Vaccinated and dewormed',
      adoption_requirements: 'Netted balcony required',
      contact_name: 'Stage Foster',
      contact_email: `private_${suffix}@example.com`,
      contact_phone: '9999999999',
      image_urls: [],
    },
  });
  assert.equal(created.status, 201, `Create listing failed: ${created.status} ${JSON.stringify(created.data)}`);
  const listingId = created.data.id;

  const detailAsAdopter = await req(`/api/pawfind/listings/${encodeURIComponent(listingId)}`, { token: adopterToken });
  assert.equal(detailAsAdopter.status, 200, 'Adopter could not open listing detail');
  assert.equal(detailAsAdopter.data.listing.contact_email, undefined, 'Private contact_email leaked to adopter!');
  assert.equal(detailAsAdopter.data.listing.contact_phone, undefined, 'Private contact_phone leaked to adopter!');

  const enq = await req(`/api/pawfind/listings/${encodeURIComponent(listingId)}/enquiries`, {
    method: 'POST',
    token: adopterToken,
    body: {
      applicant_name: 'Stage Adopter',
      contact_details: '9888888888 / adopter@example.com',
      message: 'We have a netted balcony and love cats!',
    },
  });
  assert.equal(enq.status, 201, `Enquiry submit failed: ${enq.status} ${JSON.stringify(enq.data)}`);

  const dupEnq = await req(`/api/pawfind/listings/${encodeURIComponent(listingId)}/enquiries`, {
    method: 'POST',
    token: adopterToken,
    body: {
      applicant_name: 'Stage Adopter',
      contact_details: '9888888888',
      message: 'Duplicate enquiry should fail',
    },
  });
  assert.equal(dupEnq.status, 409, `Duplicate enquiry should be 409, got ${dupEnq.status}`);

  const ownerInbox = await req('/api/pawfind/inbox', { token: fosterToken });
  assert.equal(ownerInbox.status, 200, 'Owner inbox failed');
  const received = ownerInbox.data.received.find((e) => e.listing_id === listingId);
  assert.ok(received, 'Owner did not receive enquiry');
  assert.equal(received.contact_details, '9888888888 / adopter@example.com', 'Owner missing applicant contact details');

  const accepted = await req(`/api/pawfind/enquiries/${encodeURIComponent(received.id)}`, {
    method: 'PATCH',
    token: fosterToken,
    body: { status: 'accepted' },
  });
  assert.equal(accepted.status, 200, 'Owner accept enquiry failed');

  const adopterInbox = await req('/api/pawfind/inbox', { token: adopterToken });
  const sent = adopterInbox.data.sent.find((e) => e.listing_id === listingId);
  assert.equal(sent?.status, 'accepted', 'Adopter did not see accepted status');

  const unauthEdit = await req(`/api/pawfind/my-listings/${encodeURIComponent(listingId)}`, {
    method: 'PATCH',
    token: adopterToken,
    body: { cat_name: 'Hacked' },
  });
  assert.equal(unauthEdit.status, 403, `Unauthorized edit should be 403, got ${unauthEdit.status}`);

  const adopted = await req(`/api/pawfind/my-listings/${encodeURIComponent(listingId)}/status`, {
    method: 'PATCH',
    token: fosterToken,
    body: { status: 'adopted' },
  });
  assert.equal(adopted.status, 200, 'Mark adopted failed');

  const deleted = await req(`/api/pawfind/my-listings/${encodeURIComponent(listingId)}`, {
    method: 'DELETE',
    token: fosterToken,
  });
  assert.equal(deleted.status, 200, 'Cleanup delete listing failed');
  console.log('✔ Foster & Adopt: create, browse/privacy, enquiry, duplicate guard, owner accept, adopter status, authz 403, mark adopted, cleanup delete');

  console.log('\nALL STAGING CHECKS PASSED.\n');
}

main().catch((err) => {
  console.error('\nSTAGING VERIFICATION FAILED:', err.message);
  process.exit(1);
});
